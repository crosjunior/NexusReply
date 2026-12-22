-- Rollback da Migration 0064 (preserva dados pré-existentes da 0056)

drop policy if exists unanswered_demand_history_member_all on public.unanswered_demand_history;
drop table if exists public.unanswered_demand_history;

alter table public.unanswered_demands
  drop column if exists missing_item,
  drop column if exists agent_reply,
  drop column if exists visitor_name,
  drop column if exists visitor_identifier,
  drop column if exists ai_suggestion,
  drop column if exists ai_suggestion_generated_at,
  drop column if exists ai_suggestion_authorized,
  drop column if exists ai_suggestion_authorized_by,
  drop column if exists ai_suggestion_authorized_by_name,
  drop column if exists ai_suggestion_authorized_at,
  drop column if exists resolution_note,
  drop column if exists resolved_at,
  drop column if exists resolved_by,
  drop column if exists resolved_by_name,
  drop column if exists updated_at;

do $$
begin
  if exists (
    select 1 from information_schema.tables
    where table_schema = 'public' and table_name = 'empreendimentos'
  ) then
    alter table public.empreendimentos
      drop column if exists modulo_relacionamento;
  end if;
end $$;
