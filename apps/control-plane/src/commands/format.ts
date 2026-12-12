import type { ServerState } from '@craftctl/protocol';
import type { ConfigChangeOutcome } from '../core/server-service.js';

export const STATE_LABEL: Record<ServerState, string> = {
  stopped: '⚫ Stopped',
  starting: '🟡 Starting',
  ready: '🟢 Running',
  stopping: '🟠 Stopping',
  backing_up: '🟠 Backing up',
};

/** What happens next after a config change, in plain words. */
export function describeOutcome(outcome: ConfigChangeOutcome): string {
  switch (outcome) {
    case 'saved':
      return 'Saved. The host is offline, so it gets the change when it reconnects.';
    case 'applied':
      return 'Saved. It takes effect the next time the server starts.';
    case 'restart_required':
      return 'Saved. Run `/server restart` to apply it now.';
  }
}

export function yesNo(value: boolean): string {
  return value ? '✅' : '❌';
}

/** "3 minutes ago" style text for a past date. */
export function timeAgo(date: Date, now = new Date()): string {
  const seconds = Math.max(0, Math.round((now.getTime() - date.getTime()) / 1000));
  if (seconds < 60) return 'just now';
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? '' : 's'} ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `${hours} hour${hours === 1 ? '' : 's'} ago`;
  return `${Math.round(hours / 24)} days ago`;
}
