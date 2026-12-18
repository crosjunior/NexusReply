-- =============================================================================
-- NexusReply — Migration 0057: Grupo Mendes Incremental Delta
-- -----------------------------------------------------------------------------
-- 100% idempotente (IF NOT EXISTS, ON CONFLICT DO NOTHING, blocos DO $$ seguros).
-- Cobre:
--   • Seção 1: Patrocínio (banners, diretório, agenda), SEO indexável e
--              deduplicação de lojas duplicadas do Praiamar Shopping
--   • Seção 2: Governança de Bases de Conhecimento (tipo_base + vigência) e
--              Agentes IA (empreendimentos_atendidos, modo_operacao, OTP, canais)
--   • Seção 3: OTP & Aprovação Delegada (contatos_autenticados, otp_validacoes,
--              solicitacoes_acesso_chamados)
--   • Seção 4: Leads Públicos (#LD-XXXX) e Agendamentos Comerciais
--   • Seção 6: Regras de SLA por Empreendimento (sla_regras + seeds Shopping e
--              Corporate 24h) e FKs incrementais em tickets
--   • Seção 8: Configuração de Custos de Atendimento (config_custos_atendimento
--              + seeds padrão por empreendimento)
--   • RLS alinhado às migrations 0017 e 0056
-- =============================================================================

SET lock_timeout = '5s';

-- =============================================================================
-- SEÇÃO 1 — Patrocínio, SEO & Deduplicação Praiamar
-- =============================================================================

DO $$
DECLARE
  v_table text;
BEGIN
  FOREACH v_table IN ARRAY ARRAY['lp_banners_carrossel', 'diretorio_itens', 'agenda_eventos']
  LOOP
    IF EXISTS (
      SELECT 1
      FROM information_schema.tables
      WHERE table_schema = 'public' AND table_name = v_table
    ) THEN
      EXECUTE format(
        'ALTER TABLE public.%I
           ADD COLUMN IF NOT EXISTS patrocinado boolean NOT NULL DEFAULT false,
           ADD COLUMN IF NOT EXISTS patrocinio_inicio date,
           ADD COLUMN IF NOT EXISTS patrocinio_fim date,
           ADD COLUMN IF NOT EXISTS ordem_patrocinio integer NOT NULL DEFAULT 100',
        v_table
      );
      EXECUTE format(
        'CREATE INDEX IF NOT EXISTS %I ON public.%I (empreendimento_id, patrocinado, ordem_patrocinio) WHERE patrocinado = true',
        'idx_' || v_table || '_patrocinado',
        v_table
      );
    END IF;
  END LOOP;

  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'empreendimentos'
  ) THEN
    ALTER TABLE public.empreendimentos
      ADD COLUMN IF NOT EXISTS seo_indexavel boolean NOT NULL DEFAULT false;
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'cms_sites'
  ) THEN
    ALTER TABLE public.cms_sites
      ADD COLUMN IF NOT EXISTS seo_indexavel boolean NOT NULL DEFAULT false;
  END IF;
END $$;

