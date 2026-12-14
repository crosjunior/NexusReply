import { z } from "zod";
import { parseCsv } from "@/lib/crm/import";
import { PublicLeadPayloadSchema, type PublicLeadPayload } from "@/lib/webchat/public-leads";

export const LandingSeoSchema = z.object({
  title: z.string().default("[PREENCHER] Título institucional da Landing Page"),
  description: z
    .string()
    .default("[PREENCHER] Descrição institucional para mecanismos de busca e compartilhamento social."),
  ogImageUrl: z.string().default(""),
  organizationName: z.string().default("[PREENCHER] Nome da Organização"),
  organizationUrl: z.string().default(""),
  organizationLogoUrl: z.string().default(""),
  sameAs: z.array(z.string()).default([]),
});

export const LandingStatSchema = z.object({
  value: z.string(),
  label: z.string(),
});

export const LandingPortfolioItemSchema = z.object({
  id: z.string(),
  name: z.string(),
  category: z.string(),
  status: z.string(),
  location: z.string().default(""),
  summary: z.string().default(""),
  imageUrl: z.string().default(""),
});

export const LandingPropertyItemSchema = z.object({
  id: z.string(),
  title: z.string(),
  type: z.string(),
  area_m2: z.string().default(""),
  location: z.string().default(""),
  status: z.string().default("Disponível"),
  summary: z.string().default(""),
});

export const LandingSectionsSchema = z.object({
  header: z.object({
    brandName: z.string(),
    logoUrl: z.string().default(""),
    portalLinks: z.array(z.object({ label: z.string(), url: z.string() })).default([]),
    ctaLabel: z.string().default("Fale com o comercial"),
    ctaHref: z.string().default("#contato"),
    floatingCtaLabel: z.string().default("Quero ser lojista"),
  }),
  hero: z.object({
    slides: z.array(
      z.object({
        title: z.string(),
        subtitle: z.string(),
        imageUrl: z.string().default(""),
        ctaLabel: z.string().default("Conhecer espaços"),
        ctaHref: z.string().default("#destaque"),
      }),
    ),
    stats: z.array(LandingStatSchema),
  }),
  featured: z.object({
    enabled: z.boolean().default(true),
    badge: z.string().default("[PREENCHER] Destaque Comercial"),
    title: z.string(),
    subtitle: z.string(),
    gallery: z.array(z.object({ title: z.string(), url: z.string().default("") })),
    specs: z.array(z.object({ label: z.string(), value: z.string() })),
    highlights: z.array(z.object({ title: z.string(), description: z.string() })),
    architectureTitle: z.string().default("Ficha de Arquitetura"),
    architectureNotes: z.string(),
    mapSlug: z.string().default(""),
  }),
  assistant: z.object({
    enabled: z.boolean().default(true),
    title: z.string(),
    subtitle: z.string(),
    segments: z.array(z.string()),
    areaOptions: z.array(z.string()),
  }),
  brands: z.object({
    enabled: z.boolean().default(true),
    title: z.string(),
    items: z.array(z.object({ name: z.string(), category: z.string().default(""), logoUrl: z.string().default("") })),
  }),
  portfolio: z.object({
    enabled: z.boolean().default(true),
    title: z.string(),
    items: z.array(LandingPortfolioItemSchema),
  }),
  builtToSuit: z.object({
    enabled: z.boolean().default(true),
    title: z.string(),
    description: z.string(),
    bullets: z.array(z.string()),
  }),
  properties: z.object({
    enabled: z.boolean().default(true),
    title: z.string(),
    items: z.array(LandingPropertyItemSchema),
  }),
  services: z.object({
    enabled: z.boolean().default(true),
    title: z.string(),
    items: z.array(z.object({ title: z.string(), description: z.string() })),
  }),
  history: z.object({
    enabled: z.boolean().default(true),
    title: z.string(),
    narrative: z.string(),
    pillars: z.array(z.object({ title: z.string(), description: z.string() })),
    esgTitle: z.string(),
    esgDescription: z.string(),
    recognitions: z.array(z.string()),
  }),
  forms: z.object({
    landSaleTitle: z.string(),
    landSaleDescription: z.string(),
    careersTitle: z.string(),
    careersDescription: z.string(),
    contactTitle: z.string(),
    contactDescription: z.string(),
  }),
  footer: z.object({
    companyLegalName: z.string(),
    address: z.string(),
    phone: z.string(),
    email: z.string(),
    copyright: z.string(),
  }),
});

