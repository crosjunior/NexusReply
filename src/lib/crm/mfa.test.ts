import { describe, expect, it } from "vitest";
import { hasVerifiedTotpFactor, shouldChallengeMfa, shouldRequireMfaEnrollment } from "./mfa";
import { PROFILES } from "./rbac";

describe("regras puras de MFA TOTP (P6)", () => {
  it("shouldChallengeMfa exige código SOMENTE quando nextLevel === 'aal2' e currentLevel === 'aal1'", () => {
    expect(shouldChallengeMfa(null)).toBe(false);
    expect(shouldChallengeMfa(undefined)).toBe(false);
    expect(shouldChallengeMfa({ currentLevel: "aal1", nextLevel: "aal1" })).toBe(false);
    expect(shouldChallengeMfa({ currentLevel: "aal2", nextLevel: "aal2" })).toBe(false);
    expect(shouldChallengeMfa({ currentLevel: "aal1", nextLevel: "aal2" })).toBe(true);
  });

  it("hasVerifiedTotpFactor reconhece apenas fatores TOTP verificados", () => {
    expect(hasVerifiedTotpFactor(null)).toBe(false);
    expect(hasVerifiedTotpFactor({ totp: [], all: [{ factor_type: "totp", status: "unverified" }] })).toBe(false);
    expect(hasVerifiedTotpFactor({ totp: [{ id: "f1", status: "verified" }] })).toBe(true);
    expect(hasVerifiedTotpFactor({ all: [{ id: "f2", factor_type: "totp", status: "verified" }] })).toBe(true);
  });

  it("chave desligada (mfa_required_roles = false): não exige MFA para nenhum perfil sem fator", () => {
    const offSettings = { features: { mfa_required_roles: false } };
    for (const p of PROFILES) {
      expect(shouldRequireMfaEnrollment(null, p.key, false)).toBe(false);
      expect(shouldRequireMfaEnrollment({}, p.key, false)).toBe(false);
      expect(shouldRequireMfaEnrollment(offSettings, p.key, false)).toBe(false);
    }
  });

  it("chave desligada com fator ativo: login exige desafio AAL2 (independente da chave)", () => {
    const offSettings = { features: { mfa_required_roles: false } };
    expect(shouldChallengeMfa({ currentLevel: "aal1", nextLevel: "aal2" })).toBe(true);
    expect(shouldRequireMfaEnrollment(offSettings, "atendente", true)).toBe(false);
  });

  it("chave ligada com mfa_required_profiles = 'all': exige ativação para TODOS os perfis sem fator e libera quando já verificado", () => {
    const onSettings = {
      features: { mfa_required_roles: true },
      feature_config: { mfa_required_profiles: "all" },
    };

    for (const p of PROFILES) {
      expect(shouldRequireMfaEnrollment(onSettings, p.key, false), `sem fator: ${p.key}`).toBe(true);
      expect(shouldRequireMfaEnrollment(onSettings, p.key, true), `com fator: ${p.key}`).toBe(false);
    }
    expect(shouldChallengeMfa({ currentLevel: "aal2", nextLevel: "aal2" })).toBe(false);
  });

  it("suporta mfa_required_profiles = 'admins_and_managers' para flexibilidade futura e isola ws-a vs ws-b", () => {
    const wsA = {
      features: { mfa_required_roles: true },
      feature_config: { mfa_required_profiles: "admins_and_managers" },
    };
    const wsB = {};

    expect(shouldRequireMfaEnrollment(wsA, "administrador", false)).toBe(true);
    expect(shouldRequireMfaEnrollment(wsA, "diretor", false)).toBe(true);
    expect(shouldRequireMfaEnrollment(wsA, "gestor", false)).toBe(true);
    expect(shouldRequireMfaEnrollment(wsA, "atendente", false)).toBe(false);
    expect(shouldRequireMfaEnrollment(wsA, "visualizador", false)).toBe(false);

    // Workspace B não herda exigência do Workspace A
    expect(shouldRequireMfaEnrollment(wsB, "administrador", false)).toBe(false);
  });
});
