import { DEFAULT_CONFIG } from '@craftctl/config';
import { describe, expect, it } from 'vitest';
import { buildContainerSpec, imageFor, ITZG_RELEASE } from './minecraft.js';

const options = {
  name: 'craftctl-mc',
  dataVolume: 'mc-data',
  network: 'craftctl_default',
  hostPort: 25565,
  rconPassword: 'pw',
};

describe('imageFor', () => {
  const base = `itzg/minecraft-server:${ITZG_RELEASE}`;
  it.each([
    ['latest', base],
    ['26.1', base],
    ['1.21.4', base],
    ['1.20.5', base],
    ['1.20.4', `${base}-java17`],
    ['1.18', `${base}-java17`],
    ['1.17.1', `${base}-java16`],
    ['1.16.5', `${base}-java8`],
    ['1.12.2', `${base}-java8`],
  ])('%s → %s', (version, image) => {
    expect(imageFor(version)).toBe(image);
  });
});

describe('buildContainerSpec', () => {
  it('adds RCON settings to the rendered env', () => {
    const spec = buildContainerSpec(DEFAULT_CONFIG, true, options);
    expect(spec.env).toMatchObject({
      EULA: 'TRUE',
      ENABLE_RCON: 'true',
      RCON_PASSWORD: 'pw',
      RCON_PORT: '25575',
      MEMORY: '2G',
    });
    expect(spec.memoryBytes).toBe(3 * 1024 ** 3);
    expect(spec).toMatchObject({ name: 'craftctl-mc', dataVolume: 'mc-data', hostPort: 25565 });
  });

  it('refuses to build without the EULA', () => {
    expect(() => buildContainerSpec(DEFAULT_CONFIG, false, options)).toThrow('EULA');
  });

  it('drops the memory limit when memory is unmanaged', () => {
    const spec = buildContainerSpec({ ...DEFAULT_CONFIG, unmanaged: ['memoryGb'] }, true, options);
    expect(spec.memoryBytes).toBeNull();
    expect(spec.env.MEMORY).toBeUndefined();
  });
});