export type LandingSeo = z.infer<typeof LandingSeoSchema>;
export type LandingSections = z.infer<typeof LandingSectionsSchema>;
export type LandingStat = z.infer<typeof LandingStatSchema>;
export type LandingPortfolioItem = z.infer<typeof LandingPortfolioItemSchema>;
export type LandingPropertyItem = z.infer<typeof LandingPropertyItemSchema>;
export type TargetImportCollection = "properties" | "portfolio" | "stats";

export interface InstitutionalLandingRow {
  id: string;
  workspace_id: string;
  slug: string;
  is_published: boolean;
  seo: LandingSeo;
  sections: LandingSections;
  created_at: string;
  updated_at: string;
}

/**
 * Gera configuração padrão 100% marcada como `[PREENCHER]`, sem dados fictícios de cliente.
 */
export function createDefaultLandingConfig(workspaceName?: string): {
  seo: LandingSeo;
  sections: LandingSections;
} {
  const brand = workspaceName?.trim() || "[PREENCHER] Sua Empresa";
  return {
    seo: {
      title: `[PREENCHER] ${brand} — Empreendimentos e Locação Comercial`,
      description: "[PREENCHER] Conheça nossos empreendimentos, espaços disponíveis para locação e soluções comerciais.",
      ogImageUrl: "",
      organizationName: brand,
      organizationUrl: "",
      organizationLogoUrl: "",
      sameAs: [],
    },
    sections: {
      header: {
        brandName: brand,
        logoUrl: "",
        portalLinks: [
          { label: "[PREENCHER] Portal do Lojista", url: "#contato" },
          { label: "[PREENCHER] Portal do Investidor", url: "#portfolio" },
        ],
        ctaLabel: "Fale com o comercial",
        ctaHref: "#contato",
        floatingCtaLabel: "Quero ser lojista",
      },
      hero: {
        slides: [
          {
            title: "[PREENCHER] Espaços comerciais planejados para o crescimento da sua marca",
            subtitle: "[PREENCHER] Apresente aqui a proposta de valor institucional do seu grupo ou empreendimento.",
            imageUrl: "",
            ctaLabel: "Explorar destaque",
            ctaHref: "#destaque",
          },
          {
            title: "[PREENCHER] Ecossistema completo de varejo, serviços e incorporações",
            subtitle: "[PREENCHER] Substitua por foto oficial e mensagem institucional no painel /app/site-builder.",
            imageUrl: "",
            ctaLabel: "Ver imóveis disponíveis",
            ctaHref: "#imoveis",
          },
        ],
        stats: [
          { value: "[PREENCHER]", label: "Anos de atuação" },
          { value: "[PREENCHER]", label: "m² de ABL / áreas" },
          { value: "[PREENCHER]", label: "Operações e marcas" },
          { value: "[PREENCHER]", label: "Visitantes por mês" },
        ],
      },
      featured: {
        enabled: true,
        badge: "[PREENCHER] Empreendimento em Destaque",
        title: "[PREENCHER] Nome do Empreendimento Principal",
        subtitle: "[PREENCHER] Descreva localização estratégica, mix planejado e diferenciais de fluxo.",
        gallery: [
          { title: "[PREENCHER] Fachada principal", url: "" },
          { title: "[PREENCHER] Mall e circulação", url: "" },
          { title: "[PREENCHER] Praça de alimentação", url: "" },
        ],
        specs: [
          { label: "Área Bruta Locável", value: "[PREENCHER] m²" },
          { label: "Total de Unidades", value: "[PREENCHER] lojas" },
          { label: "Pisos", value: "[PREENCHER] pavimentos" },
          { label: "Estacionamento", value: "[PREENCHER] vagas" },
        ],
        highlights: [
          { title: "[PREENCHER] Localização estratégica", description: "[PREENCHER] Fluxo qualificado e fácil acesso." },
          { title: "[PREENCHER] Mix planejado", description: "[PREENCHER] Curadoria de segmentos e lojas âncoras." },
          { title: "[PREENCHER] Infraestrutura moderna", description: "[PREENCHER] Climatização, segurança e eficiência energética." },
        ],
        architectureTitle: "Ficha de Arquitetura",
        architectureNotes:
          "[PREENCHER] Insira aqui o conceito arquitetônico, pé-direito, iluminação natural e especificações técnicas para lojistas.",
        mapSlug: "",
      },
      assistant: {
        enabled: true,
        title: "Assistente de Locação em 3 Etapas",
        subtitle: "Informe seu segmento e área desejada para receber opções compatíveis diretamente do nosso comercial.",
        segments: [
          "Alimentação / Gastronomia",
          "Moda & Acessórios",
          "Serviços & Saúde",
          "Casa, Decoração & Tecnologia",
          "Âncora / Grande Operação",
          "Outro segmento",
        ],
        areaOptions: ["Até 40 m²", "41 m² a 80 m²", "81 m² a 150 m²", "151 m² a 300 m²", "Acima de 300 m²"],
      },
      brands: {
        enabled: true,
        title: "Ecossistema, Marcas & Malls",
        items: [
          { name: "[PREENCHER] Marca / Mall 1", category: "Varejo", logoUrl: "" },
          { name: "[PREENCHER] Marca / Mall 2", category: "Gastronomia", logoUrl: "" },
          { name: "[PREENCHER] Marca / Mall 3", category: "Serviços", logoUrl: "" },
          { name: "[PREENCHER] Marca / Mall 4", category: "Entretenimento", logoUrl: "" },
        ],
      },
      portfolio: {
        enabled: true,
        title: "Portfólio & Incorporações",
        items: [
          {
            id: "port-1",
            name: "[PREENCHER] Empreendimento Comercial A",
            category: "Shopping / Mall",
            status: "Em comercialização",
            location: "[PREENCHER] Cidade / UF",
            summary: "[PREENCHER] Resumo do projeto e diferenciais.",
            imageUrl: "",
          },
          {
            id: "port-2",
            name: "[PREENCHER] Complexo Corporativo B",
            category: "Corporativo",
            status: "Entregue",
            location: "[PREENCHER] Cidade / UF",
            summary: "[PREENCHER] Resumo das torres e ocupação.",
            imageUrl: "",
          },
        ],
      },
      builtToSuit: {
        enabled: true,
        title: "Built to Suit — Projetos Sob Medida",
        description:
          "[PREENCHER] Desenvolvemos ativos imobiliários sob medida para operações de varejo, logística, saúde e educação.",
        bullets: [
          "[PREENCHER] Estudo de vocação e prospecção de terreno",
          "[PREENCHER] Engenharia, aprovações e entrega chave na mão",
          "[PREENCHER] Contratos de longo prazo com previsibilidade financeira",
        ],
      },
      properties: {
        enabled: true,
        title: "Imóveis & Espaços Disponíveis",
        items: [
          {
            id: "prop-1",
            title: "[PREENCHER] Loja Térreo — Esquina",
            type: "Loja",
            area_m2: "[PREENCHER] 85 m²",
            location: "[PREENCHER] Piso 1",
            status: "Disponível",
            summary: "[PREENCHER] Vitrine dupla com alta visibilidade.",
          },
          {
            id: "prop-2",
            title: "[PREENCHER] Área Corporativa / Serviços",
            type: "Sala / Conjunto",
            area_m2: "[PREENCHER] 180 m²",
            location: "[PREENCHER] Torre Comercial",
            status: "Disponível",
            summary: "[PREENCHER] Planta livre adaptável para clínica ou escritório.",
          },
        ],
      },
      services: {
        enabled: true,
        title: "Serviços, Gestão & Energia",
        items: [
          { title: "[PREENCHER] Gestão Condominial e Comercial", description: "[PREENCHER] Administração orientada a performance do lojista." },
          { title: "[PREENCHER] Eficiência Energética", description: "[PREENCHER] Soluções de energia limpa e redução de custo de ocupação." },
          { title: "[PREENCHER] Inteligência de Mercado", description: "[PREENCHER] Suporte de dados e campanhas de tráfego qualificado." },
        ],
      },
      history: {
        enabled: true,
        title: "História, Cultura & Impacto Social",
        narrative:
          "[PREENCHER] Conte aqui a trajetória do grupo, valores que orientam os negócios e o compromisso com a comunidade local.",
        pillars: [
          { title: "[PREENCHER] Solidez", description: "[PREENCHER] Governança e visão de longo prazo." },
          { title: "[PREENCHER] Inovação", description: "[PREENCHER] Tecnologia aplicada ao varejo e atendimento." },
          { title: "[PREENCHER] Pessoas", description: "[PREENCHER] Desenvolvimento contínuo de equipes e parceiros." },
        ],
        esgTitle: "[PREENCHER] Programa Social & ESG",
        esgDescription:
          "[PREENCHER] Descreva iniciativas socioambientais, inclusão e impacto positivo promovidos pela organização.",
        recognitions: [
          "[PREENCHER] Reconhecimento ou certificação 1",
          "[PREENCHER] Reconhecimento ou prêmio 2",
        ],
      },
      forms: {
        landSaleTitle: "Venda seu Terreno",
        landSaleDescription: "[PREENCHER] Possui uma área estratégica? Envie os dados para nossa equipe de expansão.",
        careersTitle: "Faça Parte do Time",
        careersDescription: "[PREENCHER] Cadastre seu perfil para oportunidades corporativas e operacionais.",
        contactTitle: "Fale com o Comercial",
        contactDescription: "Preencha seus dados para receber atendimento rápido de nossa equipe.",
      },
      footer: {
        companyLegalName: `[PREENCHER] ${brand}`,
        address: "[PREENCHER] Endereço completo da sede",
        phone: "[PREENCHER] (00) 0000-0000",
        email: "[PREENCHER] comercial@empresa.com.br",
        copyright: `© ${new Date().getFullYear()} ${brand}. Todos os direitos reservados.`,
      },
    },
  };
}

