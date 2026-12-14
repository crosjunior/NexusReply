"use server";

import { revalidatePath } from "next/cache";
import { requireSession } from "@/lib/supabase/server";
import { admin } from "@/lib/supabase/admin";
import { getCrmContext } from "@/lib/crm/context";
import { logAudit } from "@/lib/crm/audit";
import {
  DEFAULT_EVOLUTION_URL,
  DEFAULT_INSTANCE_NAME,
  DEFAULT_PHONE_NUMBER,
  DEFAULT_MANAGER_URL,
  createEvolutionInstance,
  deleteEvolutionInstance,
  getEvolutionConnectionState,
  getEvolutionInstance,
  getEvolutionInstances,
  getEvolutionQrCode,
  getEvolutionPairingCode,
  setEvolutionWebhook,
  restartEvolutionInstance,
  logoutEvolutionInstance,
  sendEvolutionText,
} from "@/lib/whatsapp/evolution";
import { evolutionAccountId } from "@/lib/whatsapp/evolution-webhook";
import { ensureEvolutionAccount, setEvolutionAccountStatus } from "@/lib/whatsapp/evolution-account";

export interface EvolutionState {
  accountId?: string;
  instanceName: string;
  displayName: string;
  phoneNumber: string;
  serverUrl: string;
  managerUrl: string;
  channel: string;
  status: "open" | "connecting" | "close" | "refused" | "unknown";
  lastCheckAt: string;
}

function normalizeDigits(raw?: string | null) {
  return (raw ?? "").replace(/@.+$/, "").replace(/\D/g, "");
}

/** Verifica se um número já está ativo em outra conexão WhatsApp (Evolution ou Cloud API). */
export async function checkDuplicateWhatsAppPhone(
  workspaceId: string,
  rawPhone: string,
  excludePhoneNumberId?: string,
): Promise<string | null> {
  const target = normalizeDigits(rawPhone);
  if (target.length < 8) return null;

  const db = admin();
  const { data: rows } = await db
    .from("whatsapp_accounts")
    .select("phone_number_id, display_phone_number, name, provider, status")
    .eq("workspace_id", workspaceId)
    .eq("status", "active");

  for (const r of rows ?? []) {
    if (excludePhoneNumberId && r.phone_number_id === excludePhoneNumberId) continue;
    if (String(r.phone_number_id).startsWith("deleted:")) continue;
    const d = normalizeDigits(r.display_phone_number);
    if (d && d === target) {
      return `${r.name || r.phone_number_id} (${r.provider === "evolution" ? "Evolution API" : "Meta Cloud API"})`;
    }
  }

  const evoList = await getEvolutionInstances();
  for (const inst of evoList) {
    if (excludePhoneNumberId === evolutionAccountId(inst.name)) continue;
    if (inst.connectionStatus !== "open") continue;
    const d = normalizeDigits(inst.number || inst.ownerJid);
    if (d && d === target) {
      return `${inst.name} (Evolution API)`;
    }
  }

  return null;
}

export async function getEvolutionStatus(instanceName = DEFAULT_INSTANCE_NAME): Promise<EvolutionState> {
  const [status, instance] = await Promise.all([
    getEvolutionConnectionState(instanceName),
    getEvolutionInstance(instanceName),
  ]);

  const phone =
    instance?.number ||
    instance?.ownerJid?.replace(/@.+$/, "") ||
    (instanceName === DEFAULT_INSTANCE_NAME ? DEFAULT_PHONE_NUMBER : "");
  const managerUrl = instance?.id
    ? `${DEFAULT_EVOLUTION_URL}/manager/instance/${instance.id}/dashboard`
    : DEFAULT_MANAGER_URL;

  return {
    instanceName: instance?.name || instanceName,
    displayName: instance?.profileName || instance?.name || instanceName,
    phoneNumber: phone,
    serverUrl: DEFAULT_EVOLUTION_URL,
    managerUrl,
    channel: "Baileys",
    status,
    lastCheckAt: new Date().toISOString(),
  };
}

