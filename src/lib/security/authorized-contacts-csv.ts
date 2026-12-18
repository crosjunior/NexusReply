import { admin } from "@/lib/supabase/admin";

export type AuthorizedContactPerfil =
  | "responsavel_principal"
  | "lojista"
  | "proprietario_sala"
  | "gerente"
  | "administracao";

export const AUTHORIZED_CSV_HEADERS = [
  "empreendimento_slug",
  "unidade_identificacao",
  "razao_ou_fantasia",
  "nome_responsavel",
  "email",
  "whatsapp",
  "perfil",
  "autorizado_chamados",
  "documento_cpf_cnpj",
] as const;

export interface EmpreendimentoLookupEntry {
  id: string;
  slug: string;
  nome: string;
}

export interface ValidAuthorizedContactRow {
  lineNumber: number;
  empreendimento_id: string;
  empreendimento_slug: string;
  empreendimento_nome: string;
  unidade_identificacao: string;
  razao_ou_fantasia: string | null;
  nome: string;
  email: string;
  whatsapp: string;
  perfil: AuthorizedContactPerfil;
  autorizado_chamados: boolean;
  documento_cpf_cnpj: string | null;
}

export interface ErrorAuthorizedContactRow {
  lineNumber: number;
  raw: Record<string, string>;
  errors: string[];
}

export interface CsvParsePreviewResult {
  delimiter: ";" | ",";
  totalRows: number;
  validRows: ValidAuthorizedContactRow[];
  errorRows: ErrorAuthorizedContactRow[];
}

function normalizeSlugVariants(rawSlug: string): string[] {
  const clean = rawSlug.trim().toLowerCase();
  if (!clean) return [];
  const variants = new Set<string>([clean]);
  const compact = clean.replace(/[^a-z0-9]/g, "");
  if (compact) variants.add(compact);

  // Suporte genérico a prefixo/sufixo "shopping" sem hardcode de nomes de tenants
  const stripped = clean
    .replace(/^shopping[-_\s]+/, "")
    .replace(/[-_\s]+shopping$/, "");
  if (stripped && stripped !== clean) {
    variants.add(stripped);
    const strippedCompact = stripped.replace(/[^a-z0-9]/g, "");
    if (strippedCompact) variants.add(strippedCompact);
  }
  return Array.from(variants);
}

export function normalizeAuthorizedEmail(raw: string): string {
  return raw.trim().toLowerCase();
}

export function isValidAuthorizedEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email);
}

/**
 * Normaliza WhatsApp para dígitos puros em E.164 brasileiro com prefixo `55`.
 * Ex.: `(13) 99100-2233` -> `5513991002233`
 * Ex.: `13991002233` -> `5513991002233`
 * Ex.: `+55 13 99100-2233` -> `5513991002233`
 */
export function normalizeWhatsappE164(raw: string): { normalized: string | null; error?: string } {
  let digits = raw.replace(/\D/g, "");
  if (!digits) {
    return { normalized: null, error: "WhatsApp obrigatório" };
  }

  // Remove zero à esquerda de discagem interurbana (ex: 013991002233)
  if (digits.startsWith("0") && (digits.length === 11 || digits.length === 12)) {
    digits = digits.slice(1);
  }

  if (digits.length < 10) {
    return {
      normalized: null,
      error: "WhatsApp inválido: informe DDD + número (mínimo 10 dígitos)",
    };
  }

  if (digits.startsWith("55")) {
    if (digits.length < 12 || digits.length > 13) {
      return {
        normalized: null,
        error: "WhatsApp com prefixo 55 deve ter 12 ou 13 dígitos (55 + DDD + número)",
      };
    }
    return { normalized: digits };
  }

  if (digits.length === 10 || digits.length === 11) {
    return { normalized: `55${digits}` };
  }

  return {
    normalized: null,
    error: "WhatsApp inválido: quantidade de dígitos fora do padrão DDD + número",
  };
}

export function normalizeAuthorizedPerfil(raw: string): AuthorizedContactPerfil {
  const norm = raw
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, "_");

  if (norm === "responsavel_principal" || norm === "responsavel" || norm === "titular") {
    return "responsavel_principal";
  }
  if (norm === "proprietario_sala" || norm === "proprietario" || norm === "condomino") {
    return "proprietario_sala";
  }
  if (norm === "gerente" || norm === "gestor") {
    return "gerente";
  }
  if (norm === "administracao" || norm === "admin" || norm === "administrativo") {
    return "administracao";
  }
  return "lojista";
}

export function parseBooleanFlag(raw: string, defaultValue = true): boolean {
  const norm = raw
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase();
  if (!norm) return defaultValue;
  if (["false", "0", "nao", "n", "no", "inativo", "revogado"].includes(norm)) {
    return false;
  }
  if (["true", "1", "sim", "s", "yes", "ativo", "autorizado"].includes(norm)) {
    return true;
  }
  return defaultValue;
}

