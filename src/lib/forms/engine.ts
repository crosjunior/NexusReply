import type {
  CrmFormRecord,
  CrmFormSubmissionRecord,
  FormAnalyticsSummary,
  FormFieldCondition,
  FormFieldDef,
} from "./types";

export interface QuestionResultDistribution {
  fieldKey: string;
  label: string;
  type: FormFieldDef["type"];
  totalResponses: number;
  options: Array<{ option: string; count: number; pct: number }>;
}

/**
 * Calcula a distribuição percentual das respostas para perguntas de escolha,
 * seleção, booleano e escala.
 */
export function aggregateFormQuestionResults(
  fields: FormFieldDef[],
  submissions: Array<{ status?: string; answers: Record<string, string | string[] | boolean | number> }>,
): QuestionResultDistribution[] {
  const aggregableTypes = new Set<FormFieldDef["type"]>([
    "single_choice",
    "multi_choice",
    "select",
    "boolean",
    "scale",
  ]);
  const completed = submissions.filter((s) => !s.status || s.status === "completed");

  return fields
    .filter((f) => aggregableTypes.has(f.type))
    .map((f) => {
      const counts = new Map<string, number>();
      let total = 0;

      for (const sub of completed) {
        const raw = sub.answers?.[f.key];
        if (raw === undefined || raw === null || raw === "") continue;
        total += 1;
        if (Array.isArray(raw)) {
          for (const item of raw) {
            const label = String(item).trim();
            if (label) counts.set(label, (counts.get(label) ?? 0) + 1);
          }
        } else if (typeof raw === "boolean") {
          const label = raw ? "Sim" : "Não";
          counts.set(label, (counts.get(label) ?? 0) + 1);
        } else {
          const label = String(raw).trim();
          if (label) counts.set(label, (counts.get(label) ?? 0) + 1);
        }
      }

      const options = Array.from(counts.entries())
        .map(([option, count]) => ({
          option,
          count,
          pct: total > 0 ? Math.round((count / total) * 100) : 0,
        }))
        .sort((a, b) => b.count - a.count || a.option.localeCompare(b.option, "pt-BR"));

      return {
        fieldKey: f.key,
        label: f.label,
        type: f.type,
        totalResponses: total,
        options,
      };
    });
}

/**
 * Template pronto: Confirmação de Reunião Comercial (Franquia & Expansão).
 */
export function buildFranchiseExpansionTemplateFields(): FormFieldDef[] {
  return [
    {
      id: "tpl_full_name",
      key: "full_name",
      label: "Nome completo",
      type: "short_text",
      required: true,
      crm_mapping: "contact.name",
    },
    {
      id: "tpl_email",
      key: "email",
      label: "E-mail corporativo",
      type: "email",
      required: true,
      crm_mapping: "contact.email",
    },
    {
      id: "tpl_phone",
      key: "phone",
      label: "WhatsApp / Telefone",
      type: "phone",
      required: true,
      crm_mapping: "contact.phone_number",
    },
    {
      id: "tpl_franchise_profile",
      key: "franchise_profile",
      label: "Qual é o seu perfil comercial?",
      type: "single_choice",
      required: true,
      options: [
        "Marca própria / operação independente",
        "Quero ser franqueado (busco uma franquia)",
        "Já sou franqueado e busco expansão",
        "Franqueadora (expansão direta da rede)",
      ],
    },
    {
      id: "tpl_brand_name",
      key: "brand_name",
      label: "Qual é a marca ou rede?",
      type: "brand_autocomplete",
      required: false,
      crm_mapping: "meeting.brand_name",
      conditional: {
        depends_on_key: "franchise_profile",
        operator: "not_equals",
        value: "Quero ser franqueado (busco uma franquia)",
      },
    },
    {
      id: "tpl_units_count",
      key: "existing_units_count",
      label: "Quantas unidades já opera atualmente?",
      type: "number",
      required: false,
      conditional: {
        depends_on_key: "franchise_profile",
        operator: "equals",
        value: "Já sou franqueado e busco expansão",
      },
    },
    {
      id: "tpl_segment",
      key: "interest_segment",
      label: "Segmento de interesse",
      type: "select",
      required: true,
      options: ["Alimentação", "Moda", "Serviços", "Beleza & Saúde", "Tecnologia", "Lazer", "Outro"],
    },
    {
      id: "tpl_desired_area",
      key: "desired_area_m2",
      label: "Metragem estimada (m²)",
      type: "short_text",
      required: false,
      placeholder: "Ex.: 40 a 80 m²",
    },
  ];
}

