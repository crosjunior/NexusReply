-- ============================================================================
-- Migration 0050: Múltiplas áreas em ai_agents + Agente Orquestrador Padrão
-- ============================================================================
-- 1. Adiciona `areas text[]` em public.ai_agents (mantendo `area` sincronizada
--    com `areas[1]` para compatibilidade retroativa).
-- 2. Adiciona `is_default_orchestrator boolean` em public.ai_agents com:
--    - no máximo UM orquestrador padrão por workspace (índice único parcial);
--    - check garantindo que o orquestrador padrão esteja sempre ativo e com
--      papel = 'orquestrador';
--    - trigger impedindo a exclusão direta do orquestrador padrão.
-- 3. Promove automaticamente 1 agente com papel = 'orquestrador' por workspace
--    (se houver) para is_default_orchestrator = true e status = 'active'.
-- ============================================================================

alter table public.ai_agents
  add column if not exists areas text[] not null default array['commercial']::text[];

alter table public.ai_agents
  add column if not exists is_default_orchestrator boolean not null default false;

-- Backfill de `areas` a partir de `area` ou `guardrails->>'area'`
update public.ai_agents
set areas = case
  when area in ('commercial', 'relationship', 'public') then array[area]
  when (guardrails->>'area') in ('commercial', 'relationship', 'public') then array[guardrails->>'area']
  else array['commercial']::text[]
end
where areas is null
   or cardinality(areas) = 0
   or (areas = array['commercial']::text[] and area in ('relationship', 'public'));

-- Promove 1 agente `papel = 'orquestrador'` por workspace para Orquestrador Padrão (sempre ativo)
with ranked_orch as (
  select
    id,
    workspace_id,
    row_number() over (
      partition by workspace_id
      order by
        is_default_orchestrator desc,
        (status = 'active') desc,
        updated_at desc nulls last,
        created_at asc
    ) as rn
  from public.ai_agents
  where papel = 'orquestrador'
)
update public.ai_agents a
set
  is_default_orchestrator = true,
  status = 'active',
  areas = array['commercial', 'relationship', 'public']::text[],
  updated_at = now()
from ranked_orch r
where a.id = r.id
  and r.rn = 1
  and not exists (
    select 1
    from public.ai_agents d
    where d.workspace_id = a.workspace_id
      and d.is_default_orchestrator = true
  );

-- Garante que nenhum orquestrador padrão fique pausado ou fora do papel orquestrador
alter table public.ai_agents
  drop constraint if exists ai_agents_default_orchestrator_active_chk;

alter table public.ai_agents
  add constraint ai_agents_default_orchestrator_active_chk
  check (not is_default_orchestrator or (status = 'active' and papel = 'orquestrador'));

-- Garante estritamente 1 agente orquestrador padrão por empresa (workspace)
create unique index if not exists idx_ai_agents_one_default_orchestrator_per_ws
  on public.ai_agents (workspace_id)
  where is_default_orchestrator = true;

create index if not exists idx_ai_agents_areas_gin
  on public.ai_agents using gin (areas);

-- Impede exclusão do agente orquestrador padrão a nível de banco
create or replace function public.prevent_delete_default_orchestrator()
returns trigger
language plpgsql
as $$
begin
  if old.is_default_orchestrator then
    raise exception 'O agente orquestrador padrão não pode ser excluído.';
  end if;
  return old;
end;
$$;

drop trigger if exists trg_prevent_delete_default_orchestrator on public.ai_agents;
create trigger trg_prevent_delete_default_orchestrator
  before delete on public.ai_agents
  for each row
  execute function public.prevent_delete_default_orchestrator();
