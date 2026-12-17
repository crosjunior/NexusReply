"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireSession } from "@/lib/supabase/server";
import { admin } from "@/lib/supabase/admin";
import {
  escalateErrorTicketToSupport,
  evaluateErrorCenterAccess,
  reportPlatformError,
  updateErrorTicketRecord,
} from "@/lib/errors/service";
import {
  ERROR_SEVERITIES,
  ERROR_TICKET_STATUSES,
  normalizeErrorCode,
  type ErrorCatalogEntry,
  type ErrorTicketRow,
} from "@/lib/errors/types";

async function requireErrorAdmin() {
  const session = await requireSession();
  const access = evaluateErrorCenterAccess({
    email: session.user.email,
    isSuperAdmin: session.workspace.isSuperAdmin,
    isReadOnlyGroupViewer: session.isReadOnlyGroupViewer,
    accessProfile: session.accessProfile,
    role: session.role,
  });
  if (!access.allowed || access.scope === "none") {
    throw new Error("Acesso restrito a administradores da empresa ou da plataforma.");
  }
  return { session, scope: access.scope as "platform" | "company" };
}

const CreateTicketSchema = z.object({
  workspaceId: z.string().uuid().optional(),
  codigo: z.string().trim().min(2, "Informe o código do erro.").max(40),
  descricao: z.string().trim().min(3, "Informe a descrição do erro.").max(500),
  origem: z.string().trim().max(400).optional().or(z.literal("")),
  canal: z.string().trim().min(2).max(40).default("webchat"),
  severidade: z.enum(ERROR_SEVERITIES).default("high"),
  relatorio: z.string().trim().max(4000).optional().or(z.literal("")),
  imagemUrl: z.string().trim().max(600).optional().or(z.literal("")),
});

export async function createErrorTicketAction(input: z.infer<typeof CreateTicketSchema>): Promise<{
  ok: boolean;
  ticket?: ErrorTicketRow;
  emailed?: boolean;
  recipient?: string;
  emailError?: string;
  subject?: string;
  ticketUrl?: string;
  error?: string;
}> {
  try {
    const { session, scope } = await requireErrorAdmin();
    const parsed = CreateTicketSchema.safeParse(input);
    if (!parsed.success) {
      return { ok: false, error: parsed.error.issues[0]?.message || "Dados inválidos." };
    }

    const targetWsId =
      scope === "platform" && parsed.data.workspaceId ? parsed.data.workspaceId : session.workspaceId;

    const res = await reportPlatformError({
      workspaceId: targetWsId,
      codigo: parsed.data.codigo,
      descricao: parsed.data.descricao,
      origem: parsed.data.origem || null,
      canal: parsed.data.canal,
      severidade: parsed.data.severidade,
      relatorio: parsed.data.relatorio || null,
      imagemUrl: parsed.data.imagemUrl || null,
      reportadoPorUserId: session.user.id,
      reportadoPorEmail: session.user.email ?? null,
      forceNew: true,
      sendEmail: true,
    });

    if (!res.ticket) {
      return { ok: false, error: res.error || "Não foi possível registrar o erro." };
    }

    revalidatePath("/app/admin/errors");
    return {
      ok: true,
      ticket: res.ticket,
      emailed: res.emailResult?.sent ?? false,
      recipient: res.emailResult?.recipient,
      emailError: res.emailResult?.error,
      subject: res.emailResult?.subject,
      ticketUrl: res.emailResult?.ticketUrl,
    };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Erro inesperado." };
  }
}

const UpdateTicketSchema = z.object({
  ticketId: z.string().uuid(),
  status: z.enum(ERROR_TICKET_STATUSES).optional(),
  severidade: z.enum(ERROR_SEVERITIES).optional(),
  relatorio: z.string().max(4000).nullable().optional(),
  imagemUrl: z.string().max(600).nullable().optional(),
  novaNota: z.string().max(2000).nullable().optional(),
});