const EMAIL_RE = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/;
const BR_DATETIME_RE =
  /(\d{1,2})\/(\d{1,2})\/(\d{2,4})(?:\s*(?:[aà]s|,|-)?\s*(\d{1,2})(?::(\d{2})|h(\d{2})?)?)?/i;
const ISO_DATETIME_RE = /(\d{4})-(\d{2})-(\d{2})[T\s](\d{2}):(\d{2})/;

/** Normaliza texto para comparações sem acentos e em minúsculas. */
export function normalizeTextForMatch(raw: string): string {
  return raw
    .trim()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

/** Gera slug seguro para URL pública `/f/[slug]`. */
export function slugifyFormTitle(title: string): string {
  return title
    .trim()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64) || "formulario";
}

export type FormAnswerValue = string | string[] | boolean | number;
export type FormAnswersMap = Record<string, FormAnswerValue>;

/** Avalia se um campo condicional deve estar visível dado o mapa atual de respostas. */
export function evaluateCondition(
  condition: FormFieldCondition | null | undefined,
  answers: FormAnswersMap,
): boolean {
  if (!condition || !condition.depends_on_key) return true;
  const raw = answers[condition.depends_on_key];
  const valStr =
    raw === undefined || raw === null
      ? ""
      : Array.isArray(raw)
        ? raw.join(", ")
        : String(raw);
  const expected = String(condition.value ?? "");

  switch (condition.operator) {
    case "is_empty":
      return valStr.trim().length === 0;
    case "is_not_empty":
      return valStr.trim().length > 0;
    case "equals":
      return normalizeTextForMatch(valStr) === normalizeTextForMatch(expected);
    case "not_equals":
      return normalizeTextForMatch(valStr) !== normalizeTextForMatch(expected);
    case "contains":
      return normalizeTextForMatch(valStr).includes(normalizeTextForMatch(expected));
    default:
      return true;
  }
}

/** Retorna apenas os campos visíveis para o conjunto atual de respostas. */
export function getVisibleFields(
  fields: FormFieldDef[],
  answers: FormAnswersMap,
): FormFieldDef[] {
  return fields.filter((f) => evaluateCondition(f.conditional, answers));
}

/** Verifica se um valor de resposta está preenchido. */
export function isAnswerFilled(value: FormAnswerValue | undefined | null): boolean {
  if (value === undefined || value === null) return false;
  if (typeof value === "boolean") return true;
  if (typeof value === "number") return !Number.isNaN(value);
  if (Array.isArray(value)) return value.length > 0;
  return String(value).trim().length > 0;
}

/** Pré-preenche respostas usando dados já conhecidos do contato no CRM. */
export function buildPrefilledAnswers(
  fields: FormFieldDef[],
  contact?: {
    name?: string | null;
    email?: string | null;
    phone_number?: string | null;
    company?: string | null;
  } | null,
): FormAnswersMap {
  const prefilled: FormAnswersMap = {};
  if (!contact) return prefilled;

  for (const field of fields) {
    if (!field.crm_mapping) continue;
    if (field.crm_mapping === "contact.name" && contact.name?.trim()) {
      prefilled[field.key] = contact.name.trim();
    } else if (field.crm_mapping === "contact.email" && contact.email?.trim()) {
      prefilled[field.key] = contact.email.trim().toLowerCase();
    } else if (field.crm_mapping === "contact.phone_number" && contact.phone_number?.trim()) {
      prefilled[field.key] = contact.phone_number.trim();
    } else if (
      (field.crm_mapping === "contact.company" || field.crm_mapping === "meeting.brand_name") &&
      contact.company?.trim()
    ) {
      prefilled[field.key] = contact.company.trim();
    }
  }
  return prefilled;
}

/** Retorna os campos visíveis que ainda não possuem resposta preenchida. */
export function getMissingVisibleFields(
  fields: FormFieldDef[],
  answers: FormAnswersMap,
  includeOptional = true,
): FormFieldDef[] {
  return getVisibleFields(fields, answers).filter((field) => {
    if (!includeOptional && !field.required) return false;
    return !isAnswerFilled(answers[field.key]);
  });
}

