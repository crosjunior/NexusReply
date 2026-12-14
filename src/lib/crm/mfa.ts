import { getFeatureConfig, isFeatureEnabled } from "../workspace/feature-keys";
import type { AccessProfile } from "./rbac";

export interface AuthenticatorAssuranceInput {
  currentLevel?: string | null;
  nextLevel?: string | null;
}

export interface MfaFactorsInput {
  totp?: Array<{ id?: string; status?: string | null }> | null;
  all?: Array<{ id?: string; factor_type?: string | null; status?: string | null }> | null;
}

const ADMIN_AND_MANAGER_PROFILES: ReadonlySet<AccessProfile> = new Set([
  "administrador",
  "diretor",
  "gestor",
]);

/**
 * Indica se a sessão atual exige desafio de segundo fator (TOTP).
 * Só exige quando o usuário já possui fator TOTP verificado (`nextLevel === "aal2"`)
 * e ainda está autenticado apenas no primeiro fator (`currentLevel === "aal1"`).
 */
export function shouldChallengeMfa(aal: AuthenticatorAssuranceInput | null | undefined): boolean {
  if (!aal) return false;
  return aal.nextLevel === "aal2" && aal.currentLevel === "aal1";
}

/** Verifica se o usuário possui ao menos um fator TOTP verificado. */
export function hasVerifiedTotpFactor(factors: MfaFactorsInput | null | undefined): boolean {
  if (!factors) return false;
  if (Array.isArray(factors.totp) && factors.totp.some((f) => !f.status || f.status === "verified")) {
    return true;
  }
  if (
    Array.isArray(factors.all) &&
    factors.all.some((f) => f.factor_type === "totp" && f.status === "verified")
  ) {
    return true;
  }
  return false;
}

/**
 * Avalia se o workspace exige que o usuário cadastre MFA TOTP antes de operar.
 * Quando a chave `mfa_required_roles` está desligada, sempre retorna `false`.
 */
export function shouldRequireMfaEnrollment(
  settings: Record<string, unknown> | null | undefined,
  profile: AccessProfile,
  hasVerifiedFactor: boolean,
): boolean {
  if (hasVerifiedFactor) return false;
  if (!isFeatureEnabled(settings, "mfa_required_roles")) return false;

  const { mfa_required_profiles } = getFeatureConfig(settings);
  if (mfa_required_profiles === "admins_and_managers") {
    return ADMIN_AND_MANAGER_PROFILES.has(profile);
  }
  return true;
}
