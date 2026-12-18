import { SERVICE_AREAS, normalizeArea, type ServiceArea } from "@/lib/crm/areas";
import type {
  AgentConversationPolicy,
  AgentKnowledgeBasePolicy,
} from "./conversation-policy";

export type AgentPapel = "atendimento_unidade" | "especialista_intencao" | "orquestrador";

export type AgentModoOperacao =
  | "visitante"
  | "comercial_agendamento"
  | "suporte_chamados"
  | "hibrido";

export const AGENT_MODOS_OPERACAO: readonly AgentModoOperacao[] = [
  "visitante",
  "comercial_agendamento",
  "suporte_chamados",
  "hibrido",
] as const;

export const AGENT_MODO_OPERACAO_LABELS: Record<AgentModoOperacao, string> = {
  visitante: "Visitante (SAC / Informações)",
  comercial_agendamento: "Comercial & Agendamento",
  suporte_chamados: "Suporte & Chamados",
  hibrido: "Híbrido (Multi-fluxo)",
};

export const MAX_AGENT_LINKED_CHANNELS = 5;

export function normalizeAgentModoOperacao(raw?: unknown): AgentModoOperacao {
  if (
    raw === "visitante" ||
    raw === "comercial_agendamento" ||
    raw === "suporte_chamados" ||
    raw === "hibrido"
  ) {
    return raw;
  }
  return "visitante";
}

export function validateLinkedChannels(
  rawChannels?: readonly string[] | null,
): { ok: true; channels: string[] } | { ok: false; error: string } {
  const cleaned = Array.from(
    new Set(
      (Array.isArray(rawChannels) ? rawChannels : [])
        .map((c) => String(c ?? "").trim())
        .filter(Boolean),
    ),
  );
  if (cleaned.length > MAX_AGENT_LINKED_CHANNELS) {
    return {
      ok: false,
      error: `Cada agente pode ter no máximo ${MAX_AGENT_LINKED_CHANNELS} canais vinculados.`,
    };
  }
  return { ok: true, channels: cleaned };
}

export type AgentChannel = "whatsapp" | "instagram" | "webchat";

export const AGENT_CHANNELS: readonly AgentChannel[] = ["whatsapp", "instagram", "webchat"] as const;

export const AGENT_CHANNEL_LABELS: Record<AgentChannel, string> = {
  whatsapp: "WhatsApp",
  instagram: "Instagram Direct",
  webchat: "Chatbot do Site",
};

export function normalizeAgentChannels(raw?: unknown): AgentChannel[] {
  const out: AgentChannel[] = [];
  if (Array.isArray(raw)) {
    for (const item of raw) {
      const normalized =
        item === "site" || item === "chatbot"
          ? "webchat"
          : item === "whatsapp" || item === "instagram" || item === "webchat"
            ? item
            : null;
      if (normalized && !out.includes(normalized)) {
        out.push(normalized);
      }
    }
  }
  return out.length > 0 ? out : ["instagram", "whatsapp", "webchat"];
}

export function agentSupportsChannel(
  agentChannels: readonly string[] | null | undefined,
  channel: AgentChannel,
): boolean {
  if (!Array.isArray(agentChannels) || agentChannels.length === 0) {
    return true;
  }
  return agentChannels.some((ch) => {
    if (ch === "site" || ch === "chatbot") return channel === "webchat";
    return ch === channel;
  });
}

export type AgentVersionStatus = "active" | "pending" | "archived";

export interface AgentVersion {
  version: number;
  name: string;
  role?: string | null;
  target_audience?: string | null;
  tone_of_voice: string;
  primary_objective: string;
  objective_description?: string | null;
  instructions: string;
  knowledge_base_ids: string[];
  channels: string[];
  calendar_connection_id?: string | null;
  areas?: ServiceArea[];
  papel?: AgentPapel | null;
  empreendimentos_atendidos?: string[];
  modo_operacao?: AgentModoOperacao;
  exige_autenticacao_chamados?: boolean;
  canais_vinculados?: string[];
  guardrails?: Record<string, unknown>;
  change_summary?: string;
  published_at: string | null;
  created_at: string;
  created_by?: string | null;
  published_by?: string | null;
  status?: AgentVersionStatus;
  is_active: boolean;
}

export interface AgentGuardrails {
  handoff_keywords?: string[];
  protect_pricing?: boolean;
  knowledgeBase?: Partial<AgentKnowledgeBasePolicy>;
  conversation_policy?: Partial<AgentConversationPolicy>;
  conversationPolicy?: Record<string, unknown>;
  area?: ServiceArea;
  areas?: ServiceArea[];
  versions?: AgentVersion[];
  active_version?: number;
  draft?: Partial<AgentVersion> | null;
  [key: string]: unknown;
}

export interface AgentData {
  id: string;
  workspace_id: string;
  name: string;
  role: string | null;
  avatar_url: string | null;
  target_audience: string | null;
  tone_of_voice: string | null;
  primary_objective: string | null;
  objective_description: string | null;
  instructions: string | null;
  knowledge_base_ids: string[];
  channels: string[];
  calendar_connection_id: string | null;
  area?: string | null;
  areas?: string[] | null;
  papel?: string | null;
  is_default_orchestrator?: boolean;
  empreendimentos_atendidos?: string[];
  modo_operacao?: AgentModoOperacao;
  exige_autenticacao_chamados?: boolean;
  canais_vinculados?: string[];
  guardrails: AgentGuardrails;
  status: "active" | "paused";
  created_at: string;
  updated_at: string;
}

export function normalizeAgentAreas(
  rawAreas?: unknown,
  fallbackArea?: unknown,
  guardrailsArea?: unknown,
): ServiceArea[] {
  const valid = new Set<string>(SERVICE_AREAS);
  const out: ServiceArea[] = [];

  if (Array.isArray(rawAreas)) {
    for (const item of rawAreas) {
      if (typeof item === "string" && valid.has(item) && !out.includes(item as ServiceArea)) {
        out.push(item as ServiceArea);
      }
    }
  }

  if (out.length === 0) {
    const single =
      (typeof fallbackArea === "string" && valid.has(fallbackArea) && fallbackArea) ||
      (typeof guardrailsArea === "string" && valid.has(guardrailsArea) && guardrailsArea) ||
      null;
    out.push(normalizeArea(single));
  }

  return out;
}

export function normalizeAgentPapel(raw?: unknown): AgentPapel {
  if (raw === "orquestrador" || raw === "atendimento_unidade" || raw === "especialista_intencao") {
    return raw;
  }
  return "especialista_intencao";
}

export function getVersionStatus(v: AgentVersion): AgentVersionStatus {
  if (v.is_active) return "active";
  if (v.status === "pending" || !v.published_at) return "pending";
  return "archived";
}
