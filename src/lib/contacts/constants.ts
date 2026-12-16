/**
 * Listas padronizadas, parser de CSV/Markdown e interpolação de templates para Contatos.
 */

/** Canais mais comuns de origem do lead em ordem alfabética (pt-BR). */
export const LEAD_SOURCES = [
  "Anúncio (Google Ads)",
  "Anúncio (Meta Ads)",
  "Anúncio Instagram (Meta Ads)",
  "Cold Call / Prospecção Ativa",
  "E-mail Marketing",
  "Evento / Feira",
  "Indicação",
  "Instagram Comentário",
  "Instagram Direct",
  "LinkedIn",
  "Orgânico (Google / SEO)",
  "Outro",
  "Site / Formulário Web",
  "TikTok",
  "WhatsApp",
  "YouTube",
].sort((a, b) => a.localeCompare(b, "pt-BR"));

/** Lista pré-cadastrada de interesses do contato em ordem alfabética. */
export const CONTACT_INTERESTS = [
  "Agendamento / Reunião",
  "Compra Direta",
  "Consultoria",
  "Demonstração do Produto",
  "Dúvida / Suporte",
  "Orçamento / Proposta",
  "Outro",
  "Parceria Comercial",
  "Plano Empresarial",
  "Plano Profissional",
  "Renovação / Upgrade",
].sort((a, b) => a.localeCompare(b, "pt-BR"));

export const TEMPLATE_CATEGORIES = [
  "Boas-vindas",
  "Comercial",
  "Follow-up",
  "Agendamento",
  "Suporte",
  "Geral",
];

export interface ContactAddress {
  cep?: string;
  street?: string;
  number?: string;
  complement?: string;
  neighborhood?: string;
  city?: string;
  state?: string;
}

export interface ContactSocialLinks {
  instagram?: string;
  linkedin?: string;
  facebook?: string;
  tiktok?: string;
  website?: string;
}

export interface ParsedContactRow {
  name?: string;
  email?: string;
  phone_number?: string;
  company?: string;
  birth_date?: string;
  lead_source?: string;
  interest?: string;
  responsible?: string;
  notes?: string;
  username?: string;
  address?: ContactAddress;
  social_links?: ContactSocialLinks;
  tags?: string[];
}

