/**
 * Motor puro de detecção de divergências entre documentos de uma Base de Conhecimento.
 * Identifica contradições de datas (ex.: inauguração), índices contratuais (respeitando escopos
 * distintos como Locação/CO vs. CDU e índices substitutos), métricas (ABL, área construída, vagas,
 * pavimentos, alimentação), horários, contatos oficiais, prazos/taxas e campos estruturados,
 * devolvendo a localização exata (arquivo, página/aba e linha).
 */

export interface DivergenceDocumentInput {
  docId: string;
  docTitle: string;
  sourceType: string;
  text: string;
}

export interface DivergenceOccurrence {
  docId: string;
  docTitle: string;
  sourceType: string;
  page: number | null;
  pageLabel: string;
  line: number;
  pageLine: number;
  value: string;
  normalizedValue: string;
  snippet: string;
}

export type DivergenceSeverity = "high" | "medium";

export interface KnowledgeDivergence {
  id: string;
  category: string;
  categoryLabel: string;
  severity: DivergenceSeverity;
  topic: string;
  summary: string;
  recommendation: string;
  distinctValues: string[];
  occurrences: DivergenceOccurrence[];
}

export interface KnowledgeDivergenceReport {
  checkedDocsCount: number;
  divergences: KnowledgeDivergence[];
}

export interface ParsedLine {
  line: number;
  page: number | null;
  pageLabel: string;
  pageLine: number;
  text: string;
  norm: string;
}

