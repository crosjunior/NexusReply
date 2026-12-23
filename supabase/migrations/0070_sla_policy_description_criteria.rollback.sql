-- Rollback Migration 0070
alter table public.sla_policies
  drop column if exists criteria,
  drop column if exists description;

notify pgrst, 'reload schema';
