import type { FieldDef } from "./types";

/**
 * Layouts pré-definidos para novas landing pages.
 * Todos usam a rota /lp/<slug>, que se monta inteira a partir do CMS; o layout define o visual.
 */
export type TemplateKey = "visitantes" | "comercial" | "corporativo";

export const TEMPLATE_URL = (slug: string) => `/lp/${slug}`;

export const TEMPLATES: Record<
  TemplateKey,
  {
    name: string;
    base: string;
    desc: string;
    colors: [string, string];
    swatch: [string, string, string];
    modules: string[];
    sections: string[];
  }
> = {
  visitantes: {
    name: "Shopping para visitantes",
    base: "Praiamar Shopping",
    desc: "Público final: busca de lojas, destaques patrocinados, agenda, cinema, promoções e gastronomia.",
    colors: ["#0a4169", "#c9a24a"],
    swatch: ["#f6f3ec", "#0a4169", "#c9a24a"],
    modules: ["lojas", "eventos", "filmes", "campanhas", "anuncios", "servicos", "faq", "categorias"],
    sections: ["hero", "destaques", "agenda", "cinema", "campanhas", "lojas", "gastronomia", "servicos", "faq", "contato"],
  },
  comercial: {
    name: "Shopping para lojistas e marcas",
    base: "Brisamar Shopping",
    desc: "Comercialização: números do empreendimento, diferenciais, marcas, promoções, notícias e contato comercial.",
    colors: ["#1446B8", "#F7931E"],
    swatch: ["#ffffff", "#1446B8", "#F7931E"],
    modules: ["lojas", "campanhas", "noticias", "diferenciais", "marcas", "faq", "categorias"],
    sections: ["hero", "numeros", "sobre", "diferenciais", "marcas", "lojas", "campanhas", "noticias", "faq", "contato"],
  },
  corporativo: {
    name: "Edifício corporativo",
    base: "Praiamar Corporate",
    desc: "Salas e lajes corporativas: números, diferenciais, serviços, empresas instaladas e chamada para visita.",
    colors: ["#0b0a08", "#c9a24a"],
    swatch: ["#0b0a08", "#151310", "#c9a24a"],
    modules: ["lojas", "servicos", "diferenciais", "marcas", "faq", "categorias"],
    sections: ["hero", "numeros", "sobre", "diferenciais", "servicos", "lojas", "marcas", "cta", "faq", "contato"],
  },
};

export const isTemplate = (layout?: string): layout is TemplateKey => !!layout && layout in TEMPLATES;

const F = (
  key: string,
  label: string,
  type: FieldDef["type"] = "text",
  extra: Partial<FieldDef> = {},
): FieldDef => ({ key, label, type, ...extra });

const NAV = F("nav", "Rótulo no menu", "text", { width: "half", help: "Vazio = fora do menu." });
const HEAD: FieldDef[] = [
  F("kicker", "Chamada acima do título", "text", { width: "half" }),
  NAV,
  F("title", "Título", "text", { help: "Use *asteriscos* para destacar parte do título." }),
  F("lead", "Texto de apoio", "textarea"),
];
const CTA: FieldDef[] = [
  F("cta_label", "Texto do botão", "text", { width: "half" }),
  F("cta_url", "Link do botão", "url", { width: "half" }),
];

/** Componentes que os layouts sabem desenhar. "module" = coleção de que o bloco depende. */
export const COMPONENTS: Record<
  string,
  { label: string; icon: string; module?: string; fields: FieldDef[]; defaults: Record<string, any> }