function normalizeText(input: string): string {
  return (input || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

function cleanSnippet(line: string, maxLen = 220): string {
  const compact = line.replace(/\s+/g, " ").trim();
  if (compact.length <= maxLen) return compact;
  return `${compact.slice(0, maxLen - 1).trim()}…`;
}

const PDF_PAGE_HEADING_RE = /^(?:#{1,3}\s+|\[)?p[aá]gina\s+(\d+)\]?\s*$/i;
const PAGE_DIVIDER_RE = /^[-=*]{2,}\s*p[aá]gina\s+(\d+)\s*[-=*]{2,}$/i;
const EN_PAGE_HEADING_RE = /^(?:#{1,3}\s+|\[)?page\s+(\d+)\]?\s*$/i;
const SHEET_HEADING_RE = /^##\s+(.+)$/;

/**
 * Converte o texto extraído de um documento em linhas com rastreamento de página/aba e número de linha.
 */
export function parseDocumentLines(text: string, sourceType: string): ParsedLine[] {
  const isSpreadsheet = sourceType === "xlsx" || sourceType === "csv";
  const isPdf = sourceType === "pdf";
  const rawLines = (text || "").replace(/\r\n/g, "\n").split("\n");

  let currentPage: number | null = isPdf ? 1 : 1;
  let currentPageLabel = isSpreadsheet ? "Aba 1" : "Página 1";
  let pageLine = 0;

  const out: ParsedLine[] = [];

  for (let i = 0; i < rawLines.length; i++) {
    const raw = rawLines[i];
    const lineNum = i + 1;

    // Form-feed (\f) indica quebra física de página
    if (raw.includes("\f")) {
      currentPage = (currentPage ?? 1) + 1;
      currentPageLabel = `Página ${currentPage}`;
      pageLine = 0;
    }

    const trimmed = raw.replace(/\f/g, "").trim();

    const pdfMatch =
      trimmed.match(PDF_PAGE_HEADING_RE) ||
      trimmed.match(PAGE_DIVIDER_RE) ||
      trimmed.match(EN_PAGE_HEADING_RE);
    if (pdfMatch) {
      const p = Number(pdfMatch[1]);
      if (Number.isFinite(p) && p > 0) {
        currentPage = p;
        currentPageLabel = `Página ${p}`;
        pageLine = 0;
        continue;
      }
    }

    if (isSpreadsheet) {
      const sheetMatch = trimmed.match(SHEET_HEADING_RE);
      if (sheetMatch?.[1]) {
        currentPage = (currentPage ?? 0) + 1;
        currentPageLabel = `Aba: ${sheetMatch[1].trim()}`;
        pageLine = 0;
        continue;
      }
    }

    pageLine++;
    if (!trimmed) continue;

    out.push({
      line: lineNum,
      page: currentPage,
      pageLabel: currentPageLabel,
      pageLine,
      text: trimmed,
      norm: normalizeText(trimmed),
    });
  }

  return out;
}

/**
 * Reconstrói o texto integral de um documento a partir de `content_json` ou `knowledge_chunks`,
 * preservando marcadores de página (`## Página N`) e abas (`## Planilha`) para localização fiel.
 */
export function reconstructDocumentText(
  contentJson: Record<string, unknown> | null | undefined,
  chunks: Array<{ content: string; metadata?: Record<string, unknown> | null }> = [],
): string {
  const cj = (contentJson ?? {}) as {
    fullText?: string;
    sections?: Array<{ heading?: string; content?: string }>;
  };

  if (typeof cj.fullText === "string" && cj.fullText.trim()) {
    return cj.fullText;
  }

  if (Array.isArray(cj.sections)) {
    const parts: string[] = [];
    for (const sec of cj.sections) {
      if (typeof sec.content !== "string" || !sec.content.trim()) continue;
      const heading = typeof sec.heading === "string" ? sec.heading.trim() : "";
      if (heading && /^p[aá]gina\s+\d+$/i.test(heading)) {
        parts.push(`## ${heading}\n\n${sec.content.trim()}`);
      } else if (heading) {
        parts.push(`## ${heading}\n${sec.content.trim()}`);
      } else {
        parts.push(sec.content.trim());
      }
    }
    if (parts.length > 0) {
      return parts.join("\n\n");
    }
  }

  return chunks
    .map((c) => {
      const section = typeof c.metadata?.section === "string" ? c.metadata.section.trim() : "";
      const text = (c.content || "").trim();
      if (section && /^p[aá]gina\s+\d+$/i.test(section) && !text.startsWith(`[${section}]`)) {
        return `## ${section}\n${text}`;
      }
      return text;
    })
    .filter(Boolean)
    .join("\n\n");
}

interface ExtractedFact {
  bucketKey: string;
  category: string;
  categoryLabel: string;
  topic: string;
  severity: DivergenceSeverity;
  recommendation: string;
  value: string;
  normalizedValue: string;
  occurrence: DivergenceOccurrence;
}

const MONTHS_MAP: Record<string, string> = {
  janeiro: "01",
  jan: "01",
  fevereiro: "02",
  fev: "02",
  marco: "03",
  mar: "03",
  abril: "04",
  abr: "04",
  maio: "05",
  mai: "05",
  junho: "06",
  jun: "06",
  julho: "07",
  jul: "07",
  agosto: "08",
  ago: "08",
  setembro: "09",
  set: "09",
  outubro: "10",
  out: "10",
  novembro: "11",
  nov: "11",
  dezembro: "12",
  dez: "12",
};

const MONTH_NAME_BY_NUM: Record<string, string> = {
  "01": "Janeiro",
  "02": "Fevereiro",
  "03": "Março",
  "04": "Abril",
  "05": "Maio",
  "06": "Junho",
  "07": "Julho",
  "08": "Agosto",
  "09": "Setembro",
  "10": "Outubro",
  "11": "Novembro",
  "12": "Dezembro",
};

function extractDateExpression(normLine: string, rawLine: string): { display: string; canonical: string } | null {
  // 1. Data completa dd/mm/aaaa
  const fullDate = rawLine.match(/\b(\d{1,2})\/(\d{1,2})\/(20\d{2})\b/);
  if (fullDate) {
    const dd = fullDate[1].padStart(2, "0");
    const mm = fullDate[2].padStart(2, "0");
    const yyyy = fullDate[3];
    return { display: `${dd}/${mm}/${yyyy}`, canonical: `${yyyy}-${mm}-${dd}` };
  }

  // 2. Semestre + ano: "2º semestre de 2028", "segundo semestre de 2028", "2o sem/2028", "2º sem 2028"
  const semMatch = normLine.match(
    /\b(1[oº°]?|primeiro|2[oº°]?|segundo)\s*sem(?:estre)?(?:\s+de|\s*\/|\s+)?\s*(20\d{2})\b/,
  );
  if (semMatch) {
    const s = semMatch[1].startsWith("1") || semMatch[1].startsWith("p") ? "1" : "2";
    const yyyy = semMatch[2];
    return { display: `${s}º semestre de ${yyyy}`, canonical: `${yyyy}-S${s}` };
  }

  // 3. Trimestre + ano: "3º trimestre de 2027", "Q3 2027"
  const qMatch =
    normLine.match(/\b([1-4])[oº°]?\s*trim(?:estre)?(?:\s+de|\s*\/|\s+)?\s*(20\d{2})\b/) ||
    normLine.match(/\bq([1-4])\s*(?:de\s*|\/\s*)?(20\d{2})\b/);
  if (qMatch) {
    const q = qMatch[1];
    const yyyy = qMatch[2];
    return { display: `${q}º trimestre de ${yyyy}`, canonical: `${yyyy}-Q${q}` };
  }

  // 4. Mês por extenso + ano: "setembro/2027", "setembro de 2027", "set/2027"
  const monthRegex = new RegExp(
    `\\b(${Object.keys(MONTHS_MAP).join("|")})(?:\\s+de|\\s*\\/|\\s+)\\s*(20\\d{2})\\b`,
  );
  const mMatch = normLine.match(monthRegex);
  if (mMatch) {
    const mm = MONTHS_MAP[mMatch[1]];
    const yyyy = mMatch[2];
    if (mm) {
      return { display: `${MONTH_NAME_BY_NUM[mm]}/${yyyy}`, canonical: `${yyyy}-${mm}` };
    }
  }

  // 5. mm/aaaa
  const numMonthMatch = rawLine.match(/\b(0?[1-9]|1[0-2])\/(20\d{2})\b/);
  if (numMonthMatch) {
    const mm = numMonthMatch[1].padStart(2, "0");
    const yyyy = numMonthMatch[2];
    return { display: `${MONTH_NAME_BY_NUM[mm]}/${yyyy}`, canonical: `${yyyy}-${mm}` };
  }

  // 6. Período do ano: "final de 2028", "fim de 2028", "início de 2027", "meados de 2027"
  const periodMatch = normLine.match(/\b(inicio|comeco|meados|final|fim)\s+de\s+(20\d{2})\b/);
  if (periodMatch) {
    const p = periodMatch[1];
    const yyyy = periodMatch[2];
    const canonP = p === "fim" || p === "final" ? "FINAL" : p === "meados" ? "MEADOS" : "INICIO";
    const labelP = canonP === "FINAL" ? "Final" : canonP === "MEADOS" ? "Meados" : "Início";
    return { display: `${labelP} de ${yyyy}`, canonical: `${yyyy}-${canonP}` };
  }

  // 7. Ano explícito isolado (ex.: "inauguração prevista para 2027")
  const yearMatch = normLine.match(/\b(202[4-9]|203\d)\b/);
  if (yearMatch) {
    return { display: yearMatch[1], canonical: yearMatch[1] };
  }

  return null;
}

function normalizePtNumber(raw: string): { numeric: number; formatted: string } | null {
  const cleaned = raw.trim().replace(/\s+/g, "");
  // Ex.: "42.000", "42.000,50", "156000", "1.900"
  let numStr = cleaned;
  if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(cleaned)) {
    numStr = cleaned.replace(/\./g, "").replace(",", ".");
  } else if (/^\d+,\d+$/.test(cleaned)) {
    numStr = cleaned.replace(",", ".");
  } else if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(cleaned)) {
    numStr = cleaned.replace(/,/g, "");
  }
  const n = Number(numStr);
  if (!Number.isFinite(n) || n <= 0) return null;
  const formatted = Number.isInteger(n)
    ? n.toLocaleString("pt-BR")
    : n.toLocaleString("pt-BR", { maximumFractionDigits: 2 });
  return { numeric: n, formatted };
}

function makeOccurrence(
  doc: DivergenceDocumentInput,
  pl: ParsedLine,
  value: string,
  normalizedValue: string,
): DivergenceOccurrence {
  return {
    docId: doc.docId,
    docTitle: doc.docTitle,
    sourceType: doc.sourceType,
    page: pl.page,
    pageLabel: pl.pageLabel,
    line: pl.line,
    pageLine: pl.pageLine,
    value,
    normalizedValue,
    snippet: cleanSnippet(pl.text),
  };
}

function extractInaugurationFacts(doc: DivergenceDocumentInput, lines: ParsedLine[]): ExtractedFact[] {
  const facts: ExtractedFact[] = [];
  const triggerRe =
    /\b(inaugura[a-z]*|previs[a-z]+\s+de\s+(?:inaugura|abertura|entrega)|abertura\s+(?:oficial|prevista|do\s+shopping|do\s+empreendimento)|entrega\s+(?:prevista|oficial|das\s+obras)|lan[cç]amento\s+(?:previsto|oficial)|inicio\s+das\s+operacoes)\b/;

  for (const pl of lines) {
    if (!triggerRe.test(pl.norm)) continue;
    // Ignora linhas de eventos temporários/campanhas que mencionam "abertura" de inscrição/evento
    if (/\b(inscric|natal|pascoa|black friday|exposicao|show|cinema|bilheteria|portoes)\b/.test(pl.norm)) {
      continue;
    }
    const dateExpr = extractDateExpression(pl.norm, pl.text);
    if (!dateExpr) continue;

    facts.push({
      bucketKey: "inauguration_date",
      category: "dates",
      categoryLabel: "Datas e Prazos",
      topic: "Data de inauguração / entrega",
      severity: "high",
      recommendation:
        "Padronize uma única data oficial de inauguração em todos os documentos da base para evitar que o agente responda prazos conflitantes.",
      value: dateExpr.display,
      normalizedValue: dateExpr.canonical,
      occurrence: makeOccurrence(doc, pl, dateExpr.display, dateExpr.canonical),
    });
  }
  return facts;
}

const CONTRACT_INDICES: Array<{ canonical: string; regex: RegExp }> = [
  { canonical: "IGP-DI", regex: /\bigp[\s-]*di\b/i },
  { canonical: "IGP-M", regex: /\bigp[\s-]*m\b/i },
  { canonical: "IPCA", regex: /\bipca(?:[\s-]*15)?\b/i },
  { canonical: "INPC", regex: /\binpc\b/i },
  { canonical: "IPC-FGV", regex: /\bipc(?:[\s-]*(?:da\s+)?)?fgv\b/i },
  { canonical: "INCC", regex: /\bincc(?:[\s-]*di|[\s-]*m)?\b/i },
  { canonical: "CDI", regex: /\bcdi\b/i },
  { canonical: "SELIC", regex: /\bselic\b/i },
];

function extractPrimaryContractIndex(rawLine: string): string | null {
  // Remove cláusulas parentéticas ou secundárias sobre índice substituto
  // Ex.: "IGP-M (com IPC da FGV como substituto)" ou "IGP-M, ou na sua falta o IPC-FGV"
  const mainClause = rawLine
    .replace(/\([^)]*(?:substitut|na\s+falta|extin[çc]|aus[êe]ncia|subsidi[áa]r)[^)]*\)/gi, " ")
    .replace(
      /(?:como\s+substituto|substitu[íi]d[oa]\s+pel[oa]|na\s+(?:sua\s+)?falta|em\s+caso\s+de\s+extin[çc][ãa]o|ou\s+na\s+aus[êe]ncia)[^.;]*/gi,
      " ",
    );

  // Encontra o primeiro índice mencionado na cláusula principal (por posição na frase)
  let best: { canonical: string; index: number } | null = null;
  for (const idx of CONTRACT_INDICES) {
    const m = idx.regex.exec(mainClause);
    if (m && (best === null || m.index < best.index)) {
      best = { canonical: idx.canonical, index: m.index };
    }
  }
  return best?.canonical ?? null;
}

