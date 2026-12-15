-- Rollback 0047: Remove triggers de sincronizacao, indices Onda 2 e restaura indices removidos.

DROP TRIGGER IF EXISTS trg_tickets_sync_conversation_link ON public.tickets;
DROP FUNCTION IF EXISTS public.sync_ticket_conversation_link();

DROP TRIGGER IF EXISTS trg_deals_sync_conversation_link ON public.deals;
DROP FUNCTION IF EXISTS public.sync_deal_conversation_link();

DROP TRIGGER IF EXISTS trg_contacts_sync_company_and_owner ON public.contacts;
DROP FUNCTION IF EXISTS public.sync_contact_company_and_owner();

DROP INDEX IF EXISTS public.idx_agenda_eventos_workspace_id_fk;
DROP INDEX IF EXISTS public.idx_agent_interactions_workspace_id_fk;
DROP INDEX IF EXISTS public.idx_agent_surveys_workspace_id_fk;
DROP INDEX IF EXISTS public.idx_campanhas_ofertas_item_rel_fk;
DROP INDEX IF EXISTS public.idx_calendar_connections_user_id_fk;
DROP INDEX IF EXISTS public.idx_automations_created_by_fk;

CREATE INDEX IF NOT EXISTS idx_workspaces_active ON public.workspaces(is_active);
CREATE INDEX IF NOT EXISTS idx_appointments_reminders ON public.appointments(status, start_time) WHERE status = 'scheduled';