/**
 * Converte data/hora BR (`23/12/2026 15:00`) ou ISO para ISO UTC.
 * Assume fuso America/Sao_Paulo (-03:00) quando não informado.
 */
export function parseFlexibleDateTime(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const isoMatch = trimmed.match(ISO_DATETIME_RE);
  if (isoMatch) {
    const [, y, mo, d, h, mi] = isoMatch;
    const dt = new Date(`${y}-${mo}-${d}T${h}:${mi}:00-03:00`);
    return Number.isNaN(dt.getTime()) ? null : dt.toISOString();
  }

  const brMatch = trimmed.match(BR_DATETIME_RE);
  if (brMatch) {
    const day = brMatch[1].padStart(2, "0");
    const month = brMatch[2].padStart(2, "0");
    const yearRaw = brMatch[3];
    const year = yearRaw.length === 2 ? `20${yearRaw}` : yearRaw;
    const hour = (brMatch[4] ?? "10").padStart(2, "0");
    const minute = (brMatch[5] ?? brMatch[6] ?? "00").padStart(2, "0");
    const dt = new Date(`${year}-${month}-${day}T${hour}:${minute}:00-03:00`);
    return Number.isNaN(dt.getTime()) ? null : dt.toISOString();
  }

  const fallback = new Date(trimmed);
  return Number.isNaN(fallback.getTime()) ? null : fallback.toISOString();
}

/** Interpreta resposta booleana ("sim", "1", "não", "2", opções do campo). */
export function parseBooleanAnswer(
  raw: string,
  options?: string[],
): boolean | null {
  const norm = normalizeTextForMatch(raw);
  if (!norm) return null;

  if (options && options.length >= 2) {
    const opt0 = normalizeTextForMatch(options[0]);
    const opt1 = normalizeTextForMatch(options[1]);
    if (norm === "1" || norm === opt0 || (opt0.length > 3 && norm.includes(opt0))) return true;
    if (norm === "2" || norm === opt1 || (opt1.length > 3 && norm.includes(opt1))) return false;
  }

  if (/^(sim|s|yes|y|true|verdadeiro|tenho|possuo|com certeza|quero|busco)\b/.test(norm)) {
    return true;
  }
  if (/^(nao|n|no|false|falso|ainda nao|nao tenho|nao possuo|nao busco)\b/.test(norm)) {
    return false;
  }
  return null;
}

/** Valida e converte uma resposta individual para o tipo do campo. */
export function parseSingleFieldAnswer(
  raw: string,
  field: FormFieldDef,
): { ok: true; value: FormAnswerValue } | { ok: false; error: string } {
  const text = raw.trim();
  if (!text) {
    return field.required
      ? { ok: false, error: `O campo "${field.label}" é obrigatório.` }
      : { ok: true, value: "" };
  }

  switch (field.type) {
    case "email": {
      const m = text.match(EMAIL_RE);
      if (!m) return { ok: false, error: "Por favor, informe um e-mail válido." };
      return { ok: true, value: m[0].toLowerCase() };
    }
    case "phone": {
      const digits = text.replace(/\D/g, "");
      if (digits.length < 8) {
        return { ok: false, error: "Por favor, informe um telefone válido com DDD." };
      }
      return { ok: true, value: text };
    }
    case "number": {
      const num = Number(text.replace(",", "."));
      if (Number.isNaN(num)) return { ok: false, error: "Informe um número válido." };
      return { ok: true, value: num };
    }
    case "scale": {
      const num = Number(text.replace(/\D/g, ""));
      const min = field.scale_min ?? 0;
      const max = field.scale_max ?? 10;
      if (Number.isNaN(num) || num < min || num > max) {
        return { ok: false, error: `Informe um valor entre ${min} e ${max}.` };
      }
      return { ok: true, value: num };
    }
    case "datetime": {
      const parsed = parseFlexibleDateTime(text);
      if (!parsed) {
        return { ok: false, error: "Informe data e horário válidos (ex.: 23/12/2026 15:00)." };
      }
      return { ok: true, value: parsed };
    }
    case "date": {
      const parsed = parseFlexibleDateTime(text);
      if (!parsed) {
        return { ok: false, error: "Informe uma data válida (ex.: 23/12/2026)." };
      }
      return { ok: true, value: parsed.slice(0, 10) };
    }
    case "boolean": {
      const b = parseBooleanAnswer(text, field.options);
      if (b === null) {
        return { ok: false, error: "Responda com Sim ou Não." };
      }
      return { ok: true, value: b };
    }
    case "single_choice":
    case "select": {
      const options = field.options ?? [];
      if (options.length === 0) return { ok: true, value: text };
      const idx = Number(text);
      if (Number.isInteger(idx) && idx >= 1 && idx <= options.length) {
        return { ok: true, value: options[idx - 1] };
      }
      const norm = normalizeTextForMatch(text);
      const found = options.find((o) => normalizeTextForMatch(o) === norm);
      return { ok: true, value: found ?? text };
    }
    case "multi_choice": {
      const options = field.options ?? [];
      const parts = text
        .split(/[,;\n]+/)
        .map((p) => p.trim())
        .filter(Boolean);
      const mapped = parts.map((p) => {
        const idx = Number(p);
        if (Number.isInteger(idx) && idx >= 1 && idx <= options.length) {
          return options[idx - 1];
        }
        return p;
      });
      return { ok: true, value: mapped };
    }
    default:
      return { ok: true, value: text };
  }
}

