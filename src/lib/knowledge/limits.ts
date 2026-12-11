/** Regras de limite de fontes e de arquivamento (puro: usado no servidor e no navegador). */

export const KNOWLEDGE_RESTORE_DAYS = 30;
export const MAX_KNOWLEDGE_FILE_BYTES = 5 * 1024 * 1024;

const DAY_MS = 86_400_000;

export function knowledgeLimitMessage(current: number, max: number): string {
  return `Esta base já tem ${current} de ${max} fontes de conhecimento. Para adicionar novas, exclua fontes que não usa mais ou crie outra base.`;
}

/** Bases arquivadas antes desta data não podem mais ser restauradas. */
export function knowledgeArchiveCutoff(now = Date.now()): string {
  return new Date(now - KNOWLEDGE_RESTORE_DAYS * DAY_MS).toISOString();
}

export function daysLeftToRestore(archivedAt: string, now = Date.now()): number {
  const expiresAt = new Date(archivedAt).getTime() + KNOWLEDGE_RESTORE_DAYS * DAY_MS;
  return Math.max(0, Math.ceil((expiresAt - now) / DAY_MS));
}
