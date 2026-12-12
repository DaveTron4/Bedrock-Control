import type { Repository } from '@craftctl/db';
import type { EventKind, EventMessage } from '@craftctl/protocol';

/** Posts plain text to a Discord channel, with mentions disabled. */
export interface Notifier {
  notify(channelId: string, text: string): Promise<void>;
}

const ICON: Record<EventKind, string> = {
  idle_warning: '⏳',
  idle_stop: '💤',
  crashed: '⚠️',
  backup_done: '💾',
};

/**
 * Agent text is untrusted: a compromised host must not be able to ping
 * @everyone or inject formatting. Neutralise mentions and escape markdown.
 */
export function formatEventText(event: EventMessage): string {
  const safe = event.message
    .replace(/[\\*_~`|>[\]()#-]/g, '\\$&')
    .replace(/@/g, '@​')
    .replace(/<(?=[@#:&!])/g, '<​')
    .slice(0, 1500);
  return `${ICON[event.kind]} ${safe}`;
}

/** Route agent events to the guild's notification channel. */
export function createEventHandler(repo: Repository, notifier: Notifier) {
  return async (hostId: string, event: EventMessage): Promise<boolean> => {
    const server = await repo.getServerByHost(hostId);
    if (!server) return false;
    const channelId = await repo.getNotificationChannel(server.guildId);
    if (!channelId) return false;
    await notifier.notify(channelId, formatEventText(event));
    return true;
  };
}
