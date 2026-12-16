"use server";

import { revalidatePath } from "next/cache";
import { requireSession } from "@/lib/supabase/server";
import { admin } from "@/lib/supabase/admin";
import { invalidatePlatformBrandCache } from "@/lib/platform/brand";
import { isPlatformSuperAdmin } from "@/lib/platform/super-admin";
import { invalidateWorkspaceCache } from "@/lib/cache/server-ttl";
import { GLOBAL_MODULE_MAP, type GlobalModuleKey } from "@/lib/workspace/global-modules";

function ensureSuperAdmin(email?: string | null) {
  if (!isPlatformSuperAdmin(email)) {
    throw new Error("Acesso não autorizado. Apenas o administrador mestre pode executar esta ação.");
  }
}

export async function toggleUserBlockAction(workspaceId: string, currentBlocked: boolean) {
  const { user } = await requireSession();
  ensureSuperAdmin(user.email);

  const db = admin();
  const nextBlocked = !currentBlocked;
  const { error } = await db
    .from("workspaces")
    .update({
      is_blocked: nextBlocked,
      subscription_status: nextBlocked ? "blocked" : "trial",
    })
    .eq("id", workspaceId);

  if (error) throw new Error(error.message);
  revalidatePath("/app/admin");
  return { ok: true, blocked: nextBlocked };
}

export async function toggleUserUnlimitedAction(workspaceId: string, currentUnlimited: boolean) {
  const { user } = await requireSession();
  ensureSuperAdmin(user.email);

  const db = admin();
  const nextUnlimited = !currentUnlimited;
  const { error } = await db
    .from("workspaces")
    .update({
      is_unlimited: nextUnlimited,
      whatsapp_enabled: nextUnlimited,
      flows_limit: nextUnlimited ? 999999 : 1,
      ig_accounts_limit: nextUnlimited ? 999999 : 1,
      subscription_status: nextUnlimited ? "unlimited" : "trial",
      trial_ends_at: nextUnlimited ? new Date(Date.now() + 36500 * 86400000).toISOString() : new Date(Date.now() + 20 * 86400000).toISOString(),
    })
    .eq("id", workspaceId);

  if (error) throw new Error(error.message);
  revalidatePath("/app/admin");
  return { ok: true, unlimited: nextUnlimited };
}

export async function extendUserTrialAction(workspaceId: string, additionalDays: number) {
  const { user } = await requireSession();
  ensureSuperAdmin(user.email);

  const db = admin();
  const { data: ws } = await db.from("workspaces").select("trial_ends_at, created_at").eq("id", workspaceId).single();
  const baseTime = ws?.trial_ends_at ? new Date(ws.trial_ends_at).getTime() : new Date(ws?.created_at || Date.now()).getTime() + 20 * 86400000;
  const nextDate = new Date(Math.max(Date.now(), baseTime) + additionalDays * 86400000).toISOString();

  const { error } = await db
    .from("workspaces")
    .update({
      trial_ends_at: nextDate,
      is_blocked: false,
      subscription_status: "trial",
    })
    .eq("id", workspaceId);

  if (error) throw new Error(error.message);
  revalidatePath("/app/admin");
  return { ok: true, nextTrialEndsAt: nextDate };
}

export async function getWorkspaceAuditDetailsAction(workspaceId: string) {
  const { user } = await requireSession();
  ensureSuperAdmin(user.email);

  const db = admin();
  const [flowsRes, accountsRes, contactsRes, messagesRes] = await Promise.all([
    db.from("flows").select("id, name, status, created_at, updated_at, runs_count").eq("workspace_id", workspaceId).order("created_at", { ascending: false }),
    db.from("ig_accounts").select("id, username, name, status, created_at").eq("workspace_id", workspaceId),
    db.from("contacts").select("id, username, name, created_at, last_interaction_at").eq("workspace_id", workspaceId).order("created_at", { ascending: false }).limit(20),
    db.from("messages").select("id, kind, text, direction, source, created_at").eq("workspace_id", workspaceId).order("created_at", { ascending: false }).limit(30),
  ]);

  return {
    flows: flowsRes.data ?? [],
    accounts: accountsRes.data ?? [],
    contacts: contactsRes.data ?? [],
    recentMessages: messagesRes.data ?? [],
  };
}

export async function savePlatformBrandAction(input: { appName: string; logoUrl?: string }) {
  const { user } = await requireSession();
  ensureSuperAdmin(user.email);

  const appName = input.appName.trim() || "NexusReply";
  const logoUrl = input.logoUrl?.trim() || null;

  const { error } = await admin()
    .from("platform_settings")
    .upsert({
      key: "branding",
      value: { app_name: appName, logo_url: logoUrl },
      updated_at: new Date().toISOString(),
    });

  if (error) {
    return { ok: false, error: error.message };
  }

  invalidatePlatformBrandCache();
  revalidatePath("/app", "layout");
  revalidatePath("/app/admin");
  return { ok: true };
}

export async function toggleWorkspaceModuleAction(input: {
  workspaceId: string;
  moduleKey: GlobalModuleKey;
  enabled: boolean;
}): Promise<{ ok: true; enabled: boolean } | { ok: false; error: string }> {
  try {
    const { user } = await requireSession();
    ensureSuperAdmin(user.email);

    if (!GLOBAL_MODULE_MAP[input.moduleKey]) {
      return { ok: false, error: "Módulo global desconhecido." };
    }

    const db = admin();
    const { data: ws, error: readErr } = await db
      .from("workspaces")
      .select("settings")
      .eq("id", input.workspaceId)
      .maybeSingle();

    if (readErr || !ws) {
      return { ok: false, error: readErr?.message || "Empresa não encontrada." };
    }

    const prevSettings =
      ws.settings && typeof ws.settings === "object" && !Array.isArray(ws.settings)
        ? (ws.settings as Record<string, unknown>)
        : {};
    const prevModules =
      prevSettings.modules && typeof prevSettings.modules === "object" && !Array.isArray(prevSettings.modules)
        ? (prevSettings.modules as Record<string, unknown>)
        : {};

    const nextSettings = {
      ...prevSettings,
      modules: {
        ...prevModules,
        [input.moduleKey]: Boolean(input.enabled),
      },
    };

    const { error: updateErr } = await db
      .from("workspaces")
      .update({ settings: nextSettings })
      .eq("id", input.workspaceId);

    if (updateErr) {
      return { ok: false, error: updateErr.message };
    }

    invalidateWorkspaceCache(input.workspaceId);
    revalidatePath("/app", "layout");
    revalidatePath("/app/admin");
    revalidatePath("/app/admin/modules");
    revalidatePath("/app/maps");
    revalidatePath("/app/site-builder");

    return { ok: true, enabled: Boolean(input.enabled) };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Erro ao atualizar módulo." };
  }
}

