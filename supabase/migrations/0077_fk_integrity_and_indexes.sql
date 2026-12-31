-- 0077_fk_integrity_and_indexes.sql
-- Integridade referencial para as 5 colunas UUID *_id sem FK detectadas no
-- banco oficial (nr-supabase-db) + as 6 colunas soft de 0010_crm_omnichannel.sql
-- (caso algum ambiente ainda não tenha aplicado a 0046).
-- Limpa ponteiros órfãos com SET NULL (preserva registros de negócio), cria FKs
-- de forma idempotente (evita duplicação checando information_schema), cria
-- índices idx_fk_* para FKs sem índice, fixa search_path em SECURITY DEFINER e
-- garante RLS em todas as tabelas base/particionadas do schema public.

-- 1. Limpeza de referências órfãs (colunas nullable) + Foreign Keys (ON DELETE SET NULL)
DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT * FROM (VALUES
      -- 5 colunas reais encontradas sem FK em nr-supabase-db
      ('contatos_autenticados',     'organizacao_id',        'public', 'workspaces',    'id', 'fk_contatos_autenticados_organizacao_id'),
      ('governance_consent_logs',   'contact_id',            'public', 'contacts',      'id', 'fk_governance_consent_logs_contact_id'),
      ('governance_consent_logs',   'conversation_id',       'public', 'conversations', 'id', 'fk_governance_consent_logs_conversation_id'),
      ('platform_error_tickets',    'reportado_por_user_id', 'auth',   'users',         'id', 'fk_platform_error_tickets_reportado_por_user_id'),
      ('unanswered_demand_history', 'actor_user_id',         'auth',   'users',         'id', 'fk_unanswered_demand_history_actor_user_id'),
      -- 6 colunas soft de 0010_crm_omnichannel.sql (idempotente para ambientes sem 0046)
      ('appointments',              'deal_id',               'public', 'deals',         'id', 'fk_appointments_deal_id'),
      ('conversations',             'queue_id',              'public', 'queues',        'id', 'fk_conversations_queue_id'),
      ('conversations',             'ticket_id',             'public', 'tickets',       'id', 'fk_conversations_ticket_id'),
      ('conversations',             'deal_id',               'public', 'deals',         'id', 'fk_conversations_deal_id'),
      ('deals',                     'conversation_id',       'public', 'conversations', 'id', 'fk_deals_conversation_id'),
      ('tickets',                   'conversation_id',       'public', 'conversations', 'id', 'fk_tickets_conversation_id')
    ) AS v(child_tbl, child_col, parent_schema, parent_tbl, parent_col, constraint_name)
  LOOP
    -- Pula se tabela/coluna filha ou pai não existir neste ambiente
    IF NOT EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = r.child_tbl AND column_name = r.child_col
    ) OR NOT EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = r.parent_schema AND table_name = r.parent_tbl AND column_name = r.parent_col
    ) THEN
      CONTINUE;
    END IF;

    -- Pula se já existir QUALQUER FK nessa tabela + coluna (ex.: criada pela 0046)
    IF EXISTS (
      SELECT 1
      FROM information_schema.key_column_usage kcu
      JOIN information_schema.table_constraints tc
        ON tc.constraint_name = kcu.constraint_name
       AND tc.table_schema = kcu.table_schema
       AND tc.constraint_type = 'FOREIGN KEY'
      WHERE kcu.table_schema = 'public'
        AND kcu.table_name = r.child_tbl
        AND kcu.column_name = r.child_col
    ) THEN
      CONTINUE;
    END IF;

    -- Remove ponteiros órfãos preservando o registro de negócio
    EXECUTE format(
      'UPDATE public.%I c SET %I = NULL WHERE c.%I IS NOT NULL AND NOT EXISTS (SELECT 1 FROM %I.%I p WHERE p.%I = c.%I)',
      r.child_tbl, r.child_col, r.child_col, r.parent_schema, r.parent_tbl, r.parent_col, r.child_col
    );

    -- Adiciona a FK (ON DELETE SET NULL) apenas se o nome ainda não existir
    IF NOT EXISTS (
      SELECT 1 FROM pg_constraint
      WHERE connamespace = 'public'::regnamespace
        AND conname = r.constraint_name
    ) THEN
      EXECUTE format(
        'ALTER TABLE public.%I ADD CONSTRAINT %I FOREIGN KEY (%I) REFERENCES %I.%I(%I) ON DELETE SET NULL',
        r.child_tbl, r.constraint_name, r.child_col, r.parent_schema, r.parent_tbl, r.parent_col
      );
    END IF;
  END LOOP;
END $$;

-- 2. Índices automáticos para qualquer Foreign Key sem índice cobrindo as colunas iniciais
DO $$
DECLARE
  fk record;
  idx_name text;
  cols_sql text;
BEGIN
  FOR fk IN
    SELECT
      con.conrelid,
      c.relname AS tbl_name,
      con.conname AS fk_name,
      array_agg(att.attname ORDER BY u.ord) AS fk_cols
    FROM pg_constraint con
    JOIN pg_class c ON c.oid = con.conrelid
    CROSS JOIN LATERAL unnest(con.conkey) WITH ORDINALITY AS u(attnum, ord)
    JOIN pg_attribute att ON att.attrelid = con.conrelid AND att.attnum = u.attnum
    WHERE con.contype = 'f'
      AND con.connamespace = 'public'::regnamespace
      AND NOT EXISTS (
        SELECT 1
        FROM pg_index idx
        WHERE idx.indrelid = con.conrelid
          AND idx.indisvalid
          AND (idx.indkey::int2[])[0:array_length(con.conkey, 1) - 1] = con.conkey
      )
    GROUP BY con.conrelid, c.relname, con.conname, con.conkey
  LOOP
    idx_name := left('idx_fk_' || fk.tbl_name || '_' || array_to_string(fk.fk_cols, '_'), 63);
    SELECT string_agg(quote_ident(col), ', ') INTO cols_sql FROM unnest(fk.fk_cols) AS col;
    EXECUTE format('CREATE INDEX IF NOT EXISTS %I ON public.%I (%s)', idx_name, fk.tbl_name, cols_sql);
  END LOOP;
END $$;

-- 3. Fixar search_path em todas as funções SECURITY DEFINER do schema public que ainda não tenham
DO $$
DECLARE
  fn record;
BEGIN
  FOR fn IN
    SELECT
      p.proname,
      pg_get_function_identity_arguments(p.oid) AS args
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.prosecdef
      AND NOT EXISTS (
        SELECT 1
        FROM unnest(coalesce(p.proconfig, ARRAY[]::text[])) cfg
        WHERE cfg LIKE 'search_path=%'
      )
  LOOP
    EXECUTE format('ALTER FUNCTION public.%I(%s) SET search_path = public, pg_temp', fn.proname, fn.args);
  END LOOP;
END $$;

-- 4. Habilitar RLS em qualquer tabela base/particionada do schema public sem RLS
DO $$
DECLARE
  t record;
BEGIN
  FOR t IN
    SELECT c.relname AS tbl_name
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relkind IN ('r', 'p')
      AND NOT c.relrowsecurity
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t.tbl_name);
  END LOOP;
END $$;
