import type { DiretorioItemRow } from "./types";

const STOPWORDS = new Set([
  "a", "as", "o", "os", "um", "uma", "de", "da", "do", "das", "dos", "em", "no", "na",
  "nos", "nas", "para", "pra", "pro", "por", "com", "sem", "e", "ou", "que", "qual",
  "onde", "fica", "tem", "ter", "aqui", "ai", "voce", "voces", "vcs", "vc", "meu",
  "minha", "loja", "lojas", "piso", "andar", "qualquer", "algum", "alguma", "lugar",
  "consigo", "comprar", "tomar", "achar", "encontrar", "procurando", "existe", "possui",
]);

const SYNONYMS: Record<string, string[]> = {
  remedio: ["farmacia", "drogaria", "medicamento", "drogasil", "pacheco", "raia"],
  remedios: ["farmacia", "drogaria", "medicamento"],
  medicamento: ["farmacia", "drogaria", "remedio"],
  cafe: ["cafeteria", "expresso", "starbucks", "padaria", "lanche", "cafezinho"],
  cafezinho: ["cafeteria", "cafe", "expresso"],
  hamburguer: ["burger", "fast food", "lanche", "sanduiche", "mcdonald", "bk"],
  lanche: ["lanchonete", "fast food", "cafeteria", "burger", "alimentacao"],
  oculos: ["otica", "oticas", "lente", "armacao"],
  roupa: ["moda", "vestuario", "boutique", "confeccao"],
  sapato: ["calcados", "calcado", "tenis", "sapataria"],
  tenis: ["calcados", "esporte", "sapataria"],
  celular: ["telefonia", "eletronicos", "smartphone", "acessorios"],
  filme: ["cinema", "cinemark", "cine", "ingresso"],
  cinema: ["filme", "sessao", "cinemark", "ingresso"],
  comer: ["restaurante", "alimentacao", "praca", "gastronomia", "lanche"],
  almoco: ["restaurante", "alimentacao", "gastronomia"],
  jantar: ["restaurante", "alimentacao", "gastronomia"],
  banco: ["caixa", "loterica", "atm", "financeiro"],
  presente: ["perfumaria", "joalheria", "brinquedos", "floricultura", "chocolates"],
  chocolate: ["chocolateria", "cacau", "kopenhagen", "doceria"],
  cachorro: ["pet", "petshop", "animal"],
  pet: ["petshop", "cachorro", "gato", "animal"],
};