/** Lista todas as instâncias Evolution pertencentes ao workspace atual. */
export async function listEvolutionConnections(): Promise<EvolutionState[]> {
  const { workspaceId } = await requireSession();
  const db = admin();

  const [dbRes, evoInstances] = await Promise.all([
    db
      .from("whatsapp_accounts")
      .select("id, phone_number_id, instance_name, display_phone_number, name, status")
      .eq("workspace_id", workspaceId)
      .eq("provider", "evolution"),
    getEvolutionInstances(),
  ]);

  const evoByName = new Map(evoInstances.map((i) => [i.name, i]));
  const seen = new Set<string>();
  const result: EvolutionState[] = [];

  for (const row of dbRes.data ?? []) {
    if (String(row.phone_number_id).startsWith("deleted:")) continue;
    const name = row.instance_name || String(row.phone_number_id).replace(/^evo:/, "");
    if (!name || seen.has(name)) continue;
    seen.add(name);

    const live = evoByName.get(name);
    const phone =
      normalizeDigits(live?.number || live?.ownerJid) ||
      normalizeDigits(row.display_phone_number) ||
      (name === DEFAULT_INSTANCE_NAME ? DEFAULT_PHONE_NUMBER : "");

    result.push({
      accountId: row.id,
      instanceName: name,
      displayName: row.name || live?.profileName || name,
      phoneNumber: phone,
      serverUrl: DEFAULT_EVOLUTION_URL,
      managerUrl: live?.id
        ? `${DEFAULT_EVOLUTION_URL}/manager/instance/${live.id}/dashboard`
        : DEFAULT_MANAGER_URL,
      channel: "Baileys",
      status: live?.connectionStatus ?? (row.status === "active" ? "close" : "close"),
      lastCheckAt: new Date().toISOString(),
    });
  }

  // Se a instância padrão existir no servidor Evolution e ainda não estiver no banco (ou antes da migration), exibe ela
  if (!seen.has(DEFAULT_INSTANCE_NAME) && evoByName.has(DEFAULT_INSTANCE_NAME)) {
    const live = evoByName.get(DEFAULT_INSTANCE_NAME)!;
    // Garante que não pertence a outro workspace
    const { data: otherOwner } = await db
      .from("whatsapp_accounts")
      .select("workspace_id")
      .eq("phone_number_id", evolutionAccountId(DEFAULT_INSTANCE_NAME))
      .maybeSingle();

    if (!otherOwner || otherOwner.workspace_id === workspaceId) {
      const phone = normalizeDigits(live.number || live.ownerJid) || DEFAULT_PHONE_NUMBER;
      result.unshift({
        instanceName: live.name,
        displayName: live.profileName || live.name,
        phoneNumber: phone,
        serverUrl: DEFAULT_EVOLUTION_URL,
        managerUrl: `${DEFAULT_EVOLUTION_URL}/manager/instance/${live.id}/dashboard`,
        channel: "Baileys",
        status: live.connectionStatus,
        lastCheckAt: new Date().toISOString(),
      });
    }
  }

  return result;
}

/** Cria automaticamente uma nova instância no Evolution API + registra webhook + vincula ao workspace. */
export async function createEvolutionConnectionAction(displayName: string) {
  try {
    const ctx = await getCrmContext();
    if (!ctx.can("channels", "C") && !ctx.can("channels", "U")) {
      return { ok: false, error: "Seu perfil de acesso não permite criar conexões WhatsApp." };
    }
    const { workspaceId } = await requireSession();
    const label = displayName.trim() || "WhatsApp Atendimento";
    const slug = label
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 18);
    const suffix = Math.random().toString(36).slice(2, 6);
    const instanceName = `nr-${slug || "wa"}-${suffix}`;

    const created = await createEvolutionInstance(instanceName);
    await setEvolutionWebhook(instanceName);
    const account = await ensureEvolutionAccount({
      instanceName,
      workspaceId,
      phoneNumber: "",
      profileName: label,
    });

    await logAudit(workspaceId, {
      actorUserId: ctx.userId,
      actorEmail: ctx.userEmail,
      action: "connect",
      entity: "channel_evolution",
      entityId: account?.id ?? instanceName,
      summary: `Conexão WhatsApp Evolution "${label}" (${instanceName}) criada`,
    });

    revalidatePath("/app/settings");
    revalidatePath("/app");

    const state: EvolutionState = {
      accountId: account?.id,
      instanceName,
      displayName: label,
      phoneNumber: "",
      serverUrl: DEFAULT_EVOLUTION_URL,
      managerUrl: created?.id
        ? `${DEFAULT_EVOLUTION_URL}/manager/instance/${created.id}/dashboard`
        : DEFAULT_MANAGER_URL,
      channel: "Baileys",
      status: created?.connectionStatus || "close",
      lastCheckAt: new Date().toISOString(),
    };

    return { ok: true, connection: state };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Erro ao criar nova instância na Evolution API",
    };
  }
}

