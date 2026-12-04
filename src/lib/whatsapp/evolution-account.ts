import "server-only";
import { admin } from "../supabase/admin";
import { encrypt } from "../crypto";
import { DEFAULT_EVOLUTION_API_KEY, DEFAULT_EVOLUTION_URL, DEFAULT_INSTANCE_NAME, DEFAULT_PHONE_NUMBER } from "./evolution";
import { evolutionAccountId } from "./evolution-webhook";

export interface EvolutionAccountRow {
  id: string;
  workspace_id: string;
  phone_number_id: string;
  status: string;
}

/** Workspace "dono" da instância quando nenhum foi informado: o que tem agente de IA ativo no WhatsApp. */
async function guessWorkspace(): Promise<string | null> {
  const db = admin();
  const { data: agents } = await db
    .from("ai_agents")
    .select("workspace_id, channels, updated_at")
    .eq("status", "active")
    .order("updated_at", { ascending: false })
    .limit(50);
  const withWa = (agents ?? []).find((a) => Array.isArray(a.channels) && a.channels.includes("whatsapp"));
  if (withWa) return withWa.workspace_id as string;

  const { data: ws } = await db.from("workspaces").select("id").order("created_at", { ascending: true }).limit(1);
  return ws?.[0]?.id ?? null;
}

/**
 * Garante que existe uma linha em whatsapp_accounts representando a instância Evolution.
 * - workspaceId informado (usuário logado sincronizando): vincula/move a instância para esse workspace.
 * - sem workspaceId (webhook): usa a linha existente ou cria no workspace mais provável.
 */
export async function ensureEvolutionAccount(opts: {
  instanceName?: string;
  workspaceId?: string;
  phoneNumber?: string | null;
  profileName?: string | null;
} = {}): Promise<EvolutionAccountRow | null> {
  const db = admin();
  const instanceName = opts.instanceName || DEFAULT_INSTANCE_NAME;
  const pnid = evolutionAccountId(instanceName);

  const { data: existing, error: selErr } = await db
    .from("whatsapp_accounts")
    .select("id, workspace_id, phone_number_id, status")
    .eq("phone_number_id", pnid)
    .maybeSingle<EvolutionAccountRow>();
  if (selErr) {
    console.error("[Evolution] whatsapp_accounts indisponível (migrations 0003/0006 aplicadas?)", selErr.message);
    return null;
  }

  const phone = (opts.phoneNumber || DEFAULT_PHONE_NUMBER).replace(/\D/g, "");
  const patch = {
    provider: "evolution",
    instance_name: instanceName,
    api_url: DEFAULT_EVOLUTION_URL,
    display_phone_number: phone ? `+${phone}` : null,
    name: opts.profileName || instanceName,
    status: "active",
    updated_at: new Date().toISOString(),
  };

  if (existing) {
    const needsMove = opts.workspaceId && existing.workspace_id !== opts.workspaceId;
    if (needsMove || existing.status !== "active" || opts.phoneNumber || opts.profileName) {
      const upd: Record<string, unknown> = { ...patch };
      if (needsMove) upd.workspace_id = opts.workspaceId;
      await db.from("whatsapp_accounts").update(upd).eq("id", existing.id);
      return { ...existing, status: "active", workspace_id: (needsMove ? opts.workspaceId : existing.workspace_id)! };
    }
    return existing;
  }

  const workspaceId = opts.workspaceId || (await guessWorkspace());
  if (!workspaceId) return null;

  const { data, error } = await db
    .from("whatsapp_accounts")
    .insert({
      ...patch,
      workspace_id: workspaceId,
      phone_number_id: pnid,
      access_token_enc: encrypt(DEFAULT_EVOLUTION_API_KEY),
    })
    .select("id, workspace_id, phone_number_id, status")
    .single<EvolutionAccountRow>();
  if (error) {
    console.error("[Evolution] Falha ao registrar conta Evolution:", error.message);
    return null;
  }
  return data;
}

export async function setEvolutionAccountStatus(instanceName: string, status: "active" | "disconnected") {
  await admin()
    .from("whatsapp_accounts")
    .update({ status, updated_at: new Date().toISOString() })
    .eq("phone_number_id", evolutionAccountId(instanceName));
}
