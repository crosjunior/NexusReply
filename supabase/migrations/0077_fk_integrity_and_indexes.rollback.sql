-- 0077_fk_integrity_and_indexes.rollback.sql
-- Reverte as Foreign Keys e os índices idx_fk_* criados por 0077_fk_integrity_and_indexes.sql.
-- Nota: ponteiros órfãos previamente zerados (NULL) não são restaurados (use o backup pg_dump se necessário).

ALTER TABLE IF EXISTS public.contatos_autenticados     DROP CONSTRAINT IF EXISTS fk_contatos_autenticados_organizacao_id;
ALTER TABLE IF EXISTS public.governance_consent_logs   DROP CONSTRAINT IF EXISTS fk_governance_consent_logs_contact_id;
ALTER TABLE IF EXISTS public.governance_consent_logs   DROP CONSTRAINT IF EXISTS fk_governance_consent_logs_conversation_id;
ALTER TABLE IF EXISTS public.platform_error_tickets    DROP CONSTRAINT IF EXISTS fk_platform_error_tickets_reportado_por_user_id;
ALTER TABLE IF EXISTS public.unanswered_demand_history DROP CONSTRAINT IF EXISTS fk_unanswered_demand_history_actor_user_id;

ALTER TABLE IF EXISTS public.appointments              DROP CONSTRAINT IF EXISTS fk_appointments_deal_id;
ALTER TABLE IF EXISTS public.conversations             DROP CONSTRAINT IF EXISTS fk_conversations_queue_id;
ALTER TABLE IF EXISTS public.conversations             DROP CONSTRAINT IF EXISTS fk_conversations_ticket_id;
ALTER TABLE IF EXISTS public.conversations             DROP CONSTRAINT IF EXISTS fk_conversations_deal_id;
ALTER TABLE IF EXISTS public.deals                     DROP CONSTRAINT IF EXISTS fk_deals_conversation_id;
ALTER TABLE IF EXISTS public.tickets                   DROP CONSTRAINT IF EXISTS fk_tickets_conversation_id;

DO $$
DECLARE
  idx record;
BEGIN
  FOR idx IN
    SELECT indexname
    FROM pg_indexes
    WHERE schemaname = 'public'
      AND indexname LIKE 'idx\_fk\_%' ESCAPE '\'
  LOOP
    EXECUTE format('DROP INDEX IF EXISTS public.%I', idx.indexname);
  END LOOP;
END $$;
