import type { ContainerRuntime, ContainerSpec } from './runtime.js';

/** In-memory ContainerRuntime for tests. Records every call. */
export class FakeRuntime implements ContainerRuntime {
  readonly calls: string[] = [];
  readonly pulled: string[] = [];
  spec: ContainerSpec | null = null;
  running = false;
  logs = '';
  /** Set to make the next call of that method throw. */
  failOn: keyof ContainerRuntime | null = null;

  private check(method: keyof ContainerRuntime): void {
    this.calls.push(method);
    if (this.failOn === method) {
      this.failOn = null;
      throw new Error(`${method} failed`);
    }
  }

  pullImage(image: string): Promise<void> {
    this.check('pullImage');
    this.pulled.push(image);
    return Promise.resolve();
  }

  recreate(spec: ContainerSpec): Promise<void> {
    this.check('recreate');
    this.spec = spec;
    this.running = false;
    return Promise.resolve();
  }

  start(): Promise<void> {
    this.check('start');
    if (!this.spec) return Promise.reject(new Error('no such container'));
    this.running = true;
    return Promise.resolve();
  }

  stop(): Promise<void> {
    this.check('stop');
    this.running = false;
    return Promise.resolve();
  }

  isRunning(): Promise<boolean> {
    this.check('isRunning');
    return Promise.resolve(this.running);
  }

  logsTail(_name: string, lines: number): Promise<string> {
    this.check('logsTail');
    return Promise.resolve(this.logs.split('\n').slice(-lines).join('\n'));
  }
}