function formatFieldPrompt(field: FormFieldDef, indexLabel?: string): string {
  const prefix = indexLabel ? `${indexLabel} ` : "";
  const req = field.required ? "" : " (opcional)";
  const lines: string[] = [`${prefix}*${field.label}*${req}`];

  if (field.type === "datetime") {
    lines.push("   Ex.: 23/12/2026 15:00");
  } else if (field.type === "date") {
    lines.push("   Ex.: 23/12/2026");
  } else if (field.type === "boolean") {
    const opts =
      field.options && field.options.length >= 2
        ? field.options
        : ["Sim", "Não"];
    lines.push(`   1) ${opts[0]}  |  2) ${opts[1]}`);
  } else if (
    (field.type === "single_choice" ||
      field.type === "select" ||
      field.type === "multi_choice") &&
    field.options?.length
  ) {
    lines.push(
      field.options.map((o, i) => `   ${i + 1}) ${o}`).join("\n"),
    );
  } else if (field.type === "scale") {
    lines.push(`   Responda de ${field.scale_min ?? 0} a ${field.scale_max ?? 10}`);
  } else if (field.placeholder) {
    lines.push(`   Ex.: ${field.placeholder}`);
  }

  return lines.join("\n");
}

/**
 * Formata TODAS as perguntas pendentes de uma vez em bloco único,
 * com espaçamento claro (linha em branco) entre cada pergunta.
 */
export function formatFormBlockMessage(opts: {
  formTitle: string;
  fields: FormFieldDef[];
  intro?: string | null;
  channel: "whatsapp" | "instagram" | "webchat";
}): string {
  const introText =
    opts.intro?.trim() ||
    `Ótimo! Para concluir "${opts.formTitle}", por favor me envie as informações abaixo:`;

  const blocks = opts.fields.map((field, idx) =>
    formatFieldPrompt(field, `${idx + 1}.`),
  );

  const footer =
    opts.channel === "whatsapp"
      ? "Pode responder tudo em uma única mensagem, numerando de 1 a " +
        opts.fields.length +
        " (ou enviando um dado por linha). 😊"
      : "Pode responder tudo em uma única mensagem, separando cada resposta em uma linha.";

  return [introText, "", blocks.join("\n\n"), "", footer].join("\n");
}

/** Formata uma única pergunta no modo passo a passo. */
export function formatFormStepMessage(opts: {
  field: FormFieldDef;
  stepNumber: number;
  totalSteps: number;
  intro?: string | null;
}): string {
  const head =
    opts.intro && opts.stepNumber === 1 ? `${opts.intro.trim()}\n\n` : "";
  return `${head}Etapa ${opts.stepNumber}/${opts.totalSteps}:\n${formatFieldPrompt(opts.field)}`;
}

/** Formata a mensagem de envio de link público com token pré-preenchido. */
export function formatFormLinkMessage(opts: {
  formTitle: string;
  url: string;
  intro?: string | null;
}): string {
  const introText =
    opts.intro?.trim() ||
    `Ótimo! Para confirmar "${opts.formTitle}", basta preencher rapidamente o formulário pelo link abaixo:`;
  return `${introText}\n\n${opts.url}`;
}

