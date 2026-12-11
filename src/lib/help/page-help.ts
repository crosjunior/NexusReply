export interface PageHelpContent {
  title: string;
  module: string;
  whatItDoes: string;
  objective: string;
  requiredInfo: string[];
  tips?: string;
}

const DEFAULT_HELP: PageHelpContent = {
  title: "Visão da Plataforma",
  module: "NexusReply",
  whatItDoes: "Esta tela faz parte do ambiente de gestão omnichannel e CRM do NexusReply.",
  objective: "Centralizar o atendimento com IA, relacionamento com clientes e operação comercial.",
  requiredInfo: [
    "Mantenha os dados da empresa e canais conectados em Configurações.",
    "Use o menu lateral para navegar entre Comercial, Relacionamento, IA e Dados.",
  ],
};

export function getPageHelp(pathname: string, search?: string | null): PageHelpContent {
  const params = new URLSearchParams(search ?? "");
  const area = params.get("area");

  if (pathname === "/app") {
    return {
      title: "Início / Painel Executivo",
      module: "Visão Geral",
      whatItDoes: "Exibe o resumo em tempo real de conversas, pipeline comercial, chamados com SLA e atividades pendentes.",
      objective: "Dar visibilidade imediata da operação do dia para gestores e equipes.",
      requiredInfo: [
        "Canais conectados (WhatsApp/Instagram) para recebimento de conversas.",
        "Atividades e negócios cadastrados para acompanhar metas e prazos.",
      ],
      tips: "Clique nos cards principais para ir direto às filas ou funis que precisam de atenção.",
    };
  }

  if (pathname === "/app/inbox") {
    if (area === "relationship") {
      return {
        title: "Atendimento B2B (Relacionamento)",
        module: "Relacionamento",
        whatItDoes: "Gerencia atendimentos de pós-venda, lojistas, condôminos e clientes B2B com histórico, fila operacional e chamados.",
        objective: "Resolver demandas recorrentes e operacionais (ex.: manutenção, elétrica, hidráulica, bombeiros, logística) dentro do SLA.",
        requiredInfo: [
          "Selecione a conversa na lista à esquerda para responder como equipe ou devolver ao bot.",
          "Use o painel lateral direito para vincular a uma fila operacional, abrir um Chamado ou promover para Lead Comercial.",
        ],
        tips: "Use o botão Arquivar no card da conversa para limpar a fila sem perder o histórico.",
      };
    }
    if (area === "public") {
      return {
        title: "Atendimento a Visitantes (Público Geral)",
        module: "Relacionamento",
        whatItDoes: "Centraliza dúvidas gerais do público e visitantes (horários, endereço, eventos, promoções e informações do local).",
        objective: "Oferecer respostas rápidas via IA e equipe sem poluir o funil comercial ou os relatórios de vendas.",
        requiredInfo: [
          "Base de Conhecimento atualizada com horários, localização, lojas e eventos.",
          "Caso o visitante demonstre interesse comercial, clique em 'Promover para Lead Comercial'.",
        ],
      };
    }
    return {
      title: area === "commercial" ? "Inbox Comercial" : "Inbox Omnichannel",
      module: area === "commercial" ? "Comercial" : "Atendimento",
      whatItDoes: "Unifica conversas de WhatsApp e Instagram em tempo real, com etiquetas de contexto (Lead, Cliente B2B, Dúvida Geral), filas e visão CRM 360°.",
      objective: "Qualificar leads, conduzir negociações e responder clientes com agilidade usando templates e IA.",
      requiredInfo: [
        "Pelo menos um canal conectado em Conexões e canais.",
        "Use os filtros de Área, Fila, Canal e Status (incluindo Arquivadas) no topo da lista.",
      ],
      tips: "Apenas Administradores podem excluir conversas; atendentes podem arquivar ou encerrar normalmente.",
    };
  }

  if (pathname === "/app/contacts") {
    return {
      title: "Contatos e Leads",
      module: "Comercial",
      whatItDoes: "Lista e gerencia todos os contatos captados via WhatsApp, Instagram, Portal ou cadastro/importação manual.",
      objective: "Manter a base de leads e clientes organizada por responsável (dono da carteira), tags e canal de origem.",
      requiredInfo: [
        "Nome, telefone com DDI+DDD (para WhatsApp) ou @usuário (Instagram) e e-mail.",
        "Use o botão Transferir para passar o contato a outro profissional, Editar para atualizar dados ou Arquivar para mover para a aba Arquivados.",
      ],
      tips: "Somente o dono do contato ou Administrador pode editar, transferir ou arquivar. A exclusão permanente é exclusiva de Administradores.",
    };
  }

  if (pathname.startsWith("/app/contacts/")) {
    return {
      title: "Visão 360° do Contato",
      module: "Comercial",
      whatItDoes: "Reúne identidade, histórico de mensagens, negócios vinculados, chamados, atividades, consentimentos LGPD e score de IA de um contato.",
      objective: "Dar contexto completo antes de qualquer abordagem comercial ou suporte.",
      requiredInfo: [
        "Vincule empresa/conta, estágio do ciclo de vida e responsável pela carteira.",
      ],
    };
  }

  if (pathname.startsWith("/app/deals")) {
    return {
      title: "Funis e Negócios (Pipeline)",
      module: "Comercial",
      whatItDoes: "Gerencia oportunidades de venda ou locação em formato Kanban por etapas do funil, com valor estimado e previsão de fechamento.",
      objective: "Acompanhar a evolução comercial de cada negociação até o ganho ou perda.",
      requiredInfo: [
        "Título do negócio, contato ou empresa vinculada, valor e etapa do funil.",
      ],
    };
  }

  if (pathname === "/app/lead-intelligence") {
    return {
      title: "Lead Intelligence (Scoring)",
      module: "Comercial",
      whatItDoes: "Calcula automaticamente a pontuação e propensão de conversão dos leads com base em critérios configuráveis.",
      objective: "Priorizar os contatos mais quentes para a equipe comercial atuar primeiro.",
      requiredInfo: [
        "Critérios e pesos configurados na régua de pontuação (soma 100%).",
      ],
    };
  }

  if (pathname.startsWith("/app/crm/companies")) {
    return {
      title: "Clientes (Contas B2B)",
      module: "Comercial",
      whatItDoes: "Cadastro de clientes, lojistas e contas corporativas com CNPJ, segmento, porte, contatos vinculados e domínio por empresa ou Workspace.",
      objective: "Organizar o relacionamento B2B por conta e compartilhar clientes estratégicos entre empresas selecionadas ou todo o Workspace quando necessário.",
      requiredInfo: [
        "Empresa dona (obrigatória), razão social/nome fantasia, CNPJ, segmento e dados de contato.",
        "Administradores de múltiplas empresas ou do Workspace podem compartilhar clientes entre várias empresas.",
      ],
    };
  }

  if (pathname === "/app/crm/products") {
    return {
      title: "Produtos, Serviços e Unidades",
      module: "Comercial",
      whatItDoes: "Catálogo genérico para cadastrar produtos, serviços, assinaturas ou unidades/lojas com domínio por empresa dona, várias empresas ou Workspace.",
      objective: "Padronizar ofertas, preços e atributos para uso em negócios e consultas da equipe e IA.",
      requiredInfo: [
        "Nome, categoria, tipo de oferta, status de disponibilidade e valor.",
      ],
    };
  }

  if (pathname === "/app/crm/activities") {
    return {
      title: "Atividades e Tarefas",
      module: "Comercial",
      whatItDoes: "Controla ligações, reuniões, visitas e follow-ups vinculados a contatos, empresas ou chamados.",
      objective: "Garantir que nenhum retorno ou compromisso comercial seja esquecido.",
      requiredInfo: [
        "Tipo de atividade, título, data de vencimento e prioridade.",
      ],
    };
  }

  if (pathname.startsWith("/app/tickets")) {
    return {
      title: "Chamados e SLA",
      module: "Relacionamento",
      whatItDoes: "Gerencia solicitações de suporte, ocorrências prediais/operacionais e prazos de SLA por prioridade (P1 a P4) e fila.",
      objective: "Assegurar atendimento rastreável com cumprimento de prazo de primeira resposta e resolução.",
      requiredInfo: [
        "Assunto, solicitante, fila responsável (ex.: Elétrica, Hidráulica, Bombeiros, Logística) e prioridade.",
      ],
    };
  }

  if (pathname === "/app/queues") {
    return {
      title: "Filas de Atendimento",
      module: "Relacionamento",
      whatItDoes: "Centraliza o cadastro e a gestão de todas as filas operacionais (Comercial, B2B, Visitantes, Bombeiros, Elétrica, Hidráulica, Manutenção, Logística).",
      objective: "Definir para cada fila a área responsável, o profissional encarregado, telefone/e-mail de contato e período de atendimento.",
      requiredInfo: [
        "Nome da fila, área responsável, profissional encarregado, período de atendimento e descrição.",
        "Exclusão permanente de filas é permitida apenas para Administradores.",
      ],
    };
  }

  if (pathname === "/app/templates") {
    return {
      title: "Respostas e Templates",
      module: "Relacionamento",
      whatItDoes: "Biblioteca de mensagens prontas com variáveis dinâmicas (nome, telefone, empresa) para envio rápido no Inbox e Contatos.",
      objective: "Padronizar a comunicação e acelerar o tempo de resposta da equipe.",
      requiredInfo: [
        "Nome do template, canal aplicável (WhatsApp, Instagram ou Todos) e texto.",
      ],
    };
  }

  if (pathname.startsWith("/app/agents")) {
    return {
      title: "Agentes de IA",
      module: "IA e Automação",
      whatItDoes: "Cria, edita, versiona e publica agentes inteligentes especializados por canal e área (Comercial, Relacionamento B2B ou Visitantes).",
      objective: "Automatizar triagem, tirar dúvidas com base de conhecimento e transferir para humanos quando necessário.",
      requiredInfo: [
        "Nome, área de atuação, tom de voz, instruções (prompt), bases de conhecimento vinculadas e palavras-chave de transbordo.",
      ],
    };
  }

  if (pathname.startsWith("/app/flows")) {
    return {
      title: "Fluxos (Chatbot)",
      module: "IA e Automação",
      whatItDoes: "Editor visual de fluxos automatizados com gatilhos por palavra-chave, menus, botões e ações.",
      objective: "Criar jornadas guiadas de atendimento e qualificação automática.",
      requiredInfo: [
        "Gatilho inicial (palavra-chave ou comentário), blocos de mensagem/decisão e publicação do fluxo.",
      ],
    };
  }

  if (pathname.startsWith("/app/knowledge")) {
    return {
      title: "Base de Conhecimento",
      module: "IA e Automação",
      whatItDoes: "Armazena documentos, manuais, catálogos, tabelas de lojas e fotos que alimentam as respostas dos Agentes de IA.",
      objective: "Garantir que a IA responda apenas com informações oficiais e atualizadas da empresa.",
      requiredInfo: [
        "Nome da base, documentos/textos indexados e data de validade quando aplicável.",
      ],
    };
  }

  if (pathname === "/app/automations") {
    return {
      title: "Automações",
      module: "IA e Automação",
      whatItDoes: "Configura regras do tipo evento → condição → ação (ex.: criar tarefa, notificar equipe ou disparar webhook ao ocorrer um transbordo).",
      objective: "Eliminar tarefas manuais repetitivas entre atendimento, CRM e operação.",
      requiredInfo: [
        "Evento gatilho, condições e ações desejadas.",
      ],
    };
  }

  if (pathname === "/app/reports") {
    return {
      title: "Relatórios e Analytics",
      module: "Dados",
      whatItDoes: "Consolida indicadores de receita, conversão do funil, cumprimento de SLA, volume por canal, área e fila operacional.",
      objective: "Apoiar decisões gerenciais com segmentação entre Comercial, Relacionamento B2B e Visitantes.",
      requiredInfo: [
        "Use as abas no topo (Visão Geral, Comercial, Relacionamento B2B, Visitantes) para filtrar os indicadores.",
      ],
    };
  }

  if (pathname === "/app/imports") {
    return {
      title: "Importação de Dados",
      module: "Dados",
      whatItDoes: "Importa lotes de contatos, empresas ou produtos via CSV/planilha com mapeamento de colunas e deduplicação.",
      objective: "Acelerar a carga inicial ou atualização em massa de cadastros.",
      requiredInfo: [
        "Arquivo CSV ou tabela estruturada com cabeçalho na primeira linha.",
      ],
    };
  }

  if (pathname === "/app/workspaces") {
    return {
      title: "Workspace & Grupo",
      module: "Configurações",
      whatItDoes: "Centraliza a visão completa do Workspace (Grupo Empresarial/Holding ou Integrador), seus dados institucionais, indicadores consolidados e todas as empresas vinculadas.",
      objective: "Visualizar e editar informações do grupo, gerenciar quais empresas ficam ativas na aplicação ou ocultas apenas para testes administrativos e navegar rapidamente entre unidades.",
      requiredInfo: [
        "Selecione o Workspace desejado no topo e use 'Editar informações do Workspace' para alterar CNPJ, razão social, endereço, site ou perfil (Grupo vs. Integrador).",
        "Empresas marcadas como 'Desativada' não aparecem no restante do sistema, apenas nesta página para gestão e testes.",
      ],
    };
  }

  if (pathname === "/app/company") {
    return {
      title: "Administração da Empresa",
      module: "Configurações",
      whatItDoes: "Gerencia empresas, Workspaces (Grupos), perfil do usuário, dados cadastrais, identidade visual, equipes, filas, RBAC, SLA e LGPD.",
      objective: "Configurar cada empresa individualmente, agrupar múltiplas empresas em um Workspace e controlar permissões de visualização vs. edição.",
      requiredInfo: [
        "Use o seletor de empresa no topo da página (ou na barra superior global) para alternar a empresa exibida.",
        "Em Empresas & Grupos, cadastre novas empresas, crie um Workspace (Grupo) ou envie convite por CNPJ + e-mail do administrador.",
        "Empresas vinculadas por convite em modo somente leitura podem ser consultadas pelo Admin do Grupo sem permitir alterações cadastrais.",
      ],
    };
  }

  if (pathname === "/app/settings") {
    return {
      title: "Conexões e Canais",
      module: "Configurações",
      whatItDoes: "Conecta contas de WhatsApp (Evolution API e Meta Cloud API), Instagram Direct, agendas e define o roteamento padrão por canal.",
      objective: "Direcionar automaticamente cada número ou conta para a Área (Comercial, B2B ou Visitantes), Fila e Agente de IA corretos.",
      requiredInfo: [
        "QR Code / Pareamento para WhatsApp Evolution ou credenciais oficiais da Meta.",
        "Configuração de Área, Fila e Agente na seção Roteamento por Canal.",
      ],
    };
  }

  if (pathname === "/app/wizard") {
    return {
      title: "Wizard de Implantação",
      module: "Configurações",
      whatItDoes: "Assistente guiado em etapas para configurar empresa, identidade visual, canais, equipes e primeiros fluxos.",
      objective: "Colocar a operação em funcionamento rapidamente sem esquecer nenhuma etapa essencial.",
      requiredInfo: [
        "Preencha cada etapa na ordem sugerida ou avance para as etapas pendentes.",
      ],
    };
  }

  if (pathname === "/app/admin/kickoff") {
    return {
      title: "Respostas de Kickoff — Shopping Villamar",
      module: "Administração Global",
      whatItDoes: "Exibe todas as respostas enviadas pelo formulário público de Kickoff (/kickoff) com nome, cargo, e-mail, telefone e questionário completo.",
      objective: "Centralizar o alinhamento dos profissionais do projeto e exportar individualmente ou em lote para Markdown (.md).",
      requiredInfo: [
        "Compartilhe a rota pública /kickoff com os participantes (sem necessidade de login).",
        "Use 'Exportar .md' ou 'Exportar tudo (.md)' para gerar a documentação.",
      ],
    };
  }

  if (pathname === "/app/cms/usuarios") {
    return {
      title: "Usuários & Permissões do CMS",
      module: "CMS & Landing Pages",
      whatItDoes: "Define quais membros são Admin Geral, Gestores de Unidade ou Editores de Conteúdo e quais empreendimentos cada usuário pode visualizar e editar.",
      objective: "Garantir governança por empreendimento sem permitir alterações acidentais entre unidades.",
      requiredInfo: [
        "Selecione o papel de cada membro e marque as caixas das unidades autorizadas.",
      ],
    };
  }

  if (pathname.startsWith("/app/cms")) {
    return {
      title: "CMS Unificado & Landing Pages",
      module: "CMS & Landing Pages",
      whatItDoes: "Gerencia em uma única fonte de verdade os textos, banners, horários, diretório, eventos, campanhas, programação/webhooks, bases de conhecimento e cliques em links rastreados de cada empreendimento.",
      objective: "Manter Landing Pages e Agentes de IA (WhatsApp/Webchat) sempre sincronizados em tempo real.",
      requiredInfo: [
        "Cadastre ou importe o JSON inicial do empreendimento.",
        "Configure links de fallback (ex.: programação de cinema) e teste o agente na aba Simulador.",
      ],
      tips: "Toda edição invalida o cache da unidade automaticamente e aparece na hora tanto na LP quanto no atendimento.",
    };
  }

  if (pathname === "/app/admin") {
    return {
      title: "Console Global (SuperAdmin)",
      module: "Administração Global",
      whatItDoes: "Painel exclusivo do Administrador Global para gerenciar usuários, planos, provedores de IA e consumo mensal/diário de tokens.",
      objective: "Controlar infraestrutura, custos de modelos de IA e governança multi-tenant da plataforma.",
      requiredInfo: [
        "Chaves de API dos provedores de IA e seleção do modelo padrão ativo.",
      ],
    };
  }

  return DEFAULT_HELP;
}
