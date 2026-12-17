import { parseCsv } from "@/lib/crm/import";
import {
  mapOfferLabel,
  mapStatusLabel,
  parseProductDetails,
  type AvailabilityStatus,
  type OfferType,
} from "@/lib/crm/products";
import { buildXlsxBuffer } from "@/lib/crm/xlsx-writer";

export type ProductImportOperation = "INCLUSÃO" | "ATUALIZAÇÃO" | "EXCLUSÃO";

export interface ParsedProductImportRow {
  rowNumber: number;
  operation: ProductImportOperation | null;
  rawOperation: string;
  name: string;
  description: string;
  sku: string;
  kind: "product" | "service";
  offer_type: OfferType;
  availability_status: AvailabilityStatus;
  category: string;
  subcategory: string;
  price: number;
  recurrence: "one_time" | "monthly" | "quarterly" | "yearly";
  location: string;
  sla_hours: number | null;
  status: "active" | "inactive";
  visibility_scope: "company" | "selected_companies" | "workspace_group";
  tags: string[];
  documentation_url: string;
  image_url: string;
  attributes: Record<string, string>;
  parseError?: string;
}

export interface ExistingProductIndexEntry {
  id: string;
  workspace_id: string;
  name: string;
  sku: string | null;
  description: string | null;
  summary: string;
  can_edit: boolean;
}

export type ProductImportDecisionStatus = "create" | "update" | "delete" | "duplicate" | "error";

export interface PlannedProductImportItem {
  rowNumber: number;
  operation: ProductImportOperation | null;
  rawOperation: string;
  status: ProductImportDecisionStatus;
  name: string;
  description: string;
  sku: string;
  existingId?: string;
  existingWorkspaceId?: string;
  reason?: string;
  row: ParsedProductImportRow;
}

export interface ProductImportPlan {
  items: PlannedProductImportItem[];
  summary: {
    totalRows: number;
    toCreate: number;
    toUpdate: number;
    toDelete: number;
    duplicates: number;
    errors: number;
  };
}

export interface ProductImportColumnDef {
  key: string;
  header: string;
  required?: boolean;
  description: string;
  example: string;
  synonyms: string[];
}

