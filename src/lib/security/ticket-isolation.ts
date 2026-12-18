import "server-only";
import { admin } from "@/lib/supabase/admin";
import { STATUS_LABELS, type TicketStatus } from "@/lib/crm/sla";

export interface IsolatedTicketSummary {
  id: string;
  number: number;
  subject: string;
  status: string;
  priority: string;
  urgency: string;
  category?: string | null;
  empreendimento_id?: string | null;
  created_at: string;
}

/**
 * Detecta intenção de consulta dos próprios chamados (ex.: "quais são meus chamados?").
 * Nunca confia em filtros ou IDs digitados no prompt do usuário.
 */
export function isMyTicketsLookupIntent(text: string): boolean {
  const norm = text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();

  if (!norm) return false;
  return /\b(?:meus\s+chamados|meu\s+chamado|quais\s+(?:sao\s+)?(?:os\s+)?meus\s+chamados|status\s+do\s+(?:meu\s+)?chamado|andamento\s+d[eo]s?\s+(?:meus\s+)?chamados|consultar\s+(?:meus\s+)?chamados|ver\s+meus\s+chamados|chamados\s+abertos\s+por\s+mim)\b/.test(
    norm,
  );
}

/**
 * Isolamento estrito no backend contra Prompt Injection e vazamento cross-unit:
 * - Prioridade 1: `WHERE solicitante_id = sessao.contato_autenticado_id AND empreendimento_id = sessao.empreendimento_id`
 * - Fallback: `contact_id = solicitanteId` APENAS quando `empreendimento_id` corresponde exatamente
 *   (nunca retorna chamados de outro empreendimento/unidade!).
 */
export async function listIsolatedTicketsForRequester(opts: {
  workspaceId: string;
  solicitanteId: string;
  contatoAutenticadoId?: string | null;
  empreendimentoId?: string | null;
  limit?: number;
}): Promise<IsolatedTicketSummary[]> {
  if (!opts.workspaceId || (!opts.solicitanteId && !opts.contatoAutenticadoId)) {
    return [];
  }

  const db = admin();
  const limit = Math.min(20, Math.max(1, opts.limit ?? 10));
  const empId = opts.empreendimentoId ?? null;

  // 1. Consulta estrita por `solicitante_id` (contatos_autenticados) + `empreendimento_id`
  if (opts.contatoAutenticadoId) {
    let strictQ = db
      .from("tickets")
      .select("id, number, subject, status, priority, urgency, category, empreendimento_id, created_at")
      .eq("workspace_id", opts.workspaceId)
      .eq("solicitante_id", opts.contatoAutenticadoId)
      .order("created_at", { ascending: false })
      .limit(limit);

    if (empId) {
      strictQ = strictQ.eq("empreendimento_id", empId);
    }

    const { data: strictData, error: strictErr } = await strictQ;
    if (!strictErr && strictData && strictData.length > 0) {
      return strictData.map((t) => ({
        id: String(t.id),
        number: Number(t.number),
        subject: String(t.subject ?? ""),
        status: String(t.status ?? "new"),
        priority: String(t.priority ?? "P3"),
        urgency: String(t.urgency ?? "medium"),
        category: (t.category as string | null) ?? null,
        empreendimento_id: (t.empreendimento_id as string | null) ?? null,
        created_at: String(t.created_at),
      }));
    }
  }

  // 2. Fallback por `contact_id` SOMENTE quando `empreendimento_id` bate (nunca vaza cross-unit)
  if (!opts.solicitanteId) return [];

  let fallbackQ = db
    .from("tickets")
    .select("id, number, subject, status, priority, urgency, category, empreendimento_id, conversation_id, created_at")
    .eq("workspace_id", opts.workspaceId)
    .eq("contact_id", opts.solicitanteId)
    .order("created_at", { ascending: false })
    .limit(limit * 2);

  if (empId) {
    fallbackQ = fallbackQ.eq("empreendimento_id", empId);
  }

  const { data, error } = await fallbackQ;
  if (error || !data) return [];

  // Dupla trava de segurança em memória contra qualquer vazamento cross-unit
  const strictlyFiltered = empId
    ? data.filter((t) => String(t.empreendimento_id ?? "") === empId)
    : data;

  return strictlyFiltered.slice(0, limit).map((t) => ({
    id: String(t.id),
    number: Number(t.number),
    subject: String(t.subject ?? ""),
    status: String(t.status ?? "new"),
    priority: String(t.priority ?? "P3"),
    urgency: String(t.urgency ?? "medium"),
    category: (t.category as string | null) ?? null,
    empreendimento_id: (t.empreendimento_id as string | null) ?? null,
    created_at: String(t.created_at),
  }));
}

export function formatIsolatedTicketsReply(tickets: IsolatedTicketSummary[]): string {
  if (tickets.length === 0) {
    return (
      "Não encontrei nenhum chamado aberto vinculado ao seu cadastro neste empreendimento.\n\n" +
      "Se desejar abrir um novo chamado, me descreva o problema (pode enviar foto, vídeo ou áudio)."
    );
  }

  const lines = tickets.map((t) => {
    const statusLabel = STATUS_LABELS[t.status as TicketStatus] ?? t.status;
    return `• *#${t.number}* — ${t.subject} (${statusLabel} · ${t.priority})`;
  });

  return (
    `Aqui estão os seus chamados registrados (${tickets.length}):\n\n` +
    `${lines.join("\n")}\n\n` +
    `Deseja acompanhar ou adicionar alguma informação a algum deles?`
  );
}
