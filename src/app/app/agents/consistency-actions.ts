"use server";

import { getCrmContext } from "@/lib/crm/context";
import { requireSession } from "@/lib/supabase/server";
import { resolveActiveAiProvider, resolveFallbackAiProviders } from "@/lib/ai/global-config";
import { callLlm } from "@/lib/ai/client";
import {
  buildConsistencyAnalysisPrompts,
  buildResolutionPrompts,
  coerceFieldValue,
  extractJsonFromLlmText,
  parseDivergencesFromLlm,
  type AgentConsistencyInput,
  type AgentDivergence,
  type DivergenceFieldValue,
  type DivergenceResolutionChoice,
} from "@/lib/agents/consistency";

async function runLlmWithFailover(params: {
  workspaceId: string;
  systemPrompt: string;
  userPrompt: string;
  maxTokens: number;
  source: string;
}): Promise<string> {
  const primary = await resolveActiveAiProvider();
  if (!primary) {
    throw new Error("Nenhum provedor de IA está configurado para verificar divergências.");
  }

  const providers = [primary, ...(await resolveFallbackAiProviders(primary.provider))];
  let lastError: unknown = null;

  for (const prov of providers) {
    try {
      return await callLlm({
        provider: prov.provider,
        apiKey: prov.apiKey,
        model: prov.model,
        baseUrl: prov.baseUrl,
        systemPrompt: params.systemPrompt,
        history: [{ role: "user", content: params.userPrompt }],
        temperature: 0.1,
        maxTokens: params.maxTokens,
        timeoutMs: 30_000,
        workspaceId: params.workspaceId,
        source: params.source,
      });
    } catch (err) {
      lastError = err;
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error("Falha ao consultar a IA para análise de consistência.");
}

export async function analyzeAgentConsistencyAction(
  input: AgentConsistencyInput,
): Promise<
  | { ok: true; divergences: AgentDivergence[] }
  | { ok: false; error: string }
> {
  try {
    const ctx = await getCrmContext();
    if (!ctx.can("agents", "U") && !ctx.can("agents", "R")) {
      return { ok: false, error: "Seu perfil não tem permissão para auditar agentes." };
    }
    const { workspaceId } = await requireSession();

    if (!input.instructions || input.instructions.trim().length < 10) {
      return { ok: true, divergences: [] };
    }

    const { systemPrompt, userPrompt } = buildConsistencyAnalysisPrompts(input);
    const raw = await runLlmWithFailover({
      workspaceId,
      systemPrompt,
      userPrompt,
      maxTokens: 2000,
      source: "agent_consistency_check",
    });

    const divergences = parseDivergencesFromLlm(raw, input);
    return { ok: true, divergences };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Erro ao verificar divergências.",
    };
  }
}

export async function resolveAgentDivergenceAction(params: {
  resolution: DivergenceResolutionChoice;
  divergence: AgentDivergence;
  currentState: AgentConsistencyInput;
}): Promise<
  | {
      ok: true;
      updatedInstructions?: string;
      updatedFieldValue?: DivergenceFieldValue;
    }
  | { ok: false; error: string }
> {
  try {
    const ctx = await getCrmContext();
    if (!ctx.can("agents", "U")) {
      return { ok: false, error: "Seu perfil não tem permissão para atualizar agentes." };
    }
    const { workspaceId } = await requireSession();
    const { resolution, divergence, currentState } = params;

    if (resolution === "use_prompt") {
      if (!divergence.canUsePrompt || divergence.suggestedFieldValueFromPrompt === null) {
        return {
          ok: false,
          error: "Este campo não pode ser atualizado automaticamente a partir das instruções.",
        };
      }
      return {
        ok: true,
        updatedFieldValue: divergence.suggestedFieldValueFromPrompt,
      };
    }

    const { systemPrompt, userPrompt } = buildResolutionPrompts({
      resolution,
      divergence,
      currentState,
    });

    const raw = await runLlmWithFailover({
      workspaceId,
      systemPrompt,
      userPrompt,
      maxTokens: Math.min(8192, Math.max(2500, Math.ceil(currentState.instructions.length * 1.4))),
      source: `agent_consistency_resolve_${resolution}`,
    });

    const parsed = extractJsonFromLlmText(raw) as Record<string, unknown>;
    const updatedInstructions =
      typeof parsed?.updatedInstructions === "string" && parsed.updatedInstructions.trim().length > 0
        ? parsed.updatedInstructions.trim()
        : undefined;

    if (!updatedInstructions) {
      return {
        ok: false,
        error: "A IA não retornou o texto atualizado das instruções. Tente novamente.",
      };
    }

    if (resolution === "keep_field") {
      return { ok: true, updatedInstructions };
    }

    const updatedFieldValue = coerceFieldValue(
      divergence.fieldKey,
      parsed?.updatedFieldValue ?? divergence.suggestedMergedFieldValue,
    );

    if (updatedFieldValue === null) {
      return {
        ok: false,
        error: "Não foi possível combinar os valores para este campo. Escolha manter o campo ou usar as instruções.",
      };
    }

    return {
      ok: true,
      updatedInstructions,
      updatedFieldValue,
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Erro ao aplicar resolução da divergência.",
    };
  }
}
