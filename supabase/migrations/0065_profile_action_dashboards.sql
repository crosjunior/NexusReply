-- 0065_profile_action_dashboards.sql
-- Painéis Orientados a Ação por Perfil (Diretoria, Gerente Comercial, Executivo Comercial, Analista Comercial)
-- Delta incremental sobre o schema existente (workspace_id = tenant), com RLS estrito, índices, Realtime e RPC única.

-- 1. Extensão unaccent para normalização de nomes de marcas
CREATE EXTENSION IF NOT EXISTS unaccent WITH SCHEMA extensions;

CREATE OR REPLACE FUNCTION public.normalize_brand_name(raw text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = public, extensions
AS $$
  SELECT lower(extensions.unaccent(trim(coalesce(raw, ''))));
$$;

-- 2. Função auxiliar de RLS: identifica se o usuário autenticado é Executivo Comercial no workspace
CREATE OR REPLACE FUNCTION public.is_commercial_executive(ws uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.workspace_members wm
    WHERE wm.workspace_id = ws
      AND wm.user_id = (SELECT auth.uid())
      AND coalesce(wm.status, 'active') = 'active'
      AND lower(
        coalesce(
          nullif(trim(wm.access_profile), ''),
          CASE WHEN wm.role = 'agent' THEN 'atendente' ELSE 'administrador' END
        )
      ) IN ('commercial_executive', 'atendente')
  );
$$;

-- Função auxiliar de RLS: verifica se o usuário pode gerenciar carteira de marcas (Admin / Gerente)
CREATE OR REPLACE FUNCTION public.can_manage_brand_assignments(ws uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.workspace_members wm
    WHERE wm.workspace_id = ws
      AND wm.user_id = (SELECT auth.uid())
      AND coalesce(wm.status, 'active') = 'active'
      AND (
        wm.role IN ('owner', 'admin')
        OR lower(coalesce(wm.access_profile, '')) IN (
          'administrador', 'gestor', 'coordenador', 'supervisor', 'commercial_manager'
        )
      )
  );
$$;

-- 3. Novas tabelas leves (delta)

-- 3.1 Carteira de Marcas -> Executivo Comercial (Motor de Roteamento)
CREATE TABLE IF NOT EXISTS public.crmv2_brand_assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  brand_name text NOT NULL,
  normalized_name text NOT NULL,
  executive_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, normalized_name)
);

CREATE INDEX IF NOT EXISTS idx_brand_assignments_lookup
  ON public.crmv2_brand_assignments (workspace_id, normalized_name)
  WHERE is_active = true;

CREATE INDEX IF NOT EXISTS idx_brand_assignments_exec
  ON public.crmv2_brand_assignments (workspace_id, executive_user_id)
  WHERE is_active = true;

CREATE OR REPLACE FUNCTION public.trg_fn_brand_assignments_normalize()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, extensions
AS $$
BEGIN
  NEW.brand_name := trim(NEW.brand_name);
  NEW.normalized_name := public.normalize_brand_name(NEW.brand_name);
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_crmv2_brand_assignments_normalize ON public.crmv2_brand_assignments;
CREATE TRIGGER trg_crmv2_brand_assignments_normalize
  BEFORE INSERT OR UPDATE ON public.crmv2_brand_assignments
  FOR EACH ROW EXECUTE FUNCTION public.trg_fn_brand_assignments_normalize();

-- 3.2 Reuniões e Formulário de Confirmação
CREATE TABLE IF NOT EXISTS public.crmv2_meetings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  contact_id uuid NOT NULL REFERENCES public.contacts(id) ON DELETE CASCADE,
  deal_id uuid REFERENCES public.deals(id) ON DELETE SET NULL,
  scheduled_at timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'pending_form'
    CHECK (status IN ('pending_form', 'pending_assignment', 'confirmed', 'completed', 'no_show', 'cancelled')),
  has_brand boolean,
  brand_name text,
  looking_for_franchise boolean,
  assigned_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  channel text NOT NULL DEFAULT 'webchat',
  meeting_url text,
  notes text,
  sla_assign_due_at timestamptz,
  form_submitted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_meetings_distribution
  ON public.crmv2_meetings (workspace_id, status, sla_assign_due_at)
  WHERE status = 'pending_assignment';

CREATE INDEX IF NOT EXISTS idx_meetings_exec_schedule
  ON public.crmv2_meetings (workspace_id, assigned_user_id, scheduled_at);

CREATE INDEX IF NOT EXISTS idx_meetings_ws_status_scheduled
  ON public.crmv2_meetings (workspace_id, status, scheduled_at DESC);

-- 3.3 Metas Mensais (Global do Empreendimento ou Individual por Executivo)
CREATE TABLE IF NOT EXISTS public.crmv2_sales_targets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  user_id uuid REFERENCES auth.users(id) ON DELETE CASCADE,
  month_ref text NOT NULL CHECK (month_ref ~ '^\d{4}-\d{2}$'),
  target_amount numeric(14, 2) NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_sales_targets_unique
  ON public.crmv2_sales_targets (
    workspace_id,
    coalesce(user_id, '00000000-0000-0000-0000-000000000000'::uuid),
    month_ref
  );

CREATE INDEX IF NOT EXISTS idx_sales_targets_ws_month
  ON public.crmv2_sales_targets (workspace_id, month_ref);

-- 4. Delta de colunas nas tabelas existentes
ALTER TABLE public.conversations
  ADD COLUMN IF NOT EXISTS handoff_required boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS ai_handoff_reason text;

CREATE INDEX IF NOT EXISTS idx_conversations_handoff_open
  ON public.conversations (workspace_id, assigned_to, last_message_at DESC)
  WHERE handoff_required = true AND status <> 'closed';

