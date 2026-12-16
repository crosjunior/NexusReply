import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import {
  filterAgentsCoveringAreas,
  selectActiveAgentFromList,
  type AgentRow,
} from "./agent-service";
import { getVersionStatus, normalizeAgentAreas, type AgentVersion } from "../agents/types";

function makeAgent(overrides: Partial<AgentRow>): AgentRow {
  return {
    id: overrides.id ?? "ag-1",
    workspace_id: "ws-1",
    name: overrides.name ?? "Agente",
    role: overrides.role ?? null,
    target_audience: null,
    tone_of_voice: "consultative",
    primary_objective: "hybrid",
    objective_description: null,
    instructions: "",
    knowledge_base_ids: [],
    channels: overrides.channels ?? ["whatsapp", "instagram"],
    calendar_connection_id: null,
    area: overrides.area ?? "commercial",
    areas: overrides.areas ?? ["commercial"],
    papel: overrides.papel ?? "especialista_intencao",
    is_default_orchestrator: overrides.is_default_orchestrator ?? false,
    guardrails: overrides.guardrails ?? {},
    status: overrides.status ?? "active",
    created_at: "2026-01-01T00:00:00.000Z",
  };
}

describe("selectActiveAgentFromList e agentes multi-área", () => {
  const defaultOrch = makeAgent({
    id: "orch-default",
    name: "Orquestrador Padrão",
    papel: "orquestrador",
    is_default_orchestrator: true,
    areas: ["commercial", "relationship", "public"],
  });
  const secondaryOrch = makeAgent({
    id: "orch-2",
    name: "Orquestrador Alternativo",
    papel: "orquestrador",
    is_default_orchestrator: false,
    areas: ["commercial", "relationship"],
  });
  const multiAreaSpecialist = makeAgent({
    id: "spec-multi",
    name: "Especialista Comercial + Relacionamento",
    areas: ["commercial", "relationship"],
    area: "commercial",
  });
  const publicSpecialist = makeAgent({
    id: "spec-pub",
    name: "Concierge Visitantes",
    areas: ["public"],
    area: "public",
  });
  const pausedSpecialist = makeAgent({
    id: "spec-paused",
    name: "Especialista Pausado",
    areas: ["relationship"],
    status: "paused",
  });

  const roster = [defaultOrch, secondaryOrch, multiAreaSpecialist, publicSpecialist, pausedSpecialist];

  it("obriga uso do Orquestrador Padrão quando o canal atende mais de 1 área (mesmo se houver preferredAgentId)", () => {
    const picked = selectActiveAgentFromList(roster, "whatsapp", {
      preferredAgentId: "spec-multi",
      area: "commercial",
      areas: ["commercial", "relationship"],
    });
    expect(picked?.id).toBe("orch-default");
  });

  it("encontra todos os agentes ativos cujas áreas cobrem as áreas do canal multi-área", () => {
    const matched = filterAgentsCoveringAreas(roster, "whatsapp", ["relationship", "public"]);
    expect(matched.map((a) => a.id)).toEqual(["spec-multi", "spec-pub"]);
  });

  it("em canal de área única, encontra agente multi-área que inclui a área secundária", () => {
    const picked = selectActiveAgentFromList(roster, "whatsapp", {
      area: "relationship",
      areas: ["relationship"],
    });
    expect(picked?.id).toBe("spec-multi");
  });

  it("em canal de área única, respeita preferredAgentId explícito quando ativo", () => {
    const picked = selectActiveAgentFromList(roster, "whatsapp", {
      preferredAgentId: "spec-pub",
      area: "commercial",
      areas: ["commercial"],
    });
    expect(picked?.id).toBe("spec-pub");
  });

  it("normaliza áreas de agente sem duplicatas e identifica versões pendentes de publicação", () => {
    expect(normalizeAgentAreas(["commercial", "relationship", "commercial", "invalida"])).toEqual([
      "commercial",
      "relationship",
    ]);
    expect(normalizeAgentAreas([], "public")).toEqual(["public"]);

    const pendingVer: AgentVersion = {
      version: 2,
      name: "Orquestrador",
      tone_of_voice: "consultative",
      primary_objective: "hybrid",
      instructions: "v2",
      knowledge_base_ids: [],
      channels: ["whatsapp"],
      published_at: null,
      created_at: "2026-01-02T00:00:00.000Z",
      status: "pending",
      is_active: false,
    };
    expect(getVersionStatus(pendingVer)).toBe("pending");
  });
});