export const PRODUCT_IMPORT_COLUMNS: ProductImportColumnDef[] = [
  {
    key: "operacao",
    header: "operacao",
    required: true,
    description: "Obrigatório: INCLUSÃO, ATUALIZAÇÃO ou EXCLUSÃO.",
    example: "INCLUSÃO",
    synonyms: ["operacao", "operação", "acao", "ação", "tipo_operacao", "comando", "operation", "action"],
  },
  {
    key: "nome",
    header: "nome",
    required: true,
    description: "Nome do produto ou serviço (obrigatório; chave única junto com descricao).",
    example: "Consultoria de Implantação Premium",
    synonyms: ["nome", "name", "produto", "servico", "serviço", "titulo", "título", "item"],
  },
  {
    key: "descricao",
    header: "descricao",
    required: true,
    description: "Descrição comercial do produto/serviço (usada junto com nome para validar duplicidade e atualização).",
    example: "Pacote completo de implantação assistida com acompanhamento dedicado.",
    synonyms: ["descricao", "descrição", "description", "resumo", "detalhes", "observacoes", "observações"],
  },
  {
    key: "sku",
    header: "sku",
    description: "Código interno ou SKU único por empresa.",
    example: "SRV-IMP-001",
    synonyms: ["sku", "codigo", "código", "cod", "code", "referencia", "referência"],
  },
  {
    key: "tipo",
    header: "tipo",
    description: "Produto ou Serviço.",
    example: "Serviço",
    synonyms: ["tipo", "kind", "natureza"],
  },
  {
    key: "modalidade",
    header: "modalidade",
    description: "Venda, Locação, Assinatura, Serviço ou Outro.",
    example: "Serviço",
    synonyms: ["modalidade", "offer_type", "tipo_oferta", "oferta"],
  },
  {
    key: "status_comercial",
    header: "status_comercial",
    description: "Disponível, Em negociação, Vendida, Reservada ou Indisponível.",
    example: "Disponível",
    synonyms: ["status_comercial", "availability_status", "disponibilidade", "situacao", "situação"],
  },
  {
    key: "categoria",
    header: "categoria",
    description: "Categoria principal (ex.: Planos, Térreo, Consultoria).",
    example: "Implantação",
    synonyms: ["categoria", "category", "grupo"],
  },
  {
    key: "subcategoria",
    header: "subcategoria",
    description: "Subcategoria ou classe (ex.: Satélite, Âncora, Enterprise).",
    example: "Enterprise",
    synonyms: ["subcategoria", "subcategory", "classe", "subgrupo"],
  },
  {
    key: "preco",
    header: "preco",
    description: "Valor numérico em R$ (aceita 2500.00 ou 2.500,00; use 0 para sob consulta).",
    example: "2500.00",
    synonyms: ["preco", "preço", "valor", "price", "preco_brl"],
  },
  {
    key: "recorrencia",
    header: "recorrencia",
    description: "Pagamento único, Mensal, Trimestral ou Anual.",
    example: "Pagamento único",
    synonyms: ["recorrencia", "recorrência", "recurrence", "periodicidade", "ciclo"],
  },
  {
    key: "localizacao",
    header: "localizacao",
    description: "Localização, setor, piso ou região de atendimento.",
    example: "Atendimento Nacional (Remoto)",
    synonyms: ["localizacao", "localização", "location", "setor", "posicao", "posição", "endereco", "endereço"],
  },
  {
    key: "sla_horas",
    header: "sla_horas",
    description: "SLA de atendimento ou entrega em horas (opcional, número inteiro).",
    example: "24",
    synonyms: ["sla_horas", "sla", "prazo_horas"],
  },
  {
    key: "ativo",
    header: "ativo",
    description: "Ativo ou Inativo.",
    example: "Ativo",
    synonyms: ["ativo", "status", "situacao_cadastro", "habilitado"],
  },
  {
    key: "visibilidade",
    header: "visibilidade",
    description: "Empresa (apenas empresa atual) ou Workspace (compartilhado no grupo/workspace).",
    example: "Empresa",
    synonyms: ["visibilidade", "visibility_scope", "escopo", "compartilhamento"],
  },
  {
    key: "tags",
    header: "tags",
    description: "Tags separadas por vírgula (ex.: destaque, lancamento, enterprise).",
    example: "implantacao, onboarding, destaque",
    synonyms: ["tags", "etiquetas", "marcadores", "palavras_chave"],
  },
  {
    key: "url_documentacao",
    header: "url_documentacao",
    description: "Link de ficha técnica, planta ou documentação (https://...).",
    example: "https://exemplo.com.br/ficha-tecnica.pdf",
    synonyms: ["url_documentacao", "documentation_url", "documentacao", "documentação", "ficha_url", "planta_url", "link_ficha"],
  },
  {
    key: "imagem_url",
    header: "imagem_url",
    description: "Link da imagem 1:1 do produto/serviço (https://..., máx. 2000×2000 px).",
    example: "https://exemplo.com.br/imagens/item-1x1.png",
    synonyms: ["imagem_url", "image_url", "imagem", "foto", "foto_url", "link_imagem", "url_imagem", "thumbnail"],
  },
  {
    key: "atributos_especificos",
    header: "atributos_especificos",
    description: "Atributos extras no formato 'Chave: Valor | Chave 2: Valor 2'.",
    example: "Formato: Remoto | Carga horária: 16h | Garantia: 90 dias",
    synonyms: ["atributos_especificos", "atributos", "attributes", "campos_extras", "especificacoes", "especificações"],
  },
];

