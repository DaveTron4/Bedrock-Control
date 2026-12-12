import { z } from 'zod';

/** Body of `POST /pair`, sent by an unpaired agent. */
export const PairRequestSchema = z.object({
  code: z.string().min(1).max(32),
  agentVersion: z.string().min(1).max(64),
});
export type PairRequest = z.infer<typeof PairRequestSchema>;

/** Successful `POST /pair` response. The token authenticates the agent's WebSocket. */
export const PairResponseSchema = z.object({
  token: z.string().min(32).max(256),
  hostId: z.uuid(),
});
export type PairResponse = z.infer<typeof PairResponseSchema>;

/** WebSocket close code the control plane uses when an agent's token is not valid. */
export const CLOSE_UNAUTHORIZED = 4001;
/** WebSocket close code for an agent whose protocol version is not supported. */
export const CLOSE_UNSUPPORTED_PROTOCOL = 4002;
/** WebSocket close code when the same host connects again and replaces this connection. */
export const CLOSE_REPLACED = 4003;