export function mergeLandingWithDefaults(
  rawSeo: unknown,
  rawSections: unknown,
  workspaceName?: string,
): { seo: LandingSeo; sections: LandingSections } {
  const defaults = createDefaultLandingConfig(workspaceName);
  const seoParsed = LandingSeoSchema.safeParse({
    ...defaults.seo,
    ...(rawSeo && typeof rawSeo === "object" ? (rawSeo as Record<string, unknown>) : {}),
  });
  const secObj = rawSections && typeof rawSections === "object" ? (rawSections as Record<string, unknown>) : {};
  const mergedRawSections = {
    header: { ...defaults.sections.header, ...((secObj.header as object) ?? {}) },
    hero: { ...defaults.sections.hero, ...((secObj.hero as object) ?? {}) },
    featured: { ...defaults.sections.featured, ...((secObj.featured as object) ?? {}) },
    assistant: { ...defaults.sections.assistant, ...((secObj.assistant as object) ?? {}) },
    brands: { ...defaults.sections.brands, ...((secObj.brands as object) ?? {}) },
    portfolio: { ...defaults.sections.portfolio, ...((secObj.portfolio as object) ?? {}) },
    builtToSuit: { ...defaults.sections.builtToSuit, ...((secObj.builtToSuit as object) ?? {}) },
    properties: { ...defaults.sections.properties, ...((secObj.properties as object) ?? {}) },
    services: { ...defaults.sections.services, ...((secObj.services as object) ?? {}) },
    history: { ...defaults.sections.history, ...((secObj.history as object) ?? {}) },
    forms: { ...defaults.sections.forms, ...((secObj.forms as object) ?? {}) },
    footer: { ...defaults.sections.footer, ...((secObj.footer as object) ?? {}) },
  };
  const sectionsParsed = LandingSectionsSchema.safeParse(mergedRawSections);
  return {
    seo: seoParsed.success ? seoParsed.data : defaults.seo,
    sections: sectionsParsed.success ? sectionsParsed.data : defaults.sections,
  };
}