function detectContractScope(
  docTitleNorm: string,
  lineNorm: string,
  prevLineNorm: string,
): { scopeKey: string; scopeLabel: string } {
  const combined = `${lineNorm} ${prevLineNorm}`;
  const isCduLine = /\b(cdu|cessao\s+de\s+direito|parcelas?\s+de\s+cdu|res\s+sperata)\b/.test(lineNorm);
  const isLocacaoLine = /\b(custo\s+de\s+ocupacao|\bco\b|locacao|aluguel|alugueres|minuta\s+de\s+locacao)\b/.test(
    lineNorm,
  );

  if (isCduLine && !isLocacaoLine) {
    return { scopeKey: "cdu", scopeLabel: "Reajuste contratual — Minuta / Parcelas de CDU" };
  }
  if (isLocacaoLine && !isCduLine) {
    return { scopeKey: "locacao_co", scopeLabel: "Reajuste contratual — Locação / Custo de Ocupação (CO)" };
  }

  // Tenta resolver pelo título do documento ou linha anterior
  if (/\bcdu\b|cessao\s+de\s+direito/.test(docTitleNorm) || /\b(cdu|parcelas?\s+de\s+cdu)\b/.test(combined)) {
    return { scopeKey: "cdu", scopeLabel: "Reajuste contratual — Minuta / Parcelas de CDU" };
  }
  if (/\b(locacao|aluguel|custo\s+de\s+ocupacao)\b/.test(docTitleNorm) || /\b(custo\s+de\s+ocupacao|locacao)\b/.test(combined)) {
    return { scopeKey: "locacao_co", scopeLabel: "Reajuste contratual — Locação / Custo de Ocupação (CO)" };
  }

  return { scopeKey: "geral", scopeLabel: "Índice de reajuste contratual" };
}

