import {
  EC2Client,
  DescribeInstancesCommand,
  StopInstancesCommand,
  CreateTagsCommand,
  DeleteTagsCommand,
} from '@aws-sdk/client-ec2';
import { Rcon } from 'rcon-client';

const IDLE_THRESHOLD_MS = parseInt(process.env.IDLE_THRESHOLD_MINUTES || '20', 10) * 60 * 1000;
const IDLE_TAG_KEY = 'mc:idle-since';

const INSTANCE_ID = process.env.EC2_INSTANCE_ID!;
const REGION = process.env.REGION || 'us-east-1';
const RCON_HOST = process.env.RCON_HOST; // optional — falls back to public IP
const RCON_PORT = parseInt(process.env.RCON_PORT || '25575', 10);
const RCON_PASSWORD = process.env.RCON_PASSWORD || '';
const BOT_NOTIFY_SECRET = process.env.BOT_NOTIFY_SECRET || '';

const ec2 = new EC2Client({ region: REGION });

interface InstanceInfo {
  state: string;
  publicIp?: string;
  idleSince?: string;
  launchTimeMs?: number;
}

async function getInstanceInfo(): Promise<InstanceInfo> {
  const res = await ec2.send(new DescribeInstancesCommand({ InstanceIds: [INSTANCE_ID] }));
  const instance = res.Reservations?.[0]?.Instances?.[0];
  return {
    state: instance?.State?.Name ?? 'unknown',
    publicIp: instance?.PublicIpAddress,
    idleSince: instance?.Tags?.find((t) => t.Key === IDLE_TAG_KEY)?.Value,
    launchTimeMs: instance?.LaunchTime ? new Date(instance.LaunchTime).getTime() : undefined,
  };
}

async function setIdleTag(timestampMs: number): Promise<void> {
  await ec2.send(new CreateTagsCommand({
    Resources: [INSTANCE_ID],
    Tags: [{ Key: IDLE_TAG_KEY, Value: String(timestampMs) }],
  }));
}

async function clearIdleTag(): Promise<void> {
  await ec2.send(new DeleteTagsCommand({
    Resources: [INSTANCE_ID],
    Tags: [{ Key: IDLE_TAG_KEY }],
  }));
}

/** Returns the online player count, or null if the response can't be parsed. */
async function getPlayerCount(host: string): Promise<number | null> {
  const rcon = new Rcon({ host, port: RCON_PORT, password: RCON_PASSWORD, timeout: 5000 });
  await rcon.connect();
  try {
    const response = await rcon.send('list');
    const match = response.match(/There are (\d+) of a max/i);
    if (!match) {
      console.warn('Unrecognized /list response:', response);
      return null;
    }
    return parseInt(match[1], 10);
  } finally {
    await rcon.end();
  }
}

export async function handler(): Promise<void> {
  console.log('Janitor running — checking server idle state');

  if (!INSTANCE_ID || !RCON_PASSWORD) {
    throw new Error('EC2_INSTANCE_ID and RCON_PASSWORD must be set');
  }

  const { state, publicIp, idleSince, launchTimeMs } = await getInstanceInfo();

  if (state !== 'running') {
    console.log(`Instance is ${state} — nothing to do`);
    return;
  }

  const host = RCON_HOST || publicIp;
  if (!host) {
    console.error('No RCON host available — instance running but has no public IP');
    return;
  }

  let playerCount: number | null;
  try {
    playerCount = await getPlayerCount(host);
    console.log(`Players online: ${playerCount}`);
  } catch (err) {
    // Server may still be booting — don't penalize it
    console.warn('RCON unreachable (server may be starting):', (err as Error).message);
    return;
  }

  if (playerCount === null) {
    // Don't guess "0 players" from output we can't read — that could stop a live session
    console.warn('Could not parse player count — skipping this check');
    return;
  }

  const now = Date.now();

  if (playerCount > 0) {
    if (idleSince) {
      await clearIdleTag();
      console.log('Players online — idle timer cleared');
    } else {
      console.log('Players online — no idle timer to clear');
    }
    return;
  }

  // A tag older than the current boot is left over from a previous session
  // (e.g. the server was stopped manually via /stop). Restart the timer.
  const staleTag = idleSince && launchTimeMs && parseInt(idleSince, 10) < launchTimeMs;

  if (!idleSince || staleTag) {
    await setIdleTag(now);
    console.log('No players — idle timer started');
    return;
  }

  const idleMs = now - parseInt(idleSince, 10);
  const idleMinutes = Math.round(idleMs / 60000);
  console.log(`Server has been idle for ${idleMinutes} minutes (threshold: ${IDLE_THRESHOLD_MS / 60000} min)`);

  if (idleMs < IDLE_THRESHOLD_MS) {
    console.log('Under idle threshold — waiting');
    return;
  }

  console.log(`Idle threshold reached — stopping instance ${INSTANCE_ID}`);

  // Notify via bot HTTP endpoint
  const botNotifyUrl = process.env.BOT_NOTIFY_URL;
  if (botNotifyUrl) {
    try {
      await fetch(botNotifyUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Notify-Secret': BOT_NOTIFY_SECRET },
        body: JSON.stringify({
          title: '🛑 Server Auto-Stopped',
          description: `No players for **${idleMinutes} minutes** — auto-stopped to save costs.`,
          idleMinutes,
        }),
      });
      console.log('Bot notification sent');
    } catch (err) {
      console.warn('Bot notification failed:', (err as Error).message);
    }
  }

  await ec2.send(new StopInstancesCommand({ InstanceIds: [INSTANCE_ID] }));
  await clearIdleTag();
  console.log('EC2 stop initiated — idle tag cleared');
}
