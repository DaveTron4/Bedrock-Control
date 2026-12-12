import { randomBytes } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { ServerConfigSchema } from '@craftctl/config';
import { z } from 'zod';

const AgentStateSchema = z.object({
  /** Bearer token from pairing; absent until paired. */
  token: z.string().min(1).optional(),
  /** RCON password for the Minecraft container. Never leaves this host. */
  rconPassword: z.string().min(16),
  /** Last config received from the control plane; null until the first apply_config. */
  config: ServerConfigSchema.nullable(),
  configVersion: z.number().int().nonnegative(),
  eulaAccepted: z.boolean(),
});
export type AgentState = z.infer<typeof AgentStateSchema>;

function freshState(): AgentState {
  return {
    rconPassword: randomBytes(24).toString('base64url'),
    config: null,
    configVersion: 0,
    eulaAccepted: false,
  };
}

/** Persists the agent's state as one JSON file (written atomically, owner-only). */
export class StateStore {
  private constructor(
    private readonly path: string,
    private state: AgentState,
  ) {}

  /**
   * Load the state file, or start fresh when it does not exist.
   * A corrupt file is an error rather than silently replaced, since that would
   * throw away the pairing token.
   */
  static async open(path: string): Promise<StateStore> {
    let raw: string;
    try {
      raw = await readFile(path, 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      const store = new StateStore(path, freshState());
      await store.save();
      return store;
    }
    const parsed = AgentStateSchema.safeParse(JSON.parse(raw));
    if (!parsed.success) {
      throw new Error(`State file ${path} is invalid: ${z.prettifyError(parsed.error)}`);
    }
    return new StateStore(path, parsed.data);
  }

  get(): Readonly<AgentState> {
    return this.state;
  }

  async update(change: Partial<AgentState>): Promise<void> {
    this.state = AgentStateSchema.parse({ ...this.state, ...change });
    await this.save();
  }

  async clearToken(): Promise<void> {
    this.state = { ...this.state };
    delete this.state.token;
    await this.save();
  }

  private async save(): Promise<void> {
    await mkdir(dirname(this.path), { recursive: true });
    const tmp = `${this.path}.tmp`;
    await writeFile(tmp, JSON.stringify(this.state, null, 2), { mode: 0o600 });
    await rename(tmp, this.path);
  }
}
