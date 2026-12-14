import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import {
  ACTIONS,
  ALL_RESOURCES,
  PROFILES,
  can,
  normalizeProfile,
  wouldRemoveLastAdmin,
  type AccessProfile,
  type Action,
  type Resource,
} from "./rbac";
import { maskSecrets } from "./audit";
import { canAccessEmpreendimento, resolveCmsEffectiveRole } from "../cms/permissions";

type LegacyProfile =
  | "administrador"
  | "diretor"
  | "gestor"
  | "supervisor"
  | "coordenador"
  | "analista"
  | "atendente";

const LEGACY_PROFILES: LegacyProfile[] = [
  "administrador",
  "diretor",
  "gestor",
  "supervisor",
  "coordenador",
  "analista",
  "atendente",
];

/**
 * Tabela de caracterização exaustiva capturada ANTES da evolução P6.
 * Cada entrada representa exatamente quais ações de [A, C, R, U, D, P, E]
 * `can(profile, resource, action)` devolve como `true`.
 * Qualquer alteração acidental nos 7 perfis atuais falha imediatamente.
 */
const EXPECTED_LEGACY_CAN: Record<Resource, Record<LegacyProfile, string>> = {
  company_profile: { administrador: "ACRUD", diretor: "R", gestor: "R", supervisor: "R", coordenador: "R", analista: "R", atendente: "R" },
  brand:           { administrador: "ACRUDP", diretor: "RP", gestor: "R", supervisor: "R", coordenador: "R", analista: "R", atendente: "" },
  teams:           { administrador: "ACRUD", diretor: "R", gestor: "ACRU", supervisor: "CRU", coordenador: "CRU", analista: "R", atendente: "R" },
  users:           { administrador: "ACRUD", diretor: "R", gestor: "CRU", supervisor: "RU", coordenador: "RU", analista: "R", atendente: "R" },
  profiles:        { administrador: "ACRUDP", diretor: "R", gestor: "R", supervisor: "R", coordenador: "R", analista: "R", atendente: "" },
  plan:            { administrador: "ACRUD", diretor: "R", gestor: "R", supervisor: "R", coordenador: "R", analista: "R", atendente: "" },
  security:        { administrador: "ACRUDP", diretor: "RP", gestor: "R", supervisor: "", coordenador: "", analista: "R", atendente: "R" },
  privacy:         { administrador: "ACRUDP", diretor: "RP", gestor: "R", supervisor: "R", coordenador: "R", analista: "R", atendente: "" },
  audit:           { administrador: "RE", diretor: "RE", gestor: "RE", supervisor: "R", coordenador: "R", analista: "R", atendente: "" },
  contacts:        { administrador: "ACRUDE", diretor: "RE", gestor: "ACRUE", supervisor: "CRU", coordenador: "CRU", analista: "CRU", atendente: "CRU" },
  companies:       { administrador: "ACRUDE", diretor: "RE", gestor: "ACRUE", supervisor: "CRU", coordenador: "CRU", analista: "CRU", atendente: "RU" },
  deals:           { administrador: "ACRUDE", diretor: "REP", gestor: "ACRUE", supervisor: "CRU", coordenador: "CRU", analista: "CRU", atendente: "RU" },
  pipelines:       { administrador: "ACRUDP", diretor: "RP", gestor: "ACRUP", supervisor: "RU", coordenador: "RU", analista: "R", atendente: "R" },
  products:        { administrador: "ACRUDE", diretor: "RE", gestor: "ACRUE", supervisor: "RU", coordenador: "RU", analista: "RU", atendente: "R" },
  activities:      { administrador: "ACRUDE", diretor: "RE", gestor: "ACRUE", supervisor: "CRU", coordenador: "CRU", analista: "CRU", atendente: "CRU" },
  imports:         { administrador: "ACRUDE", diretor: "RE", gestor: "CRUE", supervisor: "CRU", coordenador: "CRU", analista: "CRU", atendente: "" },
  exports:         { administrador: "ACRUDE", diretor: "REP", gestor: "CRE", supervisor: "E", coordenador: "E", analista: "E", atendente: "" },
  channels:        { administrador: "ACRUDP", diretor: "R", gestor: "ACRU", supervisor: "RU", coordenador: "RU", analista: "R", atendente: "R" },
  conversations:   { administrador: "ACRUDE", diretor: "RE", gestor: "ACRUE", supervisor: "ACRU", coordenador: "ACRU", analista: "RU", atendente: "RU" },
  tickets:         { administrador: "ACRUDE", diretor: "RE", gestor: "ACRUE", supervisor: "ACRU", coordenador: "ACRU", analista: "CRU", atendente: "CRU" },
  sla:             { administrador: "ACRUDP", diretor: "RP", gestor: "ACRUP", supervisor: "RU", coordenador: "RU", analista: "R", atendente: "R" },
  knowledge:       { administrador: "ACRUDP", diretor: "RP", gestor: "ACRUP", supervisor: "CRU", coordenador: "CRU", analista: "CRU", atendente: "R" },
  flows:           { administrador: "ACRUDP", diretor: "RP", gestor: "ACRUP", supervisor: "CRU", coordenador: "CRU", analista: "CRU", atendente: "R" },
  agents:          { administrador: "ACRUDP", diretor: "RP", gestor: "ACRUP", supervisor: "CRU", coordenador: "CRU", analista: "CRU", atendente: "R" },
  automations:     { administrador: "ACRUDP", diretor: "RP", gestor: "ACRUP", supervisor: "CRU", coordenador: "CRU", analista: "CRU", atendente: "R" },
  lead_intelligence:{ administrador: "ACRUDP", diretor: "RP", gestor: "ACRUP", supervisor: "R", coordenador: "R", analista: "RU", atendente: "R" },
  custom_fields:   { administrador: "ACRUDP", diretor: "RP", gestor: "ACRUP", supervisor: "RU", coordenador: "RU", analista: "RU", atendente: "R" },
  reports:         { administrador: "ACRUDE", diretor: "RE", gestor: "ACRUE", supervisor: "CRUE", coordenador: "CRUE", analista: "CRUE", atendente: "R" },
  cms:             { administrador: "ACRUDP", diretor: "RP", gestor: "ACRUP", supervisor: "CRU", coordenador: "CRU", analista: "CRU", atendente: "R" },
};

