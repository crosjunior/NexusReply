import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import {
  extractBrandTag,
  isTimeoutOverdue,
  normalizeBrandKey,
  resolveBrandRoutingDecision,
  type BrandAliasEntry,
  type BrandCandidate,
} from "./brand-routing";
import {
  filterUneditedFields,
  validateBrandBaseDataset,
  type BrandBaseDataset,
} from "./brand-base-import";

describe("brand-routing: normalização e extração de [[BRAND:...]]", () => {
  it("normaliza minúsculas, acentos, pontuação e espaços múltiplos", () => {
    expect(normalizeBrandKey("  O Boticário!!  ")).toBe("o boticario");
    expect(normalizeBrandKey("5 à   Sec.")).toBe("5 a sec");
    expect(normalizeBrandKey("Viking   Tattoo — SP")).toBe("viking tattoo sp");
    expect(normalizeBrandKey(null)).toBe("");
  });

  it("extrai [[BRAND:nome]] e remove sempre a tag mesmo se vier malformada", () => {
    const ok = extractBrandTag("Ótimo! Vou direcionar você. [[BRAND:O Boticário]]");
    expect(ok.brandName).toBe("O Boticário");
    expect(ok.text).toBe("Ótimo! Vou direcionar você.");

    const malformed = extractBrandTag("Entendido! [[BRAND:Viking Tattoo");
    expect(malformed.text).not.toContain("[[BRAND");
    expect(malformed.text).toBe("Entendido!");

    const empty = extractBrandTag("Tudo bem [[BRAND:]] vamos continuar");
    expect(empty.brandName).toBeNull();
    expect(empty.text).toBe("Tudo bem vamos continuar");
  });

  it("calcula vencimento de time_out corretamente", () => {
    const now = new Date("2026-12-22T12:00:00Z");
    expect(isTimeoutOverdue("2026-12-15", false, now)).toBe(true);
    expect(isTimeoutOverdue("2026-12-15", true, now)).toBe(false);
    expect(isTimeoutOverdue("2026-12-30", false, now)).toBe(false);
    expect(isTimeoutOverdue(null, false, now)).toBe(false);
  });
});

describe("brand-routing: 3 caminhos de direcionamento e casos de aceite", () => {
  const brands: BrandCandidate[] = [
    {
      id: "b-viking",
      external_id: "M-VIK",
      name: "Viking Tattoo",
      normalized_name: "viking tattoo",
      routing_mode: "automatico",
      executive_user_id: "u-carla",
      executive_active: true,
    },
    {
      id: "b-boticario",
      external_id: "M-BOT",
      name: "O Boticário",
      normalized_name: "o boticario",
      routing_mode: "automatico",
      executive_user_id: "u-mara",
      executive_active: true,
    },
    {
      id: "b-pet",
      external_id: "M-PET",
      name: "Pet Shop",
      normalized_name: "pet shop",
      routing_mode: "gerente_comercial",
      executive_user_id: null,
      executive_active: false,
    },
    {
      id: "b-inactive",
      external_id: "M-INA",
      name: "Marca Inativa",
      normalized_name: "marca inativa",
      routing_mode: "automatico",
      executive_user_id: "u-ex",
      executive_active: false,
    },
  ];

  const aliases: BrandAliasEntry[] = [
    { normalized_alias: "viking tattoo", brand_id: "b-viking" },
    { normalized_alias: "o boticario", brand_id: "b-boticario" },
    { normalized_alias: "pet shop", brand_id: "b-pet" },
    { normalized_alias: "marca inativa", brand_id: "b-inactive" },
  ];

  it("atribui 'viking tattoo' para Carla (automático)", () => {
    const res = resolveBrandRoutingDecision({ reportedBrand: "viking tattoo", aliases, brands });
    expect(res.action).toBe("assign_executive");
    if (res.action === "assign_executive") {
      expect(res.executiveUserId).toBe("u-carla");
    }
  });

  it("atribui 'O Boticario' (sem acento) para Mara (automático)", () => {
    const res = resolveBrandRoutingDecision({ reportedBrand: "O Boticario", aliases, brands });
    expect(res.action).toBe("assign_executive");
    if (res.action === "assign_executive") {
      expect(res.executiveUserId).toBe("u-mara");
    }
  });

  it("envia 'Pet Shop' (gerente_comercial) para a fila do gerente", () => {
    const res = resolveBrandRoutingDecision({ reportedBrand: "Pet Shop", aliases, brands });
    expect(res.action).toBe("enqueue_manager");
    if (res.action === "enqueue_manager") {
      expect(res.reason).toBe("gerente_comercial");
    }
  });

  it("envia executivo inativo para a fila do gerente", () => {
    const res = resolveBrandRoutingDecision({ reportedBrand: "Marca Inativa", aliases, brands });
    expect(res.action).toBe("enqueue_manager");
    if (res.action === "enqueue_manager") {
      expect(res.reason).toBe("executivo_inativo");
    }
  });

  it("envia marca ausente ou 'não sei' para a fila com motivo sem_marca", () => {
    const r1 = resolveBrandRoutingDecision({ reportedBrand: null, aliases, brands });
    const r2 = resolveBrandRoutingDecision({ reportedBrand: "não sei", aliases, brands });
    expect(r1).toMatchObject({ action: "enqueue_manager", reason: "sem_marca", suggestedBrand: null });
    expect(r2).toMatchObject({ action: "enqueue_manager", reason: "sem_marca", suggestedBrand: null });
  });

  it("envia nome apenas parecido para a fila com suggestedBrand e nunca atribui sozinho", () => {
    const res = resolveBrandRoutingDecision({ reportedBrand: "O Boticarios", aliases, brands });
    expect(res.action).toBe("enqueue_manager");
    if (res.action === "enqueue_manager") {
      expect(res.reason).toBe("nome_parecido");
      expect(res.suggestedBrand?.id).toBe("b-boticario");
    }
  });

  it("envia marca inexistente para a fila com motivo marca_desconhecida", () => {
    const res = resolveBrandRoutingDecision({ reportedBrand: "Loja Completamente Nova XYZ", aliases, brands });
    expect(res).toMatchObject({
      action: "enqueue_manager",
      reason: "marca_desconhecida",
      suggestedBrand: null,
    });
  });
});

