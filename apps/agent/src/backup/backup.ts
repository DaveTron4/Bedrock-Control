import { mkdir, readdir, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { create } from 'tar';

/** Files and folders from the server's /data that make up "the world". */
const WORLD_ENTRY = /^world(_nether|_the_end)?$/;
const SETTINGS_FILES = ['server.properties', 'whitelist.json', 'ops.json', 'banned-players.json'];
const BACKUP_NAME = /^backup-\d{8}T\d{6}Z\.tar\.gz$/;

export interface BackupOptions {
  dataDir: string;
  backupDir: string;
  /** How many backups to keep; older ones are deleted. */
  keep: number;
  now?: Date;
}

export interface BackupResult {
  file: string;
  bytes: number;
  deleted: string[];
}

function timestamp(date: Date): string {
  // 2026-12-12T19:05:01.123Z → 20261212T190501Z
  return date
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d+Z$/, 'Z');
}

/**
 * Archive the world folders and the main settings files into a tar.gz, then
 * keep only the newest `keep` backups. Returns null when there is no world
 * yet (the server has never started), since there is nothing to save.
 */
export async function createBackup(options: BackupOptions): Promise<BackupResult | null> {
  const entries = (await readdir(options.dataDir)).filter(
    (name) => WORLD_ENTRY.test(name) || SETTINGS_FILES.includes(name),
  );
  if (!entries.some((name) => WORLD_ENTRY.test(name))) return null;

  await mkdir(options.backupDir, { recursive: true });
  const file = join(options.backupDir, `backup-${timestamp(options.now ?? new Date())}.tar.gz`);
  await create({ gzip: true, file, cwd: options.dataDir, portable: true }, entries.sort());
  const { size } = await stat(file);

  const deleted = await rotateBackups(options.backupDir, options.keep);
  return { file, bytes: size, deleted };
}

/** Delete all but the newest `keep` backups. Names sort by time. */
export async function rotateBackups(backupDir: string, keep: number): Promise<string[]> {
  const backups = (await listBackups(backupDir)).reverse();
  const stale = backups.slice(keep);
  await Promise.all(stale.map((name) => rm(join(backupDir, name), { force: true })));
  return stale;
}

/** Backup file names, oldest first. */
export async function listBackups(backupDir: string): Promise<string[]> {
  let names: string[];
  try {
    names = await readdir(backupDir);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw error;
  }
  return names.filter((name) => BACKUP_NAME.test(name)).sort();
}