describe("caracterização exaustiva da matriz RBAC (7 perfis × 29 recursos × 7 ações)", () => {
  it("cobre exatamente 29 recursos e 7 ações", () => {
    expect(ALL_RESOURCES).toHaveLength(29);
    expect(ACTIONS.map((a) => a.key)).toEqual(["A", "C", "R", "U", "D", "P", "E"]);
    expect(PROFILES.length).toBeGreaterThanOrEqual(7);
  });

  it("mantém decisões idênticas de can() para todos os 7 perfis atuais", () => {
    const allActions: Action[] = ["A", "C", "R", "U", "D", "P", "E"];
    for (const resource of ALL_RESOURCES) {
      for (const profile of LEGACY_PROFILES) {
        const expected = EXPECTED_LEGACY_CAN[resource][profile];
        for (const action of allActions) {
          const actual = can(profile as AccessProfile, resource, action);
          const shouldAllow = expected.includes(action);
          expect(actual, `${profile} -> ${resource}:${action}`).toBe(shouldAllow);
        }
      }
    }
  });

  it("preserva normalizeProfile e fallback de papéis legados", () => {
    for (const p of LEGACY_PROFILES) {
      expect(normalizeProfile(p)).toBe(p);
      expect(normalizeProfile(`  ${p.toUpperCase()} `)).toBe(p);
    }
    expect(normalizeProfile(null, "agent")).toBe("atendente");
    expect(normalizeProfile(null, "owner")).toBe("administrador");
    expect(normalizeProfile(undefined, undefined)).toBe("administrador");
  });

  it("impede remover, suspender ou rebaixar o último administrador ativo", () => {
    const singleAdmin = [
      { user_id: "u1", access_profile: "administrador", status: "active" },
      { user_id: "u2", access_profile: "gestor", status: "active" },
    ];
    expect(wouldRemoveLastAdmin(singleAdmin, "u1", { access_profile: "diretor" })).toBe(true);
    expect(wouldRemoveLastAdmin(singleAdmin, "u1", { status: "suspended" })).toBe(true);
    expect(wouldRemoveLastAdmin(singleAdmin, "u1", { removing: true })).toBe(true);
    expect(wouldRemoveLastAdmin(singleAdmin, "u2", { removing: true })).toBe(false);

    const twoAdmins = [...singleAdmin, { user_id: "u3", access_profile: "administrador", status: "active" }];
    expect(wouldRemoveLastAdmin(twoAdmins, "u1", { access_profile: "atendente" })).toBe(false);
  });

  it("mascara segredos recursivamente em audit.maskSecrets", () => {
    const masked = maskSecrets({
      access_token_enc: "enc-123",
      password: "secret",
      nested: {
        api_key: "key-abc",
        refresh_token: "ref-xyz",
        safeField: "ok",
      },
      items: [{ token: "t1" }, { label: "normal" }],
    }) as Record<string, unknown>;

    expect(masked.access_token_enc).toBe("••••••");
    expect(masked.password).toBe("••••••");
    expect((masked.nested as Record<string, unknown>).api_key).toBe("••••••");
    expect((masked.nested as Record<string, unknown>).refresh_token).toBe("••••••");
    expect((masked.nested as Record<string, unknown>).safeField).toBe("ok");
    expect(((masked.items as Array<Record<string, unknown>>)[0]).token).toBe("••••••");
    expect(((masked.items as Array<Record<string, unknown>>)[1]).label).toBe("normal");
    expect(maskSecrets(undefined)).toBeNull();
  });
});

