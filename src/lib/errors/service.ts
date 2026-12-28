import "server-only";
import { admin } from "@/lib/supabase/admin";
import { TtlCache } from "@/lib/cache/server-ttl";
import { notify } from "@/lib/crm/audit";
import { normalizeProfile } from "@/lib/crm/rbac";
import { getPlatformBrandConfig } from "@/lib/platform/brand";
import { isPlatformSuperAdmin } from "@/lib/platform/super-admin";
import { sendTechSupportErrorEmail, type ErrorSupportEmailResult } from "./email";
import {
  buildErrorFingerprint,
  ERROR_TICKET_STATUS_META,
  generateErrorProtocol,
  normalizeErrorCode,
  normalizeOriginUrl,
  sanitizeForensicData,
  type ErrorCatalogEntry,
  type ErrorForensicContext,
  type ErrorSeverity,
  type ErrorTicketNote,
  type ErrorTicketRow,
  type ErrorTicketStatus,
} from "./types";

export interface ErrorCenterAccess {
  allowed: boolean;
  scope: "platform" | "company" | "none";
}

export function evaluateErrorCenterAccess(opts: {
  email?: string | null;
  isSuperAdmin?: boolean;
  isReadOnlyGroupViewer?: boolean;
  accessProfile?: string | null;
  role?: string | null;
}): ErrorCenterAccess {
  if (opts.isSuperAdmin && isPlatformSuperAdmin(opts.email)) {
    return { allowed: true, scope: "platform" };
  }
  if (opts.isReadOnlyGroupViewer) {
    return { allowed: false, scope: "none" };
  }
  const rawProfile = String(opts.accessProfile ?? "").toLowerCase().trim();
  const rawRole = String(opts.role ?? "").toLowerCase().trim();
  if (rawProfile && rawProfile !== "administrador") {
    return { allowed: false, scope: "none" };
  }
  const profile = normalizeProfile(opts.accessProfile, opts.role);
  if (
    profile === "administrador" &&
    (rawProfile === "administrador" || rawRole === "owner" || rawRole === "admin" || !rawRole)
  ) {
    return { allowed: true, scope: "company" };
  }
  return { allowed: false, scope: "none" };
}

// Cooldown em memória por fingerprint para evitar rajadas de escrita no banco em incidentes de alto tráfego
const burstCooldownCache = new TtlCache<true>(500);

function normalizeTicketRow(raw: Record<string, unknown>): ErrorTicketRow {
  return {
    id: String(raw.id),
    protocolo: String(raw.protocolo ?? ""),
    workspace_id: String(raw.workspace_id ?? ""),
    workspace_name: String(raw.workspace_name ?? ""),
    codigo: String(raw.codigo ?? ""),
    descricao: String(raw.descricao ?? ""),
    origem: (raw.origem as string | null) ?? null,
    canal: String(raw.canal ?? "sistema"),
    severidade: (raw.severidade as ErrorSeverity) || "high",
    status: (raw.status as ErrorTicketStatus) || "em_aberto",
    relatorio: (raw.relatorio as string | null) ?? null,
    imagem_url: (raw.imagem_url as string | null) ?? null,
    fingerprint: (raw.fingerprint as string | null) ?? null,
    ocorrencias_count: Number(raw.ocorrencias_count ?? 1),
    ocorrencia_at: String(raw.ocorrencia_at ?? raw.created_at ?? new Date().toISOString()),
    ultima_ocorrencia_at: String(raw.ultima_ocorrencia_at ?? raw.ocorrencia_at ?? new Date().toISOString()),
    reportado_por_user_id: (raw.reportado_por_user_id as string | null) ?? null,
    reportado_por_email: (raw.reportado_por_email as string | null) ?? null,
    suporte_acionado_em: (raw.suporte_acionado_em as string | null) ?? null,
    suporte_acionamentos_count: Number(raw.suporte_acionamentos_count ?? 0),
    historico_notas: Array.isArray(raw.historico_notas) ? (raw.historico_notas as ErrorTicketNote[]) : [],
    meta: raw.meta && typeof raw.meta === "object" ? (raw.meta as Record<string, unknown>) : {},
    created_at: String(raw.created_at ?? new Date().toISOString()),
    updated_at: String(raw.updated_at ?? new Date().toISOString()),
  };
}

