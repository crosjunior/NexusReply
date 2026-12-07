export type KickoffQuestionType = "text" | "textarea" | "radio" | "checkbox" | "scale" | "combo";

export interface KickoffQuestion {
  id: string;
  num: number;
  section: number;
  sectionTitle: string;
  sectionSubtitle: string;
  label: string;
  hint?: string;
  type: KickoffQuestionType;
  placeholder?: string;
  options?: string[];
  allowOther?: boolean;
  quickChips?: { label: string; text: string }[];
  scaleMinLabel?: string;
  scaleMaxLabel?: string;
  comboTextareaPlaceholder?: string;
}

export interface KickoffAnswerItem {
  id: string;
  section: string;
  question: string;
  answer: string;
}

export interface KickoffResponseRow {
  id: string;
  project_slug: string;
  name: string;
  email: string;
  role: string;
  phone: string;
  answers: KickoffAnswerItem[];
  created_at: string;
}

export const KICKOFF_SECTIONS = [
  {
    num: 1,
    title: "Identificação e Governança do Projeto",
    subtitle: "Definição de responsáveis, canais conectados, acessos e horários da operação comercial.",
  },
  {
    num: 2,
    title: "Diagnóstico do Processo Comercial Atual e Gargalos",
    subtitle: "Mapeamento dos pontos de vazamento do funil, ciclo de vendas e divisão da carteira.",
  },
  {
    num: 3,
    title: "Campanhas de Marketing, Tráfego Pago e Rastreamento",
    subtitle: "Alinhamento entre mídia paga, Landing Page 3D, filtros de ruído e rastreamento por UTM.",
  },
  {
    num: 4,
    title: "Tenant Mix, Estoque de Lojas e Transparência Comercial",
    subtitle: "Prioridades de segmentos, regras de transparência de valores e atendimento VIP.",
  },
  {
    num: 5,
    title: "Encantamento, Objeções Reais e Cadência de Nutrição",
    subtitle: "Argumentos vencedores, provas sociais autorizadas e ritmo de follow-up.",
  },
  {
    num: 6,
    title: "Persona da IA, Tom de Voz e Regras de Handoff",
    subtitle: "Identidade do assistente, critérios de passagem para o executivo e limites de segurança.",
  },
  {
    num: 7,
    title: "Agendamento, Calibração e Sucesso do Piloto (30 dias)",
    subtitle: "Definição do formato de reuniões, insumos para treinamento e KPIs oficiais do piloto.",
  },
];

