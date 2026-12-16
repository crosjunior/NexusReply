"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { sitesFor, useCmsHref, useMeta } from "@/lib/cms-v2/store";
import type { Collection, FieldDef, Site } from "@/lib/cms-v2/types";
import { Badge, Modal } from "./ui";

interface HelpFieldDoc {
  name: string;
  whatItIs: string;
  whereDisplayed: string;
  required?: boolean;
}

interface PageHelpDoc {
  badge: string;
  title: string;
  whatItDoes: string;
  whereItAppears: string;
  fields: HelpFieldDoc[];
  tips?: string[];
}

const COLLECTION_WHERE: Record<string, string> = {
  diferenciais:
    "Exibido na seção 'Diferenciais / Cultura e Valores' das páginas marcadas em 'Aparece nas páginas'.",
  lojas:
    "Exibido no diretório / guia de lojas, gastronomia ou empresas instaladas (com busca e filtro por piso/segmento) das páginas selecionadas.",
  eventos:
    "Exibido na seção 'Agenda de eventos' das páginas selecionadas e nos destaques do painel, respeitando o período de exibição.",
  filmes:
    "Exibido na seção 'Cinema' com cartaz, horários de sessão, classificação e link de ingressos.",
  campanhas:
    "Exibido no carrossel de 'Campanhas e promoções' das páginas selecionadas.",
  anuncios:
    "Exibido conforme o campo 'Posição': carrossel do topo, loja em evidência no diretório, evento da semana, dica no chatbot ou banner entre seções.",
  carrosseis:
    "Conjuntos de slides vinculados às seções de banner ou galeria configuradas no editor de páginas.",
  faq:
    "Exibido na seção de 'Perguntas frequentes' da página e usado como base de respostas do chatbot flutuante.",
  servicos:
    "Exibido na seção 'Serviços e comodidades' com card, local, telefone e imagem.",
  noticias:
    "Exibido na lista de 'Notícias e regulamentos' com data e link externo.",
  marcas:
    "Exibido na faixa animada (marquee) de logos/marcas parceiras e âncoras das páginas selecionadas.",
  empreendimentos:
    "Exibido na grade de 'Incorporações e lançamentos' com filtro por tipo e plantas nas páginas que habilitam este módulo.",
  imoveis:
    "Exibido na vitrine de 'Imóveis disponíveis' para locação ou venda nas páginas que habilitam este módulo.",
  marcos:
    "Exibido na 'Linha do tempo' histórica do empreendimento/grupo por ano.",
  etapas:
    "Exibido nas etapas interativas de processo / Built to Suit.",
  instituicoes:
    "Exibido na seção de responsabilidade social em forma de selos nas páginas selecionadas.",
  categorias:
    "Usado como etiquetas de filtro nas listas de lojas, eventos, campanhas, serviços e notícias no site e no painel.",
};

const FIELD_EXPLANATIONS: Record<string, Record<string, { what: string; where: string }>> = {
  _common: {
    imagem: {
      what: "Imagem principal do item (enviada do computador, escolhida da biblioteca ou informada via URL).",
      where: "Renderizada no topo ou destaque do card na página pública onde este item está ativo.",
    },
    logo: {
      what: "Logotipo da marca, loja ou empresa (preferencialmente PNG/WebP com fundo transparente).",
      where: "Exibido na faixa de marcas, diretório de lojas ou cabeçalho da página.",
    },
    icone: {
      what: "Emoji ou nome de ícone Lucide (ex.: heart-handshake, crown, sparkles).",
      where: "Exibido no selo do card na seção pública correspondente (quando não houver imagem substituindo o ícone).",
    },
    texto: {
      what: "Texto curto / subtítulo descritivo exibido logo abaixo do título do card.",
      where: "Corpo do card na seção pública correspondente.",
    },
    descricao: {
      what: "Descrição detalhada apresentada no card ou modal de detalhes.",
      where: "Abaixo do título/etiqueta na seção pública correspondente.",
    },
    link: {
      what: "URL completa de destino ao clicar no item ou botão (ex.: https://...).",
      where: "Link de redirecionamento do card ou botão na página pública.",
    },
    cta_label: {
      what: "Texto exibido dentro do botão de ação (ex.: Saiba mais, Ver regulamento).",
      where: "Botão do card/seção na landing page.",
    },
    cta_url: {
      what: "URL de destino aberta ao clicar no botão de ação.",
      where: "Atributo href do botão na landing page.",
    },
  },
  diferenciais: {
    icone: {
      what: "Emoji ou nome de ícone Lucide (ex.: heart-handshake, shield-check, crown).",
      where: "Exibido no badge do card na seção 'Diferenciais / Valores'. Quando o campo 'Imagem' estiver preenchido, a imagem ocupa o topo do card.",
    },
    texto: {
      what: "Frase de apoio curta que resume o diferencial (ex.: 'Olhar que entende e fideliza').",
      where: "Exibida logo abaixo do título do card na seção 'Cultura / Valores / Diferenciais'.",
    },
    imagem: {
      what: "Imagem ilustrativa ou foto do diferencial (upload ou link da biblioteca).",
      where: "Exibida no topo do card nas landing pages que utilizam a coleção de diferenciais.",
    },
  },
  anuncios: {
    posicao: {
      what: "Local exato onde o espaço patrocinado será renderizado no site.",
      where: "Define se aparece no carrossel do topo, no diretório de lojas, na agenda, no chatbot ou em faixa banner.",
    },
    valor: {
      what: "Valor contratado em reais (controle financeiro interno — não aparece para visitantes).",
      where: "Somado nos indicadores do Painel e na página de Publicidade.",
    },
  },
  faq: {
    resposta: {
      what: "Texto completo da resposta (aceita **negrito** e [texto](link)).",
      where: "Exibida ao expandir a pergunta no FAQ da página e enviada pelo chatbot.",
    },
    palavras: {
      what: "Palavras-chave separadas por vírgula que ajudam a busca do chatbot a encontrar esta pergunta.",
      where: "Usadas apenas pelo motor de busca do chatbot.",
    },
  },
};

