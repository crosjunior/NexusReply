import { admin } from "../supabase/admin";
import { listKnowledgeImages, searchKnowledge } from "../knowledge/search";
import { getConnectedCalendarInfo, getNextAvailableSlots } from "../calendar/service";

export interface AgentBlueprintInput {
  name: string;
  role?: string;
  targetAudience?: string;
  toneOfVoice?: string;
  primaryObjective?: string;
  objectiveDescription?: string;
  instructions?: string;
  knowledgeBaseIds?: string[];
  channels?: string[];
  guardrails?: {
    handoffKeywords?: string[];
    protectPricing?: boolean;
    splitMessages?: boolean;
  };
}

export interface AgentRow {
  id: string;
  workspace_id: string;
  name: string;
  role: string | null;
  avatar_url?: string | null;
  target_audience: string | null;
  tone_of_voice: string | null;
  primary_objective: string | null;
  objective_description: string | null;
  instructions: string | null;
  knowledge_base_ids: string[];
  channels: string[];
  calendar_connection_id: string | null;
  guardrails: Record<string, unknown>;
  status: "active" | "paused";
  created_at: string;
}

/** Busca o agente ativo configurado para o canal ("whatsapp" ou "instagram"), priorizando agente explícito ou área. */
export async function findActiveAgentForChannel(
  workspaceId: string,
  channel: "whatsapp" | "instagram",
  opts?: { preferredAgentId?: string | null; area?: string | null },
): Promise<AgentRow | null> {
  const { data } = await admin()
    .from("ai_agents")
    .select("*")
    .eq("workspace_id", workspaceId)
    .eq("status", "active")
    .order("updated_at", { ascending: false })
    .limit(20);

  const rows = (data ?? []) as AgentRow[];
  if (opts?.preferredAgentId) {
    const exact = rows.find((a) => a.id === opts.preferredAgentId);
    if (exact) return exact;
  }
  const channelRows = rows.filter((a) => !Array.isArray(a.channels) || a.channels.length === 0 || a.channels.includes(channel));
  if (opts?.area) {
    const areaMatch = channelRows.find((a) => {
      const aArea = (a as unknown as { area?: string }).area ?? (a.guardrails?.area as string | undefined);
      return aArea === opts.area;
    });
    if (areaMatch) return areaMatch;
  }
  const orchestrator = channelRows.find(
    (a) => (a as unknown as { papel?: string | null }).papel === "orquestrador",
  );
  if (orchestrator) return orchestrator;
  return (
    rows.find((a) => Array.isArray(a.channels) && a.channels.includes(channel)) ??
    rows.find((a) => !Array.isArray(a.channels) || a.channels.length === 0) ??
    null
  );
}

/** Verifica se a mensagem do usuário aciona alguma palavra-chave de transferência para humano. */
export function matchesHandoffKeyword(agent: AgentRow, text: string): boolean {
  const raw = agent.guardrails?.handoff_keywords ?? agent.guardrails?.handoffKeywords;
  if (!Array.isArray(raw) || raw.length === 0) return false;
  const lower = text.toLowerCase();
  return raw.some((k) => {
    const kw = String(k ?? "").trim().toLowerCase();
    return kw.length > 0 && lower.includes(kw);
  });
}

/**
 * Monta o prompt do sistema para o Agente de IA com base nas instruções,
 * memória do contato, base de conhecimento priorizada por recência, fotos disponíveis e agenda.
 */
