import { createHash, randomBytes, randomInt } from 'node:crypto';

/** SHA-256 hex digest. Pairing codes and agent tokens are only ever stored hashed. */
export function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

/** Long random agent token (256 bits). */
export function generateToken(): string {
  return randomBytes(32).toString('base64url');
}

// No 0/O/1/I/L so codes are easy to read aloud and type
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

/** Human-friendly one-time pairing code like "K7QM-3XWP". */
export function generatePairingCode(): string {
  const chars = Array.from({ length: 8 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]);
  return `${chars.slice(0, 4).join('')}-${chars.slice(4).join('')}`;
}

/** Accept codes typed in lower case or without the dash. */
export function normalizePairingCode(code: string): string {
  const compact = code.toUpperCase().replace(/[^A-Z0-9]/g, '');
  return compact.length === 8 ? `${compact.slice(0, 4)}-${compact.slice(4)}` : compact;
}