ALTER TABLE public.deals
  ADD COLUMN IF NOT EXISTS approval_status text NOT NULL DEFAULT 'none',
  ADD COLUMN IF NOT EXISTS approved_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS approved_at timestamptz,
  ADD COLUMN IF NOT EXISTS approval_notes text;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'deals_approval_status_check'
      AND conrelid = 'public.deals'::regclass
  ) THEN
    ALTER TABLE public.deals
      ADD CONSTRAINT deals_approval_status_check
      CHECK (approval_status IN ('none', 'pending_director', 'approved', 'revision_requested'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_deals_pending_director
  ON public.deals (workspace_id, updated_at DESC)
  WHERE approval_status = 'pending_director' AND deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_deals_owner_status
  ON public.deals (workspace_id, owner_user_id, status)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_activities_owner_pending_due
  ON public.activities (workspace_id, owner_user_id, due_at)
  WHERE completed_at IS NULL;

-- 5. RLS nas novas tabelas e reforço estrito para commercial_executive nas tabelas de carteira

ALTER TABLE public.crmv2_brand_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crmv2_meetings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crmv2_sales_targets ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS brand_assignments_select ON public.crmv2_brand_assignments;
CREATE POLICY brand_assignments_select ON public.crmv2_brand_assignments
  FOR SELECT USING (public.is_member(workspace_id));

DROP POLICY IF EXISTS brand_assignments_write ON public.crmv2_brand_assignments;
CREATE POLICY brand_assignments_write ON public.crmv2_brand_assignments
  FOR ALL
  USING (public.can_manage_brand_assignments(workspace_id))
  WITH CHECK (public.can_manage_brand_assignments(workspace_id));

DROP POLICY IF EXISTS meetings_rbac_select ON public.crmv2_meetings;
CREATE POLICY meetings_rbac_select ON public.crmv2_meetings
  FOR SELECT USING (
    public.is_member(workspace_id)
    AND (
      NOT public.is_commercial_executive(workspace_id)
      OR assigned_user_id = (SELECT auth.uid())
    )
  );

DROP POLICY IF EXISTS meetings_rbac_write ON public.crmv2_meetings;
CREATE POLICY meetings_rbac_write ON public.crmv2_meetings
  FOR ALL
  USING (
    public.is_member(workspace_id)
    AND (
      NOT public.is_commercial_executive(workspace_id)
      OR assigned_user_id = (SELECT auth.uid())
    )
  )
  WITH CHECK (
    public.is_member(workspace_id)
    AND (
      NOT public.is_commercial_executive(workspace_id)
      OR assigned_user_id = (SELECT auth.uid())
    )
  );

DROP POLICY IF EXISTS sales_targets_rbac_select ON public.crmv2_sales_targets;
CREATE POLICY sales_targets_rbac_select ON public.crmv2_sales_targets
  FOR SELECT USING (
    public.is_member(workspace_id)
    AND (
      NOT public.is_commercial_executive(workspace_id)
      OR user_id = (SELECT auth.uid())
    )
  );

DROP POLICY IF EXISTS sales_targets_rbac_write ON public.crmv2_sales_targets;
CREATE POLICY sales_targets_rbac_write ON public.crmv2_sales_targets
  FOR ALL
  USING (public.can_manage_brand_assignments(workspace_id))
  WITH CHECK (public.can_manage_brand_assignments(workspace_id));

-- Reforço de isolamento RLS para Executivo Comercial em deals, activities, conversations e contacts
DROP POLICY IF EXISTS deals_member ON public.deals;
CREATE POLICY deals_member ON public.deals
  FOR ALL
  USING (
    public.is_member(workspace_id)
    AND (
      NOT public.is_commercial_executive(workspace_id)
      OR owner_user_id = (SELECT auth.uid())
    )
  )
  WITH CHECK (
    public.is_member(workspace_id)
    AND (
      NOT public.is_commercial_executive(workspace_id)
      OR owner_user_id = (SELECT auth.uid())
    )
  );

DROP POLICY IF EXISTS activities_member ON public.activities;
CREATE POLICY activities_member ON public.activities
  FOR ALL
  USING (
    public.is_member(workspace_id)
    AND (
      NOT public.is_commercial_executive(workspace_id)
      OR owner_user_id = (SELECT auth.uid())
    )
  )
  WITH CHECK (
    public.is_member(workspace_id)
    AND (
      NOT public.is_commercial_executive(workspace_id)
      OR owner_user_id = (SELECT auth.uid())
    )
  );

DROP POLICY IF EXISTS conv_all ON public.conversations;
CREATE POLICY conv_all ON public.conversations
  FOR ALL
  USING (
    public.is_member(workspace_id)
    AND (
      NOT public.is_commercial_executive(workspace_id)
      OR assigned_to = (SELECT auth.uid())
    )
  )
  WITH CHECK (
    public.is_member(workspace_id)
    AND (
      NOT public.is_commercial_executive(workspace_id)
      OR assigned_to = (SELECT auth.uid())
    )
  );

DROP POLICY IF EXISTS contacts_all ON public.contacts;
CREATE POLICY contacts_all ON public.contacts
  FOR ALL
  USING (
    public.is_member(workspace_id)
    AND (
      NOT public.is_commercial_executive(workspace_id)
      OR owner_user_id = (SELECT auth.uid())
    )
  )
  WITH CHECK (
    public.is_member(workspace_id)
    AND (
      NOT public.is_commercial_executive(workspace_id)
      OR owner_user_id = (SELECT auth.uid())
    )
  );

-- 6. Habilitar Realtime nas tabelas de painel (idempotente)
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'crmv2_brand_assignments',
    'crmv2_meetings',
    'crmv2_sales_targets',
    'deals',
    'activities',
    'lead_scores'
  ]
  LOOP
    IF NOT EXISTS (
      SELECT 1
      FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime'
        AND schemaname = 'public'
        AND tablename = t
    ) THEN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', t);
    END IF;
  END LOOP;
END $$;

-- 7. RPC única otimizada para carga de alta performance (< 200ms) dos Painéis por Perfil
CREATE OR REPLACE FUNCTION public.get_profile_dashboard_data(
  p_workspace_ids uuid[],
  p_role text,
  p_user_id uuid,
  p_month_ref text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_now timestamptz := now();
  v_month_ref text := coalesce(nullif(trim(p_month_ref), ''), to_char(v_now AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM'));
  v_month_start timestamptz := date_trunc('month', v_now AT TIME ZONE 'America/Sao_Paulo') AT TIME ZONE 'America/Sao_Paulo';
  v_month_end timestamptz := (date_trunc('month', v_now AT TIME ZONE 'America/Sao_Paulo') + interval '1 month') AT TIME ZONE 'America/Sao_Paulo';
  v_week_start timestamptz := date_trunc('week', v_now AT TIME ZONE 'America/Sao_Paulo') AT TIME ZONE 'America/Sao_Paulo';
  v_week_end timestamptz := (date_trunc('week', v_now AT TIME ZONE 'America/Sao_Paulo') + interval '7 days') AT TIME ZONE 'America/Sao_Paulo';
  v_today_start timestamptz := date_trunc('day', v_now AT TIME ZONE 'America/Sao_Paulo') AT TIME ZONE 'America/Sao_Paulo';
  v_today_end timestamptz := (date_trunc('day', v_now AT TIME ZONE 'America/Sao_Paulo') + interval '1 day') AT TIME ZONE 'America/Sao_Paulo';
  v_tomorrow_start timestamptz := v_today_end;
  v_tomorrow_end timestamptz := v_today_end + interval '1 day';
  v_since_7d timestamptz := v_now - interval '7 days';
  v_since_30d timestamptz := v_now - interval '30 days';
  v_is_exec boolean := (p_role = 'commercial_executive');

  v_goal jsonb := null;
  v_pipeline jsonb := null;
  v_meetings_kpi jsonb := '{}'::jsonb;
  v_omnichannel jsonb := '{}'::jsonb;
  v_monthly_series jsonb := '[]'::jsonb;
  v_exec_perf jsonb := '[]'::jsonb;
  v_pending_approvals jsonb := '[]'::jsonb;
  v_distribution_queue jsonb := '[]'::jsonb;
  v_brand_assignments jsonb := '[]'::jsonb;
  v_handoff_alerts jsonb := '[]'::jsonb;
  v_unread_convs jsonb := '[]'::jsonb;
  v_fup_queue jsonb := '[]'::jsonb;
  v_fup_summary jsonb := '{}'::jsonb;
  v_lead_intelligence jsonb := '[]'::jsonb;
  v_meetings_schedule jsonb := '[]'::jsonb;
  v_triage_queue jsonb := '[]'::jsonb;
  v_cadence_queue jsonb := '[]'::jsonb;
  v_executives jsonb := '[]'::jsonb;
  v_analyst_kpis jsonb := '{}'::jsonb;

  v_planned numeric := 0;
  v_realized numeric := 0;
  v_avg_hour_cost numeric := 45;
  v_avg_min_saved numeric := 8;
BEGIN
  -- Lista de executivos ativos (para filtros e atribuições; vazio para executivo por isolamento)
  IF NOT v_is_exec THEN
    SELECT coalesce(jsonb_agg(row_to_json(t) ORDER BY t.name), '[]'::jsonb)
    INTO v_executives
    FROM (
      SELECT DISTINCT ON (wm.user_id)
        wm.user_id,
        coalesce(
          nullif(trim(up.full_name), ''),
          nullif(trim(wm.display_name), ''),
          split_part(coalesce(wm.email, ''), '@', 1),
          'Executivo'
        ) AS name,
        coalesce(wm.email, '') AS email,
        coalesce(wm.job_title, 'Executivo Comercial') AS focus,
        lower(coalesce(wm.access_profile, CASE WHEN wm.role = 'agent' THEN 'atendente' ELSE 'administrador' END)) AS access_profile
      FROM public.workspace_members wm
      LEFT JOIN public.user_profiles up ON up.user_id = wm.user_id
      WHERE wm.workspace_id = ANY(p_workspace_ids)
        AND coalesce(wm.status, 'active') = 'active'
      ORDER BY wm.user_id, wm.created_at ASC
    ) t;
  END IF;

  -- 1. Meta (Planejado vs. Realizado)
  IF p_role IN ('director', 'commercial_manager', 'commercial_executive') THEN
    IF v_is_exec THEN
      SELECT coalesce(sum(target_amount), 0)
      INTO v_planned
      FROM public.crmv2_sales_targets
      WHERE workspace_id = ANY(p_workspace_ids)
        AND month_ref = v_month_ref
        AND user_id = p_user_id;

      SELECT coalesce(sum(coalesce(d.value, 0)), 0)
      INTO v_realized
      FROM public.deals d
      WHERE d.workspace_id = ANY(p_workspace_ids)
        AND d.deleted_at IS NULL
        AND d.status = 'won'
        AND d.owner_user_id = p_user_id
        AND coalesce(d.closed_at, d.updated_at, d.created_at) >= v_month_start
        AND coalesce(d.closed_at, d.updated_at, d.created_at) < v_month_end;
    ELSE
      -- Soma metas individuais; se não houver, usa metas globais (user_id IS NULL)
      SELECT coalesce(
        nullif(sum(CASE WHEN user_id IS NOT NULL THEN target_amount ELSE 0 END), 0),
        sum(CASE WHEN user_id IS NULL THEN target_amount ELSE 0 END),
        0
      )
      INTO v_planned
      FROM public.crmv2_sales_targets
      WHERE workspace_id = ANY(p_workspace_ids)
        AND month_ref = v_month_ref;

      SELECT coalesce(sum(coalesce(d.value, 0)), 0)
      INTO v_realized
      FROM public.deals d
      WHERE d.workspace_id = ANY(p_workspace_ids)
        AND d.deleted_at IS NULL
        AND d.status = 'won'
        AND coalesce(d.closed_at, d.updated_at, d.created_at) >= v_month_start
        AND coalesce(d.closed_at, d.updated_at, d.created_at) < v_month_end;
    END IF;

    v_goal := jsonb_build_object(
      'month_ref', v_month_ref,
      'planned', v_planned,
      'realized', v_realized,
      'attainment_pct', CASE WHEN v_planned > 0 THEN round((v_realized / v_planned) * 100, 1) ELSE 0 END
    );
  END IF;

  -- 2. Pipeline Comercial Ativo e Ponderado + Saúde por Etapa
  IF p_role IN ('director', 'commercial_manager', 'commercial_executive') THEN
    WITH scoped_deals AS (
      SELECT
        d.id,
        d.title,
        coalesce(d.value, 0) AS amount,
        coalesce(d.probability, ps.probability, 20) AS prob,
        d.stage_id,
        coalesce(d.stage_entered_at, d.created_at) AS entered_at,
        coalesce(ps.max_days, 7) AS max_days,
        EXTRACT(EPOCH FROM (v_now - coalesce(d.stage_entered_at, d.created_at))) / 86400.0 AS days_in_stage
      FROM public.deals d
      LEFT JOIN public.pipeline_stages ps ON ps.id = d.stage_id
      WHERE d.workspace_id = ANY(p_workspace_ids)
        AND d.deleted_at IS NULL
        AND d.status = 'open'
        AND (NOT v_is_exec OR d.owner_user_id = p_user_id)
    ),
    stalled AS (
      SELECT * FROM scoped_deals WHERE max_days > 0 AND days_in_stage > max_days
    ),
    oldest_stalled AS (
      SELECT title, floor(days_in_stage)::int AS days
      FROM stalled
      ORDER BY days_in_stage DESC
      LIMIT 1
    ),
    stage_rows AS (
      SELECT
        ps.id,
        ps.name,
        coalesce(ps.color, '#3B82F6') AS color,
        ps.position,
        coalesce(ps.max_days, 7) AS max_days,
        count(sd.id)::int AS deal_count,
        coalesce(sum(sd.amount), 0) AS total_value,
        count(sd.id) FILTER (WHERE coalesce(ps.max_days, 7) > 0 AND sd.days_in_stage > coalesce(ps.max_days, 7))::int AS stalled_count
      FROM public.pipeline_stages ps
      LEFT JOIN scoped_deals sd ON sd.stage_id = ps.id
      WHERE ps.workspace_id = ANY(p_workspace_ids)
        AND coalesce(ps.is_won, false) = false
        AND coalesce(ps.is_lost, false) = false
      GROUP BY ps.id, ps.name, ps.color, ps.position, ps.max_days
      ORDER BY ps.position ASC
    )
    SELECT jsonb_build_object(
      'total_open', coalesce((SELECT sum(amount) FROM scoped_deals), 0),
      'weighted_open', coalesce((SELECT round(sum(amount * (prob / 100.0)), 2) FROM scoped_deals), 0),
      'open_count', coalesce((SELECT count(*)::int FROM scoped_deals), 0),
      'stalled_count', coalesce((SELECT count(*)::int FROM stalled), 0),
      'oldest_stalled_days', coalesce((SELECT days FROM oldest_stalled), 0),
      'oldest_stalled_title', (SELECT title FROM oldest_stalled),
      'stages', coalesce((SELECT jsonb_agg(row_to_json(stage_rows)) FROM stage_rows), '[]'::jsonb)
    )
    INTO v_pipeline;
  END IF;

  -- 3. KPIs de Reuniões & Conversão
  WITH scoped_meetings AS (
    SELECT m.*
    FROM public.crmv2_meetings m
    WHERE m.workspace_id = ANY(p_workspace_ids)
      AND (NOT v_is_exec OR m.assigned_user_id = p_user_id)
  )
  SELECT jsonb_build_object(
    'confirmed_count', count(*) FILTER (WHERE status = 'confirmed' AND scheduled_at >= v_month_start AND scheduled_at < v_month_end)::int,
    'confirmed_week_count', count(*) FILTER (WHERE status = 'confirmed' AND scheduled_at >= v_week_start AND scheduled_at < v_week_end)::int,
    'total_started', count(*) FILTER (WHERE created_at >= v_since_30d)::int,
    'form_submitted_count', count(*) FILTER (WHERE created_at >= v_since_30d AND form_submitted_at IS NOT NULL)::int,
    'form_completion_pct', CASE
      WHEN count(*) FILTER (WHERE created_at >= v_since_30d) > 0
      THEN round((count(*) FILTER (WHERE created_at >= v_since_30d AND form_submitted_at IS NOT NULL)::numeric / count(*) FILTER (WHERE created_at >= v_since_30d)::numeric) * 100, 1)
      ELSE 0
    END,
    'no_show_week_count', count(*) FILTER (WHERE status = 'no_show' AND scheduled_at >= v_week_start AND scheduled_at < v_week_end)::int,
    'tomorrow_count', count(*) FILTER (WHERE status IN ('confirmed', 'pending_assignment') AND scheduled_at >= v_tomorrow_start AND scheduled_at < v_tomorrow_end)::int,
    'pending_assignment_count', count(*) FILTER (WHERE status = 'pending_assignment' AND assigned_user_id IS NULL)::int,
    'pending_form_count', count(*) FILTER (WHERE status = 'pending_form')::int
  )
  INTO v_meetings_kpi
  FROM scoped_meetings;

  -- 4. Operação IA & Omnichannel (IG / WA / Site + Economia IA)
  SELECT
    coalesce(avg(custo_hora), 45),
    coalesce(avg(minutos_poupados), 8)
  INTO v_avg_hour_cost, v_avg_min_saved
  FROM public.config_custos_atendimento
  WHERE workspace_id = ANY(p_workspace_ids)
    AND ativo = true;

  WITH scoped_convs AS (
    SELECT c.*
    FROM public.conversations c
    WHERE c.workspace_id = ANY(p_workspace_ids)
      AND (NOT v_is_exec OR c.assigned_to = p_user_id)
  )
  SELECT jsonb_build_object(
    'total_7d', count(*) FILTER (WHERE last_message_at >= v_since_7d)::int,
    'total_30d', count(*) FILTER (WHERE last_message_at >= v_since_30d)::int,
    'by_channel', jsonb_build_object(
      'instagram', count(*) FILTER (WHERE last_message_at >= v_since_30d AND channel = 'instagram')::int,
      'whatsapp', count(*) FILTER (WHERE last_message_at >= v_since_30d AND channel = 'whatsapp')::int,
      'webchat', count(*) FILTER (WHERE last_message_at >= v_since_30d AND channel IN ('site', 'webchat'))::int
    ),
    'ai_resolved_count', count(*) FILTER (
      WHERE last_message_at >= v_since_30d
        AND coalesce(human_handoff, false) = false
        AND coalesce(handoff_required, false) = false
        AND status IN ('bot', 'closed')
    )::int,
    'ai_savings_brl', round(
      count(*) FILTER (
        WHERE last_message_at >= v_since_30d
          AND coalesce(human_handoff, false) = false
          AND coalesce(handoff_required, false) = false
          AND status IN ('bot', 'closed')
      )::numeric * (v_avg_min_saved / 60.0) * v_avg_hour_cost,
      2
    ),
    'handoff_alerts_count', count(*) FILTER (
      WHERE status <> 'closed'
        AND (handoff_required = true OR (status = 'human' AND coalesce(unread_count, 0) > 0))
    )::int
  )
  INTO v_omnichannel
  FROM scoped_convs;

  -- 5. Série de 6 meses Planejado vs Realizado (somente Diretoria)
  IF p_role = 'director' THEN
    WITH months AS (
      SELECT
        gs AS m_start,
        gs + interval '1 month' AS m_end,
        to_char(gs, 'YYYY-MM') AS month_ref,
        to_char(gs, 'MM/YY') AS label
      FROM generate_series(
        date_trunc('month', (v_now AT TIME ZONE 'America/Sao_Paulo')) - interval '5 months',
        date_trunc('month', (v_now AT TIME ZONE 'America/Sao_Paulo')),
        interval '1 month'
      ) gs
    )
    SELECT coalesce(jsonb_agg(jsonb_build_object(
      'month_ref', m.month_ref,
      'label', m.label,
      'planned', coalesce((
        SELECT coalesce(
          nullif(sum(CASE WHEN st.user_id IS NOT NULL THEN st.target_amount ELSE 0 END), 0),
          sum(CASE WHEN st.user_id IS NULL THEN st.target_amount ELSE 0 END),
          0
        )
        FROM public.crmv2_sales_targets st
        WHERE st.workspace_id = ANY(p_workspace_ids) AND st.month_ref = m.month_ref
      ), 0),
      'realized', coalesce((
        SELECT sum(coalesce(d.value, 0))
        FROM public.deals d
        WHERE d.workspace_id = ANY(p_workspace_ids)
          AND d.deleted_at IS NULL
          AND d.status = 'won'
          AND coalesce(d.closed_at, d.updated_at, d.created_at) >= (m.m_start AT TIME ZONE 'America/Sao_Paulo')
          AND coalesce(d.closed_at, d.updated_at, d.created_at) < (m.m_end AT TIME ZONE 'America/Sao_Paulo')
      ), 0)
    ) ORDER BY m.month_ref), '[]'::jsonb)
    INTO v_monthly_series
    FROM months m;
  END IF;

  -- 6. Performance da Equipe por Executivo (Diretoria e Gerente Comercial)
  IF p_role IN ('director', 'commercial_manager') THEN
    WITH exec_members AS (
      SELECT DISTINCT ON (wm.user_id)
        wm.user_id,
        coalesce(
          nullif(trim(up.full_name), ''),
          nullif(trim(wm.display_name), ''),
          split_part(coalesce(wm.email, ''), '@', 1),
          'Executivo'
        ) AS name,
        coalesce(wm.email, '') AS email,
        coalesce(nullif(trim(wm.job_title), ''), 'Carteira Comercial') AS focus
      FROM public.workspace_members wm
      LEFT JOIN public.user_profiles up ON up.user_id = wm.user_id
      WHERE wm.workspace_id = ANY(p_workspace_ids)
        AND coalesce(wm.status, 'active') = 'active'
      ORDER BY wm.user_id, wm.created_at ASC
    )
    SELECT coalesce(jsonb_agg(row_to_json(ep) ORDER BY ep.realized DESC, ep.name ASC), '[]'::jsonb)
    INTO v_exec_perf
    FROM (
      SELECT
        em.user_id,
        em.name,
        em.email,
        em.focus,
        coalesce((
          SELECT sum(st.target_amount)
          FROM public.crmv2_sales_targets st
          WHERE st.workspace_id = ANY(p_workspace_ids)
            AND st.user_id = em.user_id
            AND st.month_ref = v_month_ref
        ), 0) AS planned,
        coalesce((
          SELECT sum(coalesce(d.value, 0))
          FROM public.deals d
          WHERE d.workspace_id = ANY(p_workspace_ids)
            AND d.deleted_at IS NULL
            AND d.status = 'won'
            AND d.owner_user_id = em.user_id
            AND coalesce(d.closed_at, d.updated_at, d.created_at) >= v_month_start
            AND coalesce(d.closed_at, d.updated_at, d.created_at) < v_month_end
        ), 0) AS realized,
        coalesce((
          SELECT count(*)::int
          FROM public.deals d
          WHERE d.workspace_id = ANY(p_workspace_ids)
            AND d.deleted_at IS NULL
            AND d.status = 'open'
            AND d.owner_user_id = em.user_id
        ), 0) AS active_leads,
        coalesce((
          SELECT count(*)::int
          FROM public.crmv2_meetings m
          WHERE m.workspace_id = ANY(p_workspace_ids)
            AND m.assigned_user_id = em.user_id
            AND m.status = 'confirmed'
            AND m.scheduled_at >= v_week_start
            AND m.scheduled_at < v_week_end
        ), 0) AS week_meetings,
        coalesce((
          SELECT count(*)::int
          FROM public.activities a
          WHERE a.workspace_id = ANY(p_workspace_ids)
            AND a.owner_user_id = em.user_id
            AND a.completed_at IS NULL
            AND a.due_at IS NOT NULL
            AND a.due_at < v_now
        ), 0) AS overdue_fups,
        coalesce((
          SELECT CASE
            WHEN count(*) > 0 THEN round((count(*) FILTER (WHERE d.status = 'won')::numeric / count(*)::numeric) * 100, 1)
            ELSE 0
          END
          FROM public.deals d
          WHERE d.workspace_id = ANY(p_workspace_ids)
            AND d.deleted_at IS NULL
            AND d.owner_user_id = em.user_id
            AND d.created_at >= v_since_30d
        ), 0) AS conversion_pct
      FROM exec_members em
    ) ep;
  END IF;

  -- 7. Aprovações Pendentes (Diretoria executa; Gerente somente leitura)
  IF p_role IN ('director', 'commercial_manager') THEN
    SELECT coalesce(jsonb_agg(row_to_json(ap) ORDER BY ap.updated_at DESC), '[]'::jsonb)
    INTO v_pending_approvals
    FROM (
      SELECT
        d.id,
        d.workspace_id,
        d.title,
        coalesce(d.value, 0) AS amount,
        d.approval_status,
        d.approval_notes,
        d.owner_user_id,
        coalesce(c.name, c.username, 'Lead') AS contact_name,
        coalesce(c.company, comp.name, '') AS brand_or_company,
        coalesce(
          nullif(trim(up.full_name), ''),
          nullif(trim(wm.display_name), ''),
          split_part(coalesce(wm.email, ''), '@', 1),
          'Sem executivo'
        ) AS executive_name,
        d.updated_at
      FROM public.deals d
      LEFT JOIN public.contacts c ON c.id = d.contact_id
      LEFT JOIN public.companies comp ON comp.id = d.company_id
      LEFT JOIN public.user_profiles up ON up.user_id = d.owner_user_id
      LEFT JOIN public.workspace_members wm ON wm.workspace_id = d.workspace_id AND wm.user_id = d.owner_user_id
      WHERE d.workspace_id = ANY(p_workspace_ids)
        AND d.deleted_at IS NULL
        AND d.approval_status = 'pending_director'
      ORDER BY d.updated_at DESC
      LIMIT 25
    ) ap;
  END IF;

  -- 8. Caixa de Distribuição (Gerente executa; Diretoria leitura; Analista apoio)
  IF p_role IN ('director', 'commercial_manager', 'commercial_analyst') THEN
    SELECT coalesce(jsonb_agg(row_to_json(dq) ORDER BY dq.sla_assign_due_at ASC NULLS LAST), '[]'::jsonb)
    INTO v_distribution_queue
    FROM (
      SELECT
        m.id,
        m.workspace_id,
        m.contact_id,
        m.deal_id,
        m.scheduled_at,
        m.status,
        m.has_brand,
        m.brand_name,
        m.looking_for_franchise,
        m.channel,
        m.meeting_url,
        m.notes,
        m.sla_assign_due_at,
        m.created_at,
        coalesce(c.name, c.username, 'Lead sem nome') AS lead_name,
        coalesce(c.phone_number, '') AS lead_phone,
        coalesce(c.email, '') AS lead_email,
        coalesce(c.company, '') AS lead_company
      FROM public.crmv2_meetings m
      LEFT JOIN public.contacts c ON c.id = m.contact_id
      WHERE m.workspace_id = ANY(p_workspace_ids)
        AND m.status = 'pending_assignment'
        AND m.assigned_user_id IS NULL
      ORDER BY m.sla_assign_due_at ASC NULLS LAST, m.created_at ASC
      LIMIT 40
    ) dq;
  END IF;

  -- 9. Carteira de Marcas -> Executivo (Diretoria leitura; Gerente CRUD)
  IF p_role IN ('director', 'commercial_manager') THEN
    SELECT coalesce(jsonb_agg(row_to_json(ba) ORDER BY ba.brand_name ASC), '[]'::jsonb)
    INTO v_brand_assignments
    FROM (
      SELECT
        b.id,
        b.workspace_id,
        b.brand_name,
        b.normalized_name,
        b.executive_user_id,
        b.is_active,
        b.created_at,
        coalesce(
          nullif(trim(up.full_name), ''),
          nullif(trim(wm.display_name), ''),
          split_part(coalesce(wm.email, ''), '@', 1),
          'Executivo'
        ) AS executive_name
      FROM public.crmv2_brand_assignments b
      LEFT JOIN public.user_profiles up ON up.user_id = b.executive_user_id
      LEFT JOIN public.workspace_members wm ON wm.workspace_id = b.workspace_id AND wm.user_id = b.executive_user_id
      WHERE b.workspace_id = ANY(p_workspace_ids)
        AND b.is_active = true
      ORDER BY b.brand_name ASC
      LIMIT 200
    ) ba;
  END IF;

  -- 10. Alertas do Bot / Milla IA (Ação Humana)
  SELECT coalesce(jsonb_agg(row_to_json(ha) ORDER BY ha.last_message_at DESC), '[]'::jsonb)
  INTO v_handoff_alerts
  FROM (
    SELECT
      cv.id,
      cv.workspace_id,
      cv.contact_id,
      cv.status,
      coalesce(cv.channel, c.channel, 'whatsapp') AS channel,
      cv.priority,
      cv.assigned_to,
      cv.unread_count,
      cv.last_message_at,
      cv.last_message_preview,
      cv.handoff_required,
      coalesce(cv.ai_handoff_reason, cv.qualification_summary, cv.last_message_preview, 'Solicitou atendimento humano') AS ai_handoff_reason,
      coalesce(c.name, c.username, 'Lead') AS lead_name,
      coalesce(c.company, c.interest, '') AS brand_info,
      coalesce(c.phone_number, '') AS phone_number,
      coalesce(ls.priority_score, c.score, 0) AS lead_score,
      coalesce(round(ls.propensity * 100)::int, 0) AS propensity_pct,
      coalesce(ps.name, '') AS deal_stage
    FROM public.conversations cv
    LEFT JOIN public.contacts c ON c.id = cv.contact_id
    LEFT JOIN LATERAL (
      SELECT priority_score, propensity FROM public.lead_scores
      WHERE contact_id = cv.contact_id ORDER BY scored_at DESC LIMIT 1
    ) ls ON true
    LEFT JOIN public.deals d ON d.id = cv.deal_id AND d.deleted_at IS NULL
    LEFT JOIN public.pipeline_stages ps ON ps.id = d.stage_id
    WHERE cv.workspace_id = ANY(p_workspace_ids)
      AND cv.status <> 'closed'
      AND (cv.handoff_required = true OR (cv.status = 'human' AND coalesce(cv.unread_count, 0) > 0))
      AND (NOT v_is_exec OR cv.assigned_to = p_user_id)
      AND (p_role <> 'director' OR coalesce(cv.priority, '') IN ('P1', 'P2', 'urgent', 'high') OR cv.handoff_required = true)
    ORDER BY cv.handoff_required DESC, cv.last_message_at DESC
    LIMIT (CASE WHEN p_role = 'director' THEN 8 ELSE 30 END)
  ) ha;

  -- 11. Responder Mensagens (Executivo: apenas carteira; Analista: fila geral)
  IF p_role IN ('commercial_executive', 'commercial_analyst') THEN
    SELECT coalesce(jsonb_agg(row_to_json(uc) ORDER BY uc.last_message_at DESC), '[]'::jsonb)
    INTO v_unread_convs
    FROM (
      SELECT
        cv.id,
        cv.workspace_id,
        cv.contact_id,
        cv.status,
        coalesce(cv.channel, c.channel, 'whatsapp') AS channel,
        cv.unread_count,
        cv.last_message_at,
        cv.last_message_preview,
        cv.handoff_required,
        coalesce(c.name, c.username, 'Lead') AS lead_name,
        coalesce(c.company, c.interest, '') AS brand_info,
        coalesce(c.phone_number, '') AS phone_number
      FROM public.conversations cv
      LEFT JOIN public.contacts c ON c.id = cv.contact_id
      WHERE cv.workspace_id = ANY(p_workspace_ids)
        AND cv.status <> 'closed'
        AND coalesce(cv.unread_count, 0) > 0
        AND (NOT v_is_exec OR cv.assigned_to = p_user_id)
      ORDER BY cv.last_message_at DESC
      LIMIT 30
    ) uc;
  END IF;

  -- 12. Fila de Follow-Up (FUP) & Checklist Operacional
  IF p_role IN ('director', 'commercial_manager') THEN
    SELECT jsonb_build_object(
      'total_overdue', count(*) FILTER (WHERE a.due_at IS NOT NULL AND a.due_at < v_now)::int,
      'total_today', count(*) FILTER (WHERE a.due_at >= v_today_start AND a.due_at < v_today_end)::int,
      'total_pending', count(*)::int
    )
    INTO v_fup_summary
    FROM public.activities a
    WHERE a.workspace_id = ANY(p_workspace_ids)
      AND a.completed_at IS NULL;
  ELSIF p_role = 'commercial_executive' THEN
    SELECT coalesce(jsonb_agg(row_to_json(fq) ORDER BY fq.due_at ASC NULLS LAST), '[]'::jsonb)
    INTO v_fup_queue
    FROM (
      SELECT
        a.id,
        a.workspace_id,
        a.type,
        a.title,
        a.description,
        a.due_at,
        a.priority,
        a.contact_id,
        a.deal_id,
        (a.due_at IS NOT NULL AND a.due_at < v_now) AS is_overdue,
        coalesce(c.name, c.username, '') AS contact_name,
        coalesce(c.company, '') AS contact_company,
        (
          SELECT cv.id FROM public.conversations cv
          WHERE cv.contact_id = a.contact_id AND cv.workspace_id = a.workspace_id
          ORDER BY cv.last_message_at DESC LIMIT 1
        ) AS conversation_id
      FROM public.activities a
      LEFT JOIN public.contacts c ON c.id = a.contact_id
      WHERE a.workspace_id = ANY(p_workspace_ids)
        AND a.owner_user_id = p_user_id
        AND a.completed_at IS NULL
        AND (a.due_at IS NULL OR a.due_at <= v_today_end)
      ORDER BY a.due_at ASC NULLS LAST
      LIMIT 40
    ) fq;
  ELSIF p_role = 'commercial_analyst' THEN
    SELECT coalesce(jsonb_agg(row_to_json(fq) ORDER BY fq.due_at ASC NULLS LAST), '[]'::jsonb)
    INTO v_fup_queue
    FROM (
      SELECT
        a.id,
        a.workspace_id,
        a.type,
        a.title,
        a.description,
        a.due_at,
        a.priority,
        a.contact_id,
        a.deal_id,
        a.owner_user_id,
        (a.due_at IS NOT NULL AND a.due_at < v_now) AS is_overdue,
        coalesce(c.name, c.username, '') AS contact_name,
        coalesce(c.company, '') AS contact_company
      FROM public.activities a
      LEFT JOIN public.contacts c ON c.id = a.contact_id
      WHERE a.workspace_id = ANY(p_workspace_ids)
        AND a.completed_at IS NULL
        AND (a.owner_user_id = p_user_id OR a.owner_user_id IS NULL)
      ORDER BY a.due_at ASC NULLS LAST
      LIMIT 40
    ) fq;
  END IF;

  -- 13. Leads para Aquecimento (Lead Intelligence)
  IF p_role IN ('commercial_manager', 'commercial_executive', 'commercial_analyst') THEN
    SELECT coalesce(jsonb_agg(row_to_json(li) ORDER BY li.priority_score DESC, li.last_interaction_at DESC NULLS LAST), '[]'::jsonb)
    INTO v_lead_intelligence
    FROM (
      SELECT
        c.id AS contact_id,
        c.workspace_id,
        coalesce(c.name, c.username, 'Lead') AS lead_name,
        coalesce(c.company, c.interest, '') AS brand_info,
        coalesce(c.channel, 'whatsapp') AS channel,
        coalesce(c.phone_number, '') AS phone_number,
        coalesce(ls.priority_score, c.score, 0) AS priority_score,
        coalesce(round(ls.propensity * 100)::int, 0) AS propensity_pct,
        coalesce(ls.reason_codes, '[]'::jsonb) AS reason_codes,
        coalesce(ls.recommended_action, 'Enviar Book Comercial / Planta 3D') AS recommended_action,
        c.last_interaction_at,
        c.tags,
        (
          SELECT cv.id FROM public.conversations cv
          WHERE cv.contact_id = c.id AND cv.workspace_id = c.workspace_id
          ORDER BY cv.last_message_at DESC LIMIT 1
        ) AS conversation_id
      FROM public.contacts c
      LEFT JOIN LATERAL (
        SELECT priority_score, propensity, reason_codes, recommended_action
        FROM public.lead_scores
        WHERE contact_id = c.id
        ORDER BY scored_at DESC
        LIMIT 1
      ) ls ON true
      WHERE c.workspace_id = ANY(p_workspace_ids)
        AND c.deleted_at IS NULL
        AND NOT ('archived' = ANY(coalesce(c.tags, '{}'::text[])))
        AND (NOT v_is_exec OR c.owner_user_id = p_user_id)
      ORDER BY coalesce(ls.priority_score, c.score, 0) DESC, c.last_interaction_at DESC NULLS LAST
      LIMIT 20
    ) li;
  END IF;

  -- 14. Agenda de Reuniões Confirmadas
  SELECT coalesce(jsonb_agg(row_to_json(ms) ORDER BY ms.scheduled_at ASC), '[]'::jsonb)
  INTO v_meetings_schedule
  FROM (
    SELECT
      m.id,
      m.workspace_id,
      m.contact_id,
      m.deal_id,
      m.scheduled_at,
      m.status,
      m.has_brand,
      m.brand_name,
      m.looking_for_franchise,
      m.assigned_user_id,
      m.channel,
      m.meeting_url,
      m.notes,
      coalesce(c.name, c.username, 'Lead') AS lead_name,
      coalesce(c.phone_number, '') AS lead_phone,
      coalesce(c.email, '') AS lead_email,
      coalesce(
        nullif(trim(up.full_name), ''),
        nullif(trim(wm.display_name), ''),
        split_part(coalesce(wm.email, ''), '@', 1),
        'A definir'
      ) AS executive_name,
      (m.scheduled_at >= v_today_start AND m.scheduled_at < v_today_end) AS is_today
    FROM public.crmv2_meetings m
    LEFT JOIN public.contacts c ON c.id = m.contact_id
    LEFT JOIN public.user_profiles up ON up.user_id = m.assigned_user_id
    LEFT JOIN public.workspace_members wm ON wm.workspace_id = m.workspace_id AND wm.user_id = m.assigned_user_id
    WHERE m.workspace_id = ANY(p_workspace_ids)
      AND m.status = 'confirmed'
      AND m.scheduled_at >= v_today_start
      AND m.scheduled_at < v_week_end + interval '7 days'
      AND (NOT v_is_exec OR m.assigned_user_id = p_user_id)
    ORDER BY m.scheduled_at ASC
    LIMIT 40
  ) ms;

  -- 15. Blocos do Analista Comercial (Triagem, Esteira de Aquecimento & KPIs Operacionais)
  IF p_role IN ('commercial_analyst', 'commercial_manager') THEN
    SELECT coalesce(jsonb_agg(row_to_json(tq) ORDER BY tq.created_at DESC), '[]'::jsonb)
    INTO v_triage_queue
    FROM (
      SELECT
        c.id AS contact_id,
        c.workspace_id,
        coalesce(c.name, c.username, 'Contato sem nome') AS lead_name,
        coalesce(c.phone_number, '') AS phone_number,
        coalesce(c.email, '') AS email,
        coalesce(c.company, c.interest, '') AS brand_info,
        coalesce(c.channel, 'whatsapp') AS channel,
        coalesce(c.lifecycle_stage, 'lead') AS lifecycle_stage,
        CASE
          WHEN (c.phone_number IS NULL OR trim(c.phone_number) = '') AND (c.email IS NULL OR trim(c.email) = '') THEN 'Sem telefone e e-mail'
          WHEN c.phone_number IS NULL OR trim(c.phone_number) = '' THEN 'Sem telefone'
          WHEN c.email IS NULL OR trim(c.email) = '' THEN 'Sem e-mail'
          ELSE 'Formulário pendente'
        END AS missing_reason,
        (
          SELECT cv.id FROM public.conversations cv
          WHERE cv.contact_id = c.id AND cv.workspace_id = c.workspace_id
          ORDER BY cv.last_message_at DESC LIMIT 1
        ) AS conversation_id,
        c.created_at
      FROM public.contacts c
      WHERE c.workspace_id = ANY(p_workspace_ids)
        AND c.deleted_at IS NULL
        AND NOT ('archived' = ANY(coalesce(c.tags, '{}'::text[])))
        AND (
          c.phone_number IS NULL OR trim(c.phone_number) = ''
          OR c.email IS NULL OR trim(c.email) = ''
          OR EXISTS (
            SELECT 1 FROM public.crmv2_meetings m
            WHERE m.contact_id = c.id AND m.status = 'pending_form'
          )
        )
      ORDER BY c.created_at DESC
      LIMIT 30
    ) tq;

    SELECT coalesce(jsonb_agg(row_to_json(cq) ORDER BY cq.days_since_touch DESC), '[]'::jsonb)
    INTO v_cadence_queue
    FROM (
      SELECT
        c.id AS contact_id,
        c.workspace_id,
        coalesce(c.name, c.username, 'Lead') AS lead_name,
        coalesce(c.company, c.interest, '') AS brand_info,
        coalesce(c.channel, 'whatsapp') AS channel,
        coalesce(c.phone_number, '') AS phone_number,
        floor(EXTRACT(EPOCH FROM (v_now - coalesce(c.last_interaction_at, c.created_at))) / 86400.0)::int AS days_since_touch,
        CASE
          WHEN EXTRACT(EPOCH FROM (v_now - coalesce(c.last_interaction_at, c.created_at))) / 86400.0 >= 7 THEN 'D+7'
          WHEN EXTRACT(EPOCH FROM (v_now - coalesce(c.last_interaction_at, c.created_at))) / 86400.0 >= 3 THEN 'D+3'
          ELSE 'D+1'
        END AS cadence_step,
        (
          SELECT cv.id FROM public.conversations cv
          WHERE cv.contact_id = c.id AND cv.workspace_id = c.workspace_id
          ORDER BY cv.last_message_at DESC LIMIT 1
        ) AS conversation_id
      FROM public.contacts c
      WHERE c.workspace_id = ANY(p_workspace_ids)
        AND c.deleted_at IS NULL
        AND NOT ('archived' = ANY(coalesce(c.tags, '{}'::text[])))
        AND coalesce(c.lifecycle_stage, 'lead') IN ('lead', 'mql', 'subscriber')
      ORDER BY coalesce(c.last_interaction_at, c.created_at) ASC
      LIMIT 25
    ) cq;

    v_analyst_kpis := jsonb_build_object(
      'triage_count', jsonb_array_length(v_triage_queue),
      'meetings_tomorrow', coalesce((v_meetings_kpi->>'tomorrow_count')::int, 0),
      'warming_cadence_count', jsonb_array_length(v_cadence_queue),
      'registration_pending_count', coalesce((
        SELECT count(*)::int
        FROM public.activities a
        WHERE a.workspace_id = ANY(p_workspace_ids)
          AND a.completed_at IS NULL
          AND (
            lower(a.title) ~ '(cadastr|ressalv|fiador|jur[ií]dic|document|contrat)'
            OR lower(coalesce(a.description, '')) ~ '(cadastr|ressalv|fiador|jur[ií]dic|document|contrat)'
          )
      ), 0)
    );
  END IF;

  RETURN jsonb_build_object(
    'role', p_role,
    'month_ref', v_month_ref,
    'generated_at', v_now,
    'goal', v_goal,
    'pipeline', v_pipeline,
    'meetings_kpi', v_meetings_kpi,
    'omnichannel', v_omnichannel,
    'monthly_series', v_monthly_series,
    'executive_performance', v_exec_perf,
    'pending_approvals', v_pending_approvals,
    'distribution_queue', v_distribution_queue,
    'brand_assignments', v_brand_assignments,
    'handoff_alerts', v_handoff_alerts,
    'unread_conversations', v_unread_convs,
    'fup_queue', v_fup_queue,
    'fup_summary', v_fup_summary,
    'lead_intelligence', v_lead_intelligence,
    'meetings_schedule', v_meetings_schedule,
    'triage_queue', v_triage_queue,
    'cadence_queue', v_cadence_queue,
    'analyst_kpis', v_analyst_kpis,
    'executives', v_executives
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_profile_dashboard_data(uuid[], text, uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_profile_dashboard_data(uuid[], text, uuid, text) TO service_role;
