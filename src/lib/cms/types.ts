export type CmsPapel = "admin_geral" | "gestor_unidade" | "editor_conteudo";

export type AgentePapel = "orquestrador" | "atendimento_unidade" | "especialista_intencao";

export type KnowledgeEscopo = "global" | "empreendimento" | "sazonal";

export type LinkOrigemTipo =
  | "evento"
  | "campanha"
  | "programacao"
  | "banner"
  | "diretorio"
  | "fallback"
  | "faq";

export type IntegracaoColecao =
  | "programacao_dinamica"
  | "agenda_eventos"
  | "campanhas_ofertas"
  | "diretorio_itens";

export type CmsIntent =
  | "horario_acesso"
  | "estacionamento_servicos"
  | "busca_diretorio"
  | "eventos"
  | "campanhas"
  | "programacao_dinamica"
  | "comercial_locacao"
  | "suporte_chamado"
  | "institucional_faq"
  | "fora_escopo";

export interface IdentidadeLp {
  logo_url?: string | null;
  titulo_seo?: string | null;
  descricao_seo?: string | null;
  texto_hero?: string | null;
  subtitulo_hero?: string | null;
  cta_principal?: {
    texto?: string | null;
    url?: string | null;
  } | null;
}

export interface ContatosEmpreendimento {
  endereco_completo?: string | null;
  link_mapa?: string | null;
  telefone?: string | null;
  whatsapp?: string | null;
  email?: string | null;
  redes_sociais?: Array<{ rede?: string; url?: string } | string>;
  sac_ou_administracao?: string | null;
}

export interface HorarioPadraoItem {
  area: string;
  horarios: string;
}

export interface HorarioEspecialItem {
  data: string; // AAAA-MM-DD
  motivo: string;
  horarios: string;
}

export interface EmpreendimentoRow {
  id: string;
  workspace_id: string;
  nome: string;
  apelidos_unidade: string[];
  slug: string;
  tipo_negocio: string;
  dominio_ou_rota_lp: string | null;
  identidade_lp: IdentidadeLp;
  contatos: ContatosEmpreendimento;
  horarios_padrao: HorarioPadraoItem[];
  horarios_especiais: HorarioEspecialItem[];
  estacionamento_e_acesso: string | null;
  servicos_e_facilidades: string[];
  links_fallback: Record<string, string | null>;
  base_conhecimento_padrao_id: string | null;
  agente_customizado_id: string | null;
  ordem: number;
  cache_version: number;
  ativo: boolean;
  criado_em: string;
  atualizado_em: string;
}

export type BannerLocalExibicao = "hero_carrossel" | "banner_meio" | "carrossel_destaques";

export interface LpBannerRow {
  id: string;
  workspace_id: string;
  empreendimento_id: string;
  local_exibicao: BannerLocalExibicao;
  ordem: number;
  titulo: string | null;
  subtitulo: string | null;
  texto_apoio: string | null;
  imagem_desktop_url: string | null;
  imagem_mobile_url: string | null;
  video_url: string | null;
  cta_texto: string | null;
  cta_url: string | null;
  data_inicio: string | null;
  data_fim: string | null;
  visivel_para_agente: boolean;
  ativo: boolean;
  atualizado_em: string;
}

export type BlocoTipo =
  | "texto_rico"
  | "lista_topicos"
  | "video_destaque"
  | "galeria_imagens"
  | "links_uteis";

export interface LpTopicoItem {
  titulo: string;
  descricao?: string;
  icone?: string;
}

export interface LpMidiaItem {
  tipo: "imagem" | "video";
  url: string;
  legenda?: string;
}

export interface LpLinkItem {
  rotulo: string;
  url: string;
}

export interface LpBlocoRow {
  id: string;
  workspace_id: string;
  empreendimento_id: string;
  secao_chave: string;
  ordem: number;
  tipo_bloco: BlocoTipo;
  titulo: string | null;
  conteudo_texto: string | null;
  topicos: LpTopicoItem[];
  midias: LpMidiaItem[];
  links: LpLinkItem[];
  visivel_para_agente: boolean;
  ativo: boolean;
  atualizado_em: string;
}

export interface DiretorioItemRow {
  id: string;
  workspace_id: string;
  empreendimento_id: string;
  nome: string;
  categoria: string | null;
  subcategoria: string | null;
  apelidos_busca: string[];
  palavras_chave: string[];
  termos_busca: string | null;
  localizacao: string | null;
  descricao_curta: string | null;
  horario_especifico: string | null;
  telefone_whatsapp: string | null;
  site_ou_instagram: string | null;
  logo_url: string | null;
  destaque_lp: boolean;
  origem_dados: string;
  integracao_id: string | null;
  external_id: string | null;
  ultima_sincronizacao: string | null;
  ativo: boolean;
  atualizado_em: string;
}

export interface AgendaEventoRow {
  id: string;
  workspace_id: string;
  empreendimento_id: string;
  titulo: string;
  categoria: string | null;
  descricao_curta: string | null;
  local_interno: string | null;
  data_inicio: string;
  data_fim: string;
  horarios_texto: string | null;
  gratuito: boolean;
  valor_ou_regra: string | null;
  link_detalhes_ou_inscricao: string | null;
  imagem_url: string | null;
  video_url: string | null;
  origem_dados: string;
  integracao_id: string | null;
  external_id: string | null;
  ultima_sincronizacao: string | null;
  ativo: boolean;
  atualizado_em: string;
}