/**
 * Monta e valida o payload do assistente em 3 etapas ou formulários da landing
 * garantindo uso exclusivo da API de leads (`POST /api/public/leads`) com `source: "landing"`.
 */
export function buildAssistantLeadPayload(input: {
  publicKey?: string;
  name: string;
  phone: string;
  email?: string;
  segment: string;
  desiredArea: string;
  notes?: string;
  unit?: string;
  lgpdConsent: boolean;
}): { ok: true; payload: PublicLeadPayload } | { ok: false; error: string } {
  const interestParts = [`Segmento: ${input.segment.trim()}`, `Área desejada: ${input.desiredArea.trim()}`];
  if (input.notes?.trim()) interestParts.push(input.notes.trim());

  const parsed = PublicLeadPayloadSchema.safeParse({
    ...(input.publicKey?.trim() ? { publicKey: input.publicKey.trim() } : {}),
    name: input.name,
    phone: input.phone,
    email: input.email ?? "",
    interest: interestParts.join(" | ").slice(0, 200),
    unit: input.unit ?? "",
    source: "landing",
    lgpdConsent: input.lgpdConsent,
  });

  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message || "Dados inválidos." };
  }
  return { ok: true, payload: parsed.data };
}

function stripAccents(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/²/g, "2")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

export interface CollectionImportPreviewResult {
  targetCollection: TargetImportCollection;
  items: Array<LandingPropertyItem | LandingPortfolioItem | LandingStat>;
  errors: string[];
}

