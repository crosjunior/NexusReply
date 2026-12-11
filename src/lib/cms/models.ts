import type { ResolvedAiProvider } from "../ai/global-config";

/**
 * Resolve modelos econômicos por tier:
 * - Tier 1 (Atendimento ao vivo / Orquestrador): ultra-econômico e baixa latência
 * - Tier 2 (Ingestão / Fallback complexo): intermediário
 * Nunca usa modelos pesados (pro/opus) no atendimento ao vivo.
 */
export function resolveTieredModel(
  active: ResolvedAiProvider,
  tier: 1 | 2,
  agentModelOverride?: string | null,
): string {
  const envTier1 = process.env.AI_MODEL_TIER1_ECONOMIC?.trim();
  const envTier2 = process.env.AI_MODEL_TIER2_INTERMEDIATE?.trim();

  if (tier === 2 && envTier2) {
    return envTier2;
  }

  const candidate = (
    tier === 1 && envTier1
      ? envTier1
      : agentModelOverride?.trim() || active.model
  ).trim();

  // Impede modelos pesados no atendimento ao vivo (tier 1)
  if (tier === 1) {
    const lower = candidate.toLowerCase();
    const isHeavy = /\b(pro|opus|o1|o3|gpt-4\.5|sonnet-4|sonar-reasoning)\b/.test(lower);
    if (!isHeavy && candidate) return candidate;

    if (active.provider === "gemini") return "gemini-2.5-flash-lite";
    if (active.provider === "openai") return "gpt-4o-mini";
    if (active.provider === "claude") return "claude-3-5-haiku-latest";
    if (active.provider === "perplexity") return "sonar";
    return active.model;
  }

  return candidate || active.model;
}
