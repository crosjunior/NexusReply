-- Migration 0046: Integridade Referencial (16 FKs via NOT VALID -> VALIDATE)
-- + Indices B-tree cobrindo todas as 16 novas FKs.
-- Ref: plano-performance-supabase.md (Etapa 3 - Parte 1)

SET lock_timeout = '5s';

DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT * FROM (VALUES
      ('conversations',         'fk_conversations_queue_id',             'queue_id',          'public.queues',           'id', 'ON DELETE SET NULL'),
      ('conversations',         'fk_conversations_deal_id',              'deal_id',           'public.deals',            'id', 'ON DELETE SET NULL'),
      ('conversations',         'fk_conversations_ticket_id',            'ticket_id',         'public.tickets',          'id', 'ON DELETE SET NULL'),
      ('deals',                 'fk_deals_conversation_id',              'conversation_id',   'public.conversations',    'id', 'ON DELETE SET NULL'),
      ('tickets',               'fk_tickets_conversation_id',            'conversation_id',   'public.conversations',    'id', 'ON DELETE SET NULL'),
      ('appointments',          'fk_appointments_deal_id',               'deal_id',           'public.deals',            'id', 'ON DELETE SET NULL'),
      ('atendimento_logs',      'fk_atendimento_logs_conversation_id',   'conversation_id',   'public.conversations',    'id', 'ON DELETE SET NULL'),
      ('atendimento_logs',      'fk_atendimento_logs_empreendimento_id', 'empreendimento_id', 'public.empreendimentos',  'id', 'ON DELETE SET NULL'),
      ('eventos_cliques_links', 'fk_eventos_cliques_empreendimento_id',  'empreendimento_id', 'public.empreendimentos',  'id', 'ON DELETE SET NULL'),
      ('links_metricas_diarias','fk_links_metricas_empreendimento_id',   'empreendimento_id', 'public.empreendimentos',  'id', 'ON DELETE CASCADE'),
      ('agenda_eventos',        'fk_agenda_eventos_integracao_id',       'integracao_id',     'public.integracoes_sync', 'id', 'ON DELETE SET NULL'),
      ('campanhas_ofertas',     'fk_campanhas_ofertas_integracao_id',    'integracao_id',     'public.integracoes_sync', 'id', 'ON DELETE SET NULL'),
      ('diretorio_itens',       'fk_diretorio_itens_integracao_id',      'integracao_id',     'public.integracoes_sync', 'id', 'ON DELETE SET NULL'),
      ('programacao_dinamica',  'fk_programacao_dinamica_integracao_id', 'integracao_id',     'public.integracoes_sync', 'id', 'ON DELETE SET NULL'),
      ('notifications',         'fk_notifications_user_id',              'user_id',           'auth.users',              'id', 'ON DELETE CASCADE'),
      ('audit_logs',            'fk_audit_logs_actor_user_id',           'actor_user_id',     'auth.users',              'id', 'ON DELETE SET NULL')
    ) AS t(tbl, cname, col, ref_tbl, ref_col, on_del)
  LOOP
    -- Sanitiza ponteiros orfaos historicos (equivalente a ON DELETE SET NULL, preservando logs)
    IF r.on_del = 'ON DELETE SET NULL' THEN
      EXECUTE format(
        'UPDATE public.%I src SET %I = NULL WHERE src.%I IS NOT NULL AND NOT EXISTS (SELECT 1 FROM %s ref WHERE ref.%I = src.%I)',
        r.tbl, r.col, r.col, r.ref_tbl, r.ref_col, r.col
      );
    END IF;

    IF NOT EXISTS (
      SELECT 1
      FROM pg_constraint c
      JOIN pg_class cl ON cl.oid = c.conrelid
      JOIN pg_namespace n ON n.oid = cl.relnamespace
      WHERE n.nspname = 'public'
        AND cl.relname = r.tbl
        AND c.conname = r.cname
    ) THEN
      EXECUTE format(
        'ALTER TABLE public.%I ADD CONSTRAINT %I FOREIGN KEY (%I) REFERENCES %s(%I) %s NOT VALID',
        r.tbl, r.cname, r.col, r.ref_tbl, r.ref_col, r.on_del
      );
    END IF;

    EXECUTE format(
      'ALTER TABLE public.%I VALIDATE CONSTRAINT %I',
      r.tbl, r.cname
    );
  END LOOP;
END
$$;

CREATE INDEX IF NOT EXISTS idx_conversations_queue_id_fk            ON public.conversations(queue_id);
CREATE INDEX IF NOT EXISTS idx_conversations_deal_id_fk             ON public.conversations(deal_id);
CREATE INDEX IF NOT EXISTS idx_conversations_ticket_id_fk           ON public.conversations(ticket_id);
CREATE INDEX IF NOT EXISTS idx_deals_conversation_id_fk             ON public.deals(conversation_id);
CREATE INDEX IF NOT EXISTS idx_tickets_conversation_id_fk           ON public.tickets(conversation_id);
CREATE INDEX IF NOT EXISTS idx_appointments_deal_id_fk              ON public.appointments(deal_id);
CREATE INDEX IF NOT EXISTS idx_atendimento_logs_conversation_id_fk  ON public.atendimento_logs(conversation_id);
CREATE INDEX IF NOT EXISTS idx_atendimento_logs_empreendimento_fk   ON public.atendimento_logs(empreendimento_id);
CREATE INDEX IF NOT EXISTS idx_eventos_cliques_empreendimento_fk    ON public.eventos_cliques_links(empreendimento_id);
CREATE INDEX IF NOT EXISTS idx_links_metricas_empreendimento_fk     ON public.links_metricas_diarias(empreendimento_id);
CREATE INDEX IF NOT EXISTS idx_agenda_eventos_integracao_id_fk      ON public.agenda_eventos(integracao_id);
CREATE INDEX IF NOT EXISTS idx_campanhas_ofertas_integracao_id_fk   ON public.campanhas_ofertas(integracao_id);
CREATE INDEX IF NOT EXISTS idx_diretorio_itens_integracao_id_fk     ON public.diretorio_itens(integracao_id);
CREATE INDEX IF NOT EXISTS idx_programacao_dinamica_integracao_fk   ON public.programacao_dinamica(integracao_id);
CREATE INDEX IF NOT EXISTS idx_notifications_user_id_fk             ON public.notifications(user_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_actor_user_id_fk          ON public.audit_logs(actor_user_id);