/** Remove acentos, converte para minúsculas e preserva apenas letras, números e espaços. */
export function normalizeSearchText(input: string): string {
  return (input || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function tokenizeSearchText(input: string): string[] {
  const norm = normalizeSearchText(input);
  if (!norm) return [];
  return norm.split(" ").filter((t) => t.length >= 2 && !STOPWORDS.has(t));
}

export function expandQueryTokens(tokens: string[]): string[] {
  const set = new Set<string>(tokens);
  for (const t of tokens) {
    const syns = SYNONYMS[t];
    if (syns) {
      for (const s of syns) set.add(normalizeSearchText(s));
    }
  }
  return Array.from(set);
}

export function levenshteinDistance(a: string, b: string): number {
  if (a === b) return 0;
  const al = a.length;
  const bl = b.length;
  if (al === 0) return bl;
  if (bl === 0) return al;
  const prev = new Array<number>(bl + 1);
  const curr = new Array<number>(bl + 1);
  for (let j = 0; j <= bl; j++) prev[j] = j;
  for (let i = 1; i <= al; i++) {
    curr[0] = i;
    for (let j = 1; j <= bl; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    for (let j = 0; j <= bl; j++) prev[j] = curr[j];
  }
  return prev[bl];
}

function tokenFuzzyMatch(queryToken: string, candidateTokens: string[]): number {
  if (queryToken.length < 3) return 0;
  let best = 0;
  for (const ct of candidateTokens) {
    if (ct.length < 3) continue;
    if (ct === queryToken) return 10;
    if (ct.includes(queryToken) || (queryToken.includes(ct) && ct.length >= 4)) {
      best = Math.max(best, 7);
      continue;
    }
    const maxDist = queryToken.length >= 7 ? 2 : queryToken.length >= 4 ? 1 : 0;
    if (maxDist > 0 && Math.abs(ct.length - queryToken.length) <= maxDist) {
      const dist = levenshteinDistance(queryToken, ct);
      if (dist <= maxDist) {
        best = Math.max(best, dist === 1 ? 6 : 4.5);
      }
    }
  }
  return best;
}

export type DirectorySearchCandidate = Pick<
  DiretorioItemRow,
  "nome" | "categoria" | "subcategoria" | "apelidos_busca" | "palavras_chave" | "descricao_curta"
>;

export function scoreDirectoryItem(query: string, item: DirectorySearchCandidate): number {
  const normQuery = normalizeSearchText(query);
  if (!normQuery) return 0;

  const nomeNorm = normalizeSearchText(item.nome);
  const apelidosNorm = (item.apelidos_busca ?? []).map(normalizeSearchText).filter(Boolean);
  const kwNorm = (item.palavras_chave ?? []).map(normalizeSearchText).filter(Boolean);
  const catNorm = normalizeSearchText([item.categoria, item.subcategoria].filter(Boolean).join(" "));
  const descNorm = normalizeSearchText(item.descricao_curta ?? "");

  let score = 0;
  if (nomeNorm && normQuery.includes(nomeNorm)) score += 30;
  for (const ap of apelidosNorm) {
    if (ap && normQuery.includes(ap)) score += 26;
  }

  const rawTokens = tokenizeSearchText(query);
  const expandedTokens = expandQueryTokens(rawTokens);

  const nomeTokens = nomeNorm.split(" ").filter(Boolean);
  const apelidoTokens = apelidosNorm.flatMap((a) => a.split(" ").filter(Boolean));
  const kwTokens = kwNorm.flatMap((k) => k.split(" ").filter(Boolean));
  const catTokens = catNorm.split(" ").filter(Boolean);
  const descTokens = descNorm.split(" ").filter(Boolean);

  for (const qt of rawTokens) {
    score += tokenFuzzyMatch(qt, nomeTokens) * 2.2;
    score += tokenFuzzyMatch(qt, apelidoTokens) * 2.0;
    score += tokenFuzzyMatch(qt, kwTokens) * 1.6;
    score += tokenFuzzyMatch(qt, catTokens) * 1.2;
    score += tokenFuzzyMatch(qt, descTokens) * 0.5;
  }

  // Sinônimos expandidos só pontuam em palavras-chave, categoria e nome
  for (const syn of expandedTokens) {
    if (rawTokens.includes(syn)) continue;
    for (const kt of kwNorm) {
      if (kt.includes(syn) || syn.includes(kt)) score += 8;
    }
    if (catNorm && (catNorm.includes(syn) || syn.includes(catNorm))) score += 7;
    if (nomeNorm && nomeNorm.includes(syn)) score += 6;
  }

  // Bônus por bigramas concatenados (ex: "burguer kin" vs "burger king", "macdonals" vs "mcdonalds")
  const compactQuery = rawTokens.join("");
  const compactNome = nomeNorm.replace(/\s+/g, "");
  if (compactQuery.length >= 5 && compactNome.length >= 5) {
    if (compactNome.includes(compactQuery) || compactQuery.includes(compactNome)) {
      score += 18;
    } else {
      const dist = levenshteinDistance(compactQuery, compactNome);
      if (dist <= 3) score += Math.max(8, 18 - dist * 3);
    }
  }
  for (const ap of apelidosNorm) {
    const compactAp = ap.replace(/\s+/g, "");
    if (compactAp.length >= 4 && compactQuery.length >= 4) {
      const dist = levenshteinDistance(compactQuery, compactAp);
      if (dist <= 2) score += Math.max(8, 16 - dist * 3);
    }
  }

  return score;
}

export function searchDirectoryItems<T extends DirectorySearchCandidate>(
  items: T[],
  query: string,
  limit = 6,
): T[] {
  const scored = items
    .map((item) => ({ item, score: scoreDirectoryItem(query, item) }))
    .filter((entry) => entry.score >= 6)
    .sort((a, b) => b.score - a.score);

  return scored.slice(0, limit).map((s) => s.item);
}