const VISUALIZADOR_BLOCKED_RESOURCES: Resource[] = [
  "brand",
  "users",
  "profiles",
  "plan",
  "security",
  "privacy",
  "audit",
  "exports",
];

describe("perfil visualizador (P6)", () => {
  it("está registrado em PROFILES e é preservado por normalizeProfile", () => {
    expect(PROFILES.some((p) => p.key === "visualizador")).toBe(true);
    expect(normalizeProfile("visualizador")).toBe("visualizador");
    expect(normalizeProfile("VISUALIZADOR")).toBe("visualizador");
  });

  it("permite apenas leitura (R) nos recursos operacionais e bloqueia todas as ações de escrita/exportação", () => {
    const writeActions: Action[] = ["A", "C", "U", "D", "P", "E"];
    for (const resource of ALL_RESOURCES) {
      for (const action of writeActions) {
        expect(can("visualizador", resource, action), `visualizador -> ${resource}:${action}`).toBe(false);
      }
      const expectedRead = !VISUALIZADOR_BLOCKED_RESOURCES.includes(resource);
      expect(can("visualizador", resource, "R"), `visualizador -> ${resource}:R`).toBe(expectedRead);
    }
  });

  it("nunca converte visualizador ou isReadOnlyGroupViewer em editor_conteudo no CMS", () => {
    const r1 = resolveCmsEffectiveRole({ accessProfile: "visualizador", cmsPapelDb: "editor_conteudo" });
    expect(r1).toEqual({ cmsPapel: "visualizador", isReadOnly: true });

    const r2 = resolveCmsEffectiveRole({ isReadOnlyGroupViewer: true, accessProfile: "administrador" });
    expect(r2).toEqual({ cmsPapel: "visualizador", isReadOnly: true });

    expect(canAccessEmpreendimento({ cmsPapel: "visualizador", empreendimentosPermitidos: [] }, "emp-1")).toBe(true);
  });
});
