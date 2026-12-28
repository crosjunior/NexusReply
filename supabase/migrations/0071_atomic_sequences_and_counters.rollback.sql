-- Rollback da migration 0071
DROP FUNCTION IF EXISTS public.next_ticket_number(uuid);
DROP FUNCTION IF EXISTS public.next_proposal_number(uuid, integer);
DROP FUNCTION IF EXISTS public.increment_automation_run_count(uuid, uuid);