/**
 * Faz parsing de texto estruturado (CSV/planilha ou texto extraído de PDF via P1 `extractors.ts`)
 * para pré-visualizar e atualizar coleções da landing (`properties`, `portfolio` ou `stats`).
 */
export function parseCollectionImportText(
  text: string,
  targetCollection: TargetImportCollection,
): CollectionImportPreviewResult {
  const cleanLines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !/^##\s*P[áa]gina\s+\d+/i.test(l) && !/^##\s+/.test(l));

  if (cleanLines.length === 0) {
    return { targetCollection, items: [], errors: ["Nenhum conteúdo legível encontrado no arquivo."] };
  }

  // Converte formato "Chave: Valor; Chave: Valor" (produzido por extractXlsxText/PDF) em registros
  const kvRecords: Array<Record<string, string>> = [];
  for (const line of cleanLines) {
    if (line.includes(":") && (line.includes(";") || line.includes("|"))) {
      const rec: Record<string, string> = {};
      for (const seg of line.split(/[;|]/)) {
        const idx = seg.indexOf(":");
        if (idx <= 0) continue;
        const key = stripAccents(seg.slice(0, idx));
        const val = seg.slice(idx + 1).trim();
        if (key && val) rec[key] = val;
      }
      if (Object.keys(rec).length >= 2) kvRecords.push(rec);
    }
  }

  let records: Array<Record<string, string>> = kvRecords;
  if (records.length === 0) {
    const csv = parseCsv(cleanLines.join("\n"));
    if (csv.headers.length >= 2 && csv.rows.length > 0) {
      const normHeaders = csv.headers.map(stripAccents);
      records = csv.rows.map((row) => {
        const rec: Record<string, string> = {};
        normHeaders.forEach((h, i) => {
          if (h && row[i]?.trim()) rec[h] = row[i].trim();
        });
        return rec;
      });
    }
  }

  if (records.length === 0) {
    return {
      targetCollection,
      items: [],
      errors: [
        "Formato não reconhecido. Envie planilha com cabeçalho (ex.: Título, Tipo, Área, Localização, Status) ou linhas 'Campo: Valor; Campo: Valor'.",
      ],
    };
  }

  const pick = (rec: Record<string, string>, keys: string[]): string => {
    for (const k of keys) {
      if (rec[k]) return rec[k];
    }
    return "";
  };

  if (targetCollection === "stats") {
    const stats: LandingStat[] = [];
    records.forEach((rec) => {
      const value = pick(rec, ["valor", "value", "numero", "indicador", "metrica"]);
      const label = pick(rec, ["rotulo", "label", "titulo", "descricao", "nome"]);
      if (value && label) stats.push({ value, label });
    });
    return {
      targetCollection,
      items: stats,
      errors: stats.length === 0 ? ['Nenhum contador válido encontrado (use colunas "Valor" e "Rótulo").'] : [],
    };
  }

  if (targetCollection === "portfolio") {
    const items: LandingPortfolioItem[] = [];
    records.forEach((rec, idx) => {
      const name = pick(rec, ["nome", "name", "empreendimento", "titulo", "projeto"]);
      if (!name) return;
      items.push({
        id: `imp-port-${idx + 1}`,
        name,
        category: pick(rec, ["categoria", "category", "tipo", "segmento"]) || "Comercial",
        status: pick(rec, ["status", "situacao", "fase"]) || "Em comercialização",
        location: pick(rec, ["localizacao", "cidade", "location", "endereco"]),
        summary: pick(rec, ["resumo", "descricao", "summary", "observacoes"]),
        imageUrl: pick(rec, ["imagem", "imageurl", "foto", "url"]),
      });
    });
    return {
      targetCollection,
      items,
      errors: items.length === 0 ? ['Nenhuma incorporação encontrada (use coluna "Nome" ou "Empreendimento").'] : [],
    };
  }

  // properties
  const props: LandingPropertyItem[] = [];
  records.forEach((rec, idx) => {
    const title = pick(rec, ["titulo", "title", "imovel", "nome", "unidade", "espaco"]);
    if (!title) return;
    props.push({
      id: `imp-prop-${idx + 1}`,
      title,
      type: pick(rec, ["tipo", "type", "categoria"]) || "Imóvel Comercial",
      area_m2: pick(rec, ["area", "area_m2", "area (m2)", "metragem", "m2"]),
      location: pick(rec, ["localizacao", "piso", "location", "endereco"]),
      status: pick(rec, ["status", "situacao"]) || "Disponível",
      summary: pick(rec, ["resumo", "descricao", "summary", "observacoes"]),
    });
  });

  return {
    targetCollection,
    items: props,
    errors: props.length === 0 ? ['Nenhum imóvel encontrado (use coluna "Título", "Imóvel" ou "Unidade").'] : [],
  };
}

export function mergeCollectionIntoSections(
  sections: LandingSections,
  targetCollection: TargetImportCollection,
  items: Array<LandingPropertyItem | LandingPortfolioItem | LandingStat>,
  mode: "append" | "replace" = "append",
): LandingSections {
  if (targetCollection === "stats") {
    const typed = items as LandingStat[];
    return {
      ...sections,
      hero: {
        ...sections.hero,
        stats: mode === "replace" ? typed : [...sections.hero.stats, ...typed],
      },
    };
  }
  if (targetCollection === "portfolio") {
    const typed = items as LandingPortfolioItem[];
    return {
      ...sections,
      portfolio: {
        ...sections.portfolio,
        items: mode === "replace" ? typed : [...sections.portfolio.items, ...typed],
      },
    };
  }
  const typed = items as LandingPropertyItem[];
  return {
    ...sections,
    properties: {
      ...sections.properties,
      items: mode === "replace" ? typed : [...sections.properties.items, ...typed],
    },
  };
}

export function assertLandingWorkspaceIsolation(
  actorWorkspaceId: string,
  landingWorkspaceId: string,
): boolean {
  return Boolean(actorWorkspaceId && landingWorkspaceId && actorWorkspaceId === landingWorkspaceId);
}