export function normalizeTextKey(value: string | null | undefined): string {
  return (value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .toLowerCase()
    .trim();
}

/**
 * Chave única de validação solicitada pelo negócio: Nome do produto/serviço + Descrição.
 */
export function buildProductIdentityKey(name: string | null | undefined, description: string | null | undefined): string {
  return `${normalizeTextKey(name)}::${normalizeTextKey(description)}`;
}

export function parseProductOperation(raw: string | null | undefined): ProductImportOperation | null {
  const norm = normalizeTextKey(raw).replace(/[_-]+/g, " ");
  if (!norm) return null;
  if (
    norm === "inclusao" ||
    norm === "incluir" ||
    norm === "inserir" ||
    norm === "novo" ||
    norm === "criar" ||
    norm === "create" ||
    norm === "insert" ||
    norm === "add"
  ) {
    return "INCLUSÃO";
  }
  if (
    norm === "atualizacao" ||
    norm === "atualizar" ||
    norm === "alteracao" ||
    norm === "alterar" ||
    norm === "editar" ||
    norm === "update" ||
    norm === "edit"
  ) {
    return "ATUALIZAÇÃO";
  }
  if (
    norm === "exclusao" ||
    norm === "excluir" ||
    norm === "remover" ||
    norm === "deletar" ||
    norm === "apagar" ||
    norm === "delete" ||
    norm === "remove"
  ) {
    return "EXCLUSÃO";
  }
  return null;
}

export function parseKindLabel(raw: string | null | undefined): "product" | "service" {
  const norm = normalizeTextKey(raw);
  if (norm === "service" || norm.startsWith("servic")) return "service";
  return "product";
}

export function parseRecurrenceLabel(
  raw: string | null | undefined,
): "one_time" | "monthly" | "quarterly" | "yearly" {
  const norm = normalizeTextKey(raw);
  if (norm === "monthly" || norm.includes("mensal")) return "monthly";
  if (norm === "quarterly" || norm.includes("trimest")) return "quarterly";
  if (norm === "yearly" || norm.includes("anual")) return "yearly";
  return "one_time";
}

export function parseActiveStatusLabel(raw: string | null | undefined): "active" | "inactive" {
  const norm = normalizeTextKey(raw);
  if (norm === "inactive" || norm === "inativo" || norm === "nao" || norm === "false" || norm === "0") {
    return "inactive";
  }
  return "active";
}

export function parseVisibilityLabel(
  raw: string | null | undefined,
): "company" | "selected_companies" | "workspace_group" {
  const norm = normalizeTextKey(raw);
  if (norm.includes("workspace") || norm.includes("grupo") || norm.includes("todos")) {
    return "workspace_group";
  }
  return "company";
}

export function parsePriceValue(raw: unknown): number {
  if (typeof raw === "number") return Number.isFinite(raw) && raw >= 0 ? raw : 0;
  const text = String(raw ?? "")
    .replace(/[R$\s]/gi, "")
    .trim();
  if (!text) return 0;

  // Formato brasileiro: 1.250,90 ou 250,50
  if (text.includes(",")) {
    const cleaned = text.replace(/\./g, "").replace(",", ".");
    const num = Number(cleaned);
    return Number.isFinite(num) && num >= 0 ? num : NaN;
  }
  const num = Number(text);
  return Number.isFinite(num) && num >= 0 ? num : NaN;
}

export function parseAttributesCell(raw: string | null | undefined): Record<string, string> {
  const text = (raw ?? "").trim();
  if (!text) return {};
  if (text.startsWith("{") && text.endsWith("}")) {
    try {
      const obj = JSON.parse(text) as Record<string, unknown>;
      const out: Record<string, string> = {};
      for (const [k, v] of Object.entries(obj)) {
        if (k.trim() && v !== null && v !== undefined && String(v).trim()) {
          out[k.trim()] = String(v).trim();
        }
      }
      return out;
    } catch {
      // fallback para formato Chave: Valor
    }
  }
  const out: Record<string, string> = {};
  const parts = text.split(/\s*[|;\n]+\s*/);
  for (const part of parts) {
    const idx = part.indexOf(":");
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key && val) out[key] = val;
  }
  return out;
}

function decodeCsvBuffer(buffer: Buffer): string {
  if (buffer.length >= 2 && buffer[0] === 0xff && buffer[1] === 0xfe) {
    return buffer.subarray(2).toString("utf16le");
  }
  const utf8 = buffer.toString("utf8").replace(/^\uFEFF/, "");
  if (utf8.includes("\uFFFD")) {
    return buffer.toString("latin1");
  }
  return utf8;
}

function resolveColumnMapping(headers: string[]): Record<string, number> {
  const map: Record<string, number> = {};
  const normalizedHeaders = headers.map((h) => normalizeTextKey(h).replace(/\s+/g, "_"));

  for (const col of PRODUCT_IMPORT_COLUMNS) {
    const synonyms = [col.header, ...col.synonyms].map((s) => normalizeTextKey(s).replace(/\s+/g, "_"));
    const idx = normalizedHeaders.findIndex((h) => synonyms.includes(h));
    if (idx >= 0) {
      map[col.key] = idx;
    }
  }
  return map;
}

