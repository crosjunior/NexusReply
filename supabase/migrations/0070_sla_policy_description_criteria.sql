-- =============================================================================
-- Migration 0070: Descrição e critérios de enquadramento em sla_policies
-- -----------------------------------------------------------------------------
-- 100% aditiva e idempotente.
--  • sla_policies.description : descrição livre da política de SLA
--  • sla_policies.criteria    : lista JSON de critérios (array de strings)
--                               que definem se um atendimento entra na prioridade
-- =============================================================================

alter table public.sla_policies
  add column if not exists description text,
  add column if not exists criteria jsonb not null default '[]'::jsonb;

notify pgrst, 'reload schema';
