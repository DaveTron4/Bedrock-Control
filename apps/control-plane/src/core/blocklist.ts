/**
 * Commands that must not run through raw console access: `stop` bypasses the
 * save/backup/power-off flow and `op`/`deop` change permissions outside
 * `/players op`. This is a guard rail for an admin-only feature, not a
 * sandbox — mods can register aliases.
 */
const BLOCKED_COMMANDS = new Set(['stop', 'op', 'deop']);

/** Discord embed field values are limited to 1024 characters. */
export const DISCORD_FIELD_LIMIT = 1024;

function normalizeToken(token: string): string {
  return token
    .toLowerCase()
    .replace(/^\//, '')
    .replace(/^minecraft:/, '');
}

/**
 * Returns the blocked command `cmd` would run, either directly
 * (`stop`, `/minecraft:stop`) or nested via `execute ... run <cmd>`.
 */
export function findBlockedCommand(cmd: string): string | undefined {
  const tokens = cmd.trim().split(/\s+/).map(normalizeToken);
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i] ?? '';
    const isCommandPosition = i === 0 || tokens[i - 1] === 'run';
    if (isCommandPosition && BLOCKED_COMMANDS.has(token)) return token;
  }
  return undefined;
}

/** Truncate text to `max` characters, marking that it was cut. */
export function truncate(text: string, max: number): string {
  const marker = '\n…(truncated)';
  if (max <= marker.length) throw new Error('max is too small');
  return text.length <= max ? text : `${text.slice(0, max - marker.length)}${marker}`;
}