function cellToString(val: unknown): string {
  if (val === null || val === undefined) return "";
  if (val instanceof Date) return val.toISOString().slice(0, 10);
  return String(val).trim();
}

export async function parseSpreadsheetProductsBuffer(
  fileName: string,
  buffer: Buffer,
): Promise<{ rows: ParsedProductImportRow[]; error?: string }> {
  const ext = fileName.split(".").pop()?.toLowerCase() ?? "";
  let rawRows: unknown[][] = [];

  if (ext === "xlsx" || ext === "xls") {
    try {
      const mod = await import("read-excel-file/node");
      const readXlsxFile = mod.default;
      const sheets = await readXlsxFile(buffer);
      const firstNonEmpty = sheets.find((s) => s.data.length > 0);
      if (!firstNonEmpty) {
        return { rows: [], error: "A planilha Excel está vazia." };
      }
      rawRows = firstNonEmpty.data as unknown[][];
    } catch (err) {
      return {
        rows: [],
        error: `Não foi possível ler a planilha Excel: ${err instanceof Error ? err.message : String(err)}`,
      };
    }
  } else if (ext === "csv" || ext === "txt") {
    const text = decodeCsvBuffer(buffer);
    const parsed = parseCsv(text);
    if (parsed.headers.length === 0) {
      return { rows: [], error: "O arquivo CSV está vazio ou sem cabeçalho." };
    }
    rawRows = [parsed.headers, ...parsed.rows];
  } else {
    return {
      rows: [],
      error: "Formato não suportado. Envie uma planilha Excel (.xlsx, .xls) ou CSV (.csv).",
    };
  }

  const nonEmptyRows = rawRows.filter((r) => r.some((cell) => cellToString(cell) !== ""));
  if (nonEmptyRows.length < 2) {
    return { rows: [], error: "A planilha precisa conter o cabeçalho e pelo menos uma linha de dados." };
  }

  const headers = nonEmptyRows[0].map(cellToString);
  const colMap = resolveColumnMapping(headers);

  if (colMap.operacao === undefined) {
    return {
      rows: [],
      error: "Coluna obrigatória 'operacao' (INCLUSÃO / ATUALIZAÇÃO / EXCLUSÃO) não encontrada no cabeçalho.",
    };
  }
  if (colMap.nome === undefined) {
    return {
      rows: [],
      error: "Coluna obrigatória 'nome' não encontrada no cabeçalho.",
    };
  }

  const parsedRows: ParsedProductImportRow[] = [];
  for (let i = 1; i < nonEmptyRows.length; i++) {
    const rawRow = nonEmptyRows[i];
    const rowNumber = i + 1;
    const get = (key: string): unknown => (colMap[key] !== undefined ? rawRow[colMap[key]] : undefined);
    const getStr = (key: string): string => cellToString(get(key));

    const rawOperation = getStr("operacao");
    const operation = parseProductOperation(rawOperation);
    const name = getStr("nome");
    const description = getStr("descricao");
    const sku = getStr("sku");
    const kind = parseKindLabel(getStr("tipo"));
    const offerRaw = getStr("modalidade");
    const offer_type: OfferType = offerRaw
      ? mapOfferLabel(offerRaw)
      : kind === "service"
      ? "service"
      : "sale";
    const availability_status = mapStatusLabel(getStr("status_comercial"));
    const category = getStr("categoria");
    const subcategory = getStr("subcategoria");
    const priceRaw = get("preco");
    const price = parsePriceValue(priceRaw);
    const recurrence = parseRecurrenceLabel(getStr("recorrencia"));
    const location = getStr("localizacao");
    const slaStr = getStr("sla_horas");
    const slaNum = slaStr ? Number(slaStr.replace(",", ".")) : null;
    const sla_hours = slaNum !== null && Number.isFinite(slaNum) && slaNum >= 0 ? Math.round(slaNum) : null;
    const status = parseActiveStatusLabel(getStr("ativo"));
    const visibility_scope = parseVisibilityLabel(getStr("visibilidade"));
    const tags = getStr("tags")
      .split(",")
      .map((t) => t.trim())
      .filter(Boolean);
    const documentation_url = getStr("url_documentacao");
    const image_url = getStr("imagem_url");
    const attributes = parseAttributesCell(getStr("atributos_especificos"));

    // Captura eventuais colunas extras desconhecidas na planilha como atributos específicos
    headers.forEach((h, hIdx) => {
      if (!h.trim()) return;
      const isKnown = Object.values(colMap).includes(hIdx);
      if (isKnown) return;
      const extraVal = cellToString(rawRow[hIdx]);
      if (extraVal && !(h.trim() in attributes)) {
        attributes[h.trim()] = extraVal;
      }
    });

    let parseError: string | undefined;
    if (!operation) {
      parseError = `Operação inválida ("${rawOperation || "vazio"}"). Use INCLUSÃO, ATUALIZAÇÃO ou EXCLUSÃO.`;
    } else if (!name) {
      parseError = "Nome do produto/serviço é obrigatório.";
    } else if (Number.isNaN(price)) {
      parseError = `Preço inválido ("${cellToString(priceRaw)}").`;
    } else if (image_url && !/^https?:\/\//i.test(image_url) && !image_url.startsWith("/")) {
      parseError = `Link de imagem inválido ("${image_url}"). Use URL http(s)://.`;
    } else if (documentation_url && !/^https?:\/\//i.test(documentation_url) && !documentation_url.startsWith("/")) {
      parseError = `URL de documentação inválida ("${documentation_url}").`;
    }

    parsedRows.push({
      rowNumber,
      operation,
      rawOperation,
      name,
      description,
      sku,
      kind,
      offer_type,
      availability_status,
      category,
      subcategory,
      price: Number.isNaN(price) ? 0 : price,
      recurrence,
      location,
      sla_hours,
      status,
      visibility_scope,
      tags,
      documentation_url,
      image_url,
      attributes,
      parseError,
    });
  }

  return { rows: parsedRows };
}