> = {
  hero: {
    label: "Abertura (hero)",
    icon: "🌅",
    fields: [
      ...HEAD,
      F("image", "Imagem de fundo", "image"),
      ...CTA,
      F("cta2_label", "Segundo botão", "text", { width: "half" }),
      F("cta2_url", "Link do segundo botão", "url", { width: "half" }),
    ],
    defaults: {
      title: "Bem-vindo ao *{nome}*",
      lead: "Compras, gastronomia, serviços e lazer em um só lugar.",
      cta_label: "Fale conosco",
      cta_url: "#contato",
    },
  },
  numeros: {
    label: "Números",
    icon: "🔢",
    fields: [
      F("items", "Indicadores", "repeater", {
        fields: [
          F("valor", "Valor", "text", { width: "half" }),
          F("rotulo", "Descrição", "text", { width: "half" }),
        ],
      }),
    ],
    defaults: {
      items: [
        { valor: "100+", rotulo: "operações" },
        { valor: "3", rotulo: "pisos" },
        { valor: "1.000", rotulo: "vagas" },
        { valor: "7 dias", rotulo: "por semana" },
      ],
    },
  },
  sobre: {
    label: "Sobre (texto e imagem)",
    icon: "🖼️",
    fields: [
      ...HEAD,
      F("body", "Texto", "richtext"),
      F("image", "Imagem", "image"),
      F("image_alt", "Descrição da imagem", "text"),
      ...CTA,
    ],
    defaults: {
      kicker: "O empreendimento",
      nav: "Sobre",
      title: "Um lugar pensado para *você*",
      body: "Conte aqui a história e a proposta do empreendimento.",
    },
  },
  destaques: {
    label: "Destaques patrocinados",
    icon: "⭐",
    module: "anuncios",
    fields: HEAD,
    defaults: { title: "Em *destaque*" },
  },
  agenda: {
    label: "Agenda de eventos",
    icon: "📅",
    module: "eventos",
    fields: HEAD,
    defaults: { kicker: "Agenda", nav: "Agenda", title: "Programe-se" },
  },
  cinema: {
    label: "Cinema",
    icon: "🎬",
    module: "filmes",
    fields: [...HEAD, ...CTA],
    defaults: { kicker: "Cinema", nav: "Cinema", title: "Em *cartaz*", cta_label: "Comprar ingressos" },
  },
  campanhas: {
    label: "Promoções",
    icon: "🎁",
    module: "campanhas",
    fields: HEAD,
    defaults: { kicker: "Promoções", nav: "Promoções", title: "Vantagens para *você*" },
  },
  lojas: {
    label: "Diretório de lojas",
    icon: "🏬",
    module: "lojas",
    fields: HEAD,
    defaults: { kicker: "Lojas", nav: "Lojas", title: "Encontre a sua *loja*" },
  },
  gastronomia: {
    label: "Gastronomia",
    icon: "🍽️",
    module: "lojas",
    fields: [...HEAD, F("limit", "Quantidade", "number", { width: "half" })],
    defaults: { kicker: "Gastronomia", title: "Para todos os *sabores*", limit: 8 },
  },
  diferenciais: {
    label: "Diferenciais",
    icon: "✨",
    module: "diferenciais",
    fields: HEAD,
    defaults: { kicker: "Diferenciais", nav: "Diferenciais", title: "Por que *aqui*" },
  },
  servicos: {
    label: "Serviços",
    icon: "🛎️",
    module: "servicos",
    fields: HEAD,
    defaults: { kicker: "Serviços", nav: "Serviços", title: "Comodidade em cada *detalhe*" },
  },
  marcas: {
    label: "Marcas",
    icon: "🏷️",
    module: "marcas",
    fields: HEAD,
    defaults: { kicker: "Marcas", title: "Quem já está *aqui*" },
  },
  noticias: {
    label: "Notícias",
    icon: "📰",
    module: "noticias",
    fields: HEAD,
    defaults: { kicker: "Notícias", nav: "Notícias", title: "Acontece *aqui*" },
  },
  faq: {
    label: "Perguntas frequentes",
    icon: "❓",
    module: "faq",
    fields: HEAD,
    defaults: { kicker: "Dúvidas", nav: "Dúvidas", title: "Perguntas *frequentes*" },
  },
  cta: {
    label: "Chamada (banner)",
    icon: "📣",
    fields: [
      F("kicker", "Chamada", "text"),
      F("title", "Título", "text"),
      F("lead", "Texto", "textarea"),
      F("image", "Imagem de fundo", "image"),
      ...CTA,
    ],
    defaults: {
      title: "Agende uma *visita*",
      lead: "Nossa equipe apresenta os espaços disponíveis.",
      cta_label: "Quero agendar",
      cta_url: "#contato",
    },
  },
  contato: {
    label: "Contato",
    icon: "✉️",
    fields: [...HEAD, F("form_title", "Título do formulário", "text")],
    defaults: {
      kicker: "Contato",
      nav: "Contato",
      title: "Fale com a *gente*",
      lead: "Endereço, horários e telefones vêm das configurações da página.",
      form_title: "Envie sua mensagem",
    },
  },
};

export const componentOf = (key: string) => COMPONENTS[key.replace(/-\d+$/, "")];

/** Seções iniciais de uma nova página criada com um layout. */
export const defaultSections = (slug: string, name: string, t: TemplateKey) =>
  TEMPLATES[t].sections.map((k, i) => {
    const c = COMPONENTS[k];
    const data = JSON.parse(JSON.stringify(c.defaults).replace(/\{nome\}/g, name.replace(/"/g, "")));
    return { site: slug, key: k, type: "native" as const, label: c.label, visible: true, sort: i * 10, data };
  });