export function detectCsvDelimiter(firstLine: string): ";" | "," {
  let semicolons = 0;
  let commas = 0;
  let inQuotes = false;
  for (let i = 0; i < firstLine.length; i++) {
    const ch = firstLine[i];
    if (ch === '"') {
      inQuotes = !inQuotes;
    } else if (!inQuotes) {
      if (ch === ";") semicolons++;
      else if (ch === ",") commas++;
    }
  }
  return semicolons >= commas && semicolons > 0 ? ";" : ",";
}

export function parseCsvLine(line: string, delimiter: ";" | ","): string[] {
  const fields: string[] = [];
  let current = "";
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      fields.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  fields.push(current.trim());
  return fields;
}

function buildSlugLookup(entries: EmpreendimentoLookupEntry[]): Map<string, EmpreendimentoLookupEntry> {
  const map = new Map<string, EmpreendimentoLookupEntry>();
  for (const emp of entries) {
    for (const variant of normalizeSlugVariants(emp.slug)) {
      if (!map.has(variant)) {
        map.set(variant, emp);
      }
    }
  }
  return map;
}

function resolveEmpreendimentoBySlug(
  rawSlug: string,
  lookup: Map<string, EmpreendimentoLookupEntry>,
): EmpreendimentoLookupEntry | null {
  for (const variant of normalizeSlugVariants(rawSlug)) {
    const hit = lookup.get(variant);
    if (hit) return hit;
  }
  return null;
}

/**
 * Faz parse e validação linha-a-linha de CSV UTF-8 (`;` ou `,`) para `contatos_autenticados`.
 * Isola linhas inválidas em `errorRows` sem bloquear o lote válido em `validRows`.
 */
export function parseAuthorizedContactsCsv(
  csvText: string,
  allowedEmpreendimentos: EmpreendimentoLookupEntry[],
): CsvParsePreviewResult {
  const cleaned = csvText.replace(/^\uFEFF/, "").trim();
  if (!cleaned) {
    return { delimiter: ";", totalRows: 0, validRows: [], errorRows: [] };
  }

  const lines = cleaned
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  if (lines.length === 0) {
    return { delimiter: ";", totalRows: 0, validRows: [], errorRows: [] };
  }

  const delimiter = detectCsvDelimiter(lines[0]);
  const headerCols = parseCsvLine(lines[0], delimiter).map((h) =>
    h
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .trim()
      .toLowerCase()
      .replace(/[\s-]+/g, "_"),
  );

  const hasHeader =
    headerCols.includes("email") ||
    headerCols.includes("empreendimento_slug") ||
    headerCols.includes("whatsapp");

  const columns = hasHeader ? headerCols : [...AUTHORIZED_CSV_HEADERS];
  const startIdx = hasHeader ? 1 : 0;

  const lookup = buildSlugLookup(allowedEmpreendimentos);
  const validRows: ValidAuthorizedContactRow[] = [];
  const errorRows: ErrorAuthorizedContactRow[] = [];

  for (let i = startIdx; i < lines.length; i++) {
    const lineNumber = i + 1;
    const values = parseCsvLine(lines[i], delimiter);
    const raw: Record<string, string> = {};
    for (let c = 0; c < columns.length; c++) {
      raw[columns[c]] = values[c] ?? "";
    }

    const errors: string[] = [];

    const rawSlug = raw.empreendimento_slug ?? raw.empreendimento ?? "";
    const emp = resolveEmpreendimentoBySlug(rawSlug, lookup);
    if (!emp) {
      errors.push(
        rawSlug
          ? `Empreendimento desconhecido ou sem permissão: "${rawSlug}"`
          : "empreendimento_slug obrigatório",
      );
    }

    const unidade = (raw.unidade_identificacao ?? raw.unidade ?? "").trim();
    if (!unidade) {
      errors.push("unidade_identificacao obrigatória");
    }

    const razao = (raw.razao_ou_fantasia ?? raw.razao_social ?? "").trim() || null;
    const nome = (raw.nome_responsavel ?? raw.nome ?? "").trim() || razao || "";
    if (!nome) {
      errors.push("nome_responsavel obrigatório");
    }

    const email = normalizeAuthorizedEmail(raw.email ?? "");
    if (!email || !isValidAuthorizedEmail(email)) {
      errors.push(`E-mail inválido: "${raw.email ?? ""}"`);
    }

    const waResult = normalizeWhatsappE164(raw.whatsapp ?? raw.telefone ?? "");
    if (!waResult.normalized) {
      errors.push(waResult.error ?? "WhatsApp inválido");
    }

    const perfil = normalizeAuthorizedPerfil(raw.perfil ?? "lojista");
    const autorizadoChamados = parseBooleanFlag(raw.autorizado_chamados ?? "true", true);
    const documento = (raw.documento_cpf_cnpj ?? raw.cpf_cnpj ?? "").trim() || null;

    if (errors.length > 0 || !emp || !waResult.normalized) {
      errorRows.push({ lineNumber, raw, errors });
      continue;
    }

    validRows.push({
      lineNumber,
      empreendimento_id: emp.id,
      empreendimento_slug: emp.slug,
      empreendimento_nome: emp.nome,
      unidade_identificacao: unidade,
      razao_ou_fantasia: razao,
      nome,
      email,
      whatsapp: waResult.normalized,
      perfil,
      autorizado_chamados: autorizadoChamados,
      documento_cpf_cnpj: documento,
    });
  }

  return {
    delimiter,
    totalRows: Math.max(0, lines.length - startIdx),
    validRows,
    errorRows,
  };
}

