import { describe, expect, it } from "vitest";
import { applyTemplateVariables, LEAD_SOURCES, parseContactsImport } from "./constants";

describe("contacts constants & import parser", () => {
  it("keeps LEAD_SOURCES sorted alphabetically in pt-BR", () => {
    const sorted = [...LEAD_SOURCES].sort((a, b) => a.localeCompare(b, "pt-BR"));
    expect(LEAD_SOURCES).toEqual(sorted);
  });

  it("parses CSV with semicolon or comma delimiters", () => {
    const csv = "nome;email;telefone;empresa;cep\nJoão Silva;joao@x.com;+55 (31) 99999-8888;Acme;30140-000";
    const rows = parseContactsImport(csv);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      name: "João Silva",
      email: "joao@x.com",
      phone_number: "5531999998888",
      company: "Acme",
      address: { cep: "30140-000" },
    });
  });

  it("parses Markdown table", () => {
    const md = [
      "| Nome | Telefone | Origem | Interesse |",
      "| --- | --- | --- | --- |",
      "| Maria Souza | 5534953309898 | WhatsApp | Consultoria |",
    ].join("\n");
    const rows = parseContactsImport(md);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      name: "Maria Souza",
      phone_number: "5534953309898",
      lead_source: "WhatsApp",
      interest: "Consultoria",
    });
  });

  it("interpolates template placeholders", () => {
    const msg = applyTemplateVariables("Olá {{primeiro_nome}} da {{empresa}}!", {
      name: "Carlos Silva",
      company: "NexusIA",
    });
    expect(msg).toBe("Olá Carlos da NexusIA!");
  });
});