-- Deduplicação idempotente das lojas duplicadas do Praiamar Shopping
-- (CARMEN STEFFENS / CARMEN STEFFENS MAISON, LE LIS BLANC, RIHAPPY / RI HAPPY)
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'diretorio_itens'
  ) AND EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'empreendimentos'
  ) THEN
    WITH praiamar_emps AS (
      SELECT id
      FROM public.empreendimentos
      WHERE slug ILIKE 'praiamar%'
        AND slug NOT ILIKE '%corporate%'
    ),
    ranked AS (
      SELECT
        d.id,
        ROW_NUMBER() OVER (
          PARTITION BY
            d.empreendimento_id,
            CASE
              WHEN regexp_replace(upper(trim(d.nome)), '\s+', ' ', 'g') IN ('RI HAPPY', 'RIHAPPY') THEN 'RIHAPPY'
              ELSE regexp_replace(upper(trim(d.nome)), '\s+', ' ', 'g')
            END
          ORDER BY d.atualizado_em ASC NULLS LAST, d.id ASC
        ) AS rn
      FROM public.diretorio_itens d
      JOIN praiamar_emps pe ON pe.id = d.empreendimento_id
      WHERE regexp_replace(upper(trim(d.nome)), '\s+', ' ', 'g') LIKE 'CARMEN STEFFENS%'
         OR regexp_replace(upper(trim(d.nome)), '\s+', ' ', 'g') LIKE 'LE LIS BLANC%'
         OR regexp_replace(upper(trim(d.nome)), '\s+', ' ', 'g') IN ('RIHAPPY', 'RI HAPPY')
    )
    DELETE FROM public.diretorio_itens d
    USING ranked r
    WHERE d.id = r.id
      AND r.rn > 1;
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'cms_items'
  ) THEN
    WITH ranked AS (
      SELECT
        c.id,
        ROW_NUMBER() OVER (
          PARTITION BY
            c.collection,
            CASE
              WHEN regexp_replace(upper(trim(c.title)), '\s+', ' ', 'g') IN ('RI HAPPY', 'RIHAPPY') THEN 'RIHAPPY'
              ELSE regexp_replace(upper(trim(c.title)), '\s+', ' ', 'g')
            END
          ORDER BY c.created_at ASC NULLS LAST, c.sort ASC, c.id ASC
        ) AS rn
      FROM public.cms_items c
      WHERE c.collection = 'lojas'
        AND (
          'praiamarshopping' = ANY(c.sites)
          OR 'praiamar-shopping' = ANY(c.sites)
        )
        AND (
          regexp_replace(upper(trim(c.title)), '\s+', ' ', 'g') LIKE 'CARMEN STEFFENS%'
          OR regexp_replace(upper(trim(c.title)), '\s+', ' ', 'g') LIKE 'LE LIS BLANC%'
          OR regexp_replace(upper(trim(c.title)), '\s+', ' ', 'g') IN ('RIHAPPY', 'RI HAPPY')
        )
    )
    DELETE FROM public.cms_items c
    USING ranked r
    WHERE c.id = r.id
      AND r.rn > 1;
  END IF;
END $$;

-- =============================================================================
-- SEÇÃO 2 — Bases de Conhecimento & Agentes IA
-- =============================================================================

ALTER TABLE public.knowledge_bases
  ADD COLUMN IF NOT EXISTS tipo_base text,
  ADD COLUMN IF NOT EXISTS data_inicio_vigencia date,
  ADD COLUMN IF NOT EXISTS data_fim_vigencia date;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'chk_knowledge_bases_tipo_base'
      AND conrelid = 'public.knowledge_bases'::regclass
  ) THEN
    ALTER TABLE public.knowledge_bases
      ADD CONSTRAINT chk_knowledge_bases_tipo_base
      CHECK (tipo_base IN ('global', 'empresa_assunto', 'sazonal'));
  END IF;
END $$;

UPDATE public.knowledge_bases
SET tipo_base = CASE
  WHEN escopo = 'empreendimento' THEN 'empresa_assunto'
  WHEN escopo IN ('global', 'sazonal') THEN escopo
  ELSE 'global'
END
WHERE tipo_base IS NULL;

CREATE INDEX IF NOT EXISTS idx_knowledge_bases_tipo_vigencia
  ON public.knowledge_bases (workspace_id, tipo_base, empreendimento_id, data_fim_vigencia);

ALTER TABLE public.knowledge_documents
  ADD COLUMN IF NOT EXISTS data_inicio_vigencia date,
  ADD COLUMN IF NOT EXISTS data_fim_vigencia date;

CREATE INDEX IF NOT EXISTS idx_knowledge_documents_vigencia
  ON public.knowledge_documents (knowledge_base_id, data_fim_vigencia);

