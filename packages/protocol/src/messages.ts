import { z } from 'zod';

/**
 * Version of the agent <-> control-plane wire protocol.
 * Bump on any breaking change to a message shape and raise
 * MIN_SUPPORTED_PROTOCOL_VERSION once old agents must upgrade.
 */
export const PROTOCOL_VERSION = 1;
export const MIN_SUPPORTED_PROTOCOL_VERSION = 1;

export function isProtocolSupported(version: number): boolean {
  return (
    Number.isInteger(version) &&
    version >= MIN_SUPPORTED_PROTOCOL_VERSION &&
    version <= PROTOCOL_VERSION
  );
}

/** Lifecycle of the Minecraft server as reported by the agent. */
export const ServerStateSchema = z.enum(['stopped', 'starting', 'ready', 'stopping', 'backing_up']);
export type ServerState = z.infer<typeof ServerStateSchema>;

const messageId = z.string().min(1).max(64);

// ── Agent → control plane ────────────────────────────────────────────────────

/**
 * Where players reach this host's Minecraft server, e.g. a playit.gg address
 * like "example.joinmc.link" or "203.0.113.5:25565". A hostname or IPv4
 * address with an optional port; no scheme, path or spaces.
 */
export const JoinAddressSchema = z
  .string()
  .max(255)
  .regex(
    /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,62})(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,62}))*(?::\d{1,5})?$/,
    'must be a hostname or IP address with an optional :port',
  )
  .refine((value) => {
    const port = /:(\d+)$/.exec(value)?.[1];
    return port === undefined || (Number(port) >= 1 && Number(port) <= 65535);
  }, 'port must be between 1 and 65535');

export const HelloMessageSchema = z.object({
  type: z.literal('hello'),
  id: messageId,
  protocolVersion: z.number().int().positive(),
  agentVersion: z.string().min(1),
  capabilities: z.array(z.string()),
  publicIp: z.string().optional(),
  /** Added in v1 (optional): the address players should use for this host. */
  joinAddress: JoinAddressSchema.optional(),
});

export const HeartbeatMessageSchema = z.object({
  type: z.literal('heartbeat'),
  id: messageId,
});

export const StateMessageSchema = z.object({
  type: z.literal('state'),
  id: messageId,
  state: ServerStateSchema,
});

export const PlayersMessageSchema = z.object({
  type: z.literal('players'),
  id: messageId,
  online: z.number().int().nonnegative(),
  max: z.number().int().nonnegative(),
  names: z.array(z.string()),
});

export const ResultMessageSchema = z.object({
  type: z.literal('result'),
  /** id of the request this answers */
  id: messageId,
  ok: z.boolean(),
  output: z.string().optional(),
  error: z.string().optional(),
});

export const EVENT_KINDS = ['idle_warning', 'idle_stop', 'crashed', 'backup_done'] as const;
export type EventKind = (typeof EVENT_KINDS)[number];

/** Something the server's Discord channel should hear about. */
export const EventMessageSchema = z.object({
  type: z.literal('event'),
  id: messageId,
  kind: z.enum(EVENT_KINDS),
  message: z.string().max(1000),
});

export const AgentMessageSchema = z.discriminatedUnion('type', [
  HelloMessageSchema,
  HeartbeatMessageSchema,
  StateMessageSchema,
  PlayersMessageSchema,
  ResultMessageSchema,
  EventMessageSchema,
]);
export type AgentMessage = z.infer<typeof AgentMessageSchema>;

// ── Control plane → agent ────────────────────────────────────────────────────

export const CommandMessageSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('start'), id: messageId }),
  z.object({
    type: z.literal('stop'),
    id: messageId,
    warnSeconds: z.number().int().min(0).max(300),
  }),
  z.object({ type: z.literal('restart'), id: messageId }),
  z.object({ type: z.literal('backup'), id: messageId }),
  z.object({ type: z.literal('rcon'), id: messageId, command: z.string().min(1).max(256) }),
  z.object({
    type: z.literal('logs_tail'),
    id: messageId,
    lines: z.number().int().min(1).max(500),
  }),
  z.object({
    type: z.literal('apply_config'),
    id: messageId,
    configVersion: z.number().int().nonnegative(),
    eulaAccepted: z.boolean(),
    // Validated by @craftctl/config on the agent side
    config: z.unknown(),
  }),
]);
export type CommandMessage = z.infer<typeof CommandMessageSchema>;
export type ResultMessage = z.infer<typeof ResultMessageSchema>;
export type EventMessage = z.infer<typeof EventMessageSchema>;
export type HelloMessage = z.infer<typeof HelloMessageSchema>;

/** A command as callers build it; the hub assigns the id. */
export type CommandRequest = CommandMessage extends infer C
  ? C extends { id: string }
    ? Omit<C, 'id'>
    : never
  : never;

export type ParseResult<T> = { ok: true; message: T } | { ok: false; error: string };

function parseWith<T>(schema: z.ZodType<T>, raw: string): ParseResult<T> {
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return { ok: false, error: 'invalid JSON' };
  }
  const result = schema.safeParse(json);
  return result.success
    ? { ok: true, message: result.data }
    : { ok: false, error: z.prettifyError(result.error) };
}

/** Parse a raw WebSocket frame sent by an agent. Never throws. */
export function parseAgentMessage(raw: string): ParseResult<AgentMessage> {
  return parseWith(AgentMessageSchema, raw);
}

/** Parse a raw WebSocket frame sent by the control plane. Never throws. */
export function parseCommandMessage(raw: string): ParseResult<CommandMessage> {
  return parseWith(CommandMessageSchema, raw);
}