function explainField(collectionKey: string, f: FieldDef): HelpFieldDoc {
  const specific = FIELD_EXPLANATIONS[collectionKey]?.[f.key] ?? FIELD_EXPLANATIONS._common[f.key];
  const baseHelp = f.help ? `${f.help} ` : "";
  if (specific) {
    return {
      name: f.label,
      whatItIs: `${baseHelp}${specific.what}`.trim(),
      whereDisplayed: specific.where,
      required: f.required,
    };
  }
  const typeDesc: Record<string, string> = {
    image: "Imagem selecionada do computador, biblioteca ou URL.",
    url: "Endereço web completo (iniciando com https:// ou /).",
    date: "Data no calendário.",
    datetime: "Data e horário exatos.",
    textarea: "Texto em múltiplas linhas.",
    richtext: "Texto formatado (aceita **negrito**, links e parágrafos).",
    select: "Escolha única entre opções pré-definidas.",
    relation: "Vínculo com um item já cadastrado em outra coleção.",
    repeater: "Lista dinâmica onde cada linha possui seus próprios subcampos.",
  };
  return {
    name: f.label,
    whatItIs: `${baseHelp}${typeDesc[f.type] || "Campo de texto/informação do item."}`.trim(),
    whereDisplayed:
      COLLECTION_WHERE[collectionKey] ||
      "Exibido nos cards ou detalhes desta coleção nas landing pages marcadas em 'Aparece nas páginas'.",
    required: f.required,
  };
}

function normalizeCmsSubpath(pathname: string): string {
  const idx = pathname.indexOf("/cms");
  if (idx < 0) return "/";
  const sub = pathname.slice(idx + 4);
  return sub || "/";
}