function extractContractIndexFacts(doc: DivergenceDocumentInput, lines: ParsedLine[]): ExtractedFact[] {
  const facts: ExtractedFact[] = [];
  const docTitleNorm = normalizeText(doc.docTitle);
  const contextRe =
    /\b(reajuste|reajustad|correcao|corrigid|indice|atualizacao\s+monetaria|minuta|contrato|cdu|custo\s+de\s+ocupacao|locacao|aluguel)\b/;

  for (let i = 0; i < lines.length; i++) {
    const pl = lines[i];
    if (!contextRe.test(pl.norm)) continue;
    const primaryIndex = extractPrimaryContractIndex(pl.text);
    if (!primaryIndex) continue;

    const prevNorm = i > 0 ? lines[i - 1].norm : "";
    const { scopeKey, scopeLabel } = detectContractScope(docTitleNorm, pl.norm, prevNorm);

    facts.push({
      bucketKey: `contract_index:${scopeKey}`,
      category: "contract_index",
      categoryLabel: "Índices Contratuais",
      topic: scopeLabel,
      severity: "high",
      recommendation:
        "Confirme qual índice é o oficial para este contrato/escopo (ex.: IGP-DI para Custo de Ocupação na Minuta de Locação; IGP-M com substituto IPC-FGV nas parcelas de CDU) e harmonize os documentos.",
      value: primaryIndex,
      normalizedValue: primaryIndex,
      occurrence: makeOccurrence(doc, pl, primaryIndex, primaryIndex),
    });
  }
  return facts;
}

