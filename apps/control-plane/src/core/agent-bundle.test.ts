import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { renderAgentCompose } from './agent-bundle.js';

interface ComposeFile {
  name: string;
  services: Record<
    string,
    { image: string; environment: Record<string, string>; volumes: string[]; restart: string }
  >;
  volumes: Record<string, unknown>;
}

const rendered = parse(
  renderAgentCompose({
    controlPlaneUrl: 'https://craftctl.example.com',
    pairCode: 'ABCD-EFGH',
    image: 'ghcr.io/owner/craftctl-agent:stable',
  }),
) as ComposeFile;

const bundle = parse(
  readFileSync(new URL('../../../../deploy/agent/compose.yaml', import.meta.url), 'utf8'),
) as ComposeFile;

describe('renderAgentCompose', () => {
  it('fills in the URL, code and image', () => {
    const agent = rendered.services.agent;
    expect(agent?.image).toBe('ghcr.io/owner/craftctl-agent:stable');
    expect(agent?.environment).toMatchObject({
      CONTROL_PLANE_URL: 'https://craftctl.example.com',
      PAIR_CODE: 'ABCD-EFGH',
      MC_PUBLIC_ADDRESS: '',
    });
  });

  it('keeps values with YAML special characters intact', () => {
    const tricky = parse(
      renderAgentCompose({ controlPlaneUrl: 'http://a: #b', pairCode: 'x\'"y', image: 'i' }),
    ) as ComposeFile;
    expect(tricky.services.agent?.environment.CONTROL_PLANE_URL).toBe('http://a: #b');
    expect(tricky.services.agent?.environment.PAIR_CODE).toBe('x\'"y');
  });

  it('matches the agent service in deploy/agent/compose.yaml', () => {
    const ours = rendered.services.agent;
    const theirs = bundle.services.agent;
    expect(rendered.name).toBe(bundle.name);
    expect(ours?.volumes).toEqual(theirs?.volumes);
    expect(ours?.restart).toBe(theirs?.restart);
    expect(Object.keys(ours?.environment ?? {}).sort()).toEqual(
      Object.keys(theirs?.environment ?? {}).sort(),
    );
    expect(ours?.environment.MC_DATA_VOLUME).toBe(theirs?.environment.MC_DATA_VOLUME);
    expect(ours?.environment.MC_NETWORK).toBe(theirs?.environment.MC_NETWORK);
    expect(Object.keys(rendered.volumes)).toEqual(
      Object.keys(bundle.volumes).filter((v) => v !== 'playit-data'),
    );
  });
});