export interface ReportPlatformErrorInput {
  workspaceId: string;
  workspaceName?: string | null;
  codigo: string;
  descricao?: string | null;
  origem?: string | null;
  canal?: string | null;
  severidade?: ErrorSeverity | null;
  relatorio?: string | null;
  imagemUrl?: string | null;
  reportadoPorUserId?: string | null;
  reportadoPorEmail?: string | null;
  meta?: Record<string, unknown>;
  forensic?: ErrorForensicContext;
  deduplicateWindowHours?: number;
  forceNew?: boolean;
  sendEmail?: boolean;
}

export interface ReportPlatformErrorResult {
  ticket: ErrorTicketRow | null;
  deduplicated: boolean;
  emailResult?: ErrorSupportEmailResult;
  error?: string;
}

/**
 * Registra uma falha/chamado de suporte técnico com deduplicação inteligente (janela padrão 24h)
 * para garantir alta performance e baixo custo operacional, disparando e-mail para suporte@nexusia.work
 * sempre que um novo chamado for aberto.
 */
export async function reportPlatformError(
  input: ReportPlatformErrorInput,
): Promise<ReportPlatformErrorResult> {
  const db = admin();
  const normalizedCode = normalizeErrorCode(input.codigo);
  const cleanOrigin = normalizeOriginUrl(input.origem);
  const nowIso = new Date().toISOString();

  // Busca enriquecimento do catálogo (se existir) + nome da empresa em paralelo
  const [catalogRes, wsRes] = await Promise.all([
    db
      .from("platform_error_catalog")
      .select("codigo, titulo, descricao, canal_padrao, severidade")
      .eq("codigo", normalizedCode)
      .maybeSingle(),
    input.workspaceName?.trim()
      ? Promise.resolve({ data: { name: input.workspaceName.trim() }, error: null })
      : db.from("workspaces").select("name").eq("id", input.workspaceId).maybeSingle(),
  ]);

  const cat = catalogRes.data as
    | { codigo: string; titulo: string; descricao: string; canal_padrao: string; severidade: ErrorSeverity }
    | null;

  const workspaceName = (wsRes.data?.name as string | null)?.trim() || input.workspaceId;
  const canal = (input.canal?.trim() || cat?.canal_padrao || "sistema").toLowerCase();
  const severidade: ErrorSeverity = input.severidade || cat?.severidade || "high";
  const descricao =
    input.descricao?.trim() ||
    cat?.descricao ||
    cat?.titulo ||
    `Falha registrada com código ${normalizedCode}`;

  const fingerprint = buildErrorFingerprint({
    workspaceId: input.workspaceId,
    codigo: normalizedCode,
    canal,
    origem: cleanOrigin,
  });

  // Deduplicação: agrupa ocorrências repetidas do mesmo incidente em aberto dentro da janela
  if (!input.forceNew) {
    const windowHours = input.deduplicateWindowHours ?? 24;
    const cutoffIso = new Date(Date.now() - windowHours * 3600_000).toISOString();

    const { data: existing } = await db
      .from("platform_error_tickets")
      .select("*")
      .eq("fingerprint", fingerprint)
      .in("status", ["em_aberto", "pendente", "em_andamento"])
      .gte("ultima_ocorrencia_at", cutoffIso)
      .order("ultima_ocorrencia_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (existing?.id) {
      const nextCount = Number(existing.ocorrencias_count ?? 1) + 1;
      const patch: Record<string, unknown> = {
        ocorrencias_count: nextCount,
        ultima_ocorrencia_at: nowIso,
        updated_at: nowIso,
      };
      if (!existing.imagem_url && input.imagemUrl) {
        patch.imagem_url = input.imagemUrl;
      }
      const { data: updated } = await db
        .from("platform_error_tickets")
        .update(patch)
        .eq("id", existing.id)
        .select("*")
        .single();

      return {
        ticket: updated ? normalizeTicketRow(updated as Record<string, unknown>) : normalizeTicketRow(existing as Record<string, unknown>),
        deduplicated: true,
      };
    }
  }

  const protocolo = generateErrorProtocol();
  const initialNotes: ErrorTicketNote[] = input.relatorio?.trim()
    ? [
        {
          at: nowIso,
          author: input.reportadoPorEmail || "Sistema Automático",
          text: input.relatorio.trim().slice(0, 2000),
          action: "note",
        },
      ]
    : [];

  const { data: inserted, error: insertErr } = await db
    .from("platform_error_tickets")
    .insert({
      protocolo,
      workspace_id: input.workspaceId,
      workspace_name: workspaceName,
      codigo: normalizedCode,
      descricao: descricao.slice(0, 500),
      origem: cleanOrigin,
      canal,
      severidade,
      status: "em_aberto",
      relatorio: input.relatorio?.trim()?.slice(0, 4000) || null,
      imagem_url: input.imagemUrl?.trim() || null,
      fingerprint,
      ocorrencias_count: 1,
      ocorrencia_at: nowIso,
      ultima_ocorrencia_at: nowIso,
      reportado_por_user_id: input.reportadoPorUserId ?? null,
      reportado_por_email: input.reportadoPorEmail ?? null,
      historico_notas: initialNotes,
      meta: {
        ...(input.meta ?? {}),
        ...(input.forensic
          ? {
              forensic: {
                feature: input.forensic.feature ?? null,
                screen: input.forensic.screen ?? null,
                actionTrigger: input.forensic.actionTrigger ?? null,
                collections: input.forensic.collections ?? null,
                screenData: input.forensic.screenData
                  ? sanitizeForensicData(input.forensic.screenData)
                  : null,
                logs: input.forensic.logs
                  ? sanitizeForensicData(input.forensic.logs)
                  : null,
              },
            }
          : {}),
      },
    })
    .select("*")
    .single();

  if (insertErr || !inserted) {
    console.error("[errors/service] falha ao inserir chamado:", insertErr?.message);
    return { ticket: null, deduplicated: false, error: insertErr?.message || "Falha ao registrar erro." };
  }

  let ticket = normalizeTicketRow(inserted as Record<string, unknown>);

  // Notifica a equipe no sino in-app (custo zero)
  void notify(input.workspaceId, {
    type: "platform_error",
    title: `Falha registrada ${ticket.codigo} (${ticket.protocolo})`,
    body: `${ticket.descricao}${ticket.origem ? ` • ${ticket.origem}` : ""}`,
    link: `/app/admin/errors?id=${ticket.id}`,
    severity: ticket.severidade === "critical" ? "critical" : "warning",
  });

  // Dispara e-mail para suporte@nexusia.work
  let emailResult: ErrorSupportEmailResult | undefined;
  if (input.sendEmail !== false) {
    const brand = await getPlatformBrandConfig().catch(() => ({ appName: "NexusCRM", logoUrl: null }));
    emailResult = await sendTechSupportErrorEmail({
      ticket,
      appName: brand.appName,
      triggeredBy: input.reportadoPorEmail || "Monitoramento Automático",
      replyTo: input.reportadoPorEmail || null,
    });

    if (emailResult.sent) {
      const { data: emailUpdated } = await db
        .from("platform_error_tickets")
        .update({
          suporte_acionado_em: nowIso,
          suporte_acionamentos_count: 1,
          updated_at: nowIso,
        })
        .eq("id", ticket.id)
        .select("*")
        .single();
      if (emailUpdated) {
        ticket = normalizeTicketRow(emailUpdated as Record<string, unknown>);
      }
    }
  }

  return { ticket, deduplicated: false, emailResult };
}

