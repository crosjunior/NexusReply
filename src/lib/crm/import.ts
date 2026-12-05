/**
 * Importação e qualidade de dados (PRD §14): parsing CSV/TXT/Markdown tabular,
 * mapeamento automático de colunas, normalização (E.164, e-mail, CNPJ),
 * deduplicação e proteção contra CSV injection na exportação.
 */

export type ImportObject = "contacts" | "companies" | "products" | "deals";

export interface ParsedTable {
  headers: string[];
  rows: string[][];
  delimiter: string;
}

export function detectDelimiter(sample: string): string {
  const firstLines = sample.split(/\r?\n/).slice(0, 5).join("\n");
  const candidates = [",", ";", "\t", "|"];
  let best = ",";
  let bestCount = -1;
  for (const d of candidates) {
    const count = firstLines.split(d).length - 1;
    if (count > bestCount) {
      best = d;
      bestCount = count;
    }
  }
  return best;
}

/** Parser CSV com suporte a aspas, aspas escapadas e quebras de linha em campos. */
export function parseCsv(text: string, delimiter?: string): ParsedTable {
  const clean = text.replace(/^\uFEFF/, "");
  const d = delimiter ?? detectDelimiter(clean);
  const rows: string[][] = [];
  let field = "";
  let row: string[] = [];
  let inQuotes = false;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (inQuotes) {
      if (ch === '"') {
        if (clean[i + 1] === '"') {
          field += '"';
          i++;
        } else inQuotes = false;
      } else field += ch;
      continue;
    }
    if (ch === '"') inQuotes = true;
    else if (ch === d) {
      row.push(field);
      field = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && clean[i + 1] === "\n") i++;
      row.push(field);
      field = "";
      if (row.some((c) => c.trim() !== "")) rows.push(row);
      row = [];
    } else field += ch;
  }
  row.push(field);
  if (row.some((c) => c.trim() !== "")) rows.push(row);

  const headers = (rows.shift() ?? []).map((h) => h.trim());
  return { headers, rows: rows.map((r) => r.map((c) => c.trim())), delimiter: d };
}

/** Markdown tabular (| a | b |). Markdown não estruturado é rejeitado (PRD §14.1). */
export function parseMarkdownTable(text: string): ParsedTable | null {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.startsWith("|"));
  if (lines.length < 2) return null;
  const split = (l: string) =>
    l
      .replace(/^\|/, "")
      .replace(/\|$/, "")
      .split("|")
      .map((c) => c.trim());
  const headers = split(lines[0]);
  const body = lines.slice(1).filter((l) => !/^\|?\s*:?-{2,}/.test(l));
  return { headers, rows: body.map(split), delimiter: "|" };
}

export function parseTabular(text: string, fileName = ""): ParsedTable | { error: string } {
  const lower = fileName.toLowerCase();
  if (lower.endsWith(".md") || lower.endsWith(".markdown")) {
    const t = parseMarkdownTable(text);
    if (!t) return { error: "Markdown sem tabela estruturada. Envie-o para a Base de Conhecimento em vez do CRM." };
    return t;
  }
  if (lower.endsWith(".xlsx") || lower.endsWith(".xls")) {
    return { error: "Para planilhas Excel, salve como CSV (UTF-8) e envie novamente." };
  }
  const t = parseCsv(text);
  if (t.headers.length === 0) return { error: "Arquivo vazio ou sem cabeçalho." };
  return t;
}

