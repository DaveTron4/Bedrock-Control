import { describe, expect, it } from 'vitest';
import { describeDiscordStartupError } from './startup-errors.js';

describe('describeDiscordStartupError', () => {
  it('explains a bad token', () => {
    expect(describeDiscordStartupError({ status: 401 })).toMatch(/Reset Token/);
    const gateway = Object.assign(new Error('An invalid token was provided.'), {
      code: 'TokenInvalid',
    });
    expect(describeDiscordStartupError(gateway)).toMatch(/docker compose up -d control-plane/);
  });

  it('explains wrong ids or a missing scope', () => {
    expect(describeDiscordStartupError({ status: 403 })).toMatch(/applications.commands/);
    expect(describeDiscordStartupError({ status: 404 })).toMatch(/DISCORD_CLIENT_ID/);
  });

  it('explains disallowed intents', () => {
    expect(describeDiscordStartupError({ code: 'DisallowedIntents' })).toMatch(/intent/);
  });

  it('returns null for anything else', () => {
    expect(describeDiscordStartupError(new Error('boom'))).toBeNull();
    expect(describeDiscordStartupError('x')).toBeNull();
    expect(describeDiscordStartupError(null)).toBeNull();
  });
});