/**
 * Wrapper não-bloqueante com cooldown em memória (60s por fingerprint) para chamadas
 * automáticas em endpoints públicos (chatbot/webchat) sem impactar a latência do visitante.
 */
export function reportSystemErrorAsync(input: ReportPlatformErrorInput): void {
  const fp = buildErrorFingerprint({
    workspaceId: input.workspaceId,
    codigo: input.codigo,
    canal: input.canal || "sistema",
    origem: input.origem,
  });

  if (burstCooldownCache.get(fp)) return;
  burstCooldownCache.set(fp, true, 60_000);

  void reportPlatformError({
    ...input,
    deduplicateWindowHours: input.deduplicateWindowHours ?? 24,
    forceNew: false,
    sendEmail: true,
  }).catch((err) => {
    console.warn("[errors/service] falha silenciosa no auto-registro:", err instanceof Error ? err.message : err);
  });
}

export async function listErrorCatalog(): Promise<{
  entries: ErrorCatalogEntry[];
  migrationPending: boolean;
}> {
  const db = admin();
  const { data, error } = await db
    .from("platform_error_catalog")
    .select("*")
    .order("codigo", { ascending: true })
    .limit(200);

  if (error) {
    const missing = /does not exist|schema cache/i.test(error.message);
    if (!missing) console.error("[errors/service] erro ao listar catálogo:", error.message);
    return { entries: [], migrationPending: missing };
  }

  return { entries: (data ?? []) as ErrorCatalogEntry[], migrationPending: false };
}