function extractMetricFacts(doc: DivergenceDocumentInput, lines: ParsedLine[]): ExtractedFact[] {
  const facts: ExtractedFact[] = [];

  for (const pl of lines) {
    // 1. ABL (Área Bruta Locável)
    if (/\b(abl|area\s+bruta\s+locavel)\b/.test(pl.norm)) {
      const m =
        pl.text.match(/(\d[\d.,]*)\s*(?:mil\s+)?m[²2]\s*(?:de\s+)?(?:abl|área\s+bruta\s+loc[áa]vel)/i) ||
        pl.text.match(/(?:abl|área\s+bruta\s+loc[áa]vel)[^0-9]{0,25}(\d[\d.,]*)\s*(mil\s+)?m[²2]/i);
      if (m) {
        const parsed = normalizePtNumber(m[1]);
        const isMil = Boolean(m[2]) || /\bmil\s+m[²2]/i.test(m[0]);
        if (parsed) {
          const val = isMil && parsed.numeric < 1000 ? parsed.numeric * 1000 : parsed.numeric;
          if (val >= 500) {
            const display = `${val.toLocaleString("pt-BR")} m²`;
            facts.push({
              bucketKey: "metric:abl",
              category: "metrics",
              categoryLabel: "Métricas do Empreendimento",
              topic: "Área Bruta Locável (ABL)",
              severity: "high",
              recommendation: "Padronize o valor oficial de ABL (m²) em todos os documentos da base.",
              value: display,
              normalizedValue: String(val),
              occurrence: makeOccurrence(doc, pl, display, String(val)),
            });
          }
        }
      }
    }

    // 2. Área construída
    if (/\barea\s+construida\b/.test(pl.norm)) {
      const m =
        pl.text.match(/(\d[\d.,]*)\s*(?:mil\s+)?m[²2]\s*(?:de\s+)?[áa]rea\s+constru[íi]da/i) ||
        pl.text.match(/[áa]rea\s+constru[íi]da[^0-9]{0,25}(\d[\d.,]*)\s*(mil\s+)?m[²2]/i);
      if (m) {
        const parsed = normalizePtNumber(m[1]);
        const isMil = Boolean(m[2]) || /\bmil\s+m[²2]/i.test(m[0]);
        if (parsed) {
          const val = isMil && parsed.numeric < 1000 ? parsed.numeric * 1000 : parsed.numeric;
          if (val >= 500) {
            const display = `${val.toLocaleString("pt-BR")} m²`;
            facts.push({
              bucketKey: "metric:area_construida",
              category: "metrics",
              categoryLabel: "Métricas do Empreendimento",
              topic: "Área construída total",
              severity: "high",
              recommendation: "Uniformize a área construída (m²) entre os documentos institucionais e comerciais.",
              value: display,
              normalizedValue: String(val),
              occurrence: makeOccurrence(doc, pl, display, String(val)),
            });
          }
        }
      }
    }

    // 3. Vagas de estacionamento
    if (/\bvagas\b/.test(pl.norm) && !/\bvagas\s+de\s+(?:emprego|trabalho|estagio)\b/.test(pl.norm)) {
      const m = pl.text.match(/\b(\d{1,3}(?:\.\d{3})+|\d{3,5})\s*vagas\b/i);
      if (m) {
        const parsed = normalizePtNumber(m[1]);
        if (parsed && parsed.numeric >= 50) {
          const display = `${parsed.formatted} vagas`;
          facts.push({
            bucketKey: "metric:vagas",
            category: "metrics",
            categoryLabel: "Métricas do Empreendimento",
            topic: "Quantidade de vagas de estacionamento",
            severity: "medium",
            recommendation: "Alinhe o número oficial de vagas de estacionamento nos documentos.",
            value: display,
            normalizedValue: String(parsed.numeric),
            occurrence: makeOccurrence(doc, pl, display, String(parsed.numeric)),
          });
        }
      }
    }

    // 4. Pavimentos / andares
    if (/\bpavimentos?\b/.test(pl.norm)) {
      const m = pl.text.match(/\b(\d{1,2})\s*pavimentos?\b/i);
      if (m) {
        const val = Number(m[1]);
        if (val >= 1 && val <= 30) {
          const display = `${val} pavimentos`;
          facts.push({
            bucketKey: "metric:pavimentos",
            category: "metrics",
            categoryLabel: "Métricas do Empreendimento",
            topic: "Quantidade de pavimentos",
            severity: "medium",
            recommendation: "Confirme e padronize o número de pavimentos do empreendimento.",
            value: display,
            normalizedValue: String(val),
            occurrence: makeOccurrence(doc, pl, display, String(val)),
          });
        }
      }
    }

    // 5. Lugares na praça de alimentação
    if (/\b(alimentacao|praca\s+de\s+alimentacao)\b/.test(pl.norm) && /\blugares|assentos\b/.test(pl.norm)) {
      const m = pl.text.match(/\b(\d{1,3}(?:\.\d{3})+|\d{3,5})\s*(?:lugares|assentos)\b/i);
      if (m) {
        const parsed = normalizePtNumber(m[1]);
        if (parsed && parsed.numeric >= 100) {
          const display = `${parsed.formatted} lugares`;
          facts.push({
            bucketKey: "metric:lugares_alimentacao",
            category: "metrics",
            categoryLabel: "Métricas do Empreendimento",
            topic: "Capacidade da praça de alimentação",
            severity: "medium",
            recommendation: "Uniformize a capacidade de lugares da praça de alimentação.",
            value: display,
            normalizedValue: String(parsed.numeric),
            occurrence: makeOccurrence(doc, pl, display, String(parsed.numeric)),
          });
        }
      }
    }
  }

  return facts;
}

