import { isRouteAllowedForProfile } from "@/lib/crm/profile-access";

export type GlossaryCategory = "campo" | "tela" | "conceito" | "acao";

export interface HelpGlossaryEntry {
  id: string;
  title: string;
  category: GlossaryCategory;
  keywords: string[];
  summary: string;
  href: string;
  requiredHref?: string;
}

export const CATEGORY_LABELS: Record<GlossaryCategory, string> = {
  campo: "Campo",
  tela: "Tela",
  conceito: "Conceito",
  acao: "Ação",
};

export const HELP_GLOSSARY: HelpGlossaryEntry[] = [
  {
    id: "perfil-acesso",
    title: "Perfil de Acesso",
    category: "campo",
    keywords: ["perfil", "permissao", "acesso", "admin", "diretor", "gerente", "executivo", "analista", "alterar perfil"],
    summary:
      "Define o que você pode visualizar e executar na plataforma (ex.: Administrador, Diretor, Gerente, Executivo, Analista). Só pode ser alterado pelo Administrador da Empresa ou Admin Global.",
    href: "/app/profile",
  },
  {
    id: "cargo-departamento",
    title: "Cargo / Função e Departamento",
    category: "campo",
    keywords: ["cargo", "funcao", "departamento", "equipe", "setor", "dropdown", "perfil profissional"],
    summary:
      "Selecionados a partir do cadastro oficial da empresa. Digite apenas para pesquisar — não é possível criar novos cargos ou departamentos fora da lista oficial.",
    href: "/app/profile",
  },
  {
    id: "consentimento-lgpd-perfil",
    title: "Consentimento LGPD (Exibição pública)",
    category: "campo",
    keywords: ["lgpd", "foto publica", "consentimento", "privacidade", "agendamento", "autorizacao", "termos"],
    summary:
      "Autoriza exibir sua foto, nome, cargo, mini-bio e WhatsApp corporativo nas páginas de confirmação e lembretes de reunião com clientes.",
    href: "/app/profile",
  },
  {
    id: "contatos-em-andamento",
    title: "Contatos em andamento (sem contrato)",
    category: "tela",
    keywords: ["contatos", "em andamento", "sem contrato", "leads ativos", "filtro", "prospeccao", "backup", "arquivados"],
    summary:
      "Lista contatos ativos que ainda não possuem negócio ganho (contrato assinado). Contatos arquivados permanecem recuperáveis conforme política de retenção.",
    href: "/app/contacts",
    requiredHref: "/app/contacts",
  },
  {
    id: "transferencia-lead",
    title: "Transferir Lead / Contato",
    category: "acao",
    keywords: ["transferir", "transferencia", "dono", "responsavel", "carteira", "mudar executivo", "justificativa"],
    summary:
      "Exclusivo para Administrador, Diretor e Gerente Comercial. Move o contato junto com histórico de conversas, negócios abertos e tarefas pendentes, exigindo justificativa auditada.",
    href: "/app/contacts",
    requiredHref: "/app/contacts",
  },
  {
    id: "empreendimentos-subprodutos",
    title: "Empreendimentos e Subprodutos (Lojas / Salas)",
    category: "tela",
    keywords: ["empreendimento", "loja", "subproduto", "sala", "shopping", "abl", "produto", "servico", "piso"],
    summary:
      "Cadastro unificado onde um Empreendimento agrupa suas lojas/salas com descrição, fotos, metragem (m²), altura, formato e posição. A disponibilidade real é consultada no sistema externo.",
    href: "/app/crm/products",
    requiredHref: "/app/crm/products",
  },
  {
    id: "conciliacao-abl",
    title: "Conciliação de ABL (m²)",
    category: "acao",
    keywords: ["abl", "metragem", "area", "m2", "conciliacao", "planilha", "tabela referencia", "divergencia", "suc"],
    summary:
      "Compara a planilha oficial (SUC e m²) com os subprodutos cadastrados no empreendimento, apontando divergências maiores que 0,01 m² para atualização em lote auditada.",
    href: "/app/crm/products",
    requiredHref: "/app/crm/products",
  },
  {
    id: "mix-segmento-piso",
    title: "Mix por Segmento × Piso",
    category: "conceito",
    keywords: ["mix", "segmento", "piso", "ranking segmento", "distribuicao", "heatmap", "operacoes"],
    summary:
      "Matriz que exibe a quantidade de lojas e a soma de ABL (m²) distribuídas por segmento e piso dentro de cada empreendimento.",
    href: "/app/crm/products",
    requiredHref: "/app/crm/products",
  },
  {
    id: "pipeline-ponderado",
    title: "Pipeline Comercial Ativo e Valor Ponderado",
    category: "conceito",
    keywords: ["pipeline", "ponderado", "funil", "valor aberto", "previsao", "oportunidade"],
    summary:
      "Valor aberto soma todas as negociações em andamento; valor ponderado multiplica cada negócio pela probabilidade configurada na sua etapa do funil.",
    href: "/app/deals",
    requiredHref: "/app/deals",
  },
  {
    id: "saude-pipeline-etapa",
    title: "Saúde do Pipeline por Etapa",
    category: "conceito",
    keywords: ["saude pipeline", "etapa", "parado", "gargalo", "sla etapa", "detalhes etapa"],
    summary:
      "Mostra quantos negócios abertos estão em cada etapa do funil e alerta sobre itens parados acima do prazo esperado. Clique em Detalhes para abrir os itens da etapa.",
    href: "/app/deals",
    requiredHref: "/app/deals",
  },
  {
    id: "fups-atrasados",
    title: "FUPs Atrasados (Follow-up)",
    category: "conceito",
    keywords: ["fup", "follow up", "atrasado", "retorno", "tarefa vencida", "pendencia"],
    summary:
      "Contagem de acompanhamentos ou tarefas com prazo vencido sem conclusão. Manter FUPs em dia reduz esfriamento de leads.",
    href: "/app/crm/activities",
    requiredHref: "/app/crm/activities",
  },
  {
    id: "taxa-conversao",
    title: "Taxa de Conversão",
    category: "conceito",
    keywords: ["conversao", "taxa", "ganhos", "contratos assinados", "percentual", "formula"],
    summary:
      "Calculada pela razão entre negócios ganhos (contratos assinados) e o total de negócios avaliados no período, multiplicada por 100.",
    href: "/app/reports",
    requiredHref: "/app/reports",
  },
  {
    id: "ranking-executivos",
    title: "Ranking de Executivos e Evolução do Funil",
    category: "tela",
    keywords: ["ranking", "executivos", "desempenho", "contratos assinados", "prospeccoes", "ciclo medio", "tempo mediano"],
    summary:
      "Apresenta contratos assinados, prospecções, conversão e tempo médio/mediano entre etapas. Executivo vê apenas seus dados; Gerente vê sua equipe; Diretor vê toda a empresa.",
    href: "/app/reports",
    requiredHref: "/app/reports",
  },
  {
    id: "formularios-personalizados",
    title: "Formulários Personalizados e Snapshot de Versão",
    category: "tela",
    keywords: ["formulario", "perguntas", "franquia", "expansao", "respostas", "versao", "historico", "template"],
    summary:
      "Crie formulários com lógica condicional (incluindo o template Franquia & Expansão). Cada edição gera uma nova versão sem alterar o histórico das respostas antigas.",
    href: "/app/forms",
    requiredHref: "/app/forms",
  },
  {
    id: "reunioes-confirmacao",
    title: "Confirmação de Reunião e Card do Executivo",
    category: "acao",
    keywords: ["reuniao", "agendamento", "confirmar", "ics", "calendario", "foto executivo", "no-show"],
    summary:
      "Permite confirmar reuniões e rotear automaticamente por marca ou fila de distribuição (SLA 2h), exibindo o card do executivo conforme consentimento LGPD.",
    href: "/app/calendar",
    requiredHref: "/app/calendar",
  },
  {
    id: "central-ajuda",
    title: "Central de Ajuda e Cartilhas (PDF)",
    category: "tela",
    keywords: ["ajuda", "manual", "cartilha", "pdf", "video", "tour", "duvida", "como usar"],
    summary:
      "Reúne cartilhas imprimíveis em PDF, checklist de primeiros passos, micro-vídeos e opção de refazer o tour guiado — filtrados de acordo com o seu perfil.",
    href: "/app/ajuda",
  },
];

