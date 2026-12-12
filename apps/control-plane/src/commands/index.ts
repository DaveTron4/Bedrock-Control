import type { CommandDefinition } from '../discord/registry.js';
import { configCommand } from './config.js';
import { helpCommand } from './help.js';
import { permissionsCommand } from './permissions.js';
import { playersCommand } from './players.js';
import { serverCommand } from './server.js';
import { settingsCommand } from './settings.js';
import { setupCommand } from './setup.js';

export const ALL_COMMANDS: readonly CommandDefinition[] = [
  helpCommand,
  setupCommand,
  serverCommand,
  playersCommand,
  configCommand,
  settingsCommand,
  permissionsCommand,
];