function normalizeHeader(h: string) {
  return h
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

function splitCsvLine(line: string, delimiter: string): string[] {
  const out: string[] = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      out.push(cur.trim());
      cur = "";
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

function mapRecord(headers: string[], values: string[]): ParsedContactRow | null {
  const row: ParsedContactRow = {};
  const address: ContactAddress = {};
  const social: ContactSocialLinks = {};

  headers.forEach((rawH, idx) => {
    const h = normalizeHeader(rawH);
    const val = (values[idx] ?? "").trim();
    if (!val) return;

    if (["nome", "name", "nome_completo", "full_name"].includes(h)) row.name = val;
    else if (["email", "e_mail"].includes(h)) row.email = val;
    else if (["telefone", "phone", "phone_number", "celular", "whatsapp", "fone"].includes(h))
      row.phone_number = val.replace(/\D/g, "");
    else if (["empresa", "company", "organizacao"].includes(h)) row.company = val;
    else if (["aniversario", "data_de_aniversario", "nascimento", "birth_date", "birthday"].includes(h))
      row.birth_date = val;
    else if (["origem", "origem_do_lead", "lead_source", "canal", "source"].includes(h)) row.lead_source = val;
    else if (["interesse", "interest"].includes(h)) row.interest = val;
    else if (["responsavel", "owner", "responsible"].includes(h)) row.responsible = val;
    else if (["comentarios", "comentario", "notas", "observacoes", "notes"].includes(h)) row.notes = val;
    else if (["usuario", "username", "instagram", "ig"].includes(h)) {
      const clean = val.replace(/^@/, "");
      if (h === "instagram" || h === "ig") social.instagram = val;
      if (!row.username) row.username = clean;
    } else if (["linkedin"].includes(h)) social.linkedin = val;
    else if (["facebook"].includes(h)) social.facebook = val;
    else if (["site", "website"].includes(h)) social.website = val;
    else if (["cep", "zip", "zipcode"].includes(h)) address.cep = val;
    else if (["rua", "logradouro", "endereco", "street"].includes(h)) address.street = val;
    else if (["numero", "number"].includes(h)) address.number = val;
    else if (["complemento", "complement"].includes(h)) address.complement = val;
    else if (["bairro", "neighborhood"].includes(h)) address.neighborhood = val;
    else if (["cidade", "city"].includes(h)) address.city = val;
    else if (["estado", "uf", "state"].includes(h)) address.state = val;
    else if (["tags", "tag"].includes(h)) {
      row.tags = val
        .split(/[;|]/)
        .map((t) => t.trim().toLowerCase())
        .filter(Boolean);
    }
  });

  if (Object.keys(address).length) row.address = address;
  if (Object.keys(social).length) row.social_links = social;

  if (!row.name && !row.email && !row.phone_number && !row.username) return null;
  return row;
}

/**
 * Faz o parse de contatos a partir de CSV (vírgula ou ponto-e-vírgula)
 * ou de tabela/lista Markdown.
 */
export function parseContactsImport(rawText: string): ParsedContactRow[] {
  const lines = rawText
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);

  if (lines.length === 0) return [];

  // Detecta tabela Markdown (linhas iniciando com |)
  const mdTableLines = lines.filter((l) => l.startsWith("|") && l.endsWith("|"));
  if (mdTableLines.length >= 2) {
    const parseMdRow = (l: string) =>
      l
        .slice(1, -1)
        .split("|")
        .map((c) => c.trim());
    const headers = parseMdRow(mdTableLines[0]);
    const body = mdTableLines.slice(1).filter((l) => !/^\|[\s:|-]+\|$/.test(l));
    return body.map((l) => mapRecord(headers, parseMdRow(l))).filter((r): r is ParsedContactRow => r !== null);
  }

  // Detecta blocos Markdown estruturados (- Nome: ..., - Telefone: ...)
  if (lines.some((l) => /^[-*]\s*nome\s*:/i.test(l) || /^#{1,3}\s+/.test(l))) {
    const records: ParsedContactRow[] = [];
    let current: Record<string, string> = {};
    const flush = () => {
      const keys = Object.keys(current);
      if (keys.length) {
        const mapped = mapRecord(keys, Object.values(current));
        if (mapped) records.push(mapped);
      }
      current = {};
    };
    for (const l of lines) {
      if (/^#{1,3}\s+/.test(l)) {
        flush();
        current["nome"] = l.replace(/^#{1,3}\s+/, "").trim();
        continue;
      }
      if (/^---+$/.test(l)) {
        flush();
        continue;
      }
      const m = l.match(/^(?:[-*]\s*)?([^:]+):\s*(.+)$/);
      if (m) {
        current[m[1].trim()] = m[2].trim();
      }
    }
    flush();
    if (records.length > 0) return records;
  }

  // CSV padrão (auto-detecta delimitador ';' vs ',')
  const headerLine = lines[0];
  const delimiter = headerLine.split(";").length > headerLine.split(",").length ? ";" : ",";
  const headers = splitCsvLine(headerLine, delimiter);
  return lines
    .slice(1)
    .map((l) => mapRecord(headers, splitCsvLine(l, delimiter)))
    .filter((r): r is ParsedContactRow => r !== null);
}

/** Substitui placeholders {{nome}}, {{empresa}}, {{telefone}}, {{email}} em templates. */
export function applyTemplateVariables(
  template: string,
  contact: { name?: string | null; company?: string | null; phone_number?: string | null; email?: string | null },
) {
  const firstName = (contact.name || "").trim().split(/\s+/)[0] || "";
  return template
    .replace(/\{\{\s*primeiro_nome\s*\}\}/gi, firstName)
    .replace(/\{\{\s*nome\s*\}\}/gi, contact.name || "")
    .replace(/\{\{\s*empresa\s*\}\}/gi, contact.company || "")
    .replace(/\{\{\s*telefone\s*\}\}/gi, contact.phone_number || "")
    .replace(/\{\{\s*email\s*\}\}/gi, contact.email || "");
}