export interface CommitAuthorizedContactsResult {
  inserted: number;
  updated: number;
  sessionsInvalidated: number;
  failed: Array<{ lineNumber: number; email: string; error: string }>;
}

/**
 * Upsert seguro em `contatos_autenticados` por `(empreendimento_id, lower(trim(email)))`.
 * Regra crítica de segurança: se o contato já existe e o `telefone` mudou, atualiza `telefone`
 * e invalida imediatamente `sessao_confiavel_ate = null` (exigindo novo OTP).
 */
export async function commitAuthorizedContactsCsv(opts: {
  workspaceId: string;
  validRows: ValidAuthorizedContactRow[];
}): Promise<CommitAuthorizedContactsResult> {
  const db = admin();
  let inserted = 0;
  let updated = 0;
  let sessionsInvalidated = 0;
  const failed: Array<{ lineNumber: number; email: string; error: string }> = [];

  for (const row of opts.validRows) {
    try {
      const { data: existingList, error: selErr } = await db
        .from("contatos_autenticados")
        .select("id, email, telefone, sessao_confiavel_ate")
        .eq("empreendimento_id", row.empreendimento_id)
        .ilike("email", row.email)
        .limit(5);

      if (selErr) {
        failed.push({ lineNumber: row.lineNumber, email: row.email, error: selErr.message });
        continue;
      }

      const existing = (existingList ?? []).find(
        (item) => normalizeAuthorizedEmail(String(item.email ?? "")) === row.email,
      );

      const nowIso = new Date().toISOString();

      if (existing) {
        const phoneChanged = String(existing.telefone ?? "").replace(/\D/g, "") !== row.whatsapp;
        const shouldInvalidateSession = phoneChanged || !row.autorizado_chamados;

        const updatePayload: Record<string, unknown> = {
          workspace_id: opts.workspaceId,
          nome: row.nome,
          razao_ou_fantasia: row.razao_ou_fantasia,
          documento_cpf_cnpj: row.documento_cpf_cnpj,
          email: row.email,
          telefone: row.whatsapp,
          perfil: row.perfil,
          unidade_identificacao: row.unidade_identificacao,
          autorizado_chamados: row.autorizado_chamados,
          revogado_em: row.autorizado_chamados ? null : nowIso,
          atualizado_em: nowIso,
        };

        if (shouldInvalidateSession) {
          updatePayload.sessao_confiavel_ate = null;
        }

        const { error: updErr } = await db
          .from("contatos_autenticados")
          .update(updatePayload)
          .eq("id", existing.id);

        if (updErr) {
          failed.push({ lineNumber: row.lineNumber, email: row.email, error: updErr.message });
          continue;
        }

        updated++;
        if (shouldInvalidateSession) {
          sessionsInvalidated++;
        }
      } else {
        const { error: insErr } = await db.from("contatos_autenticados").insert({
          workspace_id: opts.workspaceId,
          empreendimento_id: row.empreendimento_id,
          nome: row.nome,
          razao_ou_fantasia: row.razao_ou_fantasia,
          documento_cpf_cnpj: row.documento_cpf_cnpj,
          email: row.email,
          telefone: row.whatsapp,
          perfil: row.perfil,
          unidade_identificacao: row.unidade_identificacao,
          autorizado_chamados: row.autorizado_chamados,
          revogado_em: row.autorizado_chamados ? null : nowIso,
          sessao_confiavel_ate: null,
          criado_em: nowIso,
          atualizado_em: nowIso,
        });

        if (insErr) {
          failed.push({ lineNumber: row.lineNumber, email: row.email, error: insErr.message });
          continue;
        }
        inserted++;
      }
    } catch (err) {
      failed.push({
        lineNumber: row.lineNumber,
        email: row.email,
        error: err instanceof Error ? err.message : "Erro ao importar contato",
      });
    }
  }

  return { inserted, updated, sessionsInvalidated, failed };
}