describe("brand-base-import: validação, proteção de edições e RLS da migration 0068", () => {
  it("não sobrescreve campos já editados manualmente no app", () => {
    const patch = {
      name: "Nome da Planilha",
      executive_user_id: "exec-planilha",
      routing_mode: "automatico",
    };
    const filtered = filterUneditedFields(patch, ["executive_user_id"]);
    expect(filtered).toEqual({ name: "Nome da Planilha", routing_mode: "automatico" });
  });

  it("detecta referências quebradas e usuário sem mapeamento", () => {
    const ds: BrandBaseDataset = {
      usuarios: [{ usuario_id: "U-1", nome: "Exec", papel: "executivo", email: null }],
      etapas: [{ etapa_id: "e1", funil: "Funil X", ordem: 1, nome: "Etapa 1", situacao: "aberto" }],
      marcas: [
        {
          marca_id: "M-1",
          nome: "Marca 1",
          nome_normalizado: "marca 1",
          roteamento: "automatico",
          executivo_id: "U-1",
        },
      ],
      marca_apelidos: [{ apelido_normalizado: "marca 1", marca_id: "M-INEXISTENTE" }],
      negocios: [],
      notas: [],
      ocupacoes: [],
      ocupacao_unidades: [],
      unidades: [],
      fila_distribuicao: [],
    };
    const errs = validateBrandBaseDataset(ds, {});
    expect(errs.some((e) => e.includes("M-INEXISTENTE"))).toBe(true);
    expect(errs.some((e) => e.includes("U-1"))).toBe(true);
  });

  it("garante que migration 0068 habilita RLS com workspace_id em todas as novas tabelas", () => {
    const sqlPath = path.resolve(
      import.meta.dirname,
      "../../../supabase/migrations/0068_brand_routing_and_prospect_base.sql",
    );
    const sql = fs.readFileSync(sqlPath, "utf8");
    const tables = [
      "brands",
      "brand_aliases",
      "commercial_units",
      "occupancies",
      "occupancy_units",
      "distribution_queue",
    ];
    for (const t of tables) {
      expect(sql).toContain(`alter table public.${t} enable row level security;`);
      expect(sql).toContain(`on public.${t}`);
    }
    expect(sql).not.toMatch(/villamar|mendes|conexaoagil/i);
  });
});