/**
 * Valida todas as linhas contra o catálogo atual e contra duplicidades dentro do próprio arquivo:
 * - Chave de identidade: Nome + Descrição (normalizados);
 * - INCLUSÃO bloqueia duplicidade se (nome + descrição) já existir no banco ou na planilha;
 * - ATUALIZAÇÃO e EXCLUSÃO exigem correspondência existente por (nome + descrição).
 */
export function planProductImportBatch(
  rows: ParsedProductImportRow[],
  existingRecords: Array<{
    id: string;
    workspace_id: string;
    name: string;
    sku: string | null;
    description: string | null;
    availability_status?: string | null;
    offer_type?: string | null;
    subcategory?: string | null;
    location?: string | null;
    tags?: string[] | null;
    attributes?: Record<string, unknown> | null;
    recurrence?: string | null;
    kind?: string | null;
    can_edit?: boolean;
  }>,
): ProductImportPlan {
  const byIdentity = new Map<string, ExistingProductIndexEntry>();
  const bySku = new Map<string, ExistingProductIndexEntry>();

  for (const rec of existingRecords) {
    const parsed = parseProductDetails(rec);
    const entry: ExistingProductIndexEntry = {
      id: rec.id,
      workspace_id: rec.workspace_id,
      name: rec.name,
      sku: rec.sku,
      description: rec.description,
      summary: parsed.summary,
      can_edit: rec.can_edit !== false,
    };

    const summaryKey = buildProductIdentityKey(rec.name, parsed.summary);
    if (!byIdentity.has(summaryKey)) byIdentity.set(summaryKey, entry);

    const fullDescKey = buildProductIdentityKey(rec.name, rec.description);
    if (!byIdentity.has(fullDescKey)) byIdentity.set(fullDescKey, entry);

    if (rec.sku?.trim()) {
      const skuKey = normalizeTextKey(rec.sku);
      if (!bySku.has(skuKey)) bySku.set(skuKey, entry);
    }
  }

  const seenInFile = new Set<string>();
  const seenSkuInFile = new Set<string>();
  const items: PlannedProductImportItem[] = [];

  for (const row of rows) {
    if (row.parseError || !row.operation) {
      items.push({
        rowNumber: row.rowNumber,
        operation: row.operation,
        rawOperation: row.rawOperation,
        status: "error",
        name: row.name,
        description: row.description,
        sku: row.sku,
        reason: row.parseError ?? "Linha inválida.",
        row,
      });
      continue;
    }

    const idKey = buildProductIdentityKey(row.name, row.description);
    if (seenInFile.has(idKey)) {
      items.push({
        rowNumber: row.rowNumber,
        operation: row.operation,
        rawOperation: row.rawOperation,
        status: "duplicate",
        name: row.name,
        description: row.description,
        sku: row.sku,
        reason: "Produto/serviço duplicado na própria planilha (mesmo nome e descrição).",
        row,
      });
      continue;
    }
    seenInFile.add(idKey);

    const existing = byIdentity.get(idKey);
    const skuKey = row.sku ? normalizeTextKey(row.sku) : "";

    if (row.operation === "INCLUSÃO") {
      if (existing) {
        items.push({
          rowNumber: row.rowNumber,
          operation: row.operation,
          rawOperation: row.rawOperation,
          status: "duplicate",
          name: row.name,
          description: row.description,
          sku: row.sku,
          existingId: existing.id,
          reason:
            "Já existe um item com este mesmo nome e descrição no catálogo. Use a operação ATUALIZAÇÃO para modificá-lo.",
          row,
        });
        continue;
      }
      if (skuKey) {
        if (seenSkuInFile.has(skuKey) || bySku.has(skuKey)) {
          items.push({
            rowNumber: row.rowNumber,
            operation: row.operation,
            rawOperation: row.rawOperation,
            status: "error",
            name: row.name,
            description: row.description,
            sku: row.sku,
            reason: `SKU "${row.sku}" já está em uso por outro item.`,
            row,
          });
          continue;
        }
        seenSkuInFile.add(skuKey);
      }

      items.push({
        rowNumber: row.rowNumber,
        operation: row.operation,
        rawOperation: row.rawOperation,
        status: "create",
        name: row.name,
        description: row.description,
        sku: row.sku,
        row,
      });
      continue;
    }

    if (row.operation === "ATUALIZAÇÃO") {
      if (!existing) {
        items.push({
          rowNumber: row.rowNumber,
          operation: row.operation,
          rawOperation: row.rawOperation,
          status: "error",
          name: row.name,
          description: row.description,
          sku: row.sku,
          reason:
            "Item não encontrado no catálogo pelo nome e descrição informados. Para cadastrar um novo item, use INCLUSÃO.",
          row,
        });
        continue;
      }
      if (!existing.can_edit) {
        items.push({
          rowNumber: row.rowNumber,
          operation: row.operation,
          rawOperation: row.rawOperation,
          status: "error",
          name: row.name,
          description: row.description,
          sku: row.sku,
          existingId: existing.id,
          reason: "Sem permissão para editar este item (pertence a outra empresa).",
          row,
        });
        continue;
      }
      if (skuKey) {
        const skuOwner = bySku.get(skuKey);
        if ((skuOwner && skuOwner.id !== existing.id) || seenSkuInFile.has(skuKey)) {
          items.push({
            rowNumber: row.rowNumber,
            operation: row.operation,
            rawOperation: row.rawOperation,
            status: "error",
            name: row.name,
            description: row.description,
            sku: row.sku,
            existingId: existing.id,
            reason: `SKU "${row.sku}" já pertence a outro item.`,
            row,
          });
          continue;
        }
        seenSkuInFile.add(skuKey);
      }

      items.push({
        rowNumber: row.rowNumber,
        operation: row.operation,
        rawOperation: row.rawOperation,
        status: "update",
        name: row.name,
        description: row.description,
        sku: row.sku,
        existingId: existing.id,
        existingWorkspaceId: existing.workspace_id,
        row,
      });
      continue;
    }

    // EXCLUSÃO
    if (!existing) {
      items.push({
        rowNumber: row.rowNumber,
        operation: row.operation,
        rawOperation: row.rawOperation,
        status: "error",
        name: row.name,
        description: row.description,
        sku: row.sku,
        reason: "Item não encontrado no catálogo pelo nome e descrição informados para exclusão.",
        row,
      });
      continue;
    }
    if (!existing.can_edit) {
      items.push({
        rowNumber: row.rowNumber,
        operation: row.operation,
        rawOperation: row.rawOperation,
        status: "error",
        name: row.name,
        description: row.description,
        sku: row.sku,
        existingId: existing.id,
        reason: "Sem permissão para excluir este item (pertence a outra empresa).",
        row,
      });
      continue;
    }

    items.push({
      rowNumber: row.rowNumber,
      operation: row.operation,
      rawOperation: row.rawOperation,
      status: "delete",
      name: row.name,
      description: row.description,
      sku: row.sku,
      existingId: existing.id,
      existingWorkspaceId: existing.workspace_id,
      row,
    });
  }

  return {
    items,
    summary: {
      totalRows: rows.length,
      toCreate: items.filter((i) => i.status === "create").length,
      toUpdate: items.filter((i) => i.status === "update").length,
      toDelete: items.filter((i) => i.status === "delete").length,
      duplicates: items.filter((i) => i.status === "duplicate").length,
      errors: items.filter((i) => i.status === "error").length,
    },
  };
}

