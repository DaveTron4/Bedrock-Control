/** Power state of the machine that hosts a server (not the Minecraft process). */
export type PowerState = 'off' | 'starting' | 'on' | 'stopping' | 'unknown';

export type ProviderKind = 'aws' | 'self';

/**
 * A provider adapter only turns the host machine on and off. Everything that
 * happens on the machine (Minecraft, backups, idle shutdown) is the agent's job,
 * so adding a new cloud means implementing just these three methods.
 */
export interface ProviderAdapter {
  readonly kind: ProviderKind;
  powerOn(): Promise<void>;
  powerOff(): Promise<void>;
  status(): Promise<PowerState>;
}

/**
 * A machine the user runs themselves (home PC, Raspberry Pi, any VPS).
 * We can't power it on or off; it counts as "on" while its agent is connected.
 */
export function createSelfManagedProvider(isAgentConnected: () => boolean): ProviderAdapter {
  return {
    kind: 'self',
    powerOn: () => Promise.resolve(),
    powerOff: () => Promise.resolve(),
    status: () => Promise.resolve(isAgentConnected() ? 'on' : 'unknown'),
  };
}