export async function listErrorTickets(opts: {
  scope: "platform" | "company";
  workspaceId: string;
  filterWorkspaceId?: string | null;
  status?: ErrorTicketStatus | "all";
  limit?: number;
}): Promise<{
  tickets: ErrorTicketRow[];
  counts: Record<ErrorTicketStatus, number> & { total: number };
  migrationPending: boolean;
}> {
  const db = admin();
  const emptyCounts = {
    total: 0,
    em_aberto: 0,
    pendente: 0,
    em_andamento: 0,
    concluido: 0,
    cancelado: 0,
  };

  let query = db
    .from("platform_error_tickets")
    .select("*")
    .order("ultima_ocorrencia_at", { ascending: false })
    .limit(opts.limit ?? 150);

  if (opts.scope === "company") {
    query = query.eq("workspace_id", opts.workspaceId);
  } else if (opts.filterWorkspaceId && opts.filterWorkspaceId !== "all") {
    query = query.eq("workspace_id", opts.filterWorkspaceId);
  }

  if (opts.status && opts.status !== "all") {
    query = query.eq("status", opts.status);
  }

  const { data, error } = await query;
  if (error) {
    const missing = /does not exist|schema cache/i.test(error.message);
    if (!missing) console.error("[errors/service] erro ao listar chamados:", error.message);
    return { tickets: [], counts: emptyCounts, migrationPending: missing };
  }

  const tickets = (data ?? []).map((row) => normalizeTicketRow(row as Record<string, unknown>));
  const counts = { ...emptyCounts, total: tickets.length };
  for (const t of tickets) {
    if (t.status in counts) {
      counts[t.status] += 1;
    }
  }

  return { tickets, counts, migrationPending: false };
}