export async function fetchQrCode(instanceName = DEFAULT_INSTANCE_NAME) {
  try {
    const ctx = await getCrmContext();
    if (!ctx.can("channels", "U")) return { ok: false, error: "Seu perfil de acesso não permite gerar QR Code." };
    const status = await getEvolutionConnectionState(instanceName);
    if (status === "open") {
      return { ok: false, error: "Instância já está conectada. Desconecte primeiro para gerar um novo QR Code." };
    }
    const res = await getEvolutionQrCode(instanceName);
    return { ok: true, base64: res.base64, code: res.code, pairingCode: res.pairingCode };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Erro ao carregar QR Code" };
  }
}

export async function fetchPairingCode(phoneNumber: string, instanceName = DEFAULT_INSTANCE_NAME) {
  try {
    const ctx = await getCrmContext();
    if (!ctx.can("channels", "U")) return { ok: false, error: "Seu perfil de acesso não permite parear canais." };
    const { workspaceId } = await requireSession();
    const clean = phoneNumber.replace(/\D/g, "");
    if (clean.length < 10) {
      return { ok: false, error: "Informe o número completo com DDI e DDD (ex: 5534953309898)." };
    }

    const dup = await checkDuplicateWhatsAppPhone(workspaceId, clean, evolutionAccountId(instanceName));
    if (dup) {
      return {
        ok: false,
        error: `Este telefone já está conectado em ${dup}. Use um número diferente ou exclua a conexão anterior.`,
      };
    }

    const status = await getEvolutionConnectionState(instanceName);
    if (status === "open") {
      return {
        ok: false,
        error: "O WhatsApp já está conectado nesta instância. Desconecte primeiro se quiser parear novamente.",
      };
    }

    const res = await getEvolutionPairingCode(instanceName, clean);
    if (!res.pairingCode) {
      return {
        ok: false,
        error:
          "A Evolution API não retornou o código de 8 dígitos (pode haver uma sessão QR pendente). Tente novamente em alguns segundos ou use o QR Code.",
      };
    }
    return { ok: true, code: res.pairingCode };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Erro ao gerar código de pareamento" };
  }
}

export async function configureWebhook(instanceName = DEFAULT_INSTANCE_NAME) {
  try {
    const ctx = await getCrmContext();
    if (!ctx.can("channels", "U")) return { ok: false, error: "Seu perfil de acesso não permite configurar webhooks." };
    const { workspaceId } = await requireSession();
    await setEvolutionWebhook(instanceName);
    const instance = await getEvolutionInstance(instanceName);
    const livePhone = instance?.number || instance?.ownerJid?.replace(/@.+$/, "") || "";

    if (livePhone) {
      const dup = await checkDuplicateWhatsAppPhone(workspaceId, livePhone, evolutionAccountId(instanceName));
      if (dup) {
        return {
          ok: false,
          error: `Conflito de número: o telefone +${livePhone} já está ativo em ${dup}.`,
        };
      }
    }

    await ensureEvolutionAccount({
      instanceName,
      workspaceId,
      phoneNumber: livePhone,
      profileName: instance?.profileName,
    });
    revalidatePath("/app/settings");
    revalidatePath("/app");
    return { ok: true, message: `Webhook e conta (${instanceName}) sincronizados com sucesso!` };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Erro ao configurar Webhook" };
  }
}

export async function restartInstance(instanceName = DEFAULT_INSTANCE_NAME) {
  try {
    const ctx = await getCrmContext();
    if (!ctx.can("channels", "U")) return { ok: false, error: "Seu perfil de acesso não permite reiniciar conexões." };
    const ok = await restartEvolutionInstance(instanceName);
    revalidatePath("/app/settings");
    revalidatePath("/app");
    return { ok, message: ok ? "Instância reiniciada." : "Falha ao reiniciar." };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Erro ao reiniciar" };
  }
}

