-- .agents/skills/homolog-audit-e2e/scripts/sql/supabase-integrity-checks.sql
-- Consultas SOMENTE LEITURA (SELECT) para auditoria de segurança e integridade
-- no Supabase / Postgres em ambiente de homologação.
-- Execute via MCP Supabase `execute_sql` ou dentro de `BEGIN; SET TRANSACTION READ ONLY; ... ROLLBACK;`.

-- 1. Tabelas no schema public SEM Row Level Security (RLS) habilitado (P0)
SELECT
  n.nspname AS schema_name,
  c.relname AS table_name,
  c.relrowsecurity AS rls_enabled,
  c.relforcerowsecurity AS rls_forced
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND c.relkind IN ('r', 'p')
  AND NOT c.relrowsecurity
ORDER BY c.relname;

-- 2. Políticas RLS potencialmente permissivas (USING (true) ou WITH CHECK (true))
SELECT
  schemaname,
  tablename,
  policyname,
  permissive,
  roles,
  cmd,
  qual,
  with_check
FROM pg_policies
WHERE schemaname = 'public'
  AND (
    coalesce(qual, '') ~* '^\s*\(?\s*true\s*\)?\s*$'
    OR coalesce(with_check, '') ~* '^\s*\(?\s*true\s*\)?\s*$'
  )
ORDER BY tablename, policyname;

-- 3. Funções SECURITY DEFINER sem search_path fixo (P1 - risco de hijacking)
SELECT
  n.nspname AS schema_name,
  p.proname AS function_name,
  pg_get_function_identity_arguments(p.oid) AS args,
  p.proconfig AS config
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.prosecdef
  AND NOT EXISTS (
    SELECT 1
    FROM unnest(coalesce(p.proconfig, ARRAY[]::text[])) cfg
    WHERE cfg LIKE 'search_path=%'
  )
ORDER BY p.proname;

-- 4. Colunas *_id (uuid) sem Foreign Key declarada (referências soft → risco de órfãos)
SELECT
  c.table_schema,
  c.table_name,
  c.column_name,
  c.data_type,
  c.is_nullable
FROM information_schema.columns c
JOIN information_schema.tables t
  ON t.table_schema = c.table_schema
 AND t.table_name = c.table_name
 AND t.table_type = 'BASE TABLE'
WHERE c.table_schema = 'public'
  AND c.column_name LIKE '%\_id' ESCAPE '\'
  AND c.data_type = 'uuid'
  AND c.column_name NOT IN ('id', 'external_id', 'entity_id', 'provider_id')
  AND NOT EXISTS (
    SELECT 1
    FROM information_schema.key_column_usage kcu
    JOIN information_schema.table_constraints tc
      ON tc.constraint_name = kcu.constraint_name
     AND tc.table_schema = kcu.table_schema
     AND tc.constraint_type = 'FOREIGN KEY'
    WHERE kcu.table_schema = c.table_schema
      AND kcu.table_name = c.table_name
      AND kcu.column_name = c.column_name
  )
ORDER BY c.table_name, c.column_name;

-- 5. Foreign Keys sem índice cobrindo a coluna inicial (risco de Seq Scan em joins/deletes)
SELECT
  con.conrelid::regclass AS table_name,
  con.conname AS fk_name,
  array_agg(att.attname ORDER BY u.ord) AS fk_columns
FROM pg_constraint con
CROSS JOIN LATERAL unnest(con.conkey) WITH ORDINALITY AS u(attnum, ord)
JOIN pg_attribute att
  ON att.attrelid = con.conrelid
 AND att.attnum = u.attnum
WHERE con.contype = 'f'
  AND con.connamespace = 'public'::regnamespace
  AND NOT EXISTS (
    SELECT 1
    FROM pg_index idx
    WHERE idx.indrelid = con.conrelid
      AND idx.indisvalid
      AND (idx.indkey::int2[])[0:array_length(con.conkey, 1) - 1] = con.conkey
  )
GROUP BY con.conrelid, con.conname, con.conkey
ORDER BY 1, 2;