function getTemplateExampleRows(): string[][] {
  return [
    [
      "INCLUSÃO",
      "Consultoria de Implantação Premium",
      "Pacote completo de implantação assistida com acompanhamento dedicado.",
      "SRV-IMP-001",
      "Serviço",
      "Serviço",
      "Disponível",
      "Implantação",
      "Enterprise",
      "2500.00",
      "Pagamento único",
      "Atendimento Nacional (Remoto)",
      "24",
      "Ativo",
      "Empresa",
      "implantacao, onboarding, destaque",
      "https://exemplo.com.br/ficha-tecnica.pdf",
      "https://exemplo.com.br/imagens/item-1x1.png",
      "Formato: Remoto | Carga horária: 16h | Garantia: 90 dias",
    ],
    [
      "ATUALIZAÇÃO",
      "Unidade Comercial 101 - Térreo",
      "Unidade comercial estratégica próxima à entrada principal.",
      "UND-101",
      "Produto",
      "Locação",
      "Em negociação",
      "Térreo · Satélite",
      "Satélite",
      "0",
      "Mensal",
      "Corredor Norte",
      "",
      "Ativo",
      "Empresa",
      "terreo, satelite",
      "https://exemplo.com.br/planta-101.pdf",
      "https://exemplo.com.br/imagens/unidade-101-1x1.jpg",
      "Área (ABL): 84,50 m² | Piso: Térreo | Operação atual: Moda",
    ],
    [
      "EXCLUSÃO",
      "Plano Promocional Antigo",
      "Plano descontinuado da campanha anterior.",
      "PLN-OLD-01",
      "Serviço",
      "Assinatura",
      "Indisponível",
      "Planos",
      "Básico",
      "199.90",
      "Mensal",
      "Online",
      "12",
      "Inativo",
      "Empresa",
      "legado",
      "",
      "",
      "",
    ],
  ];
}

