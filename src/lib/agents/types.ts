import { SERVICE_AREAS, normalizeArea, type ServiceArea } from "@/lib/crm/areas";
import type {
  AgentConversationPolicy,
  AgentKnowledgeBasePolicy,
} from "./conversation-policy";

export type AgentPapel = "atendimento_unidade" | "especialista_intencao" | "orquestrador";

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
