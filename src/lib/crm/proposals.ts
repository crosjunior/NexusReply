export type ProposalStatus = "draft" | "sent" | "accepted" | "rejected";

export const PROPOSAL_STATUS_LABELS: Record<ProposalStatus, string> = {
  draft: "Rascunho",
  sent: "Enviada",
  accepted: "Aceita",
  rejected: "Recusada",
};

export const PROPOSAL_STATUS_STYLES: Record<ProposalStatus, string> = {
  draft: "bg-zinc-100 text-zinc-700 border border-zinc-200",
  sent: "bg-sky-50 text-sky-700 border border-sky-200",
  accepted: "bg-emerald-50 text-emerald-700 border border-emerald-200",
  rejected: "bg-red-50 text-red-700 border border-red-200",
};

export interface ProposalItem {
  product_id?: string | null;
  name: string;
  sku?: string | null;
  category?: string | null;
  location?: string | null;
  quantity: number;
  unit_price: number;
  recurring_price?: number;
  attributes?: Record<string, string>;
}

export interface NormalizedProposalItem extends ProposalItem {
  quantity: number;
  unit_price: number;
  recurring_price: number;
  subtotal: number;
  recurring_subtotal: number;
}

export interface ProposalTotals {
  itemsCount: number;
  totalAmount: number;
  recurringAmount: number;
  normalizedItems: NormalizedProposalItem[];
}

export interface ProposalTemplateRow {
  id: string;
  workspace_id: string;
  name: string;
  header_text: string | null;
  body_template: string | null;
  terms_text: string | null;
  validity_days: number;
  is_default: boolean;
  created_at?: string;
  updated_at?: string;
}

export interface ProposalRow {
  id: string;
  workspace_id: string;
  deal_id: string;
  template_id: string | null;
  number: string;
  version: number;
  status: ProposalStatus;
  storage_path: string | null;
  total_amount: number;
  recurring_amount: number;
  validity_date: string | null;
  items: NormalizedProposalItem[];
  loss_reason: string | null;
  notes: string | null;
  sent_at: string | null;
  responded_at: string | null;
  created_by: string | null;
  created_at: string;
  updated_at?: string;
}

export interface ProposalTemplateVars {
  contato?: string | null;
  empresa?: string | null;
  negocio?: string | null;
  validade?: string | null;
  total?: string | null;
  recorrente?: string | null;
  numero?: string | null;
  versao?: number | null;
}

export interface ProposalPdfInput {
  companyName: string;
  companyDocument?: string | null;
  companyContact?: string | null;
  number: string;
  version: number;
  issueDate: string;
  validityDate: string;
  dealTitle: string;
  contactName?: string | null;
  contactCompany?: string | null;
  contactEmail?: string | null;
  contactPhone?: string | null;
  headerText?: string | null;
  bodyText?: string | null;
  termsText?: string | null;
  notes?: string | null;
  items: ProposalItem[];
}

export const DEFAULT_PROPOSAL_TEMPLATE = {
  name: "Modelo padrão",
  header_text: "PROPOSTA COMERCIAL",
  body_template:
    "Prezado(a) {{contato}},\n\nApresentamos abaixo as condições comerciais referentes a {{negocio}}, com validade até {{validade}}.",
  terms_text:
    "1. Valores sujeitos à confirmação de disponibilidade no momento do aceite.\n2. Esta proposta tem validade até a data indicada acima.\n3. Condições específicas serão formalizadas em contrato definitivo.",
  validity_days: 15,
};

function round2(n: number): number {
  return Math.round((Number.isFinite(n) ? n : 0) * 100) / 100;
}

/** Formata o número sequencial anual da proposta (ex.: PROP-2026-0001). */
export function formatProposalNumber(sequence: number, year = new Date().getUTCFullYear()): string {
  const safeSeq = Math.max(1, Math.floor(Number.isFinite(sequence) ? sequence : 1));
  const safeYear = Math.max(2000, Math.floor(Number.isFinite(year) ? year : new Date().getUTCFullYear()));
  return `PROP-${safeYear}-${String(safeSeq).padStart(4, "0")}`;
}

/** Extrai o número sequencial de um código `PROP-YYYY-NNNN` (retorna 0 se outro ano/formato). */
export function parseProposalSequence(number: string | null | undefined, year?: number): number {
  if (!number) return 0;
  const match = /^PROP-(\d{4})-(\d+)$/i.exec(number.trim());
  if (!match) return 0;
  const parsedYear = Number(match[1]);
  const parsedSeq = Number(match[2]);
  if (year !== undefined && parsedYear !== year) return 0;
  return Number.isFinite(parsedSeq) && parsedSeq > 0 ? parsedSeq : 0;
}

/** Retorna o próximo número disponível no workspace para o ano informado. */
export function nextProposalNumber(existingNumbers: Array<string | null | undefined>, year = new Date().getUTCFullYear()): string {
  let maxSeq = 0;
  for (const num of existingNumbers) {
    const seq = parseProposalSequence(num, year);
    if (seq > maxSeq) maxSeq = seq;
  }
  return formatProposalNumber(maxSeq + 1, year);
}

/** Retorna a próxima versão inteira (v1, v2, v3...) para um mesmo número de proposta. */
export function nextProposalVersion(existingVersions: Array<number | null | undefined>): number {
  let maxVersion = 0;
  for (const v of existingVersions) {
    if (typeof v === "number" && Number.isFinite(v) && v > maxVersion) {
      maxVersion = Math.floor(v);
    }
  }
  return maxVersion + 1;
}

