import "server-only";

interface Entry<T> {
  value: T;
  expiresAt: number;
}

/** Cache leve em memória por processo com TTL e limite máximo de entradas. */
export class TtlCache<T> {
  private map = new Map<string, Entry<T>>();

  constructor(private readonly maxEntries = 500) {}

  get(key: string): T | undefined {
    const entry = this.map.get(key);
    if (!entry) return undefined;
    if (Date.now() >= entry.expiresAt) {
      this.map.delete(key);
      return undefined;
    }
    return entry.value;
  }

  set(key: string, value: T, ttlMs: number): void {
    if (ttlMs <= 0) return;
    if (this.map.size >= this.maxEntries && !this.map.has(key)) {
      const oldest = this.map.keys().next().value;
      if (oldest !== undefined) this.map.delete(oldest);
    }
    this.map.set(key, { value, expiresAt: Date.now() + ttlMs });
  }

  delete(key: string): void {
    this.map.delete(key);
  }

  deletePrefix(prefix: string): void {
    for (const k of this.map.keys()) {
      if (k.startsWith(prefix)) this.map.delete(k);
    }
  }

  deleteWhere(predicate: (value: T, key: string) => boolean): void {
    for (const [k, entry] of this.map.entries()) {
      if (predicate(entry.value, k)) this.map.delete(k);
    }
  }

  clear(): void {
    this.map.clear();
  }
}

export interface CachedWorkspaceMember {
  workspace_id: string;
  role: string;
  access_profile?: string | null;
  status?: string | null;
  email?: string | null;
  workspaces: Record<string, unknown> | null;
}

export interface CachedMemberLite {
  user_id: string;
  email: string;
  name: string;
  access_profile: string;
  status: string;
}

// Compartilhados via globalThis para sobreviver a reavaliações de módulo em dev/HMR
const g = globalThis as unknown as {
  __nxUserTokenCache?: TtlCache<unknown>;
  __nxWorkspaceMemberCache?: TtlCache<CachedWorkspaceMember>;
  __nxMembersListCache?: TtlCache<CachedMemberLite[]>;
  __nxUnreadNotifCache?: TtlCache<number>;
  __nxAccessibleCompaniesCache?: TtlCache<unknown[]>;
  __nxWorkspaceSettingsCache?: TtlCache<Record<string, unknown>>;
  __nxUserProfileCache?: TtlCache<unknown>;
  __nxWorkspaceTeamsCache?: TtlCache<string[]>;
  __nxWorkspaceRoleMembersCache?: TtlCache<unknown[]>;
  __nxWaSendersCache?: TtlCache<unknown[]>;
};

export const userTokenCache = (g.__nxUserTokenCache ??= new TtlCache<unknown>(500));
export const workspaceMemberCache = (g.__nxWorkspaceMemberCache ??= new TtlCache<CachedWorkspaceMember>(500));
export const membersListCache = (g.__nxMembersListCache ??= new TtlCache<CachedMemberLite[]>(200));
export const unreadNotifCache = (g.__nxUnreadNotifCache ??= new TtlCache<number>(500));
export const accessibleCompaniesCache = (g.__nxAccessibleCompaniesCache ??= new TtlCache<unknown[]>(500));
export const workspaceSettingsCache = (g.__nxWorkspaceSettingsCache ??= new TtlCache<Record<string, unknown>>(500));
export const userProfileCache = (g.__nxUserProfileCache ??= new TtlCache<unknown>(500));
export const workspaceTeamsCache = (g.__nxWorkspaceTeamsCache ??= new TtlCache<string[]>(200));
export const workspaceRoleMembersCache = (g.__nxWorkspaceRoleMembersCache ??= new TtlCache<unknown[]>(200));
export const waSendersCache = (g.__nxWaSendersCache ??= new TtlCache<unknown[]>(200));

export function invalidateWorkspaceCache(workspaceId: string): void {
  workspaceMemberCache.deleteWhere((m) => m.workspace_id === workspaceId);
  membersListCache.delete(workspaceId);
  accessibleCompaniesCache.clear();
  workspaceSettingsCache.delete(workspaceId);
  workspaceTeamsCache.delete(workspaceId);
  workspaceRoleMembersCache.delete(workspaceId);
  waSendersCache.delete(workspaceId);
}

export function invalidateUserCompanyCache(userId: string): void {
  workspaceMemberCache.deletePrefix(`${userId}:`);
  workspaceMemberCache.delete(userId);
  accessibleCompaniesCache.delete(userId);
  userProfileCache.delete(userId);
}

export function invalidateNotificationsCache(workspaceId: string): void {
  unreadNotifCache.deletePrefix(`${workspaceId}:`);
  unreadNotifCache.deleteWhere((_, key) => key.includes(workspaceId));
}
