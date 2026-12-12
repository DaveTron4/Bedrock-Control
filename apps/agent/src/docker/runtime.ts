/** What the agent needs to create the Minecraft container. */
export interface ContainerSpec {
  name: string;
  image: string;
  env: Record<string, string>;
  /** Named volume mounted at /data inside the container. */
  dataVolume: string;
  /** Docker network shared with the agent, so RCON never leaves the host. */
  network: string;
  /** Host port mapped to the container's 25565. */
  hostPort: number;
  /** Memory limit in bytes; null for no limit. */
  memoryBytes: number | null;
}

/**
 * The small slice of Docker the agent uses. Production code talks to the
 * Docker socket through dockerode (docker.adapter.ts); tests use FakeRuntime.
 */
export interface ContainerRuntime {
  pullImage(image: string): Promise<void>;
  /** Remove any existing container with this name, then create a fresh one. */
  recreate(spec: ContainerSpec): Promise<void>;
  start(name: string): Promise<void>;
  /** Stop gracefully, killing after `timeoutSeconds`. A missing container is not an error. */
  stop(name: string, timeoutSeconds: number): Promise<void>;
  isRunning(name: string): Promise<boolean>;
  logsTail(name: string, lines: number): Promise<string>;
}
