import { describe, expect, it } from "vitest";
import {
  DEFAULT_KICKOFF_PROJECT_SLUG,
  formatKickoffMarkdown,
  formatProjectSlugLabel,
  normalizeKickoffProjectSlug,
} from "./types";

describe("kickoff multiempresa helpers", () => {
  it("normaliza project_slug com fallback seguro para 'geral'", () => {
    expect(normalizeKickoffProjectSlug(undefined)).toBe(DEFAULT_KICKOFF_PROJECT_SLUG);
    expect(normalizeKickoffProjectSlug("   ")).toBe(DEFAULT_KICKOFF_PROJECT_SLUG);
    expect(normalizeKickoffProjectSlug("Projeto Piloto São Paulo!")).toBe("projeto-piloto-sao-paulo");
    expect(normalizeKickoffProjectSlug("villamar")).toBe("villamar");
  });

  it("formata rótulo legível e markdown preservando múltiplos projetos", () => {
    expect(formatProjectSlugLabel("empresa-alfa")).toBe("Empresa Alfa");
    const md = formatKickoffMarkdown(
      [
        {
          id: "1",
          project_slug: "villamar",
          name: "Ana",
          email: "ana@empresa.com",
          role: "Gestora",
          phone: "11999999999",
          answers: [{ id: "q3", section: "Seção 1", question: "3. Canais", answer: "WhatsApp" }],
          created_at: "2026-01-10T12:00:00Z",
        },
        {
          id: "2",
          project_slug: "empresa-alfa",
          name: "Bruno",
          email: "bruno@alfa.com",
          role: "Diretor",
          phone: "11888888888",
          answers: [{ id: "q3", section: "Seção 1", question: "3. Canais", answer: "Instagram" }],
          created_at: "2026-01-11T12:00:00Z",
        },
      ],
      "Todos",
    );

    expect(md).toContain("# Respostas de Kickoff e Alinhamento — Todos");
    expect(md).toContain("- **Projeto:** villamar");
    expect(md).toContain("- **Projeto:** empresa-alfa");
  });
});