function buildHelpDoc(rawPathname: string, collections: Collection[], sites: Site[]): PageHelpDoc {
  const pathname = normalizeCmsSubpath(rawPathname);

  const itemMatch = pathname.match(/^\/c\/([^/]+)\/([^/]+)$/);
  if (itemMatch) {
    const [, rawKey, rawId] = itemMatch;
    const key = decodeURIComponent(rawKey);
    const col = collections.find((c) => c.key === key);
    const colName = col?.name || key;
    const targetSites = sitesFor(sites, key);
    const siteList = targetSites.length
      ? targetSites.map((s) => s.name).join(", ")
      : "nenhuma página vinculada até o momento";
    const titleField = key === "faq" ? "Pergunta" : key === "lojas" ? "Nome da loja / empresa" : "Título";

    const fields: HelpFieldDoc[] = [
      {
        name: titleField,
        required: true,
        whatItIs: "Nome principal que identifica este registro na lista do CMS e no card/título da página pública.",
        whereDisplayed: COLLECTION_WHERE[key] || "Título principal exibido no card ou lista pública.",
      },
      ...(col?.fields ?? []).map((f) => explainField(key, f)),
      {
        name: "Status (Publicação)",
        whatItIs: "'Publicado' fica visível no site, 'Rascunho' só aparece no CMS e 'Arquivado' fica oculto.",
        whereDisplayed: "Define se o item é entregue pela API às páginas públicas.",
      },
      {
        name: "Item em destaque",
        whatItIs: "Prioriza o item na ordenação (aparece primeiro).",
        whereDisplayed: "Posição e destaque visual do card na seção pública.",
      },
      {
        name: `Aparece nas páginas (${siteList})`,
        whatItIs: "Define em quais landing pages este registro será exibido.",
        whereDisplayed: "Somente as páginas marcadas exibirão este item.",
      },
      {
        name: "Exibir a partir de / Exibir até",
        whatItIs: "Agendamento opcional de início e fim de veiculação.",
        whereDisplayed: "A API pública oculta automaticamente o item fora desse intervalo.",
      },
    ];

    return {
      badge: `Conteúdo · ${colName}`,
      title: rawId === "novo" ? `Novo item em ${colName}` : `Editar item · ${colName}`,
      whatItDoes:
        col?.description ||
        `Permite criar ou atualizar os dados de um registro de ${colName}, definir em quais páginas ele aparece e agendar publicação.`,
      whereItAppears: `${COLLECTION_WHERE[key] || "Exibido nas seções configuradas para esta coleção."} Páginas compatíveis: ${siteList}.`,
      fields,
      tips: [
        "Clique em 'Salvar' no canto superior direito para publicar imediatamente.",
        "As alterações invalidam automaticamente o cache das landing pages e dos agentes de IA vinculados.",
      ],
    };
  }

  const listMatch = pathname.match(/^\/c\/([^/]+)$/);
  if (listMatch) {
    const key = decodeURIComponent(listMatch[1]);
    const col = collections.find((c) => c.key === key);
    const colName = col?.name || key;
    const targetSites = sitesFor(sites, key).map((s) => s.name).join(", ") || "todas as páginas configuradas";
    return {
      badge: "Lista de Conteúdo",
      title: colName,
      whatItDoes:
        col?.description ||
        `Lista todos os registros cadastrados em ${colName}, com busca, filtros rápidos, ações em massa e vínculo rápido por página.`,
      whereItAppears: `${COLLECTION_WHERE[key] || "Exibido nas seções que consomem esta coleção."} Páginas compatíveis: ${targetSites}.`,
      fields: [
        {
          name: "Busca e filtros (Página / Status / Categoria)",
          whatItIs: "Filtra a listagem por texto, landing page, status e categoria.",
          whereDisplayed: "Afeta apenas a visualização administrativa desta tabela.",
        },
        {
          name: "Botões de página na tabela",
          whatItIs: "Atalhos rápidos para ligar ou desligar em quais páginas cada item aparece.",
          whereDisplayed: "Atualiza imediatamente quais landing pages exibem o item.",
        },
      ],
      tips: ["Clique em '+ Novo' para adicionar um registro ou clique no título do item para editar todos os campos."],
    };
  }

  const pageMatch = pathname.match(/^\/paginas\/([^/]+)$/);
  if (pageMatch) {
    const slug = decodeURIComponent(pageMatch[1]);
    const site = sites.find((s) => s.slug === slug);
    return {
      badge: "Landing Page",
      title: `Editor da página · ${site?.name || slug}`,
      whatItDoes:
        "Controla a estrutura de seções, textos fixos, aviso no topo, dados de contato, SEO e módulos ativos desta landing page.",
      whereItAppears: `Alterações publicadas refletem diretamente na URL pública (${site?.url || `/lp/${slug}`}).`,
      fields: [
        {
          name: "Aba Seções (ordem ↑/↓, visibilidade, editar, + Nova seção)",
          whatItIs: "Organiza a ordem dos blocos, oculta/exibe blocos e edita títulos, textos fixos (data-t) e imagens (data-i).",
          whereDisplayed: "Ordem e conteúdo de cada faixa vertical na landing page pública.",
        },
        {
          name: "Aba Configurações",
          whatItIs: "Controla aviso flutuante, SEO, contatos, cores, módulos visíveis e status de publicação.",
          whereDisplayed: "Cabeçalho, rodapé, metadados SEO e comportamento global da página.",
        },
      ],
      tips: ["Use o botão 'Ver página ↗' no topo para conferir as alterações ao vivo."],
    };
  }

  return {
    badge: "Painel CMS",
    title: "Visão geral do CMS & Landing Pages",
    whatItDoes:
      "Centraliza o gerenciamento de todas as landing pages cadastradas, coleções dinâmicas, publicidade, biblioteca de mídia e auditoria.",
    whereItAppears: "Cada página em /lp/<slug> consome em tempo real os dados publicados aqui.",
    fields: [
      {
        name: "Seletor de empreendimento no topo",
        whatItIs: "Filtra os indicadores, coleções do menu e listagens para um empreendimento específico.",
        whereDisplayed: "Afeta apenas a navegação no painel administrativo.",
      },
      {
        name: "Tabela Conteúdo por coleção e página",
        whatItIs: "Cruza cada tipo de conteúdo com cada landing page mostrando publicados e rascunhos.",
        whereDisplayed: "Clique no nome da coleção para gerenciar seus itens.",
      },
    ],
    tips: [
      "Use o seletor no topo para trabalhar focado em um único empreendimento.",
      "Para webhooks de sincronização, links rastreáveis e prompts dos agentes de IA por unidade, acesse 'Unidades IA & Webhooks'.",
    ],
  };
}

