import { describe, expect, it } from "vitest";
import { hasSafeBackHistory } from "./BackButton";

describe("BackButton — hasSafeBackHistory", () => {
  it("permite voltar quando há navegação interna acumulada (navDepth > 1)", () => {
    expect(
      hasSafeBackHistory({
        historyLength: 1,
        referrer: "",
        currentOrigin: "https://app.nexusia.work",
        navDepth: 2,
      }),
    ).toBe(true);
  });

  it("usa fallback quando aberto em nova aba sem histórico anterior", () => {
    expect(
      hasSafeBackHistory({
        historyLength: 1,
        referrer: "",
        currentOrigin: "https://app.nexusia.work",
        navDepth: 1,
      }),
    ).toBe(false);
  });

  it("impede sair para origem externa quando referrer é de outro domínio", () => {
    expect(
      hasSafeBackHistory({
        historyLength: 2,
        referrer: "https://www.google.com/",
        currentOrigin: "https://app.nexusia.work",
        navDepth: 1,
      }),
    ).toBe(false);
  });

  it("permite voltar quando referrer pertence à mesma origem", () => {
    expect(
      hasSafeBackHistory({
        historyLength: 3,
        referrer: "https://app.nexusia.work/app/contacts",
        currentOrigin: "https://app.nexusia.work",
        navDepth: 1,
      }),
    ).toBe(true);
  });
});
