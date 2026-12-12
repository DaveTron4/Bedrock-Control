import type { Repository } from '@craftctl/db';
import type { EventKind, EventMessage } from '@craftctl/protocol';

/** Sends a message to a Discord channel. */
export interface Notifier {
  send(channelId: string, text: string): Promise<void>;
}

const ICON: Record<EventKind, string> = {
  idle_warning: '⏳',
  idle_stop: '💤',
  crashed: '⚠️',
  backup_done: '💾',
};

/** Route agent events to the guild's notification channel. */
export function createEventHandler(repo: Repository, notifier: Notifier) {
  return async (hostId: string, event: EventMessage): Promise<boolean> => {
    const server = await repo.getServerByHost(hostId);
    if (!server) return false;
    const channelId = await repo.getNotificationChannel(server.guildId);
    if (!channelId) return false;
    await notifier.send(channelId, `${ICON[event.kind]} ${event.message}`);
    return true;
  };
}
