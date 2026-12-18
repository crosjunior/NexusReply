import { describe, expect, it } from "vitest";
import {
  coerceFieldValue,
  extractJsonFromLlmText,
  parseDivergencesFromLlm,
  type AgentConsistencyInput,
} from "./consistency";
import { agentSupportsChannel, normalizeAgentChannels } from "./types";

const BASE_INPUT: AgentConsistencyInput = {
  isDefaultOrchestrator: true,
  name: "Villa - Assistente Virtual",
  role: "Orquestradora Central & Concierge — Grupo Mendes",
  targetAudience: "Visitantes, consumidores, lojistas e leads comerciais do Villamar Shopping",
  toneOfVoice: "friendly",
  papel: "orquestrador",
  areas: ["commercial", "relationship", "public"],
  channels: ["whatsapp", "webchat"],
  handoffKeywords: ["falar com humano", "especialista"],
  instructions:
    "Nome de exibição: Milla | Villamar Expansão. Tom provocativo e vendedor. Máximo de 300 caracteres por resposta.",
  policy: {
    kbStrictGrounding: true,
    kbFallbackWhenMissing: "Não encontrei essa informação.",
    requireNameOnFirstTurn: true,
    alwaysAddressByName: true,
    requireCompanySegmentAndEmail: true,
    defaultMaxChars: 600,
    detailedMaxChars: 1200,
    conciseMaxChars: 400,
    alwaysEndWithQuestion: true,
    requestRatingOnClose: true,
    suggestMeetingOnFinancial: true,
  },
};

describe("agent channels helpers", () => {
  it("normalizes legacy site/chatbot aliases to webchat", () => {
    expect(normalizeAgentChannels(["whatsapp", "site"])).toEqual(["whatsapp", "webchat"]);
    expect(normalizeAgentChannels(["chatbot"])).toEqual(["webchat"]);
  });

  it("checks whether an agent supports a specific channel", () => {
    expect(agentSupportsChannel(["whatsapp", "webchat"], "whatsapp")).toBe(true);
    expect(agentSupportsChannel(["whatsapp", "webchat"], "webchat")).toBe(true);
    expect(agentSupportsChannel(["whatsapp", "webchat"], "instagram")).toBe(false);
    expect(agentSupportsChannel(["site"], "webchat")).toBe(true);
    expect(agentSupportsChannel([], "instagram")).toBe(true);
  });
});

describe("consistency helpers", () => {
  it("extracts JSON even when wrapped in markdown code fences", () => {
    const raw = "```json\n{\"divergences\":[]}\n```";
    expect(extractJsonFromLlmText(raw)).toEqual({ divergences: [] });
  });

  it("coerces tone_of_voice, areas, channels, booleans, and char limits safely", () => {
    expect(coerceFieldValue("tone_of_voice", "provocativo e vendedor")).toBe("persuasive");
    expect(coerceFieldValue("tone_of_voice", "Amigável")).toBe("friendly");
    expect(coerceFieldValue("areas", ["Comercial", "Visitantes"])).toEqual(["commercial", "public"]);
    expect(coerceFieldValue("channels", ["WhatsApp", "Chatbot do Site"])).toEqual([
      "whatsapp",
      "webchat",
    ]);
    expect(coerceFieldValue("always_end_with_question", "não")).toBe(false);
    expect(coerceFieldValue("default_max_chars", "300 caracteres")).toBe(300);
  });

  it("parses LLM divergences and locks papel when agent is default orchestrator", () => {
    const raw = JSON.stringify({
      divergences: [
        {
          fieldKey: "name",
          promptExcerpt: "Nome de exibição: Milla | Villamar Expansão",
          promptValueDisplay: "Milla | Villamar Expansão",
          reason: "O nome no campo é Villa, mas nas instruções é Milla.",
          suggestedFieldValueFromPrompt: "Milla | Villamar Expansão",
          suggestedMergedFieldValue: "Villa / Milla - Assistente Virtual",
        },
        {
          fieldKey: "papel",
          promptExcerpt: "Consultora digital de expansão",
          promptValueDisplay: "Especialista em Expansão",
          reason: "As instruções definem papel de especialista, mas o campo é Orquestrador.",
          suggestedFieldValueFromPrompt: "especialista_intencao",
        },
        {
          fieldKey: "default_max_chars",
          promptExcerpt: "Máximo de 300 caracteres por resposta",
          promptValueDisplay: "300 caracteres",
          reason: "O campo define 600 caracteres, enquanto o prompt limita a 300.",
          suggestedFieldValueFromPrompt: 300,
        },
      ],
    });

    const parsed = parseDivergencesFromLlm(raw, BASE_INPUT);
    expect(parsed).toHaveLength(3);

    const nameDiv = parsed.find((d) => d.fieldKey === "name")!;
    expect(nameDiv.canUsePrompt).toBe(true);
    expect(nameDiv.canMerge).toBe(true);
    expect(nameDiv.suggestedFieldValueFromPrompt).toBe("Milla | Villamar Expansão");

    const papelDiv = parsed.find((d) => d.fieldKey === "papel")!;
    expect(papelDiv.canUsePrompt).toBe(false);
    expect(papelDiv.canMerge).toBe(false);

    const maxCharsDiv = parsed.find((d) => d.fieldKey === "default_max_chars")!;
    expect(maxCharsDiv.canUsePrompt).toBe(true);
    expect(maxCharsDiv.canMerge).toBe(false);
    expect(maxCharsDiv.suggestedFieldValueFromPrompt).toBe(300);
  });
});
