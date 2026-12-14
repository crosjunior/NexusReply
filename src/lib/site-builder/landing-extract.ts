import "server-only";
import { extractDocumentBuffer, KnowledgeExtractionError } from "@/lib/knowledge/extractors";
import {
  parseCollectionImportText,
  type CollectionImportPreviewResult,
  type TargetImportCollection,
} from "./landing";

const MAX_BYTES = 10 * 1024 * 1024;

/**
 * Extrai coleções (`properties`, `portfolio`, `stats`) de upload XLSX, CSV ou PDF
 * reaproveitando `extractDocumentBuffer` do P1 (`src/lib/knowledge/extractors.ts`).
 */
export async function extractLandingCollectionFromFile(
  fileName: string,
  buffer: Buffer,
  targetCollection: TargetImportCollection,
): Promise<CollectionImportPreviewResult> {
  if (buffer.byteLength > MAX_BYTES) {
    return { targetCollection, items: [], errors: ["Arquivo excede o limite de 10 MB."] };
  }

  try {
    const extracted = await extractDocumentBuffer(fileName, buffer);
    return parseCollectionImportText(extracted.text, targetCollection);
  } catch (err) {
    const msg =
      err instanceof KnowledgeExtractionError
        ? err.message
        : "Não foi possível extrair os dados do arquivo enviado.";
    return { targetCollection, items: [], errors: [msg] };
  }
}