export function CmsHelpButton() {
  const [open, setOpen] = useState(false);
  const pathname = usePathname() || "/app/cms";
  const cmsHref = useCmsHref();
  const { collections, sites } = useMeta();

  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  const doc = buildHelpDoc(pathname, collections, sites);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-lg border border-gray-200 bg-white px-3 text-sm font-medium text-gray-700 transition hover:border-brand-300 hover:bg-brand-50/60 hover:text-brand-600 dark:border-gray-800 dark:bg-gray-900 dark:text-gray-300 dark:hover:border-brand-700"
        title="Ajuda sobre esta página e campos"
        aria-label="Ajuda sobre esta página e campos"
      >
        <span className="grid h-5 w-5 place-items-center rounded-full border border-current text-xs font-bold">?</span>
        <span className="hidden sm:inline">Ajuda CMS</span>
      </button>

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        wide
        title={
          <span className="flex flex-wrap items-center gap-2.5">
            <Badge color="brand">{doc.badge}</Badge>
            <span>{doc.title}</span>
          </span>
        }
      >
        <div className="space-y-5 text-sm">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="rounded-xl border border-gray-200 bg-gray-50 p-4 dark:border-gray-800 dark:bg-white/[0.03]">
              <p className="mb-1 text-xs font-semibold tracking-wide text-gray-500 uppercase dark:text-gray-400">
                O que esta página faz
              </p>
              <p className="leading-relaxed text-gray-700 dark:text-gray-300">{doc.whatItDoes}</p>
            </div>
            <div className="rounded-xl border border-brand-200/80 bg-brand-50/40 p-4 dark:border-brand-500/25 dark:bg-brand-500/10">
              <p className="mb-1 text-xs font-semibold tracking-wide text-brand-700 uppercase dark:text-brand-300">
                Onde é exibido no site
              </p>
              <p className="leading-relaxed text-gray-700 dark:text-gray-300">{doc.whereItAppears}</p>
            </div>
          </div>

          <div>
            <p className="mb-2.5 text-xs font-semibold tracking-wide text-gray-500 uppercase dark:text-gray-400">
              Campos e informações desta tela ({doc.fields.length})
            </p>
            <div className="divide-y divide-gray-100 rounded-xl border border-gray-200 dark:divide-gray-800 dark:border-gray-800">
              {doc.fields.map((f, idx) => (
                <div key={idx} className="p-3.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-gray-800 dark:text-white/90">{f.name}</span>
                    {f.required && <Badge color="warning">Obrigatório</Badge>}
                  </div>
                  <p className="mt-1 text-gray-600 dark:text-gray-300">{f.whatItIs}</p>
                  <p className="mt-1 text-xs text-brand-600 dark:text-brand-400">
                    <span className="font-semibold">Onde aparece:</span> {f.whereDisplayed}
                  </p>
                </div>
              ))}
            </div>
          </div>

          {doc.tips && doc.tips.length > 0 && (
            <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-4 dark:border-amber-500/30 dark:bg-amber-500/10">
              <p className="mb-1.5 text-xs font-semibold tracking-wide text-amber-800 uppercase dark:text-amber-300">
                Dicas rápidas
              </p>
              <ul className="list-disc space-y-1 ps-4 text-amber-900 dark:text-amber-200">
                {doc.tips.map((t, i) => (
                  <li key={i}>{t}</li>
                ))}
              </ul>
            </div>
          )}

          {sites.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-gray-100 pt-3 text-xs text-gray-500 dark:border-gray-800 dark:text-gray-400">
              <span>Páginas cadastradas: {sites.map((s) => s.name).join(" · ")}</span>
              <Link href={cmsHref("/")} onClick={() => setOpen(false)} className="font-medium text-brand-500 hover:underline">
                Voltar ao Painel →
              </Link>
            </div>
          )}
        </div>
      </Modal>
    </>
  );
}