export const KICKOFF_QUESTIONS: KickoffQuestion[] = [
  // Seção 1 (Pergunta 3 original removida conforme solicitação)
  {
    id: "q3",
    num: 3,
    section: 1,
    sectionTitle: "Seção 1: Identificação e Governança do Projeto",
    sectionSubtitle: "Definição de responsáveis, canais conectados, acessos e horários da operação comercial.",
    label: "Quais canais serão conectados nesta 1ª fase do Shopping Villamar?",
    type: "checkbox",
    options: ["WhatsApp Comercial dedicado", "Instagram @villamarshopping", "Chatbot no site / Landing Page 3D", "Não se aplica"],
    allowOther: true,
  },
  {
    id: "q4",
    num: 4,
    section: 1,
    sectionTitle: "Seção 1: Identificação e Governança do Projeto",
    sectionSubtitle: "",
    label: "Qual tipo de conexão WhatsApp preferem inicialmente?",
    type: "radio",
    options: ["Evolution API com número dedicado conforme proposta", "API Oficial da Meta desde o dia 1", "A definir na imersão", "Não se aplica"],
  },
  {
    id: "q5",
    num: 5,
    section: 1,
    sectionTitle: "Seção 1: Identificação e Governança do Projeto",
    sectionSubtitle: "",
    label: "Quais perfis de acesso serão necessários no painel?",
    type: "checkbox",
    options: ["Administrador / Diretoria", "Gestor Comercial", "Executivos de Vendas", "Visualizador / Auditoria", "Não se aplica"],
  },
  {
    id: "q6",
    num: 6,
    section: 1,
    sectionTitle: "Seção 1: Identificação e Governança do Projeto",
    sectionSubtitle: "",
    label: "Qual o horário oficial de atendimento humano da equipe comercial?",
    type: "text",
    placeholder: "Ex.: Seg a Sex das 9h às 18h, Sáb das 9h às 13h (ou clique em 'Não se aplica')",
  },

  // Seção 2
  {
    id: "q7",
    num: 7,
    section: 2,
    sectionTitle: "Seção 2: Diagnóstico do Processo Comercial Atual e Gargalos",
    sectionSubtitle: "Mapeamento dos pontos de vazamento do funil, ciclo de vendas e divisão da carteira.",
    label: "Considerando o histórico de captação (~800 leads para 107 conversões), onde está hoje o maior vazamento do funil?",
    type: "checkbox",
    options: [
      "Demora na 1ª resposta",
      "Falta de follow-up após envio do material",
      "Desistência na apresentação de CDU/CO",
      "Travamento na proposta/análise cadastral",
      "Excesso de leads desqualificados",
      "Não se aplica",
    ],
  },
  {
    id: "q8",
    num: 8,
    section: 2,
    sectionTitle: "Seção 2: Diagnóstico do Processo Comercial Atual e Gargalos",
    sectionSubtitle: "",
    label: "Qual o tempo médio do ciclo comercial hoje (1º contato até assinatura) e qual etapa mais trava o fechamento?",
    type: "combo",
    options: [
      "Aprovação de Tenant Mix",
      "Negociação de CDU e Custo de Ocupação",
      "Custo da obra \"em osso\"",
      "Prazo de análise de ressalvas contratuais (2+2 dias úteis)",
      "Aprovação cadastral / fiador",
      "Não se aplica",
    ],
    comboTextareaPlaceholder: "Complemente com o tempo médio atual (ex.: 45 a 60 dias) ou informe 'Não se aplica'...",
  },
  {
    id: "q9",
    num: 9,
    section: 2,
    sectionTitle: "Seção 2: Diagnóstico do Processo Comercial Atual e Gargalos",
    sectionSubtitle: "",
    label: "Como funcionará a convivência entre Prospecção Ativa (campo/rua) e Inbound Digital no CRM?",
    type: "radio",
    options: [
      "Manter prospecção de campo registrando no mesmo CRM",
      "Migrar gradualmente para 100% digital",
      "Equipes separadas para campo e digital",
      "Não se aplica",
    ],
  },
  {
    id: "q10",
    num: 10,
    section: 2,
    sectionTitle: "Seção 2: Diagnóstico do Processo Comercial Atual e Gargalos",
    sectionSubtitle: "",
    label: "Como a carteira de leads deve ser distribuída entre os executivos de vendas?",
    type: "radio",
    options: [
      "Por porte da loja (Satélite / Megaloja / Semi-Âncora / Âncora)",
      "Por segmento (Alimentação vs. Varejo/Serviços)",
      "Rodízio igualitário automático",
      "A definir",
      "Não se aplica",
    ],
  },
  {
    id: "q11",
    num: 11,
    section: 2,
    sectionTitle: "Seção 2: Diagnóstico do Processo Comercial Atual e Gargalos",
    sectionSubtitle: "",
    label: "Sobre a exigência de Fiador PF com imóvel de valor venal > 10x o Custo de Ocupação: a IA já deve sinalizar essa exigência antes da reunião?",
    type: "radio",
    options: [
      "Sim, sinalizar sutilmente na qualificação para filtrar",
      "Não, deixar exclusivamente para o executivo comercial na reunião",
      "Depende do perfil da marca/franquia",
      "Não se aplica",
    ],
  },

  // Seção 3
  {
    id: "q12",
    num: 12,
    section: 3,
    sectionTitle: "Seção 3: Campanhas de Marketing, Tráfego Pago e Rastreamento",
    sectionSubtitle: "Alinhamento entre mídia paga, Landing Page 3D, filtros de ruído e rastreamento por UTM.",
    label: "Quais canais de aquisição estão rodando ou previstos?",
    type: "checkbox",
    options: [
      "Meta Ads Click-to-WhatsApp",
      "Instagram Direct / Reels",
      "Google Search",
      "LinkedIn B2B",
      "Portais Imobiliários",
      "Mídia OOH / Local",
      "Não se aplica",
    ],
  },
  {
    id: "q13",
    num: 13,
    section: 3,
    sectionTitle: "Seção 3: Campanhas de Marketing, Tráfego Pago e Rastreamento",
    sectionSubtitle: "",
    label: "Quem opera a gestão de tráfego pago hoje?",
    type: "radio",
    options: ["Equipe interna do Grupo Mendes", "Agência externa", "Modelo híbrido", "Ainda será contratado", "Não se aplica"],
  },
  {
    id: "q14",
    num: 14,
    section: 3,
    sectionTitle: "Seção 3: Campanhas de Marketing, Tráfego Pago e Rastreamento",
    sectionSubtitle: "",
    label: "As campanhas serão segmentadas por perfil (ex.: franquias, gastronomia 3º piso, lojistas locais) com mensagens pré-preenchidas diferentes para a IA?",
    type: "radio",
    options: [
      "Sim, queremos criativos e mensagens segmentadas",
      "Não, campanha institucional única",
      "Precisamos de apoio da Conexão Ágil para desenhar",
      "Não se aplica",
    ],
  },
  {
    id: "q15",
    num: 15,
    section: 3,
    sectionTitle: "Seção 3: Campanhas de Marketing, Tráfego Pago e Rastreamento",
    sectionSubtitle: "",
    label: "Como a IA deve tratar o \"ruído\" das campanhas (visitantes achando que já inaugurou, envio de currículos, microempreendedores sem perfil)?",
    hint: "Clique nas sugestões abaixo para adicionar rapidamente ou use 'Não se aplica':",
    type: "textarea",
    quickChips: [
      { label: "+ Regra Visitantes", text: "Visitantes: informar com gentileza a previsão de inauguração e convidar a seguir @villamarshopping." },
      { label: "+ Regra Currículos", text: "Currículos: direcionar para o portal oficial grupomendes.gupy.io sem abrir card no CRM." },
      { label: "+ Regra Desqualificados", text: "Sem perfil de shopping: agradecer o interesse e encerrar cordialmente mantendo a base limpa." },
    ],
    placeholder: "Descreva como a IA deve responder e encerrar cada tipo de ruído...",
  },
  {
    id: "q16",
    num: 16,
    section: 3,
    sectionTitle: "Seção 3: Campanhas de Marketing, Tráfego Pago e Rastreamento",
    sectionSubtitle: "",
    label: "Qual será o papel da Landing Page + Modelo 3D no funil?",
    type: "radio",
    options: [
      "Tráfego vai para LP 3D + Chatbot e depois WhatsApp",
      "Tráfego vai direto ao WhatsApp e a IA envia o link do Tour 3D para encantar",
      "Ambos os caminhos em paralelo",
      "Não se aplica",
    ],
  },
  {
    id: "q17",
    num: 17,
    section: 3,
    sectionTitle: "Seção 3: Campanhas de Marketing, Tráfego Pago e Rastreamento",
    sectionSubtitle: "",
    label: "Qual a meta mensal de leads até a inauguração e vocês já utilizam UTMs para rastrear qual anúncio gera reuniões?",
    type: "textarea",
    placeholder: "Ex.: Meta de 600 leads/mês; precisamos padronizar UTMs com a agência...",
  },

  // Seção 4
  {
    id: "q18",
    num: 18,
    section: 4,
    sectionTitle: "Seção 4: Tenant Mix, Estoque de Lojas e Transparência Comercial",
    sectionSubtitle: "Prioridades de segmentos, regras de transparência de valores e atendimento VIP.",
    label: "Quais segmentos são PRIORIDADE MÁXIMA hoje e quais já estão SATURADOS/RESTRITOS nos 3 pavimentos?",
    type: "textarea",
    placeholder: "Ex.: Prioridade: moda feminina, restaurantes, serviços; Saturados: óticas no 1º piso...",
  },
  {
    id: "q19",
    num: 19,
    section: 4,
    sectionTitle: "Seção 4: Tenant Mix, Estoque de Lojas e Transparência Comercial",
    sectionSubtitle: "",
    label: "O que a IA tem autorização para abrir sobre valores e regras contratuais (CDU, CO, acréscimo de dezembro, Fundo de Reserva Pré-Inaugural 40%, loja em osso)?",
    type: "radio",
    options: [
      "Explicar apenas conceitos e regras gerais, deixando valores para o executivo",
      "Abrir faixas estimadas de m²/CO para filtrar curiosos",
      "Apenas apresentar o projeto e agendar reunião sem citar cláusulas",
      "Não se aplica",
    ],
  },
  {
    id: "q20",
    num: 20,
    section: 4,
    sectionTitle: "Seção 4: Tenant Mix, Estoque de Lojas e Transparência Comercial",
    sectionSubtitle: "",
    label: "Como tratar contatos VIP (diretores de expansão de grandes redes, âncoras ou franqueadoras nacionais)?",
    type: "radio",
    options: [
      "Via expressa / Fast-track imediato para Diretoria ou Gerência Comercial",
      "Passar pela qualificação básica da IA com prioridade máxima",
      "Mesmo fluxo padrão",
      "Não se aplica",
    ],
  },
  {
    id: "q21",
    num: 21,
    section: 4,
    sectionTitle: "Seção 4: Tenant Mix, Estoque de Lojas e Transparência Comercial",
    sectionSubtitle: "",
    label: "Quem atualizará a disponibilidade de SUCs/metragens na base da IA e com qual frequência?",
    type: "text",
    placeholder: "Ex.: Coordenador comercial — atualização semanal toda segunda-feira",
  },

  // Seção 5
  {
    id: "q22",
    num: 22,
    section: 5,
    sectionTitle: "Seção 5: Encantamento, Objeções Reais e Cadência de Nutrição",
    sectionSubtitle: "Argumentos vencedores, provas sociais autorizadas e ritmo de follow-up.",
    label: "Quais são as 5 maiores objeções na mesa de negociação hoje e quais argumentos melhor convertem?",
    hint: "Exemplos: prazo de inauguração, comparação com loja de rua na Av. Pres. Kennedy, obra em osso, integração de PDV.",
    type: "textarea",
    placeholder: "Liste as principais objeções e os argumentos de contorno utilizados pelo time...",
  },
  {
    id: "q23",
    num: 23,
    section: 5,
    sectionTitle: "Seção 5: Encantamento, Objeções Reais e Cadência de Nutrição",
    sectionSubtitle: "",
    label: "Quais marcas confirmadas (ex.: Cineflix, Magic Games, Kopenhagen, etc.) e materiais ricos (book PDF, vídeos da obra, arquitetura, dados de público) a IA pode usar como prova social?",
    type: "textarea",
    placeholder: "Informe marcas e materiais autorizados ou eventuais restrições de divulgação...",
  },
  {
    id: "q24",
    num: 24,
    section: 5,
    sectionTitle: "Seção 5: Encantamento, Objeções Reais e Cadência de Nutrição",
    sectionSubtitle: "",
    label: "Qual cadência de follow-up (aquecimento/reativação) é ideal para este público de alta renda sem parecer invasiva?",
    type: "checkbox",
    options: [
      "D+1 (24 horas após o último contato)",
      "D+3 (3 dias depois com material complementar)",
      "D+7 (1 semana depois)",
      "D+15 (Reativação quinzenal)",
      "Mensal com novidades da obra e novas âncoras",
      "Não se aplica",
    ],
  },

  // Seção 6
  {
    id: "q25",
    num: 25,
    section: 6,
    sectionTitle: "Seção 6: Persona da IA, Tom de Voz e Regras de Handoff",
    sectionSubtitle: "Identidade do assistente, critérios de passagem para o executivo e limites de segurança.",
    label: "Nome sugerido para o agente de IA e estilo visual/avatar",
    type: "text",
    placeholder: "Ex.: 'Marina — Consultora Villamar' com logotipo oficial do shopping",
  },
  {
    id: "q26",
    num: 26,
    section: 6,
    sectionTitle: "Seção 6: Persona da IA, Tom de Voz e Regras de Handoff",
    sectionSubtitle: "",
    label: "Nível de formalidade desejado na comunicação",
    type: "scale",
    options: [
      "1 - Muito descontraído",
      "2 - Leve e amigável",
      "3 - Equilibrado / Consultivo",
      "4 - Corporativo elegante",
      "5 - Executivo sofisticado/formal",
      "Não se aplica",
    ],
    scaleMinLabel: "1 = Muito descontraído",
    scaleMaxLabel: "5 = Executivo sofisticado/formal",
  },
  {
    id: "q27",
    num: 27,
    section: 6,
    sectionTitle: "Seção 6: Persona da IA, Tom de Voz e Regras de Handoff",
    sectionSubtitle: "",
    label: "Uso de emojis nas mensagens do WhatsApp/Instagram",
    type: "radio",
    options: ["Nenhum emoji", "Uso discreto e elegante", "Uso moderado", "Não se aplica"],
  },
  {
    id: "q28",
    num: 28,
    section: 6,
    sectionTitle: "Seção 6: Persona da IA, Tom de Voz e Regras de Handoff",
    sectionSubtitle: "",
    label: "Quais critérios mínimos definem um \"Lead Pronto\" (MQL → SQL) para agendar com o executivo?",
    type: "checkbox",
    options: [
      "Marca/CNPJ identificado",
      "Segmento compatível com Tenant Mix",
      "Modelo definido (expansão / franquia / realocação)",
      "Metragem e piso desejados",
      "Ciência do modelo de shopping/obra",
      "Não se aplica",
    ],
  },
  {
    id: "q29",
    num: 29,
    section: 6,
    sectionTitle: "Seção 6: Persona da IA, Tom de Voz e Regras de Handoff",
    sectionSubtitle: "",
    label: "Como o agente deve agir quando o lead pede para falar com um humano imediatamente?",
    type: "radio",
    options: [
      "Transferir imediatamente para o executivo de plantão",
      "Pedir apenas nome e segmento antes de transferir",
      "Tentar responder a dúvida e oferecer transferência em seguida",
      "Não se aplica",
    ],
  },
  {
    id: "q30",
    num: 30,
    section: 6,
    sectionTitle: "Seção 6: Persona da IA, Tom de Voz e Regras de Handoff",
    sectionSubtitle: "",
    label: "Como o agente deve agir quando não encontrar a resposta na base oficial (RAG) ou fora do horário comercial?",
    type: "textarea",
    placeholder: "Ex.: Informar que validará com o especialista, registrar a dúvida e agendar retorno para o próximo dia útil...",
  },

  // Seção 7
  {
    id: "q31",
    num: 31,
    section: 7,
    sectionTitle: "Seção 7: Agendamento, Calibração e Sucesso do Piloto (30 dias)",
    sectionSubtitle: "Definição do formato de reuniões, insumos para treinamento e KPIs oficiais do piloto.",
    label: "Qual o formato principal da reunião agendada automaticamente pela IA?",
    type: "checkbox",
    options: [
      "Videochamada Google Meet / Teams",
      "Visita presencial ao estande/obra em Praia Grande",
      "Reunião presencial na sede em Santos",
      "Não se aplica",
    ],
  },
  {
    id: "q32",
    num: 32,
    section: 7,
    sectionTitle: "Seção 7: Agendamento, Calibração e Sucesso do Piloto (30 dias)",
    sectionSubtitle: "",
    label: "O time comercial pode compartilhar 10 a 15 históricos reais de conversas (ganhas e perdidas) para treinar os agentes?",
    type: "radio",
    options: ["Sim, enviaremos na semana 1", "Parcialmente / apenas objeções resumidas", "Não temos histórico salvo", "Não se aplica"],
  },
  {
    id: "q33",
    num: 33,
    section: 7,
    sectionTitle: "Seção 7: Agendamento, Calibração e Sucesso do Piloto (30 dias)",
    sectionSubtitle: "",
    label: "Quais os 3 principais indicadores (KPIs) para considerar o piloto de 30 dias um sucesso absoluto?",
    type: "textarea",
    placeholder: "Ex.: 1) 1ª resposta em menos de 1 minuto; 2) X reuniões qualificadas/semana; 3) Redução de curiosos no WhatsApp...",
  },
  {
    id: "q34",
    num: 34,
    section: 7,
    sectionTitle: "Seção 7: Agendamento, Calibração e Sucesso do Piloto (30 dias)",
    sectionSubtitle: "",
    label: "Observações finais ou links/documentos adicionais importantes",
    type: "textarea",
    placeholder: "Espaço livre para links, comentários ou prioridades extras da diretoria...",
  },
];

export function formatKickoffMarkdown(rows: KickoffResponseRow[]): string {
  const header = [
    "# Respostas de Kickoff e Alinhamento — Shopping Villamar",
    `Exportado em: ${new Date().toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })}`,
    `Total de respostas: ${rows.length}`,
    "",
    "---",
    "",
  ];

  const blocks = rows.map((r, idx) => {
    const lines: string[] = [
      `## ${idx + 1}. ${r.name} (${r.role})`,
      `- **E-mail:** ${r.email}`,
      `- **Telefone / WhatsApp:** ${r.phone}`,
      `- **Enviado em:** ${new Date(r.created_at).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })}`,
      "",
    ];
    let lastSec = "";
    for (const item of Array.isArray(r.answers) ? r.answers : []) {
      if (item.section && item.section !== lastSec) {
        lines.push(`### ${item.section}`, "");
        lastSec = item.section;
      }
      lines.push(`**${item.question}**`, `${item.answer || "Não se aplica"}`, "");
    }
    lines.push("---", "");
    return lines.join("\n");
  });

  return [...header, ...blocks].join("\n");
}
