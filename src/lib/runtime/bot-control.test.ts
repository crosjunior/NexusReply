import { describe, expect, it } from "vitest";
import {
  classifyOutgoingEcho,
  computePauseUntilIso,
  isBotPaused,
  isContactOptedOut,
  isMissingP3ColumnError,
  matchesOptOutPhrase,
  parseControlCommand,
} from "./bot-control";

describe("parseControlCommand", () => {
  it("reconhece #off e #on ignorando caixa e espaços", () => {
    expect(parseControlCommand("#off")).toBe("off");
    expect(parseControlCommand("  #OFF  ")).toBe("off");
    expect(parseControlCommand("#on\n")).toBe("on");
    expect(parseControlCommand("  #On ")).toBe("on");
  });

  it("retorna null para texto comum ou comandos parciais", () => {
    expect(parseControlCommand(null)).toBeNull();
    expect(parseControlCommand("")).toBeNull();
    expect(parseControlCommand("vou deixar #off depois")).toBeNull();
    expect(parseControlCommand("#off agora")).toBeNull();
    expect(parseControlCommand("olá")).toBeNull();
  });
});

describe("matchesOptOutPhrase", () => {
  it("detecta palavras-chave padrão com variações de caixa, acento e pontuação", () => {
    expect(matchesOptOutPhrase("SAIR")).toBe(true);
    expect(matchesOptOutPhrase("  sair!  ")).toBe(true);
    expect(matchesOptOutPhrase("parar")).toBe(true);
    expect(matchesOptOutPhrase("Cancelar.")).toBe(true);
    expect(matchesOptOutPhrase("não quero mais receber")).toBe(true);
    expect(matchesOptOutPhrase("NAO QUERO MAIS RECEBER!")).toBe(true);
    expect(matchesOptOutPhrase("não quero mais receber mensagens")).toBe(true);
  });

  it("NÃO dispara falso positivo em frases normais contendo palavras parecidas", () => {
    expect(matchesOptOutPhrase("quero sair do aluguel atual")).toBe(false);
    expect(matchesOptOutPhrase("preciso parar para pensar")).toBe(false);
    expect(matchesOptOutPhrase("posso cancelar a visita de amanhã?")).toBe(false);
    expect(matchesOptOutPhrase("não quero perder essa loja")).toBe(false);
    expect(matchesOptOutPhrase("bom dia, tudo bem?")).toBe(false);
  });

  it("respeita lista personalizada por workspace", () => {
    expect(matchesOptOutPhrase("DESCADASTRAR", ["DESCADASTRAR"])).toBe(true);
    expect(matchesOptOutPhrase("SAIR", ["DESCADASTRAR"])).toBe(false);
  });
});

describe("isBotPaused e isContactOptedOut", () => {
  const now = new Date("2026-12-14T12:00:00.000Z");

  it("considera pausa por timestamp futuro e pausa indefinida em human sem timestamp", () => {
    expect(isBotPaused({ status: "bot", bot_paused_until: null }, now)).toBe(false);
    expect(isBotPaused({ status: "human", bot_paused_until: null }, now)).toBe(true);
    expect(isBotPaused({ status: "human", bot_paused_until: "2026-12-14T18:00:00.000Z" }, now)).toBe(true);
    expect(isBotPaused({ status: "human", bot_paused_until: "2026-12-14T11:59:59.000Z" }, now)).toBe(false);
    expect(isBotPaused({ status: "closed", bot_paused_until: "2026-12-14T18:00:00.000Z" }, now)).toBe(false);
  });

  it("verifica opted_out_at no contato", () => {
    expect(isContactOptedOut(null)).toBe(false);
    expect(isContactOptedOut({ opted_out_at: null })).toBe(false);
    expect(isContactOptedOut({ opted_out_at: "2026-12-14T10:00:00.000Z" })).toBe(true);
  });
});

describe("classifyOutgoingEcho", () => {
  it("nunca pausa quando o mid pertence a uma resposta do próprio bot", () => {
    expect(
      classifyOutgoingEcho({
        existingMessageSource: "bot",
        text: "Olá, como posso ajudar?",
        botControlEnabled: true,
      }),
    ).toEqual({
      kind: "bot_echo",
      shouldRecord: false,
      shouldPauseBot: false,
      shouldResumeBot: false,
    });
  });

  it("interpreta #off, #on e mensagem humana quando botControlEnabled=true", () => {
    expect(classifyOutgoingEcho({ text: "#off", botControlEnabled: true })).toEqual({
      kind: "command_off",
      shouldRecord: true,
      shouldPauseBot: true,
      shouldResumeBot: false,
    });
    expect(classifyOutgoingEcho({ text: "#on", botControlEnabled: true })).toEqual({
      kind: "command_on",
      shouldRecord: true,
      shouldPauseBot: false,
      shouldResumeBot: true,
    });
    expect(classifyOutgoingEcho({ text: "Oi, assumi aqui pelo celular", botControlEnabled: true })).toEqual({
      kind: "human_message",
      shouldRecord: true,
      shouldPauseBot: true,
      shouldResumeBot: false,
    });
  });

  it("mantém comportamento legado (não pausa) quando botControlEnabled=false", () => {
    expect(classifyOutgoingEcho({ text: "Oi pelo celular", botControlEnabled: false })).toEqual({
      kind: "human_message",
      shouldRecord: true,
      shouldPauseBot: false,
      shouldResumeBot: false,
    });
  });
});

describe("computePauseUntilIso e isMissingP3ColumnError", () => {
  it("calcula expiração respeitando horas configuradas", () => {
    const base = new Date("2026-12-14T10:00:00.000Z");
    expect(computePauseUntilIso(12, base)).toBe("2026-12-14T22:00:00.000Z");
    expect(computePauseUntilIso(0, base)).toBe("2026-12-14T22:00:00.000Z");
  });

  it("identifica erro de coluna P3 ausente antes da migration 0026", () => {
    expect(isMissingP3ColumnError({ message: 'column "bot_paused_until" does not exist' })).toBe(true);
    expect(isMissingP3ColumnError({ message: "Could not find the 'opted_out_at' column in the schema cache" })).toBe(true);
    expect(isMissingP3ColumnError({ message: "duplicate key value violates unique constraint" })).toBe(false);
  });
});
