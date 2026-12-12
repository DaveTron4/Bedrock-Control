export const PERMISSION_LEVELS = ['player', 'operator', 'admin'] as const;
export type PermissionLevel = (typeof PERMISSION_LEVELS)[number];

const RANK: Record<PermissionLevel, number> = { player: 0, operator: 1, admin: 2 };

export interface MemberInfo {
  /** Discord role IDs the member has. */
  roleIds: readonly string[];
  /** Whether the member has Discord's Manage Server permission. */
  hasManageGuild: boolean;
}

/** Guild-configured mapping from Discord role ID to level (`/permissions set`). */
export type RoleLevels = ReadonlyMap<string, PermissionLevel>;

/**
 * Resolve a member's effective level: the highest of their mapped roles.
 * Members with Manage Server are always admins so a guild can't lock itself out.
 */
export function resolveLevel(member: MemberInfo, roleLevels: RoleLevels): PermissionLevel {
  if (member.hasManageGuild) return 'admin';

  let level: PermissionLevel = 'player';
  for (const roleId of member.roleIds) {
    const mapped = roleLevels.get(roleId);
    if (mapped && RANK[mapped] > RANK[level]) level = mapped;
  }
  return level;
}

export function hasLevel(actual: PermissionLevel, required: PermissionLevel): boolean {
  return RANK[actual] >= RANK[required];
}
