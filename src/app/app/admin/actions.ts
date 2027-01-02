"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireSession } from "@/lib/supabase/server";
import { admin } from "@/lib/supabase/admin";
import { invalidatePlatformBrandCache } from "@/lib/platform/brand";
import {
  invalidateOkrWebhookConfigCache,
  OKR_WEBHOOK_SETTINGS_KEY,
} from "@/lib/platform/okr-webhook";
import { isPlatformSuperAdmin } from "@/lib/platform/super-admin";
import { invalidateWorkspaceCache } from "@/lib/cache/server-ttl";
import { GLOBAL_MODULE_MAP, type GlobalModuleKey } from "@/lib/workspace/global-modules";
import { buildCmsSlugCandidates } from "@/lib/cms-v2/server";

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

  const appName = input.appName.trim() || "NexusCRM";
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

const okrWebhookWorkspaceIdSchema = z.string().trim().uuid();

export async function saveOkrWebhookConfigAction(input: {
  defaultWorkspaceId: string | null;
}): Promise<{ ok: true; defaultWorkspaceId: string | null } | { ok: false; error: string }> {
  try {
    const { user } = await requireSession();
    ensureSuperAdmin(user.email);

    const rawId = typeof input.defaultWorkspaceId === "string" ? input.defaultWorkspaceId.trim() : "";
    let cleanId: string | null = null;

    if (rawId) {
      const parsed = okrWebhookWorkspaceIdSchema.safeParse(rawId);
      if (!parsed.success) {
        return { ok: false, error: "ID de workspace inválido." };
      }
      const { data: ws, error: wsErr } = await admin()
        .from("workspaces")
        .select("id")
        .eq("id", parsed.data)
        .maybeSingle();

      if (wsErr) {
        return { ok: false, error: wsErr.message };
      }
      if (!ws?.id) {
        return { ok: false, error: "Workspace selecionado não encontrado." };
      }
      cleanId = String(ws.id);
    }

    const { error } = await admin()
      .from("platform_settings")
      .upsert({
        key: OKR_WEBHOOK_SETTINGS_KEY,
        value: { default_workspace_id: cleanId },
        updated_at: new Date().toISOString(),
      });

    if (error) {
      return { ok: false, error: error.message };
    }

    invalidateOkrWebhookConfigCache();
    revalidatePath("/app/admin");
    return { ok: true, defaultWorkspaceId: cleanId };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Erro ao salvar workspace padrão do webhook.",
    };
  }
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
      .select("id, name, trade_name, slug, settings")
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

    const nextEnabled = Boolean(input.enabled);
    const nextSettings = {
      ...prevSettings,
      modules: {
        ...prevModules,
        [input.moduleKey]: nextEnabled,
      },
    };

    const { error: updateErr } = await db
      .from("workspaces")
      .update({ settings: nextSettings })
      .eq("id", input.workspaceId);

    if (updateErr) {
      return { ok: false, error: updateErr.message };
    }

    // Sincroniza flag `modulo_relacionamento` em `empreendimentos` correspondentes ao workspace/slug
    if (input.moduleKey === "relationship") {
      try {
        const wsCandidates = new Set<string>([
          ...buildCmsSlugCandidates(String(ws.slug ?? "")),
          ...buildCmsSlugCandidates(String(ws.trade_name ?? "")),
          ...buildCmsSlugCandidates(String(ws.name ?? "")),
        ]);
        const { data: allEmps } = await db
          .from("empreendimentos")
          .select("id, workspace_id, slug, nome");
        const matchedEmpIds = (allEmps ?? [])
          .filter((e) => {
            const empCandidates = [
              ...buildCmsSlugCandidates(String(e.slug ?? "")),
              ...buildCmsSlugCandidates(String(e.nome ?? "")),
            ];
            return empCandidates.some((c) => c.length >= 3 && wsCandidates.has(c));
          })
          .map((e) => String(e.id));

        if (matchedEmpIds.length > 0) {
          await db
            .from("empreendimentos")
            .update({ modulo_relacionamento: nextEnabled })
            .in("id", matchedEmpIds);
        }
      } catch {
        // Coluna opcional caso migration 0064 ainda esteja pendente
      }
    }

    invalidateWorkspaceCache(input.workspaceId);
    revalidatePath("/app", "layout");
    revalidatePath("/app");
    revalidatePath("/app/admin");
    revalidatePath("/app/admin/modules");
    revalidatePath("/app/maps");
    revalidatePath("/app/site-builder");
    revalidatePath("/app/tickets");
    revalidatePath("/app/queues");
    revalidatePath("/app/templates");
    revalidatePath("/app/inbox");

    return { ok: true, enabled: nextEnabled };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Erro ao atualizar módulo." };
  }
}

export async function toggleEmpreendimentoRelationshipAction(input: {
  empreendimentoId: string;
  enabled: boolean;
}): Promise<{ ok: true; enabled: boolean } | { ok: false; error: string }> {
  try {
    const { user } = await requireSession();
    ensureSuperAdmin(user.email);

    const db = admin();
    const { data: emp, error: empErr } = await db
      .from("empreendimentos")
      .select("id, workspace_id, slug, nome")
      .eq("id", input.empreendimentoId)
      .maybeSingle();

    if (empErr || !emp) {
      return { ok: false, error: empErr?.message || "Empreendimento não encontrado." };
    }

    const nextEnabled = Boolean(input.enabled);
    const { error: updEmpErr } = await db
      .from("empreendimentos")
      .update({ modulo_relacionamento: nextEnabled })
      .eq("id", input.empreendimentoId);

    if (updEmpErr) {
      return { ok: false, error: updEmpErr.message };
    }

    // Sincroniza também o workspace correspondente (quando existir empresa dedicada com mesmo slug/nome)
    const empCandidates = new Set<string>([
      ...buildCmsSlugCandidates(String(emp.slug ?? "")),
      ...buildCmsSlugCandidates(String(emp.nome ?? "")),
    ]);
    const { data: workspaces } = await db
      .from("workspaces")
      .select("id, name, trade_name, slug, settings");

    for (const w of workspaces ?? []) {
      const wsCandidates = [
        ...buildCmsSlugCandidates(String(w.slug ?? "")),
        ...buildCmsSlugCandidates(String(w.trade_name ?? "")),
        ...buildCmsSlugCandidates(String(w.name ?? "")),
      ];
      if (!wsCandidates.some((c) => c.length >= 3 && empCandidates.has(c))) continue;

      const prevSettings =
        w.settings && typeof w.settings === "object" && !Array.isArray(w.settings)
          ? (w.settings as Record<string, unknown>)
          : {};
      const prevModules =
        prevSettings.modules && typeof prevSettings.modules === "object" && !Array.isArray(prevSettings.modules)
          ? (prevSettings.modules as Record<string, unknown>)
          : {};

      await db
        .from("workspaces")
        .update({
          settings: {
            ...prevSettings,
            modules: { ...prevModules, relationship: nextEnabled },
          },
        })
        .eq("id", w.id);
      invalidateWorkspaceCache(String(w.id));
    }

    revalidatePath("/app", "layout");
    revalidatePath("/app");
    revalidatePath("/app/admin/modules");
    revalidatePath("/app/tickets");
    revalidatePath("/app/queues");

    return { ok: true, enabled: nextEnabled };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Erro ao atualizar empreendimento." };
  }
}