export async function updateErrorTicketRecord(opts: {
  ticketId: string;
  scope: "platform" | "company";
  workspaceId: string;
  actorEmail: string;
  status?: ErrorTicketStatus;
  relatorio?: string | null;
  imagemUrl?: string | null;
  novaNota?: string | null;
  severidade?: ErrorSeverity;
}): Promise<{ ticket?: ErrorTicketRow; error?: string }> {
  const db = admin();
  const { data: current, error: fetchErr } = await db
    .from("platform_error_tickets")
    .select("*")
    .eq("id", opts.ticketId)
    .maybeSingle();

  if (fetchErr || !current) {
    return { error: "Chamado de erro não encontrado." };
  }
  if (opts.scope === "company" && String(current.workspace_id) !== opts.workspaceId) {
    return { error: "Sem permissão para alterar chamados de outra empresa." };
  }

  const nowIso = new Date().toISOString();
  const notes: ErrorTicketNote[] = Array.isArray(current.historico_notas)
    ? [...(current.historico_notas as ErrorTicketNote[])]
    : [];

  const patch: Record<string, unknown> = { updated_at: nowIso };

  if (opts.status && opts.status !== current.status) {
    patch.status = opts.status;
    const prevLabel = ERROR_TICKET_STATUS_META[current.status as ErrorTicketStatus]?.label ?? current.status;
    const nextLabel = ERROR_TICKET_STATUS_META[opts.status]?.label ?? opts.status;
    notes.push({
      at: nowIso,
      author: opts.actorEmail,
      text: `Status alterado de "${prevLabel}" para "${nextLabel}".`,
      action: "status_change",
    });
  }

  if (typeof opts.relatorio === "string") {
    patch.relatorio = opts.relatorio.trim().slice(0, 4000) || null;
  }

  if (opts.severidade && opts.severidade !== current.severidade) {
    patch.severidade = opts.severidade;
  }

  if (opts.imagemUrl !== undefined) {
    patch.imagem_url = opts.imagemUrl?.trim() || null;
    if (opts.imagemUrl && opts.imagemUrl !== current.imagem_url) {
      notes.push({
        at: nowIso,
        author: opts.actorEmail,
        text: "Print/evidência visual atualizado no chamado.",
        action: "screenshot_updated",
      });
    }
  }

  if (opts.novaNota?.trim()) {
    notes.push({
      at: nowIso,
      author: opts.actorEmail,
      text: opts.novaNota.trim().slice(0, 2000),
      action: "note",
    });
  }

  patch.historico_notas = notes.slice(-50);

  const { data: updated, error: updErr } = await db
    .from("platform_error_tickets")
    .update(patch)
    .eq("id", opts.ticketId)
    .select("*")
    .single();

  if (updErr || !updated) {
    return { error: updErr?.message || "Falha ao atualizar chamado." };
  }

  return { ticket: normalizeTicketRow(updated as Record<string, unknown>) };
}

export async function escalateErrorTicketToSupport(opts: {
  ticketId: string;
  scope: "platform" | "company";
  workspaceId: string;
  actorEmail: string;
  extraMessage?: string | null;
}): Promise<{ ticket?: ErrorTicketRow; emailResult?: ErrorSupportEmailResult; error?: string }> {
  const db = admin();
  const { data: current, error: fetchErr } = await db
    .from("platform_error_tickets")
    .select("*")
    .eq("id", opts.ticketId)
    .maybeSingle();

  if (fetchErr || !current) {
    return { error: "Chamado de erro não encontrado." };
  }
  if (opts.scope === "company" && String(current.workspace_id) !== opts.workspaceId) {
    return { error: "Sem permissão para acionar suporte para outra empresa." };
  }

  const ticket = normalizeTicketRow(current as Record<string, unknown>);
  const brand = await getPlatformBrandConfig().catch(() => ({ appName: "NexusCRM", logoUrl: null }));
  const emailResult = await sendTechSupportErrorEmail({
    ticket,
    appName: brand.appName,
    triggeredBy: opts.actorEmail,
    extraMessage: opts.extraMessage?.trim() || null,
    replyTo: opts.actorEmail,
  });

  const nowIso = new Date().toISOString();
  const notes: ErrorTicketNote[] = [...ticket.historico_notas];
  notes.push({
    at: nowIso,
    author: opts.actorEmail,
    text: emailResult.sent
      ? `Suporte técnico acionado via e-mail (${emailResult.recipient}).${opts.extraMessage?.trim() ? ` Obs: ${opts.extraMessage.trim()}` : ""}`
      : `Acionamento registrado para ${emailResult.recipient} (${emailResult.error || "envio pendente de SMTP"}).${opts.extraMessage?.trim() ? ` Obs: ${opts.extraMessage.trim()}` : ""}`,
    action: "support_escalated",
  });

  const { data: updated } = await db
    .from("platform_error_tickets")
    .update({
      suporte_acionado_em: nowIso,
      suporte_acionamentos_count: ticket.suporte_acionamentos_count + 1,
      historico_notas: notes.slice(-50),
      updated_at: nowIso,
    })
    .eq("id", ticket.id)
    .select("*")
    .single();

  return {
    ticket: updated ? normalizeTicketRow(updated as Record<string, unknown>) : ticket,
    emailResult,
  };
}