export interface CampanhaOfertaRow {
  id: string;
  workspace_id: string;
  empreendimento_id: string;
  titulo: string;
  item_relacionado_id: string | null;
  descricao: string | null;
  regras_principais: string | null;
  data_inicio: string;
  data_fim: string;
  link_regulamento: string | null;
  imagem_url: string | null;
  origem_dados: string;
  integracao_id: string | null;
  external_id: string | null;
  ultima_sincronizacao: string | null;
  ativo: boolean;
  atualizado_em: string;
}

export interface ProgramacaoSessaoItem {
  dia?: string;
  hora?: string;
  sala?: string;
  formato?: string;
  preco?: string;
}

export interface ProgramacaoDinamicaRow {
  id: string;
  workspace_id: string;
  empreendimento_id: string;
  tipo_programacao: string;
  titulo: string;
  categoria_genero: string | null;
  classificacao: string | null;
  descricao_curta: string | null;
  horarios_sessoes: ProgramacaoSessaoItem[];
  link_externo: string | null;
  imagem_url: string | null;
  video_trailer_url: string | null;
  data_inicio: string;
  data_fim: string;
  origem_dados: string;
  integracao_id: string | null;
  external_id: string | null;
  ultima_sincronizacao: string | null;
  ativo: boolean;
  atualizado_em: string;
}

export interface LinkRastreavelRow {
  id: string;
  codigo_curto: string;
  workspace_id: string;
  empreendimento_id: string | null;
  url_destino_original: string;
  origem_tipo: LinkOrigemTipo;
  origem_id: string | null;
  utm_source: string;
  utm_medium: string;
  utm_campaign: string | null;
  total_envios: number;
  total_cliques: number;
  criado_em: string;
}

export interface IntegracaoSyncRow {
  id: string;
  workspace_id: string;
  empreendimento_id: string;
  nome: string;
  colecao_destino: IntegracaoColecao;
  modo: "webhook_inbound" | "api_polling";
  url_polling: string | null;
  webhook_secret_hash: string | null;
  webhook_secret_prefixo: string | null;
  ultimo_status: string | null;
  ultimo_erro: string | null;
  ultimo_resumo: Record<string, unknown> | null;
  ultima_execucao: string | null;
  ativo: boolean;
  criado_em: string;
  atualizado_em: string;
}

export interface AtendimentoLogRow {
  id: string;
  workspace_id: string;
  empreendimento_id: string | null;
  conversation_id: string | null;
  canal: string | null;
  agente_executado: string | null;
  houve_delegacao: boolean;
  intencao: string | null;
  colecoes_consultadas: string[];
  bases_consultadas: string[];
  links_rastreados_gerados: number;
  cache_hit: boolean;
  modelo_utilizado: string | null;
  tokens_entrada: number;
  tokens_saida: number;
  latencia_ms: number;
  simulacao: boolean;
  criado_em: string;
}

export interface CmsInitialImportPayload {
  empreendimento: {
    nome: string;
    apelidos_unidade?: string[];
    slug?: string;
    tipo_negocio?: string;
    contatos?: ContatosEmpreendimento;
    horarios_padrao?: HorarioPadraoItem[];
    horarios_especiais?: HorarioEspecialItem[];
    estacionamento_e_acesso?: string | null;
    servicos_e_facilidades?: string[];
    links_fallback?: Record<string, string | null>;
  };
  diretorio_itens?: Array<{
    nome: string;
    categoria?: string | null;
    subcategoria?: string | null;
    apelidos_busca?: string[];
    palavras_chave?: string[];
    localizacao?: string | null;
    descricao_curta?: string | null;
    horario_especifico?: string | null;
    telefone_whatsapp?: string | null;
    site_ou_instagram?: string | null;
    logo_url?: string | null;
    destaque_lp?: boolean;
    ativo?: boolean;
  }>;
  agenda_eventos?: Array<{
    titulo: string;
    categoria?: string | null;
    descricao_curta?: string | null;
    local_interno?: string | null;
    data_inicio: string;
    data_fim: string;
    horarios_texto?: string | null;
    gratuito?: boolean;
    valor_ou_regra?: string | null;
    link_detalhes_ou_inscricao?: string | null;
    imagem_url?: string | null;
    video_url?: string | null;
    ativo?: boolean;
  }>;
  campanhas_ofertas?: Array<{
    titulo: string;
    descricao?: string | null;
    regras_principais?: string | null;
    data_inicio: string;
    data_fim: string;
    link_regulamento?: string | null;
    imagem_url?: string | null;
    ativo?: boolean;
  }>;
  programacao_dinamica?: Array<{
    tipo_programacao?: string;
    titulo: string;
    categoria_genero?: string | null;
    classificacao?: string | null;
    descricao_curta?: string | null;
    horarios_sessoes?: ProgramacaoSessaoItem[];
    link_externo?: string | null;
    imagem_url?: string | null;
    video_trailer_url?: string | null;
    data_inicio: string;
    data_fim: string;
    ativo?: boolean;
  }>;
  base_conhecimento_blocos?: Array<{
    titulo_secao: string;
    categoria?: string;
    conteudo_markdown: string;
    perguntas_tipicas?: string[];
    tags?: string[];
    url_origem?: string | null;
    midias_relacionadas?: string[];
  }>;
}
