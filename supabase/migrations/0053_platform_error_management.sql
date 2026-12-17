-- 0053_platform_error_management.sql
-- Central de Gestão de Erros, Falhas e Chamados de Suporte Técnico
-- Otimizada para performance (índices compostos + deduplicação por fingerprint) e menor custo.

CREATE TABLE IF NOT EXISTS public.platform_error_catalog (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  codigo text NOT NULL UNIQUE,
  titulo text NOT NULL,
  descricao text NOT NULL,
  canal_padrao text NOT NULL DEFAULT 'sistema',
  severidade text NOT NULL DEFAULT 'high' CHECK (severidade IN ('low', 'medium', 'high', 'critical')),
  acao_recomendada text,
  ativo boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.platform_error_tickets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  protocolo text NOT NULL UNIQUE,
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  workspace_name text NOT NULL DEFAULT '',
  codigo text NOT NULL,
  descricao text NOT NULL,
  origem text,
  canal text NOT NULL DEFAULT 'sistema',
  severidade text NOT NULL DEFAULT 'high' CHECK (severidade IN ('low', 'medium', 'high', 'critical')),
  status text NOT NULL DEFAULT 'em_aberto' CHECK (status IN ('em_aberto', 'pendente', 'em_andamento', 'concluido', 'cancelado')),
  relatorio text,
  imagem_url text,
  fingerprint text,
  ocorrencias_count integer NOT NULL DEFAULT 1,
  ocorrencia_at timestamptz NOT NULL DEFAULT now(),
  ultima_ocorrencia_at timestamptz NOT NULL DEFAULT now(),
  reportado_por_user_id uuid,
  reportado_por_email text,
  suporte_acionado_em timestamptz,
  suporte_acionamentos_count integer NOT NULL DEFAULT 0,
  historico_notas jsonb NOT NULL DEFAULT '[]'::jsonb,
  meta jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Índices compostos para listagem instantânea (<5ms) e deduplicação rápida
CREATE INDEX IF NOT EXISTS idx_platform_error_tickets_ws_status_date
  ON public.platform_error_tickets (workspace_id, status, ocorrencia_at DESC);

CREATE INDEX IF NOT EXISTS idx_platform_error_tickets_status_date
  ON public.platform_error_tickets (status, ocorrencia_at DESC);

CREATE INDEX IF NOT EXISTS idx_platform_error_tickets_fingerprint_open
  ON public.platform_error_tickets (fingerprint, status, ultima_ocorrencia_at DESC)
  WHERE fingerprint IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_platform_error_tickets_codigo
  ON public.platform_error_tickets (codigo);

-- RLS ativado (operações no backend usam service_role com validação rigorosa de RBAC)
ALTER TABLE public.platform_error_catalog ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.platform_error_tickets ENABLE ROW LEVEL SECURITY;

-- Catálogo inicial com os códigos padrão da plataforma (idempotente)
INSERT INTO public.platform_error_catalog (codigo, titulo, descricao, canal_padrao, severidade, acao_recomendada)
VALUES
  (
    '[MILLA:C3H3A3T]',
    'Chatbot Milla da Landing Page Indisponível',
    'Assistente Milla indisponível ou com falha ao responder visitantes na landing page.',
    'webchat',
    'critical',
    'Verificar saldo/créditos e chave do provedor de IA em Console Global -> IA e testar /api/public/webchat/config.'
  ),
  (
    '[CHATBOT:C3H3A3T]',
    'Chatbot do Site Indisponível',
    'Widget do chatbot do site apresentou erro de resposta ou indisponibilidade do agente de IA.',
    'webchat',
    'critical',
    'Validar provedor de IA ativo, failover configurado e logs do orquestrador em produção.'
  ),
  (
    '[AI:C4R3D2T]',
    'Créditos ou Cota de IA Esgotados',
    'Provedor de IA retornou HTTP 402/429 por créditos esgotados ou limite de cota excedido.',
    'sistema',
    'critical',
    'Recarregar créditos no provedor principal ou habilitar um provedor secundário de failover no Console Global.'
  ),
  (
    '[WA:D1S0C0N]',
    'Serviço WhatsApp Desconectado',
    'Instância Evolution API ou API oficial do WhatsApp offline ou desconectada.',
    'whatsapp',
    'high',
    'Verificar estado da instância na aba Conexões -> WhatsApp e reconectar sessão via QR Code/Pareamento.'
  ),
  (
    '[LP:W1D9G3T]',
    'Falha ao Carregar Widget na Landing Page',
    'Erro ao carregar script widget.js, iframe do chat ou CORS bloqueado na Landing Page.',
    'landing_page',
    'high',
    'Conferir domínios autorizados (CORS) e ativação do script na Landing Page em Agentes & Canais.'
  ),
  (
    '[EMAIL:S4M0T9P]',
    'Falha no Envio de E-mail de Atendimento',
    'Erro ao disparar notificação por e-mail via SMTP ou Resend para a equipe de atendimento/suporte.',
    'email',
    'medium',
    'Validar variáveis RESEND_API_KEY ou SMTP_HOST/SMTP_USER/SMTP_PASS no servidor de produção.'
  ),
  (
    '[CRM:A5P0I00]',
    'Erro Interno de API / Banco de Dados',
    'Falha inesperada em rota da aplicação, integração webhook ou consulta ao banco de dados.',
    'api',
    'high',
    'Inspecionar logs da aplicação no servidor, status de /api/health e conectividade com o Supabase.'
  )
ON CONFLICT (codigo) DO NOTHING;