export async function updateErrorTicketAction(input: z.infer<typeof UpdateTicketSchema>): Promise<{
  ok: boolean;
  ticket?: ErrorTicketRow;
  error?: string;
}> {
  try {
    const { session, scope } = await requireErrorAdmin();
    const parsed = UpdateTicketSchema.safeParse(input);
    if (!parsed.success) {
      return { ok: false, error: parsed.error.issues[0]?.message || "Dados inválidos." };
    }

    const res = await updateErrorTicketRecord({
      ticketId: parsed.data.ticketId,
      scope,
      workspaceId: session.workspaceId,
      actorEmail: session.user.email || "administrador",
      status: parsed.data.status,
      severidade: parsed.data.severidade,
      relatorio: parsed.data.relatorio,
      imagemUrl: parsed.data.imagemUrl,
      novaNota: parsed.data.novaNota,
    });

    if (!res.ticket) {
      return { ok: false, error: res.error || "Não foi possível atualizar o chamado." };
    }

    revalidatePath("/app/admin/errors");
    return { ok: true, ticket: res.ticket };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Erro inesperado." };
  }
}

export async function escalateErrorTicketAction(input: {
  ticketId: string;
  extraMessage?: string;
}): Promise<{
  ok: boolean;
  ticket?: ErrorTicketRow;
  emailed?: boolean;
  recipient?: string;
  subject?: string;
  ticketUrl?: string;
  emailError?: string;
  error?: string;
}> {
  try {
    const { session, scope } = await requireErrorAdmin();
    if (!input.ticketId) return { ok: false, error: "Chamado inválido." };

    const res = await escalateErrorTicketToSupport({
      ticketId: input.ticketId,
      scope,
      workspaceId: session.workspaceId,
      actorEmail: session.user.email || "administrador",
      extraMessage: input.extraMessage,
    });

    if (!res.ticket) {
      return { ok: false, error: res.error || "Não foi possível acionar o suporte." };
    }

    revalidatePath("/app/admin/errors");
    return {
      ok: true,
      ticket: res.ticket,
      emailed: res.emailResult?.sent ?? false,
      recipient: res.emailResult?.recipient,
      subject: res.emailResult?.subject,
      ticketUrl: res.emailResult?.ticketUrl,
      emailError: res.emailResult?.error,
    };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Erro inesperado." };
  }
}

const UpsertCatalogSchema = z.object({
  id: z.string().uuid().optional(),
  codigo: z.string().trim().min(2, "Informe o código.").max(40),
  titulo: z.string().trim().min(2, "Informe o título.").max(140),
  descricao: z.string().trim().min(3, "Informe a descrição.").max(500),
  canal_padrao: z.string().trim().min(2).max(40).default("sistema"),
  severidade: z.enum(ERROR_SEVERITIES).default("high"),
  acao_recomendada: z.string().trim().max(600).optional().or(z.literal("")),
});

export async function upsertErrorCatalogAction(input: z.infer<typeof UpsertCatalogSchema>): Promise<{
  ok: boolean;
  entry?: ErrorCatalogEntry;
  error?: string;
}> {
  try {
    await requireErrorAdmin();
    const parsed = UpsertCatalogSchema.safeParse(input);
    if (!parsed.success) {
      return { ok: false, error: parsed.error.issues[0]?.message || "Dados inválidos." };
    }

    const db = admin();
    const codigo = normalizeErrorCode(parsed.data.codigo);
    const nowIso = new Date().toISOString();
    const payload = {
      codigo,
      titulo: parsed.data.titulo,
      descricao: parsed.data.descricao,
      canal_padrao: parsed.data.canal_padrao,
      severidade: parsed.data.severidade,
      acao_recomendada: parsed.data.acao_recomendada || null,
      updated_at: nowIso,
    };

    const res = parsed.data.id
      ? await db.from("platform_error_catalog").update(payload).eq("id", parsed.data.id).select("*").single()
      : await db
          .from("platform_error_catalog")
          .upsert(payload, { onConflict: "codigo" })
          .select("*")
          .single();

    if (res.error || !res.data) {
      return { ok: false, error: res.error?.message || "Falha ao salvar código de erro." };
    }

    revalidatePath("/app/admin/errors");
    return { ok: true, entry: res.data as ErrorCatalogEntry };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Erro inesperado." };
  }
}

export async function deleteErrorCatalogAction(id: string): Promise<{ ok: boolean; error?: string }> {
  try {
    const { scope } = await requireErrorAdmin();
    if (scope !== "platform") {
      return { ok: false, error: "Somente o administrador da plataforma pode remover códigos do catálogo." };
    }
    const { error } = await admin().from("platform_error_catalog").delete().eq("id", id);
    if (error) return { ok: false, error: error.message };
    revalidatePath("/app/admin/errors");
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Erro inesperado." };
  }
}
