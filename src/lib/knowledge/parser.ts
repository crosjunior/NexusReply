import type { DocumentSourceType } from "./types";

export interface ParsedDocumentResult {
  title: string;
  sourceType: DocumentSourceType;
  contentJson: Record<string, unknown>;
  chunks: Array<{
    content: string;
    metadata: Record<string, unknown>;
  }>;
}

const MAX_INLINE_SECTION_CONTENT_CHARS = 150_000;

/**
 * Detecta automaticamente o tipo de fonte a partir da extensão do arquivo.
 */
export function detectDocumentSourceType(fileName: string): DocumentSourceType {
  const ext = fileName.split(".").pop()?.toLowerCase();
  if (ext === "pdf") return "pdf";
  if (ext === "docx" || ext === "doc") return "docx";
  if (ext === "xlsx" || ext === "xls") return "xlsx";
  if (ext === "csv") return "csv";
  if (ext === "md" || ext === "markdown") return "md";
  return "txt";
}

/**
 * Divide textos grandes (ex.: arquivos .md > 1 MB) em fatias seguras por fronteira
 * de parágrafo ou linha para evitar erros 413 (limite de payload de proxy/Server Action).
 */
export function splitTextIntoUploadParts(rawText: string, maxChars = 240_000): string[] {
  const text = rawText.trim();
  if (!text) return [];
  if (text.length <= maxChars) return [text];

  const parts: string[] = [];
  const paragraphs = text.split(/\n\s*\n/);
  let current = "";

  const pushCurrent = () => {
    const trimmed = current.trim();
    if (trimmed) parts.push(trimmed);
    current = "";
  };

  for (const para of paragraphs) {
    if (!para) continue;
    if (para.length > maxChars) {
      // Parágrafo gigante sem linhas em branco: quebra por linha
      pushCurrent();
      const lines = para.split("\n");
      for (const line of lines) {
        if (line.length > maxChars) {
          pushCurrent();
          for (let i = 0; i < line.length; i += maxChars) {
            const slice = line.slice(i, i + maxChars).trim();
            if (slice) parts.push(slice);
          }
        } else if (current.length + line.length + 1 > maxChars) {
          pushCurrent();
          current = line;
        } else {
          current = current ? `${current}\n${line}` : line;
        }
      }
      pushCurrent();
    } else if (current.length + para.length + 2 > maxChars) {
      pushCurrent();
      current = para;
    } else {
      current = current ? `${current}\n\n${para}` : para;
    }
  }

  pushCurrent();
  return parts;
}

/**
 * Converte o contedo bruto ou enviado para uma estrutura limpa em JSON
 * e particiona em trechos (chunks) ideais para recuperao semntica e textual.
 */
export function parseAndChunkContent(
  title: string,
  sourceType: DocumentSourceType,
  rawContent: string,
  extraMeta: Record<string, unknown> = {}
): ParsedDocumentResult {
  // Postgres rejeita o caractere nulo em text/jsonb
  const clean = rawContent.replace(/\u0000/g, "").trim();
  const paragraphs = clean
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);

  const sections: Array<{ heading?: string; text: string }> = [];
  let currentHeading = title;
  let currentBuffer: string[] = [];

  for (const p of paragraphs) {
    const isHeading = p.startsWith("#");
    if (isHeading || (p.length < 60 && p.endsWith(":"))) {
      if (currentBuffer.length > 0) {
        sections.push({ heading: currentHeading, text: currentBuffer.join("\n\n") });
        currentBuffer = [];
      }
      // Só a primeira linha é título: o texto logo abaixo (sem linha em branco) é conteúdo
      const [headingLine, ...rest] = isHeading ? p.split("\n") : [p];
      currentHeading = headingLine.replace(/^#+\s*/, "").replace(/:$/, "").trim();
      const body = rest.join("\n").trim();
      if (body) currentBuffer.push(body);
    } else {
      currentBuffer.push(p);
    }
  }

  if (currentBuffer.length > 0) {
    sections.push({ heading: currentHeading, text: currentBuffer.join("\n\n") });
  }

  // Gera o documento estruturado em JSON (omite texto integral duplicado em arquivos grandes)
  const storeInlineContent = clean.length <= MAX_INLINE_SECTION_CONTENT_CHARS;
  const contentJson = {
    title,
    source_type: sourceType,
    imported_at: new Date().toISOString(),
    total_characters: clean.length,
    total_sections: sections.length,
    metadata: extraMeta,
    sections: sections.map((s, idx) => ({
      index: idx + 1,
      heading: s.heading,
      ...(storeInlineContent ? { content: s.text } : {}),
      word_count: s.text.split(/\s+/).length,
    })),
  };

  // Cria chunks de 400 a 1200 caracteres com sobreposição suave
  const chunks: Array<{ content: string; metadata: Record<string, unknown> }> = [];
  const maxChunk = clean.length > 200_000 ? 1200 : 800;

  for (const s of sections) {
    const text = s.text;
    if (text.length <= maxChunk) {
      chunks.push({
        content: s.heading !== title ? `[${s.heading}]\n${text}` : text,
        metadata: {
          title,
          source_type: sourceType,
          section: s.heading,
          ...extraMeta,
        },
      });
    } else {
      // Divide em subchunks
      // Quebra também por linha (tabelas e listas sem pontuação) e nunca passa de maxChunk por pedaço
      const hardSplit = new RegExp(`[\\s\\S]{1,${maxChunk}}`, "gu");
      const sentences = (text.match(/[^.!?\n]+[.!?\n]*|[.!?\n]+/g) ?? [text]).flatMap((piece) =>
        piece.length > maxChunk ? (piece.match(hardSplit) ?? [piece]) : [piece],
      );
      let buf = "";
      for (const sent of sentences) {
        if ((buf + sent).length > maxChunk && buf.trim().length > 100) {
          chunks.push({
            content: s.heading !== title ? `[${s.heading}]\n${buf.trim()}` : buf.trim(),
            metadata: {
              title,
              source_type: sourceType,
              section: s.heading,
              ...extraMeta,
            },
          });
          buf = sent;
        } else {
          buf += sent;
        }
      }
      if (buf.trim()) {
        chunks.push({
          content: s.heading !== title ? `[${s.heading}]\n${buf.trim()}` : buf.trim(),
          metadata: {
            title,
            source_type: sourceType,
            section: s.heading,
            ...extraMeta,
          },
        });
      }
    }
  }

  if (chunks.length === 0 && clean) {
    chunks.push({
      content: clean.slice(0, 1000),
      metadata: { title, source_type: sourceType, ...extraMeta },
    });
  }

  return {
    title,
    sourceType,
    contentJson,
    chunks,
  };
}