ALTER TABLE public.ai_agents
  ADD COLUMN IF NOT EXISTS empreendimentos_atendidos uuid[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS modo_operacao text NOT NULL DEFAULT 'visitante',
  ADD COLUMN IF NOT EXISTS exige_autenticacao_chamados boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS canais_vinculados jsonb NOT NULL DEFAULT '[]'::jsonb;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'chk_ai_agents_modo_operacao'
      AND conrelid = 'public.ai_agents'::regclass
  ) THEN
    ALTER TABLE public.ai_agents
      ADD CONSTRAINT chk_ai_agents_modo_operacao
      CHECK (modo_operacao IN ('visitante', 'comercial_agendamento', 'suporte_chamados', 'hibrido'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'chk_ai_agents_canais_vinculados'
      AND conrelid = 'public.ai_agents'::regclass
  ) THEN
    ALTER TABLE public.ai_agents
      ADD CONSTRAINT chk_ai_agents_canais_vinculados
      CHECK (jsonb_typeof(canais_vinculados) = 'array' AND jsonb_array_length(canais_vinculados) <= 5);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_ai_agents_empreendimentos_atendidos
  ON public.ai_agents USING gin (empreendimentos_atendidos);

-- =============================================================================
-- SEÇÃO 3 — OTP & Aprovação Delegada
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.contatos_autenticados (
  id                      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id            uuid REFERENCES public.workspaces(id) ON DELETE CASCADE,
  organizacao_id          uuid,
  empreendimento_id       uuid NOT NULL REFERENCES public.empreendimentos(id) ON DELETE CASCADE,
  contact_id              uuid REFERENCES public.contacts(id) ON DELETE SET NULL,
  nome                    text NOT NULL,
  razao_ou_fantasia       text,
  documento_cpf_cnpj      text,
  email                   text NOT NULL,
  telefone                text NOT NULL,
  perfil                  text NOT NULL DEFAULT 'lojista'
    CHECK (perfil IN ('responsavel_principal', 'lojista', 'proprietario_sala', 'gerente', 'administracao')),
  unidade_identificacao   text NOT NULL,
  autorizado_chamados     boolean NOT NULL DEFAULT true,
  ultima_validacao_otp_em timestamptz,
  sessao_confiavel_ate    timestamptz,
  revogado_em             timestamptz,
  criado_em               timestamptz NOT NULL DEFAULT now(),
  atualizado_em           timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_contatos_autenticados_emp_email_tel
  ON public.contatos_autenticados (empreendimento_id, lower(trim(email)), telefone);

CREATE INDEX IF NOT EXISTS idx_contatos_autenticados_emp_email
  ON public.contatos_autenticados (empreendimento_id, lower(trim(email)));

CREATE INDEX IF NOT EXISTS idx_contatos_autenticados_ws_emp
  ON public.contatos_autenticados (workspace_id, empreendimento_id, autorizado_chamados);

CREATE INDEX IF NOT EXISTS idx_contatos_autenticados_contact_id
  ON public.contatos_autenticados (contact_id)
  WHERE contact_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.otp_validacoes (
  id                      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id            uuid REFERENCES public.workspaces(id) ON DELETE CASCADE,
  contato_autenticado_id  uuid NOT NULL REFERENCES public.contatos_autenticados(id) ON DELETE CASCADE,
  empreendimento_id       uuid NOT NULL REFERENCES public.empreendimentos(id) ON DELETE CASCADE,
  email                   text NOT NULL,
  telefone_destino        text NOT NULL,
  sessao_chat_id          text,
  canal_origem            text NOT NULL DEFAULT 'whatsapp',
  codigo_hash             text NOT NULL,
  codigo_assinatura_unica text NOT NULL,
  tentativas              integer NOT NULL DEFAULT 0,
  status                  text NOT NULL DEFAULT 'pendente'
    CHECK (status IN ('pendente', 'validado', 'expirado', 'bloqueado')),
  expira_em               timestamptz NOT NULL,
  criado_em               timestamptz NOT NULL DEFAULT now(),
  validado_em             timestamptz
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_otp_validacoes_assinatura
  ON public.otp_validacoes (codigo_assinatura_unica);

CREATE INDEX IF NOT EXISTS idx_otp_validacoes_contato_criado
  ON public.otp_validacoes (contato_autenticado_id, criado_em DESC);

CREATE INDEX IF NOT EXISTS idx_otp_validacoes_emp_status
  ON public.otp_validacoes (empreendimento_id, status, expira_em);

CREATE TABLE IF NOT EXISTS public.solicitacoes_acesso_chamados (
  id                       uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id             uuid REFERENCES public.workspaces(id) ON DELETE CASCADE,
  empreendimento_id        uuid NOT NULL REFERENCES public.empreendimentos(id) ON DELETE CASCADE,
  nome                     text NOT NULL,
  email                    text NOT NULL,
  telefone                 text NOT NULL,
  unidade_identificacao    text NOT NULL,
  perfil_solicitado        text NOT NULL DEFAULT 'lojista',
  status                   text NOT NULL DEFAULT 'pendente'
    CHECK (status IN ('pendente', 'aprovada', 'recusada', 'expirada')),
  responsavel_principal_id uuid REFERENCES public.contatos_autenticados(id) ON DELETE SET NULL,
  token_hash               text UNIQUE,
  token_expira_em          timestamptz,
  aprovado_por             text,
  decidido_em              timestamptz,
  sessao_chat_id           text,
  canal_origem             text DEFAULT 'whatsapp',
  criado_em                timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_solicitacoes_acesso_emp_status
  ON public.solicitacoes_acesso_chamados (empreendimento_id, status, criado_em DESC);

CREATE INDEX IF NOT EXISTS idx_solicitacoes_acesso_ws_status
  ON public.solicitacoes_acesso_chamados (workspace_id, status, criado_em DESC);

-- =============================================================================
-- SEÇÃO 4 — Leads Públicos (#LD-XXXX) & Agendamentos Comerciais
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.leads_publicos (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id         uuid REFERENCES public.workspaces(id) ON DELETE CASCADE,
  empreendimento_id    uuid REFERENCES public.empreendimentos(id) ON DELETE SET NULL,
  lead_codigo          text NOT NULL UNIQUE,
  nome                 text NOT NULL,
  email                text,
  telefone             text,
  empresa              text,
  interesse            text,
  origem               text NOT NULL DEFAULT 'lp',
  utm_source           text,
  utm_medium           text,
  utm_campaign         text,
  lgpd_aceito          boolean NOT NULL DEFAULT true,
  lgpd_consent_at      timestamptz NOT NULL DEFAULT now(),
  contact_id           uuid REFERENCES public.contacts(id) ON DELETE SET NULL,
  conversation_id      uuid REFERENCES public.conversations(id) ON DELETE SET NULL,
  deal_id              uuid REFERENCES public.deals(id) ON DELETE SET NULL,
  whatsapp_iniciado_em timestamptz,
  criado_em            timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_leads_publicos_emp_criado
  ON public.leads_publicos (empreendimento_id, criado_em DESC);

CREATE INDEX IF NOT EXISTS idx_leads_publicos_ws_criado
  ON public.leads_publicos (workspace_id, criado_em DESC);

CREATE TABLE IF NOT EXISTS public.agendamentos_comerciais (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id      uuid REFERENCES public.workspaces(id) ON DELETE CASCADE,
  empreendimento_id uuid REFERENCES public.empreendimentos(id) ON DELETE SET NULL,
  lead_codigo       text,
  lead_publico_id   uuid REFERENCES public.leads_publicos(id) ON DELETE SET NULL,
  contact_id        uuid REFERENCES public.contacts(id) ON DELETE SET NULL,
  appointment_id    uuid REFERENCES public.appointments(id) ON DELETE SET NULL,
  nome_lead         text,
  empresa           text,
  interesse         text,
  data_hora_inicio  timestamptz,
  data_hora_fim     timestamptz,
  status            text NOT NULL DEFAULT 'solicitada'
    CHECK (status IN ('solicitada', 'confirmada', 'realizada', 'cancelada')),
  origem            text NOT NULL DEFAULT 'whatsapp',
  criado_em         timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_agendamentos_comerciais_emp_status
  ON public.agendamentos_comerciais (empreendimento_id, status, criado_em DESC);

CREATE INDEX IF NOT EXISTS idx_agendamentos_comerciais_ws_criado
  ON public.agendamentos_comerciais (workspace_id, criado_em DESC);

CREATE INDEX IF NOT EXISTS idx_agendamentos_comerciais_lead_codigo
  ON public.agendamentos_comerciais (lead_codigo)
  WHERE lead_codigo IS NOT NULL;

-- =============================================================================
-- SEÇÃO 6 — Regras de SLA (sla_regras) & Extensão de tickets
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.sla_regras (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id       uuid REFERENCES public.workspaces(id) ON DELETE CASCADE,
  empreendimento_id  uuid NOT NULL REFERENCES public.empreendimentos(id) ON DELETE CASCADE,
  categoria          text NOT NULL,
  palavras_chave     text[] NOT NULL DEFAULT '{}',
  prioridade         text NOT NULL
    CHECK (prioridade IN ('critica', 'alta', 'media', 'baixa')),
  prazo_texto        text NOT NULL,
  prazo_horas_sla    numeric(6,2) NOT NULL,
  regime_atendimento text NOT NULL
    CHECK (regime_atendimento IN ('24h', 'horario_comercial')),
  ativo              boolean NOT NULL DEFAULT true,
  criado_em          timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_sla_regras_emp_cat
  ON public.sla_regras (empreendimento_id, lower(trim(categoria)));

CREATE INDEX IF NOT EXISTS idx_sla_regras_emp_ativo
  ON public.sla_regras (empreendimento_id, ativo);

ALTER TABLE public.tickets
  ADD COLUMN IF NOT EXISTS empreendimento_id uuid REFERENCES public.empreendimentos(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS solicitante_id uuid REFERENCES public.contatos_autenticados(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS sla_regra_id uuid REFERENCES public.sla_regras(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS origem_ia boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS prazo_sla_horas numeric(6,2);

CREATE INDEX IF NOT EXISTS idx_tickets_emp_solicitante
  ON public.tickets (empreendimento_id, solicitante_id, created_at DESC)
  WHERE solicitante_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_tickets_emp_origem_ia
  ON public.tickets (empreendimento_id, origem_ia, created_at DESC);

-- Seed idempotente de sla_regras:
-- Template Shopping (6 categorias) para Praiamar Shopping e Brisamar Shopping
-- Template Corporate 24h (6 categorias) para Praiamar Corporate
DO $$
DECLARE
  v_emp record;
BEGIN
  -- 1) Shoppings em operação (Praiamar Shopping e Brisamar Shopping)
  FOR v_emp IN
    SELECT id, workspace_id
    FROM public.empreendimentos
    WHERE (slug ILIKE 'praiamar%' AND slug NOT ILIKE '%corporate%')
       OR slug ILIKE 'brisamar%'
  LOOP
    INSERT INTO public.sla_regras (
      workspace_id, empreendimento_id, categoria, palavras_chave,
      prioridade, prazo_texto, prazo_horas_sla, regime_atendimento, ativo
    )
    VALUES
      (
        v_emp.workspace_id,
        v_emp.id,
        'Emergência / Segurança / Incêndio',
        ARRAY['incendio','incêndio','fogo','fumaca','fumaça','gas','gás','vazamento de gas','curto-circuito','curto circuito','alarme','brigada','bombeiro','seguranca','segurança','emergencia','emergência','evacuacao','evacuação','sprinkler'],
        'critica',
        'atendimento imediato (até 30 minutos)',
        0.50,
        '24h',
        true
      ),
      (
        v_emp.workspace_id,
        v_emp.id,
        'Elétrica / Falta de Energia',
        ARRAY['eletrica','elétrica','energia','sem luz','falta de luz','apagao','apagão','disjuntor','quadro eletrico','quadro elétrico','tomada','lampada','lâmpada','iluminacao','iluminação','voltagem','220v','110v'],
        'alta',
        'até 2 horas',
        2.00,
        'horario_comercial',
        true
      ),
      (
        v_emp.workspace_id,
        v_emp.id,
        'Hidráulica / Vazamentos',
        ARRAY['hidraulica','hidráulica','vazamento','vazando','agua','água','cano','esgoto','entupimento','entupido','infiltracao','infiltração','goteira','torneira','ralo','banheiro','pia'],
        'alta',
        'até 2 horas',
        2.00,
        'horario_comercial',
        true
      ),
      (
        v_emp.workspace_id,
        v_emp.id,
        'Ar-Condicionado / Climatização',
        ARRAY['ar-condicionado','ar condicionado','climatizacao','climatização','calor','frio','temperatura','gelando','ventilacao','ventilação','exaustao','exaustão','fancoil','chiller'],
        'media',
        'até 4 horas',
        4.00,
        'horario_comercial',
        true
      ),
      (
        v_emp.workspace_id,
        v_emp.id,
        'Manutenção Predial / Limpeza / Infraestrutura',
        ARRAY['manutencao','manutenção','predial','limpeza','piso','porta','fechadura','vidro','parede','teto','gesso','pintura','elevador','escada rolante','infraestrutura','reparo','conserto'],
        'media',
        'até 24 horas',
        24.00,
        'horario_comercial',
        true
      ),
      (
        v_emp.workspace_id,
        v_emp.id,
        'Logística / Docas / Administrativo',
        ARRAY['logistica','logística','doca','docas','carga','descarga','entrega','fornecedor','autorizacao','autorização','obra','reforma','administracao','administração','cracha','crachá','estacionamento','boleto','contrato'],
        'baixa',
        'até 48 horas',
        48.00,
        'horario_comercial',
        true
      )
    ON CONFLICT (empreendimento_id, lower(trim(categoria))) DO NOTHING;
  END LOOP;

  -- 2) Praiamar Corporate (Template Corporate 24h — 6 categorias)
  FOR v_emp IN
    SELECT id, workspace_id
    FROM public.empreendimentos
    WHERE slug ILIKE '%corporate%'
  LOOP
    INSERT INTO public.sla_regras (
      workspace_id, empreendimento_id, categoria, palavras_chave,
      prioridade, prazo_texto, prazo_horas_sla, regime_atendimento, ativo
    )
    VALUES
      (
        v_emp.workspace_id,
        v_emp.id,
        'Emergência Predial / Segurança 24h',
        ARRAY['emergencia','emergência','incendio','incêndio','fogo','fumaca','fumaça','gas','gás','alarme','brigada','seguranca','segurança','invasao','invasão','socorro','sprinkler','curto'],
        'critica',
        'atendimento imediato (até 15 minutos)',
        0.25,
        '24h',
        true
      ),
      (
        v_emp.workspace_id,
        v_emp.id,
        'Elevadores / Controle de Acesso / Catracas',
        ARRAY['elevador','elevadores','preso no elevador','catraca','catracas','acesso','portaria','cracha','crachá','biometria','reconhecimento facial','cancelas','garagem','heliponto'],
        'critica',
        'até 1 hora',
        1.00,
        '24h',
        true
      ),
      (
        v_emp.workspace_id,
        v_emp.id,
        'Elétrica / Gerador / Nobreak',
        ARRAY['eletrica','elétrica','energia','gerador','nobreak','sem luz','falta de energia','disjuntor','quadro','tomada','iluminacao','iluminação','apagao','apagão'],
        'alta',
        'até 1 hora',
        1.00,
        '24h',
        true
      ),
      (
        v_emp.workspace_id,
        v_emp.id,
        'Hidráulica / Vazamentos / Infiltração',
        ARRAY['hidraulica','hidráulica','vazamento','vazando','agua','água','infiltracao','infiltração','cano','esgoto','entupimento','entupido','goteira','copa','banheiro'],
        'alta',
        'até 2 horas',
        2.00,
        '24h',
        true
      ),
      (
        v_emp.workspace_id,
        v_emp.id,
        'Climatização / Ar-Condicionado Central',
        ARRAY['ar-condicionado','ar condicionado','climatizacao','climatização','temperatura','calor','frio','chiller','fancoil','vrf','ventilacao','ventilação'],
        'media',
        'até 4 horas',
        4.00,
        '24h',
        true
      ),
      (
        v_emp.workspace_id,
        v_emp.id,
        'Manutenção Predial / Limpeza / Concierge',
        ARRAY['manutencao','manutenção','limpeza','concierge','sala','laje','porta','vidro','piso','reparo','pintura','auditorio','auditório','business center','mudanca','mudança','entrega','administrativo'],
        'baixa',
        'até 24 horas',
        24.00,
        'horario_comercial',
        true
      )
    ON CONFLICT (empreendimento_id, lower(trim(categoria))) DO NOTHING;
  END LOOP;
END $$;

-- =============================================================================
-- SEÇÃO 8 — Economia de Atendimento (config_custos_atendimento)
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.config_custos_atendimento (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id      uuid REFERENCES public.workspaces(id) ON DELETE CASCADE,
  empreendimento_id uuid REFERENCES public.empreendimentos(id) ON DELETE CASCADE,
  cargo             text NOT NULL,
  tipo_atendimento  text NOT NULL
    CHECK (tipo_atendimento IN ('sac_visitante', 'comercial_vendas', 'manutencao_operacoes')),
  custo_hora        numeric(10,2) NOT NULL,
  minutos_poupados  numeric(6,2) NOT NULL,
  ativo             boolean NOT NULL DEFAULT true,
  atualizado_em     timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_config_custos_atendimento_ws_emp_tipo
  ON public.config_custos_atendimento (
    workspace_id,
    COALESCE(empreendimento_id, '00000000-0000-0000-0000-000000000000'::uuid),
    tipo_atendimento
  );

CREATE INDEX IF NOT EXISTS idx_config_custos_atendimento_emp
  ON public.config_custos_atendimento (empreendimento_id, ativo);

-- Seed idempotente dos custos padrão para cada empreendimento existente
DO $$
DECLARE
  v_emp record;
BEGIN
  FOR v_emp IN
    SELECT id, workspace_id
    FROM public.empreendimentos
  LOOP
    INSERT INTO public.config_custos_atendimento (
      workspace_id, empreendimento_id, cargo, tipo_atendimento, custo_hora, minutos_poupados, ativo
    )
    VALUES
      (v_emp.workspace_id, v_emp.id, 'Atendente SAC / Visitante', 'sac_visitante', 25.00, 4.00, true),
      (v_emp.workspace_id, v_emp.id, 'Analista Comercial / Vendas', 'comercial_vendas', 45.00, 8.00, true),
      (v_emp.workspace_id, v_emp.id, 'Assistente de Manutenção / Operações', 'manutencao_operacoes', 35.00, 6.00, true)
    ON CONFLICT (
      workspace_id,
      COALESCE(empreendimento_id, '00000000-0000-0000-0000-000000000000'::uuid),
      tipo_atendimento
    ) DO NOTHING;
  END LOOP;
END $$;

-- =============================================================================
-- ROW LEVEL SECURITY (alinhado às migrations 0017 e 0056)
-- =============================================================================

DO $$
DECLARE
  v_table text;
BEGIN
  FOREACH v_table IN ARRAY ARRAY[
    'contatos_autenticados',
    'otp_validacoes',
    'solicitacoes_acesso_chamados',
    'leads_publicos',
    'agendamentos_comerciais',
    'sla_regras',
    'config_custos_atendimento'
  ]
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', v_table);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', v_table || '_member', v_table);
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR ALL TO authenticated
       USING (workspace_id IS NOT NULL AND public.is_member(workspace_id))
       WITH CHECK (workspace_id IS NOT NULL AND public.is_member(workspace_id))',
      v_table || '_member',
      v_table
    );
  END LOOP;
END $$;
