-- 0045_dashboard_reports_rpcs_and_messages_channel.sql
-- Etapa 2:
--   1) Promocao da coluna explicita messages.channel + backfill via conversations.channel + trigger + indice
--   2) RPC get_dashboard_summary (consolida 15 + 4*N queries do Dashboard em 1 unica consulta SQL)
--   3) RPC get_reports_summary (move agregacoes de deals/tickets/IA/KB/automacoes/LGPD para Postgres)
--   4) Tuning de autovacuum nas tabelas pequenas de alto churn

-- ============================================================================
-- 1. messages.channel explicita + backfill + trigger de preenchimento automatico
-- ============================================================================
ALTER TABLE public.messages ADD COLUMN IF NOT EXISTS channel text;

UPDATE public.messages m
SET channel = COALESCE(NULLIF(m.payload->>'channel', ''), c.channel)
FROM public.conversations c
WHERE m.conversation_id = c.id
  AND m.channel IS NULL;

CREATE OR REPLACE FUNCTION public.trg_messages_sync_channel()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NEW.channel IS NULL OR NEW.channel = '' THEN
    NEW.channel := NULLIF(NEW.payload->>'channel', '');
  END IF;
  IF (NEW.channel IS NULL OR NEW.channel = '') AND NEW.conversation_id IS NOT NULL THEN
    SELECT c.channel INTO NEW.channel
    FROM public.conversations c
    WHERE c.id = NEW.conversation_id;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.trg_messages_sync_channel() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.trg_messages_sync_channel() TO service_role;

DROP TRIGGER IF EXISTS trg_messages_sync_channel ON public.messages;
CREATE TRIGGER trg_messages_sync_channel
  BEFORE INSERT ON public.messages
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_messages_sync_channel();

CREATE INDEX IF NOT EXISTS idx_messages_ws_channel_created
  ON public.messages (workspace_id, channel, created_at DESC);

