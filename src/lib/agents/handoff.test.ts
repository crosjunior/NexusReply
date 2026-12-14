import { describe, expect, it } from "vitest";
import { extractHandoffTag } from "./handoff";

describe("extractHandoffTag", () => {
  it("detecta e remove a tag do texto enviado ao cliente", () => {
    const r = extractHandoffTag("Vou direcionar para a equipe concluir o cancelamento. [[HANDOFF]]");
    expect(r).toEqual({ handoff: true, text: "Vou direcionar para a equipe concluir o cancelamento." });
    expect(extractHandoffTag("ok [[handoff]]\nobrigado").text).toBe("ok obrigado");
  });

  it("mantém respostas sem a tag intactas", () => {
    expect(extractHandoffTag("Abrimos às 10h.\n\nAté logo!")).toEqual({ handoff: false, text: "Abrimos às 10h.\n\nAté logo!" });
  });
});