export function buildProductImportTemplateCsv(): string {
  const headers = PRODUCT_IMPORT_COLUMNS.map((c) => c.header);
  const examples = getTemplateExampleRows();
  const escapeCsv = (val: string) => {
    const safe = /^[=+\-@]/.test(val) ? `'${val}` : val;
    if (safe.includes(";") || safe.includes('"') || safe.includes("\n")) {
      return `"${safe.replace(/"/g, '""')}"`;
    }
    return safe;
  };
  const lines = [headers, ...examples].map((r) => r.map(escapeCsv).join(";"));
  return `\uFEFF${lines.join("\r\n")}`;
}

export function buildProductImportTemplateXlsx(): Buffer {
  const headers = PRODUCT_IMPORT_COLUMNS.map((c) => c.header);
  const examples = getTemplateExampleRows();

  const instructionsRows = [
    ["Coluna", "Obrigatória", "Descrição e valores aceitos", "Exemplo"],
    ...PRODUCT_IMPORT_COLUMNS.map((c) => [
      c.header,
      c.required ? "Sim" : "Não",
      c.description,
      c.example,
    ]),
    [
      "Regra de unicidade",
      "Importante",
      "A plataforma valida cada item pela combinação de (nome + descricao). Não é permitido cadastrar o mesmo produto ou serviço duas vezes. Para alterar ou remover um item já existente, mantenha o mesmo nome e descrição e informe ATUALIZAÇÃO ou EXCLUSÃO na coluna operacao.",
      "INCLUSÃO / ATUALIZAÇÃO / EXCLUSÃO",
    ],
  ];

  return buildXlsxBuffer([
    {
      name: "Produtos e Servicos",
      rows: [headers, ...examples],
      freezeHeader: true,
    },
    {
      name: "Instrucoes",
      rows: instructionsRows,
      freezeHeader: true,
    },
  ]);
}