-- ============================================================================
-- 2. RPC get_dashboard_summary (1 round-trip em vez de 15 + 4*N)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.get_dashboard_summary(
  p_workspace_ids uuid[],
  p_since timestamptz,
  p_include_company_stats boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SET search_path = public
AS $$
DECLARE
  v_contacts_total bigint := 0;
  v_contacts_recent bigint := 0;
  v_flows_total bigint := 0;
  v_flows_published bigint := 0;
  v_sessions_recent bigint := 0;
  v_open_convs_human bigint := 0;
  v_messages_total bigint := 0;
  v_messages_recent bigint := 0;
  v_wa_messages_total bigint := 0;
  v_wa_messages_recent bigint := 0;
  v_open_deals_count bigint := 0;
  v_open_deals_value numeric := 0;
  v_open_pipeline_by_ws jsonb := '{}'::jsonb;
  v_open_tickets_count bigint := 0;
  v_sla_breached_count bigint := 0;
  v_pending_activities bigint := 0;
  v_companies_count bigint := 0;
  v_company_stats jsonb := '{}'::jsonb;
BEGIN
  IF p_workspace_ids IS NULL OR array_length(p_workspace_ids, 1) IS NULL THEN
    RETURN jsonb_build_object(
      'contacts_total', 0, 'contacts_recent', 0,
      'flows_total', 0, 'flows_published', 0,
      'sessions_recent', 0, 'open_convs_human', 0,
      'messages_total', 0, 'messages_recent', 0,
      'wa_messages_total', 0, 'wa_messages_recent', 0,
      'open_deals_count', 0, 'open_deals_value', 0,
      'open_pipeline_by_ws', '{}'::jsonb,
      'open_tickets_count', 0, 'sla_breached_count', 0,
      'pending_activities', 0, 'companies_count', 0,
      'company_stats', '{}'::jsonb
    );
  END IF;

  SELECT
    count(*),
    count(*) FILTER (WHERE created_at >= p_since)
  INTO v_contacts_total, v_contacts_recent
  FROM public.contacts
  WHERE workspace_id = ANY(p_workspace_ids);

  SELECT
    count(*),
    count(*) FILTER (WHERE status = 'published')
  INTO v_flows_total, v_flows_published
  FROM public.flows
  WHERE workspace_id = ANY(p_workspace_ids);

  SELECT count(*)
  INTO v_sessions_recent
  FROM public.flow_sessions
  WHERE workspace_id = ANY(p_workspace_ids)
    AND created_at >= p_since;

  SELECT count(*)
  INTO v_open_convs_human
  FROM public.conversations
  WHERE workspace_id = ANY(p_workspace_ids)
    AND status = 'human';

  SELECT
    count(*),
    count(*) FILTER (WHERE created_at >= p_since),
    count(*) FILTER (WHERE channel = 'whatsapp'),
    count(*) FILTER (WHERE channel = 'whatsapp' AND created_at >= p_since)
  INTO v_messages_total, v_messages_recent, v_wa_messages_total, v_wa_messages_recent
  FROM public.messages
  WHERE workspace_id = ANY(p_workspace_ids);

  WITH open_deals AS (
    SELECT workspace_id, COALESCE(value, 0) AS val
    FROM public.deals
    WHERE workspace_id = ANY(p_workspace_ids)
      AND status = 'open'
      AND deleted_at IS NULL
  ),
  by_ws AS (
    SELECT workspace_id, count(*) AS cnt, COALESCE(sum(val), 0) AS total_val
    FROM open_deals
    GROUP BY workspace_id
  )
  SELECT
    COALESCE((SELECT count(*) FROM open_deals), 0),
    COALESCE((SELECT sum(val) FROM open_deals), 0),
    COALESCE((
      SELECT jsonb_object_agg(workspace_id::text, jsonb_build_object('count', cnt, 'value', total_val))
      FROM by_ws
    ), '{}'::jsonb)
  INTO v_open_deals_count, v_open_deals_value, v_open_pipeline_by_ws;

  SELECT
    count(*),
    count(*) FILTER (WHERE sla_breached = true)
  INTO v_open_tickets_count, v_sla_breached_count
  FROM public.tickets
  WHERE workspace_id = ANY(p_workspace_ids)
    AND deleted_at IS NULL
    AND status NOT IN ('resolved', 'closed', 'cancelled');

  SELECT count(*)
  INTO v_pending_activities
  FROM public.activities
  WHERE workspace_id = ANY(p_workspace_ids)
    AND completed_at IS NULL;

  SELECT count(*)
  INTO v_companies_count
  FROM public.companies
  WHERE workspace_id = ANY(p_workspace_ids)
    AND deleted_at IS NULL;

  IF p_include_company_stats THEN
    WITH ws_list AS (
      SELECT DISTINCT unnest(p_workspace_ids) AS ws_id
    ),
    c_cnt AS (
      SELECT workspace_id, count(*) AS n FROM public.contacts WHERE workspace_id = ANY(p_workspace_ids) GROUP BY workspace_id
    ),
    t_cnt AS (
      SELECT workspace_id, count(*) AS n FROM public.tickets
      WHERE workspace_id = ANY(p_workspace_ids) AND deleted_at IS NULL AND status NOT IN ('resolved', 'closed', 'cancelled')
      GROUP BY workspace_id
    ),
    a_cnt AS (
      SELECT workspace_id, count(*) AS n FROM public.ai_agents WHERE workspace_id = ANY(p_workspace_ids) GROUP BY workspace_id
    ),
    k_cnt AS (
      SELECT workspace_id, count(*) AS n FROM public.knowledge_bases WHERE workspace_id = ANY(p_workspace_ids) GROUP BY workspace_id
    )
    SELECT COALESCE(jsonb_object_agg(
      w.ws_id::text,
      jsonb_build_object(
        'workspaceId', w.ws_id,
        'contacts', COALESCE(c.n, 0),
        'openTickets', COALESCE(t.n, 0),
        'agents', COALESCE(a.n, 0),
        'knowledgeBases', COALESCE(k.n, 0)
      )
    ), '{}'::jsonb)
    INTO v_company_stats
    FROM ws_list w
    LEFT JOIN c_cnt c ON c.workspace_id = w.ws_id
    LEFT JOIN t_cnt t ON t.workspace_id = w.ws_id
    LEFT JOIN a_cnt a ON a.workspace_id = w.ws_id
    LEFT JOIN k_cnt k ON k.workspace_id = w.ws_id;
  END IF;

  RETURN jsonb_build_object(
    'contacts_total', v_contacts_total,
    'contacts_recent', v_contacts_recent,
    'flows_total', v_flows_total,
    'flows_published', v_flows_published,
    'sessions_recent', v_sessions_recent,
    'open_convs_human', v_open_convs_human,
    'messages_total', v_messages_total,
    'messages_recent', v_messages_recent,
    'wa_messages_total', v_wa_messages_total,
    'wa_messages_recent', v_wa_messages_recent,
    'open_deals_count', v_open_deals_count,
    'open_deals_value', v_open_deals_value,
    'open_pipeline_by_ws', v_open_pipeline_by_ws,
    'open_tickets_count', v_open_tickets_count,
    'sla_breached_count', v_sla_breached_count,
    'pending_activities', v_pending_activities,
    'companies_count', v_companies_count,
    'company_stats', v_company_stats
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_dashboard_summary(uuid[], timestamptz, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_dashboard_summary(uuid[], timestamptz, boolean) TO service_role;

-- ============================================================================
-- 3. RPC get_reports_summary (agregacao server-side para /app/reports)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.get_reports_summary(
  p_workspace_ids uuid[],
  p_since timestamptz
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SET search_path = public
AS $$
DECLARE
  v_deals jsonb;
  v_tickets jsonb;
  v_ai_costs jsonb;
  v_kb jsonb;
  v_automations jsonb;
  v_privacy jsonb;
  v_audit jsonb;
  v_queues jsonb;
BEGIN
  IF p_workspace_ids IS NULL OR array_length(p_workspace_ids, 1) IS NULL THEN
    RETURN '{}'::jsonb;
  END IF;

  -- 1. Deals + stages + forecast rows
  WITH scoped_deals AS (
    SELECT d.id, COALESCE(d.value, 0) AS val, d.status, d.stage_id, d.expected_close_date,
           COALESCE(ps.probability, 0) AS prob, ps.name AS stage_name, COALESCE(ps.color, '#3B82F6') AS stage_color
    FROM public.deals d
    LEFT JOIN public.pipeline_stages ps ON ps.id = d.stage_id
    WHERE d.workspace_id = ANY(p_workspace_ids)
      AND d.deleted_at IS NULL
  ),
  by_stage AS (
    SELECT stage_id, stage_name, stage_color, count(*) AS cnt, COALESCE(sum(val), 0) AS total_val
    FROM scoped_deals
    WHERE status = 'open' AND stage_id IS NOT NULL
    GROUP BY stage_id, stage_name, stage_color
  ),
  forecast_items AS (
    SELECT
      expected_close_date,
      val AS value,
      status,
      prob AS probability
    FROM scoped_deals
    WHERE status = 'open'
  )
  SELECT jsonb_build_object(
    'open_count', count(*) FILTER (WHERE status = 'open'),
    'won_count', count(*) FILTER (WHERE status = 'won'),
    'lost_count', count(*) FILTER (WHERE status = 'lost'),
    'open_value', COALESCE(sum(val) FILTER (WHERE status = 'open'), 0),
    'weighted_value', COALESCE(sum(val * (prob::numeric / 100.0)) FILTER (WHERE status = 'open'), 0),
    'won_value', COALESCE(sum(val) FILTER (WHERE status = 'won'), 0),
    'by_stage', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'stage_id', stage_id,
        'name', stage_name,
        'color', stage_color,
        'count', cnt,
        'value', total_val
      ))
      FROM by_stage
      WHERE total_val > 0
    ), '[]'::jsonb),
    'open_forecast_rows', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'value', value,
        'expected_close_date', expected_close_date,
        'status', status,
        'probability', probability
      ))
      FROM forecast_items
    ), '[]'::jsonb)
  )
  INTO v_deals
  FROM scoped_deals;

  -- 2. Tickets + SLA + CSAT + Priority
  SELECT jsonb_build_object(
    'total', count(*),
    'breached', count(*) FILTER (WHERE sla_breached = true),
    'csat_avg', round(avg(csat) FILTER (WHERE csat IS NOT NULL AND csat > 0)::numeric, 1),
    'csat_count', count(*) FILTER (WHERE csat IS NOT NULL AND csat > 0),
    'p1', count(*) FILTER (WHERE priority = 'P1'),
    'p2', count(*) FILTER (WHERE priority = 'P2'),
    'p3', count(*) FILTER (WHERE priority = 'P3'),
    'p4', count(*) FILTER (WHERE priority = 'P4')
  )
  INTO v_tickets
  FROM public.tickets
  WHERE workspace_id = ANY(p_workspace_ids)
    AND deleted_at IS NULL;

  -- 3. AI token cost grouped by channel
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'channel', channel,
    'total_usd', total_usd
  )), '[]'::jsonb)
  INTO v_ai_costs
  FROM (
    SELECT channel, COALESCE(sum(estimated_usd), 0) AS total_usd
    FROM public.ai_token_usage
    WHERE workspace_id = ANY(p_workspace_ids)
      AND created_at >= p_since
    GROUP BY channel
  ) s;

  -- 4. Knowledge docs health
  SELECT jsonb_build_object(
    'total', count(*),
    'ready', count(*) FILTER (WHERE status = 'ready'),
    'expired', count(*) FILTER (WHERE valid_until IS NOT NULL AND valid_until < CURRENT_DATE)
  )
  INTO v_kb
  FROM public.knowledge_documents
  WHERE workspace_id = ANY(p_workspace_ids);

  -- 5. Automations
  SELECT jsonb_build_object(
    'active_count', count(*) FILTER (WHERE status = 'active'),
    'total_runs', COALESCE(sum(run_count), 0)
  )
  INTO v_automations
  FROM public.automations
  WHERE workspace_id = ANY(p_workspace_ids);

  -- 6. Privacy requests
  SELECT jsonb_build_object(
    'open_count', count(*) FILTER (WHERE status IN ('open', 'in_progress'))
  )
  INTO v_privacy
  FROM public.privacy_requests
  WHERE workspace_id = ANY(p_workspace_ids);

  -- 7. Recent audit logs
  SELECT COALESCE(jsonb_agg(row_to_json(a)), '[]'::jsonb)
  INTO v_audit
  FROM (
    SELECT id, action, entity, summary, created_at, severity
    FROM public.audit_logs
    WHERE workspace_id = ANY(p_workspace_ids)
    ORDER BY created_at DESC
    LIMIT 8
  ) a;

  -- 8. Queues
  SELECT COALESCE(jsonb_agg(jsonb_build_object('id', id, 'name', name)), '[]'::jsonb)
  INTO v_queues
  FROM (
    SELECT id, name
    FROM public.queues
    WHERE workspace_id = ANY(p_workspace_ids)
    LIMIT 200
  ) q;

  RETURN jsonb_build_object(
    'deals', v_deals,
    'tickets', v_tickets,
    'ai_costs', v_ai_costs,
    'kb', v_kb,
    'automations', v_automations,
    'privacy', v_privacy,
    'audit', v_audit,
    'queues', v_queues
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_reports_summary(uuid[], timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_reports_summary(uuid[], timestamptz) TO service_role;
