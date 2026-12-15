-- Migration 0047: Triggers de Sincronizacao (deduplicacao gradual),
-- Indices Onda 2, Remocao de Indices Redundantes e Autovacuum Tuning.
-- Ref: plano-performance-supabase.md (Etapa 3 - Parte 2)

SET lock_timeout = '5s';

-- Onda 2: FKs ja existentes sem indice de maior impacto operacional
CREATE INDEX IF NOT EXISTS idx_agenda_eventos_workspace_id_fk       ON public.agenda_eventos(workspace_id);
CREATE INDEX IF NOT EXISTS idx_agent_interactions_workspace_id_fk   ON public.agent_interactions(workspace_id);
CREATE INDEX IF NOT EXISTS idx_agent_surveys_workspace_id_fk        ON public.agent_surveys(workspace_id);
CREATE INDEX IF NOT EXISTS idx_campanhas_ofertas_item_rel_fk        ON public.campanhas_ofertas(item_relacionado_id);
CREATE INDEX IF NOT EXISTS idx_calendar_connections_user_id_fk      ON public.calendar_connections(user_id);
CREATE INDEX IF NOT EXISTS idx_automations_created_by_fk            ON public.automations(created_by);

-- Triggers de sincronizacao gradual (sem breaking change no frontend/API)
CREATE OR REPLACE FUNCTION public.sync_contact_company_and_owner()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_company_name text;
  v_owner_name text;
BEGIN
  IF NEW.company_id IS NOT NULL AND (
    NEW.company IS NULL
    OR btrim(NEW.company) = ''
    OR (TG_OP = 'UPDATE' AND NEW.company_id IS DISTINCT FROM OLD.company_id)
  ) THEN
    SELECT COALESCE(NULLIF(btrim(trade_name), ''), name)
    INTO v_company_name
    FROM public.companies
    WHERE id = NEW.company_id
    LIMIT 1;

    IF v_company_name IS NOT NULL THEN
      NEW.company := v_company_name;
    END IF;
  END IF;

  IF NEW.owner_user_id IS NOT NULL AND (
    NEW.responsible IS NULL
    OR btrim(NEW.responsible) = ''
    OR (TG_OP = 'UPDATE' AND NEW.owner_user_id IS DISTINCT FROM OLD.owner_user_id)
  ) THEN
    SELECT COALESCE(NULLIF(btrim(display_name), ''), email)
    INTO v_owner_name
    FROM public.workspace_members
    WHERE workspace_id = NEW.workspace_id
      AND user_id = NEW.owner_user_id
    LIMIT 1;

    IF v_owner_name IS NOT NULL THEN
      NEW.responsible := v_owner_name;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.sync_contact_company_and_owner() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sync_contact_company_and_owner() TO service_role;

DROP TRIGGER IF EXISTS trg_contacts_sync_company_and_owner ON public.contacts;
CREATE TRIGGER trg_contacts_sync_company_and_owner
BEFORE INSERT OR UPDATE OF company_id, owner_user_id, company, responsible ON public.contacts
FOR EACH ROW
EXECUTE FUNCTION public.sync_contact_company_and_owner();

UPDATE public.contacts c
SET company_id = comp.id
FROM public.companies comp
WHERE c.company_id IS NULL
  AND c.company IS NOT NULL
  AND btrim(c.company) <> ''
  AND comp.workspace_id = c.workspace_id
  AND comp.deleted_at IS NULL
  AND (
    lower(btrim(comp.name)) = lower(btrim(c.company))
    OR lower(btrim(COALESCE(comp.trade_name, ''))) = lower(btrim(c.company))
  );

UPDATE public.contacts c
SET owner_user_id = wm.user_id
FROM public.workspace_members wm
WHERE c.owner_user_id IS NULL
  AND c.responsible IS NOT NULL
  AND btrim(c.responsible) <> ''
  AND wm.workspace_id = c.workspace_id
  AND (
    lower(btrim(COALESCE(wm.display_name, ''))) = lower(btrim(c.responsible))
    OR lower(btrim(COALESCE(wm.email, ''))) = lower(btrim(c.responsible))
  );

CREATE OR REPLACE FUNCTION public.sync_deal_conversation_link()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NEW.conversation_id IS NOT NULL THEN
    UPDATE public.conversations
    SET deal_id = NEW.id
    WHERE id = NEW.conversation_id
      AND deal_id IS NULL;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.sync_deal_conversation_link() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sync_deal_conversation_link() TO service_role;

DROP TRIGGER IF EXISTS trg_deals_sync_conversation_link ON public.deals;
CREATE TRIGGER trg_deals_sync_conversation_link
AFTER INSERT OR UPDATE OF conversation_id ON public.deals
FOR EACH ROW
WHEN (NEW.conversation_id IS NOT NULL)
EXECUTE FUNCTION public.sync_deal_conversation_link();

CREATE OR REPLACE FUNCTION public.sync_ticket_conversation_link()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NEW.conversation_id IS NOT NULL THEN
    UPDATE public.conversations
    SET ticket_id = NEW.id
    WHERE id = NEW.conversation_id
      AND ticket_id IS NULL;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.sync_ticket_conversation_link() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sync_ticket_conversation_link() TO service_role;

DROP TRIGGER IF EXISTS trg_tickets_sync_conversation_link ON public.tickets;
CREATE TRIGGER trg_tickets_sync_conversation_link
AFTER INSERT OR UPDATE OF conversation_id ON public.tickets
FOR EACH ROW
WHEN (NEW.conversation_id IS NOT NULL)
EXECUTE FUNCTION public.sync_ticket_conversation_link();

-- Remocao de indices redundantes/obsoletos confirmados
DROP INDEX IF EXISTS public.idx_workspaces_active;
DROP INDEX IF EXISTS public.idx_appointments_reminders;
DROP INDEX IF EXISTS public.idx_jobs_queued_run_at;

-- Autovacuum tuning nas tabelas de alto churn (reduz bloat de 300-1800%)
ALTER TABLE public.conversations SET (autovacuum_vacuum_threshold = 20, autovacuum_vacuum_scale_factor = 0.05);
ALTER TABLE public.tickets SET (autovacuum_vacuum_threshold = 20, autovacuum_vacuum_scale_factor = 0.05);
ALTER TABLE public.knowledge_documents SET (autovacuum_vacuum_threshold = 20, autovacuum_vacuum_scale_factor = 0.05);
ALTER TABLE public.jobs SET (autovacuum_vacuum_threshold = 25, autovacuum_vacuum_scale_factor = 0.05);
ALTER TABLE public.locks SET (autovacuum_vacuum_threshold = 10, autovacuum_vacuum_scale_factor = 0.05);
ALTER TABLE public.worker_heartbeats SET (autovacuum_vacuum_threshold = 10, autovacuum_vacuum_scale_factor = 0.05);
ALTER TABLE public.webhook_events SET (autovacuum_vacuum_threshold = 25, autovacuum_vacuum_scale_factor = 0.05);
