import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { list } from 'tar';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createBackup, listBackups, rotateBackups } from './backup.js';

let root: string;
let dataDir: string;
let backupDir: string;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'craftctl-backup-'));
  dataDir = join(root, 'data');
  backupDir = join(root, 'backups');
  await mkdir(dataDir);
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

async function archiveEntries(file: string): Promise<string[]> {
  const entries: string[] = [];
  await list({ file, onReadEntry: (entry) => entries.push(entry.path) });
  return entries;
}

describe('createBackup', () => {
  it('returns null when there is no world yet', async () => {
    await writeFile(join(dataDir, 'server.properties'), 'motd=hi');
    expect(await createBackup({ dataDir, backupDir, keep: 5 })).toBeNull();
  });

  it('archives worlds and settings but not jars or logs', async () => {
    await mkdir(join(dataDir, 'world', 'region'), { recursive: true });
    await writeFile(join(dataDir, 'world', 'level.dat'), 'level');
    await mkdir(join(dataDir, 'world_nether'));
    await writeFile(join(dataDir, 'whitelist.json'), '[]');
    await writeFile(join(dataDir, 'server.jar'), 'big');
    await mkdir(join(dataDir, 'logs'));

    const result = await createBackup({
      dataDir,
      backupDir,
      keep: 5,
      now: new Date('2026-12-12T19:05:01.123Z'),
    });
    expect(result?.file).toBe(join(backupDir, 'backup-20261212T190501Z.tar.gz'));
    expect(result?.bytes).toBeGreaterThan(0);

    const entries = await archiveEntries(result?.file ?? '');
    expect(entries).toContain('world/level.dat');
    expect(entries).toContain('world_nether/');
    expect(entries).toContain('whitelist.json');
    expect(entries.some((e) => e.startsWith('server.jar') || e.startsWith('logs'))).toBe(false);
  });

  it('keeps only the newest backups', async () => {
    await mkdir(join(dataDir, 'world'));
    for (let minute = 0; minute < 4; minute++) {
      await createBackup({
        dataDir,
        backupDir,
        keep: 2,
        now: new Date(Date.UTC(2026, 0, 1, 0, minute)),
      });
    }
    expect(await listBackups(backupDir)).toEqual([
      'backup-20260101T000200Z.tar.gz',
      'backup-20260101T000300Z.tar.gz',
    ]);
  });
});

describe('rotateBackups', () => {
  it('ignores unrelated files and a missing directory', async () => {
    expect(await rotateBackups(join(root, 'missing'), 1)).toEqual([]);
    await mkdir(backupDir);
    await writeFile(join(backupDir, 'notes.txt'), 'keep me');
    await writeFile(join(backupDir, 'backup-20260101T000000Z.tar.gz'), '');
    await writeFile(join(backupDir, 'backup-20260102T000000Z.tar.gz'), '');
    expect(await rotateBackups(backupDir, 1)).toEqual(['backup-20260101T000000Z.tar.gz']);
    expect(await listBackups(backupDir)).toEqual(['backup-20260102T000000Z.tar.gz']);
  });
});