export async function disconnectInstance(instanceName = DEFAULT_INSTANCE_NAME) {
  try {
    const ctx = await getCrmContext();
    if (!ctx.can("channels", "U")) return { ok: false, error: "Seu perfil de acesso não permite desconectar conexões." };
    const ok = await logoutEvolutionInstance(instanceName);
    if (ok) {
      await setEvolutionAccountStatus(instanceName, "disconnected");
      await logAudit(ctx.workspaceId, {
        actorUserId: ctx.userId,
        actorEmail: ctx.userEmail,
        action: "disconnect",
        entity: "channel_evolution",
        entityId: instanceName,
        summary: `Instância Evolution ${instanceName} desconectada`,
        severity: "warning",
      });
    }
    revalidatePath("/app/settings");
    revalidatePath("/app");
    return { ok, message: ok ? "Instância desconectada com sucesso." : "Falha ao desconectar." };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Erro ao desconectar" };
  }
}

/** Exclui a instância no servidor Evolution e arquiva o vínculo sem apagar histórico do Inbox. */
export async function deleteEvolutionConnectionAction(instanceName: string) {
  try {
    const ctx = await getCrmContext();
    if (!ctx.can("channels", "D")) return { ok: false, error: "Apenas Administradores podem excluir conexões." };
    const { workspaceId } = await requireSession();
    const db = admin();
    const pnid = evolutionAccountId(instanceName);

    const { data: existing } = await db
      .from("whatsapp_accounts")
      .select("id, workspace_id")
      .eq("phone_number_id", pnid)
      .maybeSingle();

    if (existing && existing.workspace_id !== workspaceId) {
      return { ok: false, error: "Esta instância pertence a outro workspace." };
    }

    await logoutEvolutionInstance(instanceName);
    await deleteEvolutionInstance(instanceName);

    if (existing) {
      // Renomeia phone_number_id para preservar conversas/mensagens antigas sem bloquear novo cadastro
      await db
        .from("whatsapp_accounts")
        .update({
          phone_number_id: `deleted:${pnid}:${Date.now()}`,
          status: "disconnected",
          updated_at: new Date().toISOString(),
        })
        .eq("id", existing.id);
    }

    await logAudit(workspaceId, {
      actorUserId: ctx.userId,
      actorEmail: ctx.userEmail,
      action: "delete",
      entity: "channel_evolution",
      entityId: existing?.id ?? instanceName,
      summary: `Conexão Evolution ${instanceName} excluída`,
      severity: "warning",
    });

    revalidatePath("/app/settings");
    revalidatePath("/app");
    return { ok: true, message: `Conexão ${instanceName} excluída com sucesso.` };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Erro ao excluir conexão" };
  }
}

/** Envia uma mensagem real de teste via Evolution API para validar envio ponta a ponta. */
export async function testEvolutionMessageAction(
  instanceName: string,
  toPhone: string,
  message: string,
) {
  try {
    const ctx = await getCrmContext();
    if (!ctx.can("channels", "U")) return { ok: false, error: "Seu perfil de acesso não permite testar canais." };
    await requireSession();
    const cleanPhone = toPhone.replace(/\D/g, "");
    if (cleanPhone.length < 10) {
      return { ok: false, error: "Informe o número de destino com DDI e DDD (ex: 5531999999999)." };
    }
    const text = message.trim() || "Teste de conexão WhatsApp (NexusReply) ✅";
    const state = await getEvolutionConnectionState(instanceName);
    if (state !== "open") {
      return { ok: false, error: `A instância ${instanceName} não está conectada (status atual: ${state}).` };
    }

    const res = await sendEvolutionText(instanceName, cleanPhone, text);
    return {
      ok: true,
      messageId: res.key?.id ?? null,
      message: `Mensagem de teste enviada para +${cleanPhone}${res.key?.id ? ` (ID: ${res.key.id})` : ""}!`,
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Falha ao enviar mensagem de teste pelo WhatsApp",
    };
  }
}
