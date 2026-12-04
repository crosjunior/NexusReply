"use server";

import { revalidatePath } from "next/cache";
import { requireSession } from "@/lib/supabase/server";
import {
  DEFAULT_EVOLUTION_URL,
  DEFAULT_INSTANCE_NAME,
  DEFAULT_PHONE_NUMBER,
  DEFAULT_MANAGER_URL,
  getEvolutionConnectionState,
  getEvolutionInstance,
  getEvolutionQrCode,
  getEvolutionPairingCode,
  setEvolutionWebhook,
  restartEvolutionInstance,
  logoutEvolutionInstance,
} from "@/lib/whatsapp/evolution";
import { ensureEvolutionAccount, setEvolutionAccountStatus } from "@/lib/whatsapp/evolution-account";

export interface EvolutionState {
  instanceName: string;
  phoneNumber: string;
  serverUrl: string;
  managerUrl: string;
  channel: string;
  status: "open" | "connecting" | "close" | "refused" | "unknown";
  lastCheckAt: string;
}

export async function getEvolutionStatus(): Promise<EvolutionState> {
  const [status, instance] = await Promise.all([
    getEvolutionConnectionState(DEFAULT_INSTANCE_NAME),
    getEvolutionInstance(DEFAULT_INSTANCE_NAME),
  ]);

  const phone =
    instance?.number ||
    instance?.ownerJid?.replace(/@.+$/, "") ||
    DEFAULT_PHONE_NUMBER;
  const managerUrl = instance?.id
    ? `${DEFAULT_EVOLUTION_URL}/manager/instance/${instance.id}/dashboard`
    : DEFAULT_MANAGER_URL;

  return {
    instanceName: instance?.name || DEFAULT_INSTANCE_NAME,
    phoneNumber: phone,
    serverUrl: DEFAULT_EVOLUTION_URL,
    managerUrl,
    channel: "Baileys",
    status,
    lastCheckAt: new Date().toISOString(),
  };
}

export async function fetchQrCode() {
  try {
    const status = await getEvolutionConnectionState(DEFAULT_INSTANCE_NAME);
    if (status === "open") {
      return { ok: false, error: "Instância já está conectada. Desconecte primeiro para gerar um novo QR Code." };
    }
    const res = await getEvolutionQrCode(DEFAULT_INSTANCE_NAME);
    return { ok: true, base64: res.base64, code: res.code, pairingCode: res.pairingCode };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Erro ao carregar QR Code" };
  }
}

export async function fetchPairingCode(phoneNumber: string) {
  try {
    const clean = phoneNumber.replace(/\D/g, "");
    if (clean.length < 10) {
      return { ok: false, error: "Informe o número completo com DDI e DDD (ex: 5534953309898)." };
    }

    const status = await getEvolutionConnectionState(DEFAULT_INSTANCE_NAME);
    if (status === "open") {
      return {
        ok: false,
        error: "O WhatsApp já está conectado nesta instância. Desconecte primeiro se quiser parear novamente.",
      };
    }

    const res = await getEvolutionPairingCode(DEFAULT_INSTANCE_NAME, clean);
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

export async function configureWebhook() {
  try {
    const { workspaceId } = await requireSession();
    await setEvolutionWebhook(DEFAULT_INSTANCE_NAME);
    const instance = await getEvolutionInstance(DEFAULT_INSTANCE_NAME);
    await ensureEvolutionAccount({
      instanceName: DEFAULT_INSTANCE_NAME,
      workspaceId,
      phoneNumber: instance?.number || instance?.ownerJid?.replace(/@.+$/, ""),
      profileName: instance?.profileName,
    });
    revalidatePath("/app/settings");
    revalidatePath("/app");
    return { ok: true, message: "Webhook e conta sincronizados com sucesso!" };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Erro ao configurar Webhook" };
  }
}

export async function restartInstance() {
  try {
    const ok = await restartEvolutionInstance(DEFAULT_INSTANCE_NAME);
    revalidatePath("/app/settings");
    revalidatePath("/app");
    return { ok, message: ok ? "Instância reiniciada." : "Falha ao reiniciar." };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Erro ao reiniciar" };
  }
}

export async function disconnectInstance() {
  try {
    const ok = await logoutEvolutionInstance(DEFAULT_INSTANCE_NAME);
    if (ok) await setEvolutionAccountStatus(DEFAULT_INSTANCE_NAME, "disconnected");
    revalidatePath("/app/settings");
    revalidatePath("/app");
    return { ok, message: ok ? "Instância desconectada com sucesso." : "Falha ao desconectar." };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Erro ao desconectar" };
  }
}