/**
 * Extrai múltiplas respostas de uma única mensagem livre do usuário.
 * Suporta:
 * - linhas numeradas ("1. João", "2) joao@empresa.com")
 * - linhas rotuladas ("Nome: João", "E-mail: joao@empresa.com")
 * - ordem das linhas quando o usuário manda o mesmo número de respostas
 * - extração inteligente por padrão (e-mail, data/hora, telefone)
 */
export function parseBlockAnswers(
  text: string,
  expectedFields: FormFieldDef[],
): FormAnswersMap {
  const parsed: FormAnswersMap = {};
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  // 1. Linhas numeradas ("1. valor", "1) valor", "1 - valor")
  const numbered = new Map<number, string>();
  for (const line of lines) {
    const m = line.match(/^(\d{1,2})\s*[.):\-–]\s*(.+)$/);
    if (m) {
      numbered.set(Number(m[1]), m[2].trim());
    }
  }
  if (numbered.size > 0) {
    expectedFields.forEach((field, idx) => {
      const candidate = numbered.get(idx + 1);
      if (candidate !== undefined) {
        const res = parseSingleFieldAnswer(candidate, field);
        if (res.ok && isAnswerFilled(res.value)) parsed[field.key] = res.value;
      }
    });
  }

  // 2. Linhas com rótulo ("E-mail: foo@bar.com", "Marca: Café do Ponto")
  for (const line of lines) {
    const colonIdx = line.indexOf(":");
    if (colonIdx <= 1 || colonIdx > 40) continue;
    const rawLabel = normalizeTextForMatch(line.slice(0, colonIdx));
    const rawVal = line.slice(colonIdx + 1).trim();
    if (!rawVal) continue;
    for (const field of expectedFields) {
      if (isAnswerFilled(parsed[field.key])) continue;
      const normLabel = normalizeTextForMatch(field.label);
      const normKey = normalizeTextForMatch(field.key.replace(/_/g, " "));
      if (
        normLabel.includes(rawLabel) ||
        rawLabel.includes(normKey) ||
        (field.type === "email" && /e-?mail/.test(rawLabel)) ||
        (field.type === "phone" && /(tel|whats|cel|fone)/.test(rawLabel)) ||
        (field.type === "datetime" && /(data|hora|hor[aá]rio|dia)/.test(rawLabel))
      ) {
        const res = parseSingleFieldAnswer(rawVal, field);
        if (res.ok && isAnswerFilled(res.value)) parsed[field.key] = res.value;
      }
    }
  }

  // 3. Fallback posicional se enviou exatamente N linhas sem numeração nem rótulo
  if (
    Object.keys(parsed).length === 0 &&
    numbered.size === 0 &&
    lines.length >= expectedFields.length &&
    expectedFields.length > 0
  ) {
    expectedFields.forEach((field, idx) => {
      const res = parseSingleFieldAnswer(lines[idx], field);
      if (res.ok && isAnswerFilled(res.value)) parsed[field.key] = res.value;
    });
  }

  // 4. Extração automática por padrão (e-mail, data/hora, telefone)
  for (const field of expectedFields) {
    if (isAnswerFilled(parsed[field.key])) continue;
    if (field.type === "email") {
      const em = text.match(EMAIL_RE);
      if (em) parsed[field.key] = em[0].toLowerCase();
    } else if (field.type === "datetime") {
      const dt = parseFlexibleDateTime(text);
      if (dt) parsed[field.key] = dt;
    } else if (field.type === "phone") {
      const ph = text.match(/(?:\+?55\s?)?\(?\d{2}\)?\s?9?\d{4}[-\s]?\d{4}/);
      if (ph) parsed[field.key] = ph[0].trim();
    }
  }

  // 5. Se só faltava 1 campo, usa a mensagem inteira diretamente
  if (expectedFields.length === 1 && !isAnswerFilled(parsed[expectedFields[0].key])) {
    const res = parseSingleFieldAnswer(text, expectedFields[0]);
    if (res.ok && isAnswerFilled(res.value)) parsed[expectedFields[0].key] = res.value;
  }

  return parsed;
}

