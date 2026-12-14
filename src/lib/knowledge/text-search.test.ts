import { describe, expect, it } from "vitest";
import { findTextMatches } from "./text-search";

describe("findTextMatches", () => {
  it("encontra a linha e marca a ocorrência ignorando acentos e maiúsculas", () => {
    const text = "Horários\nAberto das 10h às 22h\nO ESTACIONAMENTO é gratuito";
    const [m] = findTextMatches(text, "estacionamento e");
    expect(m.line).toBe(3);
    expect(m.snippet.slice(m.matchStart, m.matchEnd)).toBe("ESTACIONAMENTO é");
  });

  it("acha várias ocorrências e respeita o limite", () => {
    const text = "lua lua\nluz da lua";
    expect(findTextMatches(text, "lua").map((m) => m.line)).toEqual([1, 1, 2]);
    expect(findTextMatches(text, "lua", 2)).toHaveLength(2);
  });

  it("corta linhas longas e mantém a marcação correta", () => {
    const text = "x".repeat(300) + "alvo" + "y".repeat(300);
    const [m] = findTextMatches(text, "ALVO");
    expect(m.snippet.startsWith("…")).toBe(true);
    expect(m.snippet.endsWith("…")).toBe(true);
    expect(m.snippet.slice(m.matchStart, m.matchEnd)).toBe("alvo");
  });

  it("retorna vazio para busca vazia ou sem ocorrência", () => {
    expect(findTextMatches("abc", "  ")).toEqual([]);
    expect(findTextMatches("abc", "xyz")).toEqual([]);
  });
});