/** Normaliza itens e calcula totais pontual e recorrente com arredondamento de 2 casas. */
export function calculateProposalTotals(items: ProposalItem[]): ProposalTotals {
  const normalizedItems: NormalizedProposalItem[] = [];
  let totalAmount = 0;
  let recurringAmount = 0;

  for (const raw of items) {
    const name = String(raw.name ?? "").trim();
    if (!name) continue;
    const quantity = Math.max(1, Number.isFinite(Number(raw.quantity)) ? Number(raw.quantity) : 1);
    const unitPrice = Math.max(0, round2(Number(raw.unit_price) || 0));
    const recurringPrice = Math.max(0, round2(Number(raw.recurring_price) || 0));
    const subtotal = round2(quantity * unitPrice);
    const recurringSubtotal = round2(quantity * recurringPrice);

    const cleanAttrs: Record<string, string> = {};
    if (raw.attributes && typeof raw.attributes === "object") {
      for (const [k, v] of Object.entries(raw.attributes)) {
        const key = String(k).trim();
        const val = String(v ?? "").trim();
        if (key && val) cleanAttrs[key] = val;
      }
    }

    normalizedItems.push({
      product_id: raw.product_id ?? null,
      name,
      sku: raw.sku?.trim() || null,
      category: raw.category?.trim() || null,
      location: raw.location?.trim() || null,
      quantity,
      unit_price: unitPrice,
      recurring_price: recurringPrice,
      subtotal,
      recurring_subtotal: recurringSubtotal,
      attributes: cleanAttrs,
    });

    totalAmount = round2(totalAmount + subtotal);
    recurringAmount = round2(recurringAmount + recurringSubtotal);
  }

  return {
    itemsCount: normalizedItems.length,
    totalAmount,
    recurringAmount,
    normalizedItems,
  };
}

/** Interpola variáveis {{contato}}, {{empresa}}, {{negocio}}, {{validade}}, {{total}}, {{recorrente}}, {{numero}}, {{versao}}. */
export function renderProposalTemplate(template: string | null | undefined, vars: ProposalTemplateVars): string {
  const src = (template ?? "").trim();
  if (!src) return "";
  const map: Record<string, string> = {
    contato: vars.contato?.trim() || "Cliente",
    empresa: vars.empresa?.trim() || "—",
    negocio: vars.negocio?.trim() || "Oportunidade",
    validade: vars.validade?.trim() || "—",
    total: vars.total?.trim() || "R$ 0,00",
    recorrente: vars.recorrente?.trim() || "R$ 0,00",
    numero: vars.numero?.trim() || "",
    versao: vars.versao ? `v${vars.versao}` : "v1",
  };
  return src.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_, rawKey: string) => {
    const key = rawKey.toLowerCase();
    return key in map ? map[key] : "";
  });
}

/** Monta o caminho isolado por workspace no bucket privado `proposals`. */
export function buildProposalStoragePath(workspaceId: string, dealId: string, number: string, version: number): string {
  const safeNum = number.replace(/[^a-zA-Z0-9_-]/g, "");
  const safeVer = Math.max(1, Math.floor(version));
  return `${workspaceId}/${dealId}/${safeNum}-v${safeVer}.pdf`;
}

/** Valida que o caminho no Storage pertence ao workspace atual (evita acesso cross-tenant). */
export function isStoragePathOwnedByWorkspace(storagePath: string | null | undefined, workspaceId: string): boolean {
  if (!storagePath || !workspaceId) return false;
  return storagePath.startsWith(`${workspaceId}/`);
}

export interface StageCandidate {
  id: string;
  name: string;
  position: number;
  is_won: boolean;
  is_lost: boolean;
}

/**
 * Resolve a etapa existente do funil correspondente ao novo status da proposta,
 * sem criar etapas novas. Retorna `null` se não houver etapa aplicável.
 */
export function resolveTargetStageForProposalStatus(
  stages: StageCandidate[],
  currentStageId: string,
  status: ProposalStatus,
): StageCandidate | null {
  if (!stages.length || status === "draft") return null;
  const current = stages.find((s) => s.id === currentStageId);

  if (status === "accepted") {
    const won = stages.find((s) => s.is_won);
    return won && won.id !== currentStageId ? won : null;
  }

  if (status === "rejected") {
    const lost = stages.find((s) => s.is_lost);
    return lost && lost.id !== currentStageId ? lost : null;
  }

  if (status === "sent") {
    const norm = (s: string) =>
      s
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "");
    const proposalStage = stages.find((s) => !s.is_won && !s.is_lost && norm(s.name).includes("proposta"));
    if (!proposalStage || proposalStage.id === currentStageId) return null;
    if (current && (current.is_won || current.is_lost || current.position >= proposalStage.position)) {
      return null;
    }
    return proposalStage;
  }

  return null;
}

/** Detecta erro de tabela ausente quando a migration 0031 ainda não foi aplicada. */
export function isMissingProposalsTableError(err: unknown): boolean {
  const msg =
    typeof err === "string"
      ? err
      : err && typeof err === "object" && "message" in err
        ? String((err as { message?: unknown }).message ?? "")
        : "";
  return /proposal_templates|proposals/i.test(msg) && /does not exist|schema cache|relation|could not find/i.test(msg);
}

/** Formata valor monetário BRL sem depender de locale do SO no container Alpine. */
export function formatBrl(value: number): string {
  const safe = round2(value);
  const fixed = safe.toFixed(2);
  const [intPart, decPart] = fixed.split(".");
  const grouped = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return `R$ ${grouped},${decPart}`;
}

/** Sanitiza texto para codificação WinAnsi (StandardFonts.Helvetica) mantendo acentos pt-BR. */
export function sanitizePdfText(raw: string | null | undefined): string {
  if (!raw) return "";
  return raw
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/\u2022/g, "-")
    .replace(/\u00A0/g, " ")
    .replace(/[^\x0A\x20-\x7E\xA1-\xFF]/g, "");
}
