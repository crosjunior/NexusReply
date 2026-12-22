import "server-only";
import * as React from "react";
import { admin } from "../supabase/admin";
import { workspaceSettingsCache } from "../cache/server-ttl";
import {
  getFeatureConfig,
  isFeatureEnabled,
  type WorkspaceFeatureConfig,
  type WorkspaceFeatureKey,
} from "./feature-keys";
import { isGlobalModuleEnabled, type GlobalModuleKey } from "./global-modules";

const SETTINGS_TTL_MS = 15_000;

type CacheFn = <T extends (...args: never[]) => unknown>(fn: T) => T;
const requestCache: CacheFn =
  typeof (React as { cache?: CacheFn }).cache === "function"
    ? (React as { cache: CacheFn }).cache
    : <T extends (...args: never[]) => unknown>(fn: T) => fn;

/**
 * Carrega `workspaces.settings` com deduplicação por request (`React.cache`)
 * e cache em memória por 15s (`workspaceSettingsCache`) compartilhado com o worker.
 */
export const loadWorkspaceSettingsCached = requestCache(
  async (workspaceId: string): Promise<Record<string, unknown>> => {
    if (!workspaceId) return {};
    const hit = workspaceSettingsCache.get(workspaceId);
    if (hit !== undefined) return hit;

    const { data, error } = await admin()
      .from("workspaces")
      .select("settings")
      .eq("id", workspaceId)
      .maybeSingle();

    if (error) {
      console.warn("[workspace/features] falha ao ler settings:", error.message);
      return {};
    }

    const settings =
      data?.settings && typeof data.settings === "object" && !Array.isArray(data.settings)
        ? (data.settings as Record<string, unknown>)
        : {};
    workspaceSettingsCache.set(workspaceId, settings, SETTINGS_TTL_MS);
    return settings;
  },
);

/**
 * Verifica se uma chave de recurso está ligada para o workspace.
 * Nunca lança exceção; em caso de erro ou ausência, retorna `false` (desligado).
 */
export async function isWorkspaceFeatureEnabled(
  workspaceId: string,
  key: WorkspaceFeatureKey,
): Promise<boolean> {
  try {
    if (!workspaceId) return false;
    const settings = await loadWorkspaceSettingsCached(workspaceId);
    return isFeatureEnabled(settings, key);
  } catch (err) {
    console.warn("[workspace/features] erro ao avaliar feature flag:", key, err);
    return false;
  }
}

export async function loadWorkspaceFeatureConfig(workspaceId: string): Promise<WorkspaceFeatureConfig> {
  try {
    const settings = await loadWorkspaceSettingsCached(workspaceId);
    return getFeatureConfig(settings);
  } catch {
    return getFeatureConfig(null);
  }
}

/**
 * Verifica se um módulo controlado pelo Administrador Global está ativo
 * para o workspace (`workspaces.settings.modules[key] === true`).
 * Padrão: `false` (desativado, sem processamento).
 */
export async function isWorkspaceModuleEnabled(
  workspaceId: string,
  key: GlobalModuleKey,
): Promise<boolean> {
  try {
    if (!workspaceId) return false;
    const settings = await loadWorkspaceSettingsCached(workspaceId);
    return isGlobalModuleEnabled(settings, key);
  } catch (err) {
    console.warn("[workspace/features] erro ao avaliar módulo global:", key, err);
    return false;
  }
}

/**
 * Verifica se ao menos uma empresa/workspace no escopo possui o módulo global ativo.
 * Útil em Modo Workspace consolidado quando múltiplas empresas estão selecionadas.
 */
export async function isAnyWorkspaceModuleEnabled(
  workspaceIds: string[],
  key: GlobalModuleKey,
): Promise<boolean> {
  const uniqueIds = Array.from(new Set(workspaceIds.filter(Boolean)));
  if (uniqueIds.length === 0) return false;
  const checks = await Promise.all(uniqueIds.map((id) => isWorkspaceModuleEnabled(id, key)));
  return checks.some(Boolean);
}
