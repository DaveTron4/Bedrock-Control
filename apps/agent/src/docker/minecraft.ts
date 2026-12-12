import { renderItzgEnv, type ServerConfig } from '@craftctl/config';
import type { ContainerSpec } from './runtime.js';

/**
 * Pinned itzg/minecraft-server release. Bump deliberately (Dependabot does
 * not watch this string) after checking the image's release notes.
 */
export const ITZG_RELEASE = '2026.12.0';
export const ITZG_REPOSITORY = 'itzg/minecraft-server';
export const RCON_PORT = 25575;

function parseVersion(version: string): [number, number, number] | null {
  const match = /^(\d+)\.(\d+)(?:\.(\d+))?$/.exec(version);
  if (!match) return null;
  return [Number(match[1]), Number(match[2]), Number(match[3] ?? 0)];
}

function atLeast(v: [number, number, number], major: number, minor: number, patch = 0): boolean {
  if (v[0] !== major) return v[0] > major;
  if (v[1] !== minor) return v[1] > minor;
  return v[2] >= patch;
}

/**
 * Pick the image tag whose Java runtime matches the Minecraft version.
 * Older versions crash on new Java, so "latest image" is not safe for them.
 */
export function imageFor(version: string): string {
  const parsed = parseVersion(version);
  const base = `${ITZG_REPOSITORY}:${ITZG_RELEASE}`;
  // latest, 26.x and newer, and 1.20.5+ all run on the image's default Java
  if (parsed === null || parsed[0] > 1 || atLeast(parsed, 1, 20, 5)) return base;
  if (atLeast(parsed, 1, 18)) return `${base}-java17`;
  if (atLeast(parsed, 1, 17)) return `${base}-java16`;
  return `${base}-java8`;
}

export interface MinecraftContainerOptions {
  name: string;
  dataVolume: string;
  network: string;
  hostPort: number;
  rconPassword: string;
}

/** Build the container spec for a server config. Throws if the EULA isn't accepted. */
export function buildContainerSpec(
  config: ServerConfig,
  eulaAccepted: boolean,
  options: MinecraftContainerOptions,
): ContainerSpec {
  const env = {
    ...renderItzgEnv(config, { eulaAccepted }),
    ENABLE_RCON: 'true',
    RCON_PASSWORD: options.rconPassword,
    RCON_PORT: String(RCON_PORT),
    // The agent announces shutdowns itself, so skip the image's own delay
    STOP_SERVER_ANNOUNCE_DELAY: '0',
  };
  return {
    name: options.name,
    image: imageFor(config.version),
    env,
    dataVolume: options.dataVolume,
    network: options.network,
    hostPort: options.hostPort,
    // JVM heap plus about 1 GB for the JVM itself and the OS inside the container
    memoryBytes: unmanagedMemory(config) ? null : (config.memoryGb + 1) * 1024 ** 3,
  };
}

function unmanagedMemory(config: ServerConfig): boolean {
  return config.unmanaged.includes('memoryGb');
}