function normalizeForSearch(raw: string): string {
  return raw
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

/**
 * Busca explicações de telas, campos e conceitos filtrando estritamente pelas rotas
 * às quais o perfil do usuário tem acesso.
 */
export function searchHelpGlossary(
  query: string,
  allowedHrefs: string[] | "*",
  isSuperAdmin?: boolean,
  limit = 6,
): HelpGlossaryEntry[] {
  const cleanQ = normalizeForSearch(query);
  if (cleanQ.length < 2) return [];
  const tokens = cleanQ.split(/\s+/).filter((t) => t.length >= 2);

  const permitted = HELP_GLOSSARY.filter((entry) => {
    if (!entry.requiredHref) return true;
    return isRouteAllowedForProfile(entry.requiredHref, allowedHrefs, isSuperAdmin);
  });

  const scored = permitted
    .map((entry) => {
      const titleNorm = normalizeForSearch(entry.title);
      const summaryNorm = normalizeForSearch(entry.summary);
      const kwNorm = entry.keywords.map(normalizeForSearch).join(" ");
      let score = 0;

      if (titleNorm.includes(cleanQ)) score += 10;
      if (kwNorm.includes(cleanQ)) score += 8;
      if (summaryNorm.includes(cleanQ)) score += 4;

      for (const tok of tokens) {
        if (titleNorm.includes(tok)) score += 4;
        if (kwNorm.includes(tok)) score += 3;
        if (summaryNorm.includes(tok)) score += 1;
      }

      return { entry, score };
    })
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score || a.entry.title.localeCompare(b.entry.title, "pt-BR"));

  return scored.slice(0, limit).map((s) => s.entry);
}
