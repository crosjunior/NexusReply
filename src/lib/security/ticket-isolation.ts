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
 * Isolamento forçado no backend contra Prompt Injection:
 * A query SEMPRE trava `workspace_id` + `contact_id = solicitanteId` (e opcionalmente
 * `empreendimento_id` via conversas da unidade) ANTES de consultar o banco, ignorando
 * qualquer tentativa do usuário de pedir chamados de outra loja, sala ou CNPJ via texto.
 */
export async function listIsolatedTicketsForRequester(opts: {
  workspaceId: string;
  solicitanteId: string;
  empreendimentoId?: string | null;
  limit?: number;
}): Promise<IsolatedTicketSummary[]> {
  if (!opts.workspaceId || !opts.solicitanteId) {
    return [];
  }

  const db = admin();
  const limit = Math.min(20, Math.max(1, opts.limit ?? 10));

  // Se houver empreendimentoId ativo, restringe também às conversas desse empreendimento
  // ou chamados criados sem conversa vinculada apenas para o próprio solicitanteId.
  let allowedConversationIds: string[] | null = null;
  if (opts.empreendimentoId) {
    const { data: convs } = await db
      .from("conversations")
      .select("id")
      .eq("workspace_id", opts.workspaceId)
      .eq("contact_id", opts.solicitanteId)
      .eq("empreendimento_id", opts.empreendimentoId)
      .limit(100);
    allowedConversationIds = (convs ?? []).map((c) => String(c.id));
  }

  const { data, error } = await db
    .from("tickets")
    .select("id, number, subject, status, priority, urgency, conversation_id, created_at")
    .eq("workspace_id", opts.workspaceId)
    .eq("contact_id", opts.solicitanteId)
    .order("created_at", { ascending: false })
    .limit(limit * 2);

  if (error || !data) return [];

  const filtered = allowedConversationIds
    ? data.filter(
        (t) =>
          !t.conversation_id ||
          allowedConversationIds.length === 0 ||
          allowedConversationIds.includes(String(t.conversation_id)),
      )
    : data;

  return filtered.slice(0, limit).map((t) => ({
    id: String(t.id),
    number: Number(t.number),
    subject: String(t.subject ?? ""),
    status: String(t.status ?? "new"),
    priority: String(t.priority ?? "P3"),
    urgency: String(t.urgency ?? "medium"),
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