function extractOperatingHoursFacts(doc: DivergenceDocumentInput, lines: ParsedLine[]): ExtractedFact[] {
  const facts: ExtractedFact[] = [];
  const hoursRe = /\b(\d{1,2})(?:h|:(\d{2}))\s*(?:[àa]s?|a|-|–)\s*(\d{1,2})(?:h|:(\d{2}))\b/i;

  for (const pl of lines) {
    if (!/\b(horario|funcionamento|abre|funcionam|segunda|domingo|sabado|feriado)\b/.test(pl.norm)) continue;
    const m = pl.text.match(hoursRe);
    if (!m) continue;

    const h1 = m[1].padStart(2, "0");
    const min1 = (m[2] ?? "00").padStart(2, "0");
    const h2 = m[3].padStart(2, "0");
    const min2 = (m[4] ?? "00").padStart(2, "0");
    const canonical = `${h1}:${min1}-${h2}:${min2}`;
    const display = `${h1}h${min1 === "00" ? "" : min1} às ${h2}h${min2 === "00" ? "" : min2}`;

    let scope = "geral";
    let scopeLabel = "Horário de funcionamento";
    if (/\bdomingo|feriado\b/.test(pl.norm)) {
      scope = "domingo_feriado";
      scopeLabel = "Horário de funcionamento (Domingos e Feriados)";
    } else if (/\bsegunda\s+a\s+sabado|seg\s+a\s+sab\b/.test(pl.norm)) {
      scope = "seg_sab";
      scopeLabel = "Horário de funcionamento (Segunda a Sábado)";
    } else if (/\bpraca\s+de\s+alimentacao|alimentacao\b/.test(pl.norm)) {
      scope = "alimentacao";
      scopeLabel = "Horário de funcionamento (Alimentação)";
    } else if (/\bsegunda\s+a\s+sexta\b/.test(pl.norm)) {
      scope = "seg_sex";
      scopeLabel = "Horário de funcionamento (Segunda a Sexta)";
    } else {
      continue; // evita confundir horários de eventos específicos sem escopo de dias
    }

    facts.push({
      bucketKey: `hours:${scope}`,
      category: "hours",
      categoryLabel: "Horários de Funcionamento",
      topic: scopeLabel,
      severity: "medium",
      recommendation: "Atualize os documentos para refletir o mesmo horário oficial de funcionamento.",
      value: display,
      normalizedValue: canonical,
      occurrence: makeOccurrence(doc, pl, display, canonical),
    });
  }

  return facts;
}