/** Detecta se o lead aceitou uma sugestão de reunião feita pelo agente. */
export function detectMeetingAcceptance(
  userMessage: string,
  lastAssistantMessage?: string | null,
): boolean {
  const normUser = normalizeTextForMatch(userMessage);
  const normLast = normalizeTextForMatch(lastAssistantMessage ?? "");

  const assistantSuggestedMeeting =
    /(reuniao|agendar|agendamento|marcar uma conversa|horario|encontro|call|apresentacao|executivo)/.test(
      normLast,
    );

  const userAccepted =
    /^(sim|s|claro|pode ser|bora|vamos|quero|aceito|fechado|combinado|com certeza|perfeito|otimo|ok|topo|manda|pode agendar|quero agendar|vamos agendar|gostaria)/.test(
      normUser,
    ) ||
    /(quero (marcar|agendar) (uma )?reuniao|pode agendar|aceito (a )?reuniao|vamos marcar|agendar reuniao)/.test(
      normUser,
    );

  const userDeclined = /\b(nao|agora nao|depois|obrigado mas|sem interesse|cancelar)\b/.test(
    normUser,
  );

  if (userDeclined) return false;
  if (/(quero (marcar|agendar) (uma )?reuniao|vamos agendar uma reuniao|pode marcar a reuniao)/.test(normUser)) {
    return true;
  }
  return assistantSuggestedMeeting && userAccepted;
}

/** Agrega KPIs e estatísticas de preenchimento de um formulário. */
export function computeFormAnalytics(
  form: Pick<CrmFormRecord, "fields">,
  submissions: CrmFormSubmissionRecord[],
): FormAnalyticsSummary {
  const byChannel: Record<string, { sent: number; completed: number }> = {};
  const byMode: Record<string, { sent: number; completed: number }> = {};

  let totalSent = 0;
  let totalInProgress = 0;
  let totalCompleted = 0;
  let totalAbandoned = 0;
  const durations: number[] = [];

  for (const sub of submissions) {
    totalSent += 1;
    if (sub.status === "in_progress") totalInProgress += 1;
    if (sub.status === "completed") totalCompleted += 1;
    if (sub.status === "abandoned") totalAbandoned += 1;
    if (typeof sub.duration_seconds === "number" && sub.duration_seconds >= 0) {
      durations.push(sub.duration_seconds);
    }

    const ch = sub.channel || "web";
    byChannel[ch] = byChannel[ch] ?? { sent: 0, completed: 0 };
    byChannel[ch].sent += 1;
    if (sub.status === "completed") byChannel[ch].completed += 1;

    const dm = sub.delivery_mode || "link";
    byMode[dm] = byMode[dm] ?? { sent: 0, completed: 0 };
    byMode[dm].sent += 1;
    if (sub.status === "completed") byMode[dm].completed += 1;
  }

  const completedSubs = submissions.filter((s) => s.status === "completed");
  const fieldStats = form.fields.map((field) => {
    const counts = new Map<string, number>();
    let answered = 0;
    for (const sub of completedSubs) {
      const val = sub.answers?.[field.key];
      if (!isAnswerFilled(val)) continue;
      answered += 1;
      const items = Array.isArray(val) ? val : [val];
      for (const item of items) {
        const label =
          typeof item === "boolean" ? (item ? "Sim" : "Não") : String(item).trim();
        if (!label) continue;
        counts.set(label, (counts.get(label) ?? 0) + 1);
      }
    }
    const topValues = Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([value, count]) => ({ value, count }));

    return {
      key: field.key,
      label: field.label,
      type: field.type,
      answered_count: answered,
      fill_rate_pct:
        completedSubs.length > 0
          ? Math.round((answered / completedSubs.length) * 100)
          : 0,
      top_values: topValues,
    };
  });

  return {
    total_sent: totalSent,
    total_in_progress: totalInProgress,
    total_completed: totalCompleted,
    total_abandoned: totalAbandoned,
    conversion_rate_pct:
      totalSent > 0 ? Math.round((totalCompleted / totalSent) * 100) : 0,
    avg_duration_seconds:
      durations.length > 0
        ? Math.round(durations.reduce((a, b) => a + b, 0) / durations.length)
        : null,
    by_channel: byChannel,
    by_delivery_mode: byMode,
    field_stats: fieldStats,
  };
}
