// Thin adapter over the Docker socket. It has no logic worth unit testing and
// needs a real Docker daemon, so *.adapter.ts files are excluded from coverage.
import Docker from 'dockerode';
import type { ContainerRuntime, ContainerSpec } from './runtime.js';

function statusCode(error: unknown): number | undefined {
  if (typeof error === 'object' && error !== null && 'statusCode' in error) {
    return typeof error.statusCode === 'number' ? error.statusCode : undefined;
  }
  return undefined;
}

/** Docker multiplexes stdout/stderr in 8-byte-framed chunks when there is no TTY. */
function demux(buffer: Buffer): string {
  let out = '';
  let offset = 0;
  while (offset + 8 <= buffer.length) {
    const size = buffer.readUInt32BE(offset + 4);
    out += buffer.toString('utf8', offset + 8, offset + 8 + size);
    offset += 8 + size;
  }
  return out;
}

export class DockerRuntime implements ContainerRuntime {
  constructor(private readonly docker = new Docker()) {}

  async pullImage(image: string): Promise<void> {
    const stream = await this.docker.pull(image);
    await new Promise<void>((resolve, reject) => {
      this.docker.modem.followProgress(stream, (error: Error | null) => {
        if (error) reject(error);
        else resolve();
      });
    });
  }

  async recreate(spec: ContainerSpec): Promise<void> {
    const existing = this.docker.getContainer(spec.name);
    try {
      await existing.remove({ force: true });
    } catch (error) {
      if (statusCode(error) !== 404) throw error;
    }
    await this.docker.createContainer({
      name: spec.name,
      Image: spec.image,
      Env: Object.entries(spec.env).map(([key, value]) => `${key}=${value}`),
      Labels: { 'dev.craftctl.managed': 'true' },
      ExposedPorts: { '25565/tcp': {} },
      HostConfig: {
        Binds: [`${spec.dataVolume}:/data`],
        PortBindings: { '25565/tcp': [{ HostPort: String(spec.hostPort) }] },
        NetworkMode: spec.network,
        ...(spec.memoryBytes === null ? {} : { Memory: spec.memoryBytes }),
        RestartPolicy: { Name: 'no' },
      },
    });
  }

  async start(name: string): Promise<void> {
    await this.docker.getContainer(name).start();
  }

  async stop(name: string, timeoutSeconds: number): Promise<void> {
    try {
      await this.docker.getContainer(name).stop({ t: timeoutSeconds });
    } catch (error) {
      // 304: already stopped, 404: no such container
      const code = statusCode(error);
      if (code !== 304 && code !== 404) throw error;
    }
  }

  async isRunning(name: string): Promise<boolean> {
    try {
      const info = await this.docker.getContainer(name).inspect();
      return info.State.Running;
    } catch (error) {
      if (statusCode(error) === 404) return false;
      throw error;
    }
  }

  async logsTail(name: string, lines: number): Promise<string> {
    const output = await this.docker
      .getContainer(name)
      .logs({ stdout: true, stderr: true, tail: lines, follow: false });
    return demux(output);
  }
}