function extractOfficialContactFacts(doc: DivergenceDocumentInput, lines: ParsedLine[]): ExtractedFact[] {
  const facts: ExtractedFact[] = [];
  const emailRe = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i;
  const phoneRe = /(?:\+?55\s*)?\(?\d{2}\)?\s*9?\d{4}[-\s.]?\d{4}\b/;

  const resolveChannelScope = (norm: string): { key: string; label: string } | null => {
    if (/\b(comercial|locacao|expansao|vendas)\b/.test(norm)) {
      return { key: "comercial", label: "Comercial / Locação" };
    }
    if (/\b(sac|atendimento\s+geral|ouvidoria|administracao)\b/.test(norm)) {
      return { key: "sac", label: "SAC / Atendimento Geral" };
    }
    return null;
  };

  for (const pl of lines) {
    const scope = resolveChannelScope(pl.norm);
    if (!scope) continue;

    const emailMatch = pl.text.match(emailRe);
    if (emailMatch) {
      const email = emailMatch[0].toLowerCase();
      facts.push({
        bucketKey: `contact_email:${scope.key}`,
        category: "contacts",
        categoryLabel: "Contatos Oficiais",
        topic: `E-mail oficial (${scope.label})`,
        severity: "medium",
        recommendation: "Verifique qual e-mail oficial deve ser divulgado para este setor e ajuste os documentos.",
        value: email,
        normalizedValue: email,
        occurrence: makeOccurrence(doc, pl, email, email),
      });
    }

    const phoneMatch = pl.text.match(phoneRe);
    if (phoneMatch) {
      const digits = phoneMatch[0].replace(/\D/g, "").replace(/^55(?=\d{10,11}$)/, "");
      if (digits.length >= 10 && digits.length <= 11) {
        facts.push({
          bucketKey: `contact_phone:${scope.key}`,
          category: "contacts",
          categoryLabel: "Contatos Oficiais",
          topic: `Telefone / WhatsApp oficial (${scope.label})`,
          severity: "medium",
          recommendation: "Confirme o número de telefone/WhatsApp oficial para este canal e padronize na base.",
          value: phoneMatch[0].trim(),
          normalizedValue: digits,
          occurrence: makeOccurrence(doc, pl, phoneMatch[0].trim(), digits),
        });
      }
    }
  }

  return facts;
}

const STRUCTURED_KEY_ALLOWLIST_RE =
  /^(data\s+de\s+inauguracao|inauguracao|previsao\s+de\s+inauguracao|previsao\s+de\s+entrega|endereco|endereco\s+completo|cnpj|razao\s+social|prazo\s+(?:contratual|de\s+locacao|do\s+contrato)|carencia|taxa\s+de\s+transferencia|fundo\s+de\s+promocao|indice\s+de\s+reajuste|reajuste\s+(?:anual|mensal|cdu|locacao|co)|abl|area\s+construida|total\s+de\s+lojas|estacionamento)$/;

function extractStructuredKeyValueFacts(doc: DivergenceDocumentInput, lines: ParsedLine[]): ExtractedFact[] {
  const perKeyInDoc = new Map<string, { displayKey: string; value: string; normValue: string; pl: ParsedLine }[]>();

  for (const pl of lines) {
    // Formato "Chave: Valor" ou "| Chave | Valor |"
    const kvMatch =
      pl.text.match(/^(?:[-•*]\s*)?\*{0,2}([^:*|\n]{3,45})\*{0,2}\s*:\s*(.{2,120})$/) ||
      pl.text.match(/^\|\s*\*{0,2}([^|\n]{3,45})\*{0,2}\s*\|\s*([^|\n]{2,120})\s*\|$/);
    if (!kvMatch) continue;

    const rawKey = kvMatch[1].replace(/\*+/g, "").trim();
    const rawVal = kvMatch[2].replace(/\*+/g, "").trim();
    const normKey = normalizeText(rawKey);
    if (!STRUCTURED_KEY_ALLOWLIST_RE.test(normKey)) continue;
    // Ignora separador de tabela markdown (---)
    if (/^[-:\s]+$/.test(rawVal)) continue;

    const normVal = normalizeText(rawVal).replace(/[.,;]+$/, "");
    if (!normVal || normVal.length < 2) continue;

    const list = perKeyInDoc.get(normKey) ?? [];
    list.push({ displayKey: rawKey, value: rawVal, normValue: normVal, pl });
    perKeyInDoc.set(normKey, list);
  }

  const facts: ExtractedFact[] = [];
  for (const [normKey, entries] of perKeyInDoc.entries()) {
    // Só usa chaves com valor único no documento (evita tabelas de itens distintos)
    const distinctInDoc = new Set(entries.map((e) => e.normValue));
    if (distinctInDoc.size !== 1) continue;
    // Chaves já cobertas pelos extratores especializados de data/índice/métrica
    if (
      /inauguracao|entrega|indice\s+de\s+reajuste|reajuste|abl|area\s+construida/.test(normKey)
    ) {
      continue;
    }

    const entry = entries[0];
    facts.push({
      bucketKey: `kv:${normKey}`,
      category: "structured_field",
      categoryLabel: "Dados Estruturados",
      topic: `Campo "${entry.displayKey}"`,
      severity: "medium",
      recommendation: `Os documentos apresentam valores diferentes para "${entry.displayKey}". Revise e mantenha apenas o valor oficial.`,
      value: entry.value,
      normalizedValue: entry.normValue,
      occurrence: makeOccurrence(doc, entry.pl, entry.value, entry.normValue),
    });
  }

  return facts;
}

/**
 * Avalia divergências entre todos os documentos de uma Base de Conhecimento.
 * Retorna lista ordenada por severidade (`high` antes de `medium`) com arquivo, página e linha exatos.
 */
