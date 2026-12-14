import type { ServiceArea } from "./areas";
import type { Impact, Urgency } from "./sla";

export interface RoutableQueue {
  id: string;
  name: string;
  area?: string | null;
  description?: string | null;
  responsible_user_id?: string | null;
  responsible_name?: string | null;
}

interface RoutingRule {
  key: string;
  category: string;
  defaultArea: ServiceArea;
  queueMatchers: string[];
  keywords: string[];
}

const ROUTING_RULES: RoutingRule[] = [
  {
    key: "eletrica",
    category: "Elétrica",
    defaultArea: "relationship",
    queueMatchers: ["eletric", "energia"],
    keywords: [
      "eletric", "energia", "luz", "lampada", "lâmpada", "tomada", "disjuntor",
      "curto", "quadro de energia", "fiacao", "fiação", "apagao", "apagão",
      "iluminacao", "iluminação", "voltagem", "220v", "110v", "transformador", "rele", "relé",
    ],
  },
  {
    key: "hidraulica",
    category: "Hidráulica & Encanamento",
    defaultArea: "relationship",
    queueMatchers: ["hidraul", "encanament", "encanador"],
    keywords: [
      "hidraul", "encanament", "encanador", "cano", "agua", "água", "vazamento",
      "vazando", "esgoto", "torneira", "pia", "vaso", "descarga", "ralo",
      "entupiment", "entupido", "infiltrac", "infiltraç", "caixa d", "registro", "goteira",
    ],
  },
  {
    key: "bombeiros",
    category: "Bombeiros & Segurança",
    defaultArea: "relationship",
    queueMatchers: ["bombeir", "seguranc", "brigada"],
    keywords: [
      "bombeir", "brigada", "incendio", "incêndio", "fumaca", "fumaça", "fogo",
      "extintor", "alarme", "sprinkler", "emergencia", "emergência", "seguranca",
      "segurança", "evacuac", "avcb", "alvara", "alvará", "cheiro de gas", "vazamento de gas",
    ],
  },
  {
    key: "manutencao",
    category: "Manutenção Predial",
    defaultArea: "relationship",
    queueMatchers: ["manutenc", "predial", "infra"],
    keywords: [
      "manutenc", "manutenç", "ar-condicionado", "ar condicionado", "climatiz",
      "elevador", "escada rolante", "porta", "fechadura", "vidro", "parede",
      "teto", "gesso", "piso", "pintura", "reparo", "conserto", "infraestrutura", "limpeza",
    ],
  },
  {
    key: "logistica",
    category: "Logística & Docas",
    defaultArea: "relationship",
    queueMatchers: ["logist", "doca"],
    keywords: [
      "logist", "doca", "carga", "descarga", "entrega", "caminhao", "caminhão",
      "fornecedor", "estacionamento de carga", "frete", "mercadoria", "descarregar",
    ],
  },
  {
    key: "comercial",
    category: "Comercial & Locação",
    defaultArea: "commercial",
    queueMatchers: ["comercial", "locac", "venda"],
    keywords: [
      "locac", "locaç", "alugar", "aluguel", "comprar", "loja disponivel",
      "espaco", "espaço", "quiosque", "stand", "orcamento", "orçamento", "proposta", "visita tecnica",
    ],
  },
  {
    key: "relacionamento",
    category: "Relacionamento B2B",
    defaultArea: "relationship",
    queueMatchers: ["relacionamento", "b2b", "cliente", "suporte", "lojista"],
    keywords: [
      "boleto", "fatura", "contrato", "aditivo", "cliente b2b", "parceiro", "suporte",
      "cobranca", "cobrança", "nota fiscal", "autorizacao", "autorização", "lojista", "condomino",
      "condomínio", "condominio",
    ],
  },
  {
    key: "visitantes",
    category: "Visitantes & Público Geral",
    defaultArea: "public",
    queueMatchers: ["visitante", "publico", "geral"],
    keywords: [
      "horario", "horário", "endereco", "endereço", "evento", "promocao",
      "promoção", "cinema", "alimentacao", "alimentação", "achados e perdidos",
    ],
  },
];

function normalizeText(raw: string): string {
  return raw
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

export interface ClassifiedTicketRoute {
  queue: RoutableQueue | null;
  category: string;
  area: ServiceArea;
  matchedRule: string | null;
}

/**
 * Classifica o assunto/descrição do chamado e seleciona automaticamente a fila técnica
 * cadastrada mais adequada no workspace (Elétrica, Hidráulica, Bombeiros, Manutenção, Logística, etc.).
 */
export function classifyTicketQueue(
  subject: string,
  description: string | null | undefined,
  queues: RoutableQueue[],
): ClassifiedTicketRoute {
  const text = normalizeText(`${subject} ${description ?? ""}`);

  let bestRule: RoutingRule | null = null;
  let bestScore = 0;

  for (const rule of ROUTING_RULES) {
    let score = 0;
    for (const kw of rule.keywords) {
      if (text.includes(normalizeText(kw))) score++;
    }
    if (score > bestScore) {
      bestScore = score;
      bestRule = rule;
    }
  }

  if (bestRule && bestScore > 0) {
    const matchedQueue =
      queues.find((q) => {
        const qName = normalizeText(q.name);
        return bestRule!.queueMatchers.some((m) => qName.includes(m));
      }) ?? null;

    const area: ServiceArea =
      matchedQueue?.area === "commercial" || matchedQueue?.area === "relationship" || matchedQueue?.area === "public"
        ? matchedQueue.area
        : bestRule.defaultArea;

    return {
      queue: matchedQueue,
      category: bestRule.category,
      area,
      matchedRule: bestRule.key,
    };
  }

  const fallbackQueue =
    queues.find((q) => normalizeText(q.name).includes("relacionamento")) ??
    queues[0] ??
    null;

  return {
    queue: fallbackQueue,
    category: "Atendimento Geral",
    area:
      fallbackQueue?.area === "commercial" || fallbackQueue?.area === "relationship" || fallbackQueue?.area === "public"
        ? fallbackQueue.area
        : "relationship",
    matchedRule: null,
  };
}

export interface ParsedOpenTicketCommand {
  subject: string;
  description: string;
  impact: Impact;
  urgency: Urgency;
  cleanReply: string;
}

const VALID_IMPACTS: Impact[] = ["individual", "group", "company", "service_down"];
const VALID_URGENCIES: Urgency[] = ["low", "medium", "high", "critical"];

/**
 * Extrai comando oculto [[OPEN_TICKET:Assunto|Descrição|impact|urgency]] da resposta da IA.
 */
export function parseOpenTicketTag(reply: string): ParsedOpenTicketCommand | null {
  const match = reply.match(/\[\[OPEN_TICKET:([^|\]]+)\|([^|\]]*)(?:\|([^|\]]*))?(?:\|([^\]]*))?\]\]/i);
  if (!match) return null;

  const subject = match[1].trim().slice(0, 200);
  const description = match[2].trim().slice(0, 4000);
  const rawImpact = (match[3] ?? "").trim().toLowerCase() as Impact;
  const rawUrgency = (match[4] ?? "").trim().toLowerCase() as Urgency;

  const impact: Impact = VALID_IMPACTS.includes(rawImpact) ? rawImpact : "individual";
  const urgency: Urgency = VALID_URGENCIES.includes(rawUrgency) ? rawUrgency : "medium";
  const cleanReply = reply.replace(match[0], "").replace(/\n{3,}/g, "\n\n").trim();

  if (!subject) return null;
  return { subject, description, impact, urgency, cleanReply };
}