export const OBJECT_FIELDS: Record<ImportObject, { key: string; label: string; required?: boolean; synonyms: string[] }[]> = {
  contacts: [
    { key: "name", label: "Nome", required: true, synonyms: ["nome", "name", "contato", "nome completo", "cliente"] },
    { key: "email", label: "E-mail", synonyms: ["email", "e-mail", "mail", "correio"] },
    { key: "phone_number", label: "Telefone/WhatsApp", synonyms: ["telefone", "phone", "celular", "whatsapp", "fone", "tel"] },
    { key: "company", label: "Empresa (texto)", synonyms: ["empresa", "company", "organização", "organizacao", "conta"] },
    { key: "job_title", label: "Cargo", synonyms: ["cargo", "função", "funcao", "job title", "title", "position"] },
    { key: "document", label: "CPF/Documento", synonyms: ["cpf", "documento", "document"] },
    { key: "lead_source", label: "Origem", synonyms: ["origem", "source", "lead source", "canal", "campanha"] },
    { key: "interest", label: "Interesse", synonyms: ["interesse", "interest", "produto de interesse"] },
    { key: "tags", label: "Tags (separadas por ;)", synonyms: ["tags", "etiquetas", "marcadores"] },
    { key: "notes", label: "Observações", synonyms: ["observações", "observacoes", "notas", "notes", "obs"] },
  ],
  companies: [
    { key: "name", label: "Razão social/Nome", required: true, synonyms: ["razão social", "razao social", "nome", "empresa", "name", "company"] },
    { key: "trade_name", label: "Nome fantasia", synonyms: ["nome fantasia", "fantasia", "trade name"] },
    { key: "cnpj", label: "CNPJ", synonyms: ["cnpj", "documento"] },
    { key: "segment", label: "Segmento", synonyms: ["segmento", "setor", "segment", "industry"] },
    { key: "size", label: "Porte", synonyms: ["porte", "tamanho", "size"] },
    { key: "website", label: "Site", synonyms: ["site", "website", "url", "domínio", "dominio"] },
    { key: "phone", label: "Telefone", synonyms: ["telefone", "phone", "fone"] },
    { key: "email", label: "E-mail", synonyms: ["email", "e-mail"] },
  ],
  products: [
    { key: "name", label: "Nome", required: true, synonyms: ["nome", "produto", "serviço", "servico", "name", "product"] },
    { key: "sku", label: "SKU/Código", synonyms: ["sku", "código", "codigo", "code", "ref"] },
    { key: "kind", label: "Tipo (product/service)", synonyms: ["tipo", "kind", "type"] },
    { key: "category", label: "Categoria", synonyms: ["categoria", "category", "família", "familia"] },
    { key: "price", label: "Preço", synonyms: ["preço", "preco", "valor", "price"] },
    { key: "recurrence", label: "Recorrência", synonyms: ["recorrência", "recorrencia", "recurrence", "periodicidade"] },
    { key: "description", label: "Descrição", synonyms: ["descrição", "descricao", "description"] },
  ],
  deals: [
    { key: "title", label: "Título", required: true, synonyms: ["título", "titulo", "negócio", "negocio", "oportunidade", "title", "deal"] },
    { key: "value", label: "Valor", synonyms: ["valor", "value", "amount", "montante"] },
    { key: "contact_email", label: "E-mail do contato", synonyms: ["email", "e-mail", "email do contato", "contato email"] },
    { key: "stage", label: "Etapa", synonyms: ["etapa", "stage", "fase", "status"] },
    { key: "expected_close_date", label: "Previsão de fechamento (AAAA-MM-DD)", synonyms: ["previsão", "previsao", "data fechamento", "close date", "fechamento"] },
    { key: "source", label: "Origem", synonyms: ["origem", "source", "canal"] },
  ],
};

function norm(s: string) {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9 ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Mapeamento automático cabeçalho → campo. */
export function autoMap(headers: string[], object: ImportObject): Record<number, string> {
  const fields = OBJECT_FIELDS[object];
  const map: Record<number, string> = {};
  const used = new Set<string>();
  headers.forEach((h, idx) => {
    const n = norm(h);
    const f = fields.find((field) => !used.has(field.key) && (norm(field.key) === n || field.synonyms.some((s) => norm(s) === n)));
    if (f) {
      map[idx] = f.key;
      used.add(f.key);
    }
  });
  return map;
}

export function normalizeEmail(raw?: string | null): string | null {
  const e = String(raw ?? "").trim().toLowerCase();
  if (!e) return null;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) ? e : null;
}

