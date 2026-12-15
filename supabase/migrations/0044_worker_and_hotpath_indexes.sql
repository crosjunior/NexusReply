-- 0044_worker_and_hotpath_indexes.sql
-- Etapa 1A: Indices parciais para eliminar >95% dos Seq Scans do worker + indices de FKs quentes + slug direto.

-- 1. Worker: webhook_events (substitui seq scan de 67.8M tuplas por index scan cirurgico)
CREATE INDEX IF NOT EXISTS idx_webhook_events_pending_created
  ON public.webhook_events (created_at)
  WHERE status = 'pending';

CREATE INDEX IF NOT EXISTS idx_webhook_events_failed_retry
  ON public.webhook_events (attempts, created_at)
  WHERE status = 'failed' AND attempts < 5;

-- 2. Worker: jobs (claim_jobs queued + recovery running)
CREATE INDEX IF NOT EXISTS idx_jobs_queued_run_at
  ON public.jobs (run_at)
  WHERE status = 'queued';

CREATE INDEX IF NOT EXISTS idx_jobs_running_locked_at
  ON public.jobs (locked_at)
  WHERE status = 'running';

-- 3. Worker: tickets SLA monitor (apenas abertos com SLA pendente)
CREATE INDEX IF NOT EXISTS idx_tickets_sla_monitor
  ON public.tickets (resolution_due_at)
  WHERE sla_breached = false
    AND sla_warning_level < 100
    AND resolution_due_at IS NOT NULL
    AND status NOT IN ('resolved', 'closed', 'cancelled');

-- 4. Worker: ig_accounts token refresh (apenas ativas)
CREATE INDEX IF NOT EXISTS idx_ig_accounts_active_token_exp
  ON public.ig_accounts (token_expires_at)
  WHERE status = 'active';

-- 5. Worker: appointments lembretes 24h/1h pendentes
CREATE INDEX IF NOT EXISTS idx_appointments_pending_reminders
  ON public.appointments (start_time)
  WHERE status <> 'cancelled'
    AND (reminder_24h_sent_at IS NULL OR reminder_1h_sent_at IS NULL);

-- 6. Tenant slug lookup direto (usado por .eq('slug', lowerSlug) em tenant.ts)
UPDATE public.workspaces
SET slug = lower(slug)
WHERE slug IS NOT NULL AND slug <> lower(slug);

CREATE INDEX IF NOT EXISTS idx_workspaces_slug_exact
  ON public.workspaces (slug)
  WHERE slug IS NOT NULL;

-- 7. Onda 1: Cobertura de Foreign Keys em tabelas quentes (evita Seq Scan em JOINs e DELETE CASCADE)
CREATE INDEX IF NOT EXISTS idx_activities_contact_id ON public.activities (contact_id) WHERE contact_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_activities_company_id ON public.activities (company_id) WHERE company_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_activities_deal_id ON public.activities (deal_id) WHERE deal_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_activities_ticket_id ON public.activities (ticket_id) WHERE ticket_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_activities_owner_user_id ON public.activities (owner_user_id) WHERE owner_user_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_activities_created_by ON public.activities (created_by) WHERE created_by IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_appointments_ws_start ON public.appointments (workspace_id, start_time DESC);
CREATE INDEX IF NOT EXISTS idx_appointments_contact_id ON public.appointments (contact_id) WHERE contact_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_appointments_user_id ON public.appointments (user_id) WHERE user_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_appointments_calendar_conn ON public.appointments (calendar_connection_id) WHERE calendar_connection_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_deals_contact_id ON public.deals (contact_id) WHERE contact_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_deals_company_id ON public.deals (company_id) WHERE company_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_deals_owner_user_id ON public.deals (owner_user_id) WHERE owner_user_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_deals_pipeline_id ON public.deals (pipeline_id);
CREATE INDEX IF NOT EXISTS idx_deals_stage_id ON public.deals (stage_id);

CREATE INDEX IF NOT EXISTS idx_tickets_contact_id ON public.tickets (contact_id) WHERE contact_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_tickets_company_id ON public.tickets (company_id) WHERE company_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_tickets_queue_id ON public.tickets (queue_id) WHERE queue_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_tickets_assignee_user_id ON public.tickets (assignee_user_id) WHERE assignee_user_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_tickets_product_id ON public.tickets (product_id) WHERE product_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_tickets_sla_policy_id ON public.tickets (sla_policy_id) WHERE sla_policy_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_conversations_contact_id ON public.conversations (contact_id);
CREATE INDEX IF NOT EXISTS idx_conversations_ig_account_id ON public.conversations (ig_account_id) WHERE ig_account_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_conversations_wa_account_id ON public.conversations (wa_account_id) WHERE wa_account_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_conversations_assigned_to ON public.conversations (assigned_to) WHERE assigned_to IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_knowledge_chunks_doc_id ON public.knowledge_chunks (document_id);
CREATE INDEX IF NOT EXISTS idx_knowledge_chunks_base_id ON public.knowledge_chunks (knowledge_base_id);

CREATE INDEX IF NOT EXISTS idx_ai_token_usage_ws_created ON public.ai_token_usage (workspace_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_automation_runs_automation_id ON public.automation_runs (automation_id);
CREATE INDEX IF NOT EXISTS idx_ai_agents_queue_id ON public.ai_agents (queue_id) WHERE queue_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_ai_agents_calendar_conn ON public.ai_agents (calendar_connection_id) WHERE calendar_connection_id IS NOT NULL;
