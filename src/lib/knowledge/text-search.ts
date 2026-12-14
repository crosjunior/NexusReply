/** Busca literal em texto (puro: sem I/O), ignorando maiúsculas e acentos. */

export interface TextMatch {
  /** Número da linha (a partir de 1). */
  line: number;
  /** Trecho da linha ao redor da ocorrência. */
  snippet: string;
  /** Posição da ocorrência dentro de `snippet`. */
  matchStart: number;
  matchEnd: number;
}

const SNIPPET_RADIUS = 90;

/** Normaliza caractere a caractere, guardando a posição original de cada um. */
function normalizeWithMap(text: string): { norm: string; map: number[] } {
  let norm = "";
  const map: number[] = [];
  for (let i = 0; i < text.length; i++) {
    const n = text[i].normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
    for (let k = 0; k < n.length; k++) {
      norm += n[k];
      map.push(i);
    }
  }
  return { norm, map };
}

export function normalizeSearchQuery(query: string): string {
  return normalizeWithMap(query.trim().replace(/\s+/g, " ")).norm;
}

export function findTextMatches(text: string, query: string, maxMatches = 20): TextMatch[] {
  const needle = normalizeSearchQuery(query);
  if (!needle || !text) return [];

  const matches: TextMatch[] = [];
  const lines = text.split(/\r?\n/);
  for (let li = 0; li < lines.length && matches.length < maxMatches; li++) {
    const original = lines[li];
    const { norm, map } = normalizeWithMap(original);
    let from = 0;
    while (matches.length < maxMatches) {
      const idx = norm.indexOf(needle, from);
      if (idx === -1) break;
      const start = map[idx];
      const end = map[idx + needle.length - 1] + 1;

      const sliceStart = Math.max(0, start - SNIPPET_RADIUS);
      const sliceEnd = Math.min(original.length, end + SNIPPET_RADIUS);
      const prefix = sliceStart > 0 ? "…" : "";
      const suffix = sliceEnd < original.length ? "…" : "";
      matches.push({
        line: li + 1,
        snippet: prefix + original.slice(sliceStart, sliceEnd) + suffix,
        matchStart: prefix.length + start - sliceStart,
        matchEnd: prefix.length + end - sliceStart,
      });
      from = idx + needle.length;
    }
  }
  return matches;
}