export function detectKnowledgeDivergences(
  documents: DivergenceDocumentInput[],
): KnowledgeDivergenceReport {
  const validDocs = documents.filter((d) => d.text && d.text.trim().length > 0);
  if (validDocs.length === 0) {
    return { checkedDocsCount: 0, divergences: [] };
  }

  const buckets = new Map<string, ExtractedFact[]>();
  const addFact = (fact: ExtractedFact) => {
    const arr = buckets.get(fact.bucketKey) ?? [];
    // Evita duplicar exatamente o mesmo doc + linha + valor normalizado
    const dup = arr.some(
      (existing) =>
        existing.occurrence.docId === fact.occurrence.docId &&
        existing.occurrence.line === fact.occurrence.line &&
        existing.normalizedValue === fact.normalizedValue,
    );
    if (!dup) {
      arr.push(fact);
      buckets.set(fact.bucketKey, arr);
    }
  };

  for (const doc of validDocs) {
    const lines = parseDocumentLines(doc.text, doc.sourceType);
    if (lines.length === 0) continue;

    for (const f of extractInaugurationFacts(doc, lines)) addFact(f);
    for (const f of extractContractIndexFacts(doc, lines)) addFact(f);
    for (const f of extractMetricFacts(doc, lines)) addFact(f);
    for (const f of extractOperatingHoursFacts(doc, lines)) addFact(f);
    for (const f of extractOfficialContactFacts(doc, lines)) addFact(f);
    for (const f of extractStructuredKeyValueFacts(doc, lines)) addFact(f);
  }

  const divergences: KnowledgeDivergence[] = [];

  for (const [bucketKey, facts] of buckets.entries()) {
    const distinctMap = new Map<string, string>();
    for (const f of facts) {
      if (!distinctMap.has(f.normalizedValue)) {
        distinctMap.set(f.normalizedValue, f.value);
      }
    }

    if (distinctMap.size < 2) continue;

    // Para campos estruturados genéricos (kv:*), só acusa divergência entre documentos distintos
    if (bucketKey.startsWith("kv:")) {
      const distinctDocs = new Set(facts.map((f) => f.occurrence.docId));
      if (distinctDocs.size < 2) continue;
    }

    // Para datas de inauguração, evita falso positivo se uma é apenas o ano contido exatamente na outra
    // (ex.: "2027" e "Setembro/2027" são compatíveis, não contraditórios!)
    if (bucketKey === "inauguration_date") {
      const canonKeys = Array.from(distinctMap.keys());
      const specificYears = new Set(
        canonKeys.filter((k) => k.length > 4).map((k) => k.slice(0, 4)),
      );
      const filteredFacts = facts.filter((f) => {
        if (/^20\d{2}$/.test(f.normalizedValue) && specificYears.has(f.normalizedValue)) {
          return false;
        }
        return true;
      });
      const remainingDistinct = new Map<string, string>();
      for (const f of filteredFacts) {
        if (!remainingDistinct.has(f.normalizedValue)) {
          remainingDistinct.set(f.normalizedValue, f.value);
        }
      }
      if (remainingDistinct.size < 2) continue;

      const sample = filteredFacts[0];
      const distinctValues = Array.from(remainingDistinct.values());
      const docCount = new Set(filteredFacts.map((f) => f.occurrence.docId)).size;
      divergences.push({
        id: bucketKey,
        category: sample.category,
        categoryLabel: sample.categoryLabel,
        severity: sample.severity,
        topic: sample.topic,
        summary: `Encontrados ${distinctValues.length} valores divergentes (${distinctValues.join(" × ")}) em ${docCount} ${docCount === 1 ? "documento" : "documentos"}.`,
        recommendation: sample.recommendation,
        distinctValues,
        occurrences: filteredFacts.map((f) => f.occurrence).slice(0, 12),
      });
      continue;
    }

    const sample = facts[0];
    const distinctValues = Array.from(distinctMap.values());
    const docCount = new Set(facts.map((f) => f.occurrence.docId)).size;

    divergences.push({
      id: bucketKey,
      category: sample.category,
      categoryLabel: sample.categoryLabel,
      severity: sample.severity,
      topic: sample.topic,
      summary: `Encontrados ${distinctValues.length} valores divergentes (${distinctValues.join(" × ")}) em ${docCount} ${docCount === 1 ? "documento" : "documentos"}.`,
      recommendation: sample.recommendation,
      distinctValues,
      occurrences: facts.map((f) => f.occurrence).slice(0, 12),
    });
  }

  divergences.sort((a, b) => {
    if (a.severity !== b.severity) return a.severity === "high" ? -1 : 1;
    return a.topic.localeCompare(b.topic, "pt-BR");
  });

  return {
    checkedDocsCount: validDocs.length,
    divergences,
  };
}