/** Normaliza telefone para E.164 sem "+", assumindo Brasil (55) quando sem DDI. */
export function normalizePhone(raw?: string | null, defaultCountry = "55"): string | null {
  const digits = String(raw ?? "").replace(/\D/g, "");
  if (!digits) return null;
  if (digits.length >= 12 && digits.startsWith(defaultCountry)) return digits;
  if (digits.length === 10 || digits.length === 11) return defaultCountry + digits;
  if (digits.length >= 8 && digits.length <= 15) return digits;
  return null;
}

export function normalizeCnpj(raw?: string | null): string | null {
  const d = String(raw ?? "").replace(/\D/g, "");
  return d.length === 14 ? d : null;
}

export function isValidCnpj(raw?: string | null): boolean {
  const c = normalizeCnpj(raw);
  if (!c || /^(\d)\1+$/.test(c)) return false;
  const calc = (base: string, weights: number[]) => {
    const sum = base.split("").reduce((acc, n, i) => acc + Number(n) * weights[i], 0);
    const r = sum % 11;
    return r < 2 ? 0 : 11 - r;
  };
  const d1 = calc(c.slice(0, 12), [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  const d2 = calc(c.slice(0, 12) + d1, [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  return c.endsWith(`${d1}${d2}`);
}

export function parseMoney(raw?: string | null): number {
  const s = String(raw ?? "").replace(/[^\d,.-]/g, "");
  if (!s) return 0;
  // 1.234,56 → 1234.56 | 1234.56 → 1234.56
  const normalized = s.includes(",") ? s.replace(/\./g, "").replace(",", ".") : s;
  const n = Number(normalized);
  return Number.isFinite(n) ? n : 0;
}

export interface MappedRow {
  index: number;
  data: Record<string, string>;
  errors: string[];
}

/** Aplica o mapeamento e valida obrigatórios/formatos. */
export function mapRows(table: ParsedTable, mapping: Record<number, string>, object: ImportObject): MappedRow[] {
  const fields = OBJECT_FIELDS[object];
  return table.rows.map((r, index) => {
    const data: Record<string, string> = {};
    for (const [idx, key] of Object.entries(mapping)) {
      if (key) data[key] = r[Number(idx)] ?? "";
    }
    const errors: string[] = [];
    for (const f of fields) {
      if (f.required && !String(data[f.key] ?? "").trim()) errors.push(`${f.label} é obrigatório`);
    }
    if (data.email && !normalizeEmail(data.email)) errors.push("E-mail inválido");
    if (data.contact_email && !normalizeEmail(data.contact_email)) errors.push("E-mail do contato inválido");
    if (data.phone_number && !normalizePhone(data.phone_number)) errors.push("Telefone inválido");
    if (data.cnpj && !normalizeCnpj(data.cnpj)) errors.push("CNPJ deve ter 14 dígitos");
    return { index, data, errors };
  });
}

/** Chave de deduplicação por objeto (PRD §14.4). */
export function dedupeKey(object: ImportObject, data: Record<string, string>): string | null {
  switch (object) {
    case "contacts":
      return normalizeEmail(data.email) ?? normalizePhone(data.phone_number) ?? null;
    case "companies":
      return normalizeCnpj(data.cnpj) ?? (data.name ? norm(data.name) : null);
    case "products":
      return data.sku ? norm(data.sku) : data.name ? norm(data.name) : null;
    case "deals":
      return data.title ? norm(data.title) : null;
  }
}

/** Proteção contra CSV/formula injection na exportação (PRD §14.5). */
export function csvSafe(value: unknown): string {
  let s = value === null || value === undefined ? "" : String(value);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  if (/[",;\n\r]/.test(s)) s = `"${s.replace(/"/g, '""')}"`;
  return s;
}

export function toCsv(headers: string[], rows: unknown[][], delimiter = ";"): string {
  return [headers.map(csvSafe).join(delimiter), ...rows.map((r) => r.map(csvSafe).join(delimiter))].join("\n");
}
