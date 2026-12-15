-- Rollback 0046: Remove as 16 FKs e seus 16 indices B-tree.

ALTER TABLE public.conversations DROP CONSTRAINT IF EXISTS fk_conversations_queue_id;
ALTER TABLE public.conversations DROP CONSTRAINT IF EXISTS fk_conversations_deal_id;
ALTER TABLE public.conversations DROP CONSTRAINT IF EXISTS fk_conversations_ticket_id;
ALTER TABLE public.deals DROP CONSTRAINT IF EXISTS fk_deals_conversation_id;
ALTER TABLE public.tickets DROP CONSTRAINT IF EXISTS fk_tickets_conversation_id;
ALTER TABLE public.appointments DROP CONSTRAINT IF EXISTS fk_appointments_deal_id;
ALTER TABLE public.atendimento_logs DROP CONSTRAINT IF EXISTS fk_atendimento_logs_conversation_id;
ALTER TABLE public.atendimento_logs DROP CONSTRAINT IF EXISTS fk_atendimento_logs_empreendimento_id;
ALTER TABLE public.eventos_cliques_links DROP CONSTRAINT IF EXISTS fk_eventos_cliques_empreendimento_id;
ALTER TABLE public.links_metricas_diarias DROP CONSTRAINT IF EXISTS fk_links_metricas_empreendimento_id;
ALTER TABLE public.agenda_eventos DROP CONSTRAINT IF EXISTS fk_agenda_eventos_integracao_id;
ALTER TABLE public.campanhas_ofertas DROP CONSTRAINT IF EXISTS fk_campanhas_ofertas_integracao_id;
ALTER TABLE public.diretorio_itens DROP CONSTRAINT IF EXISTS fk_diretorio_itens_integracao_id;
ALTER TABLE public.programacao_dinamica DROP CONSTRAINT IF EXISTS fk_programacao_dinamica_integracao_id;
ALTER TABLE public.notifications DROP CONSTRAINT IF EXISTS fk_notifications_user_id;
ALTER TABLE public.audit_logs DROP CONSTRAINT IF EXISTS fk_audit_logs_actor_user_id;

DROP INDEX IF EXISTS public.idx_conversations_queue_id_fk;
DROP INDEX IF EXISTS public.idx_conversations_deal_id_fk;
DROP INDEX IF EXISTS public.idx_conversations_ticket_id_fk;
DROP INDEX IF EXISTS public.idx_deals_conversation_id_fk;
DROP INDEX IF EXISTS public.idx_tickets_conversation_id_fk;
DROP INDEX IF EXISTS public.idx_appointments_deal_id_fk;
DROP INDEX IF EXISTS public.idx_atendimento_logs_conversation_id_fk;
DROP INDEX IF EXISTS public.idx_atendimento_logs_empreendimento_fk;
DROP INDEX IF EXISTS public.idx_eventos_cliques_empreendimento_fk;
DROP INDEX IF EXISTS public.idx_links_metricas_empreendimento_fk;
DROP INDEX IF EXISTS public.idx_agenda_eventos_integracao_id_fk;
DROP INDEX IF EXISTS public.idx_campanhas_ofertas_integracao_id_fk;
DROP INDEX IF EXISTS public.idx_diretorio_itens_integracao_id_fk;
DROP INDEX IF EXISTS public.idx_programacao_dinamica_integracao_fk;
DROP INDEX IF EXISTS public.idx_notifications_user_id_fk;
DROP INDEX IF EXISTS public.idx_audit_logs_actor_user_id_fk;