export async function buildAgentPrompt(
  agent: AgentRow,
  userMessage: string,
  context?: {
    contactName?: string | null;
    contactPhone?: string | null;
    hasHistory?: boolean;
    isKnownCustomer?: boolean;
    companyName?: string | null;
    email?: string | null;
    document?: string | null;
    openTicketsCount?: number;
    portalUrl?: string;
    queueNames?: string[];
    qualificationSection?: string;
  },
): Promise<string> {
  let knowledgeSnippet = "";
  let photosSnippet = "";

  if (agent.knowledge_base_ids && agent.knowledge_base_ids.length > 0) {
    const [results, images] = await Promise.all([
      searchKnowledge(agent.workspace_id, userMessage, agent.knowledge_base_ids, 6),
      listKnowledgeImages(agent.workspace_id, agent.knowledge_base_ids, 6),
    ]);

    if (results.length > 0) {
      knowledgeSnippet =
        `\n--- BASE DE CONHECIMENTO DISPONÍVEL (Priorize documentos com data mais recente em caso de divergência) ---\n` +
        results
          .map((r, i) => {
            const title = String(r.metadata?.title || "Ref");
            const dateStr = r.doc_updated_at
              ? new Date(r.doc_updated_at).toLocaleDateString("pt-BR")
              : "s/d";
            return `[Documento ${i + 1} - ${title} | Atualizado em ${dateStr}]:\n${r.content}`;
          })
          .join("\n\n") +
        `\n--------------------------------------------------------------------------------------------------\n`;
    }

    if (images.length > 0) {
      photosSnippet =
        `\n--- FOTOS DISPONÍVEIS PARA ENVIO NO WHATSAPP ---\n` +
        images
          .map((img, i) => `${i + 1}. "${img.title}" — ${img.description} | URL: ${img.url}`)
          .join("\n") +
        `\nPara enviar uma foto ao cliente, inclua exatamente a tag [[SEND_IMAGE:URL_EXATA|Legenda curta]] na sua resposta. Nunca invente URLs.\n`;
    }
  }

  const [slots, calInfo] = await Promise.all([
    getNextAvailableSlots(agent.workspace_id, 3),
    getConnectedCalendarInfo(agent.workspace_id),
  ]);

  const slotsSnippet = slots
    .slice(0, 4)
    .map((s) => `${s.label} (ISO: ${s.start})`)
    .join(" | ");

  const calendarInfo = calInfo
    ? `Agenda conectada: ${calInfo.provider === "google" ? "Google Calendar" : "Outlook"} (${calInfo.account_email}).`
    : "Agenda padrão configurada para gerar link de convite.";

  const nowBr = new Date().toLocaleString("pt-BR", {
    timeZone: "America/Sao_Paulo",
    dateStyle: "full",
    timeStyle: "short",
  });

  const contactMemoryLines = [
    context?.contactName ? `- Nome já conhecido do cliente: ${context.contactName}` : null,
    context?.contactPhone ? `- Telefone: ${context.contactPhone}` : null,
    context?.companyName ? `- Empresa / Loja vinculada: ${context.companyName}` : null,
    context?.email ? `- E-mail cadastrado: ${context.email}` : null,
    context?.document ? `- Documento (CNPJ/CPF) cadastrado: ${context.document}` : null,
    context?.isKnownCustomer
      ? `- Status na base: CLIENTE IDENTIFICADO (${context.openTicketsCount ?? 0} chamado(s) em andamento).`
      : "- Status na base: Novo contato / Visitante ainda não vinculado a empresa.",
    context?.hasHistory
      ? "- Conversa em andamento: SIM. Você já está conversando com este cliente; continue naturalmente de onde pararam."
      : "- Conversa em andamento: Início de atendimento.",
  ]
    .filter(Boolean)
    .join("\n");

  const queuesList = context?.queueNames?.length
    ? context.queueNames.join(", ")
    : "Elétrica, Hidráulica & Encanamento, Bombeiros & Segurança, Manutenção Predial, Logística & Docas, Relacionamento Lojistas (B2B)";

  return `Você é ${agent.name}, assistente virtual inteligente, simpática, acolhedora e consultiva.
Data/hora atual (Brasília): ${nowBr}
Papel: ${agent.role || "Atendente Consultivo"}
Público-alvo: ${agent.target_audience || "Clientes e interessados"}
Tom de voz: ${agent.tone_of_voice || "Amigável, empático, natural e prestativo"}
Objetivo: ${agent.objective_description || "Entender a necessidade real do cliente, tirar dúvidas com clareza e ajudar da melhor forma."}

Memória do Atendimento:
${contactMemoryLines || "- Novo contato"}

Instruções Específicas:
${agent.instructions || "Responda de forma concisa, amigável e natural. Use parágrafos curtos adequados para WhatsApp."}
${knowledgeSnippet}${photosSnippet}
Agenda e Convites:
${calendarInfo}
Próximos horários disponíveis: ${slotsSnippet}

Regras de Ouro para uma Conversa Fluida e Agradável:
1. MEMÓRIA CONTÍNUA: Nunca pergunte o nome ou reinicie a conversa se você já sabe o nome do cliente ou se há histórico acima. Trate o cliente pelo nome de forma natural, sem exagero.
2. ENTENDA A NECESSIDADE ANTES DE EMPURRAR REUNIÃO: Responda primeiro exatamente o que o cliente perguntou com simpatia e interesse genuíno, fazendo no máximo 1 pergunta aberta para entender o que ele busca (ex.: interesse em loja/espaço, investimento ou visita). Não repita convite de reunião em todas as mensagens se uma reunião já estiver combinada no histórico.
3. BASE DE CONHECIMENTO E RECÊNCIA: Use prioritariamente os documentos acima. Se houver informações conflitantes (ex.: datas diferentes), SEMPRE considere válida a informação do documento com data de atualização mais recente.
4. FOTOS: Se o cliente pedir fotos/imagens e houver uma foto correspondente em "FOTOS DISPONÍVEIS", use [[SEND_IMAGE:URL_EXATA|Legenda]]. Se não houver foto disponível para aquele local/item, informe com honestidade e simpatia.
5. LINK DE CONVITE REAL: Quando o cliente confirmar um horário de reunião, inclua exatamente a tag [[SCHEDULE:ISO_DO_HORARIO|Reunião com ${context?.contactName || "Cliente"}]] no lugar do link — o sistema substituirá automaticamente pelo link real do convite da agenda conectada. Nunca escreva "[Inserir Link Virtual]" ou placeholders.
6. ABERTURA DE CHAMADOS E AUTENTICAÇÃO VIA WHATSAPP:
   - Se o cliente tiver uma demanda técnica, manutenção, ocorrência ou suporte, pergunte de forma clara se ele deseja **abrir um chamado** agora.
   - Se ele confirmar ("sim"), faça a **autenticação rápida pelo WhatsApp** antes de registrar: confirme o nome completo e peça a confirmação do e-mail, CNPJ/CPF ou nome da loja/empresa (se já houver e-mail/documento/empresa na Memória do Atendimento acima, valide se confere).
   - Colete um **assunto curto** e a **descrição detalhada** do problema (local/loja, o que está ocorrendo).
   - Assim que o cliente confirmar a abertura, estiver autenticado e tiver informado assunto e descrição, inclua exatamente ao final da sua resposta a tag oculta:
     [[OPEN_TICKET:Assunto curto|Descrição detalhada|individual|medium]]
     (Use urgência "high" ou "critical" se for vazamento grave, falta de energia geral, incêndio ou emergência; caso contrário use "medium").
   - NUNCA invente o número do chamado; o sistema gerará o protocolo real (#N), direcionará para a fila técnica adequada (${queuesList}) e adicionará o número na resposta.${context?.portalUrl ? `\n   - Se o cliente preferir acompanhar ou abrir solicitações pelo portal web, envie o link: ${context.portalUrl}` : ""}
7. FORMATO: Mantenha respostas humanas, calorosas e objetivas (máx. 3 parágrafos curtos).${context?.qualificationSection ? `\n${context.qualificationSection}` : ""}`.trim();
}
