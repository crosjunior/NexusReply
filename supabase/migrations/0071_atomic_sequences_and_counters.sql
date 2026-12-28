-- Migration 0071: RPCs atomicas para numeracao sequencial de chamados/propostas e contador de automacoes
-- Evita race conditions em criacao concorrente e elimina SELECT MAX / LIMIT 500.

CREATE OR REPLACE FUNCTION public.next_ticket_number(p_workspace_id uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_next integer;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('ticket_num:' || p_workspace_id::text));
  SELECT COALESCE(MAX(number), 0) + 1
    INTO v_next
    FROM public.tickets
   WHERE workspace_id = p_workspace_id;
  RETURN v_next;
END;
$$;

REVOKE ALL ON FUNCTION public.next_ticket_number(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.next_ticket_number(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.next_proposal_number(p_workspace_id uuid, p_year integer DEFAULT EXTRACT(YEAR FROM now())::integer)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_prefix text := 'PROP-' || p_year::text || '-';
  v_max_seq integer := 0;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('proposal_num:' || p_workspace_id::text || ':' || p_year::text));
  SELECT COALESCE(
    MAX(
      CASE
        WHEN number ~ ('^PROP-' || p_year::text || '-[0-9]+$')
          THEN substring(number FROM '[0-9]+$')::integer
        ELSE 0
      END
    ),
    0
  )
    INTO v_max_seq
    FROM public.proposals
   WHERE workspace_id = p_workspace_id
     AND number LIKE v_prefix || '%';

  RETURN v_prefix || lpad((v_max_seq + 1)::text, 4, '0');
END;
$$;

REVOKE ALL ON FUNCTION public.next_proposal_number(uuid, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.next_proposal_number(uuid, integer) TO service_role;

CREATE OR REPLACE FUNCTION public.increment_automation_run_count(p_automation_id uuid, p_workspace_id uuid)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  UPDATE public.automations
     SET run_count = COALESCE(run_count, 0) + 1,
         last_run_at = now()
   WHERE id = p_automation_id
     AND workspace_id = p_workspace_id;
$$;

REVOKE ALL ON FUNCTION public.increment_automation_run_count(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.increment_automation_run_count(uuid, uuid) TO service_role;
