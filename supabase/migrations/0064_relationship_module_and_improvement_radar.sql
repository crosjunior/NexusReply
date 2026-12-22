-- =====================================================================
-- Migration 0064: Módulo de Relacionamento por Empresa/Empreendimento
-- e Radar de Melhorias (Detalhamento, Sugestão IA, Autorização e Histórico)
-- Idempotente e aditiva.
-- =====================================================================

-- 1. Flag de módulo de relacionamento nos empreendimentos (CMS)
do $$
begin
  if exists (
    select 1 from information_schema.tables
    where table_schema = 'public' and table_name = 'empreendimentos'
  ) then
    alter table public.empreendimentos
      add column if not exists modulo_relacionamento boolean not null default false;

    -- Villamar Shopping: módulo de relacionamento desativado
    update public.empreendimentos
    set modulo_relacionamento = false
    where slug ilike '%villamar%'
       or nome ilike '%villamar%';

    -- Praiamar Shopping, Brisamar Shopping e Praiamar Corporate: módulo ativo
    update public.empreendimentos
    set modulo_relacionamento = true
    where slug ilike '%praiamar%'
       or slug ilike '%brisamar%'
       or nome ilike '%praiamar%'
       or nome ilike '%brisamar%';
  end if;
end $$;

-- 2. Inicialização do módulo global `relationship` em `workspaces.settings.modules`
--    Villamar Shopping = false; Praiamar Shopping, Brisamar Shopping e Praiamar Corporate = true.
do $$
begin
  if exists (
    select 1 from information_schema.tables
    where table_schema = 'public' and table_name = 'workspaces'
  ) then
    -- Garante objeto settings.modules quando ausente e define Villamar como false
    update public.workspaces
    set settings = jsonb_set(
      jsonb_set(
        coalesce(settings, '{}'::jsonb),
        '{modules}',
        coalesce(settings->'modules', '{}'::jsonb),
        true
      ),
      '{modules,relationship}',
      'false'::jsonb,
      true
    )
    where coalesce(slug, '') ilike '%villamar%'
       or coalesce(trade_name, name, '') ilike '%villamar%';

    -- Ativa módulo de relacionamento para Praiamar Shopping, Brisamar Shopping e Praiamar Corporate
    update public.workspaces
    set settings = jsonb_set(
      jsonb_set(
        coalesce(settings, '{}'::jsonb),
        '{modules}',
        coalesce(settings->'modules', '{}'::jsonb),
        true
      ),
      '{modules,relationship}',
      'true'::jsonb,
      true
    )
    where coalesce(slug, '') ilike '%praiamar%'
       or coalesce(slug, '') ilike '%brisamar%'
       or coalesce(trade_name, name, '') ilike '%praiamar%'
       or coalesce(trade_name, name, '') ilike '%brisamar%';
  end if;
end $$;

-- 3. Enriquecimento da tabela `unanswered_demands` para o Radar de Melhorias
alter table public.unanswered_demands
  add column if not exists missing_item text,
  add column if not exists agent_reply text,
  add column if not exists visitor_name text,
  add column if not exists visitor_identifier text,
  add column if not exists ai_suggestion text,
  add column if not exists ai_suggestion_generated_at timestamptz,
  add column if not exists ai_suggestion_authorized boolean,
  add column if not exists ai_suggestion_authorized_by uuid,
  add column if not exists ai_suggestion_authorized_by_name text,
  add column if not exists ai_suggestion_authorized_at timestamptz,
  add column if not exists resolution_note text,
  add column if not exists resolved_at timestamptz,
  add column if not exists resolved_by uuid,
  add column if not exists resolved_by_name text,
  add column if not exists updated_at timestamptz not null default now();

create index if not exists idx_unanswered_demands_ws_updated
  on public.unanswered_demands (workspace_id, status, updated_at desc);

-- 4. Histórico permanente de soluções e autorizações do Radar de Melhorias
create table if not exists public.unanswered_demand_history (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  demand_id uuid not null references public.unanswered_demands(id) on delete cascade,
  action text not null check (
    action in (
      'resolved',
      'reopened',
      'ignored',
      'ai_suggestion_generated',
      'ai_suggestion_authorized',
      'ai_suggestion_rejected',
      'note_added'
    )
  ),
  resolution_note text,
  ai_suggestion text,
  ai_suggestion_authorized boolean,
  target_type text,
  created_resource_id text,
  actor_user_id uuid,
  actor_name text,
  actor_email text,
  created_at timestamptz not null default now()
);

create index if not exists idx_unanswered_demand_history_demand
  on public.unanswered_demand_history (demand_id, created_at desc);

create index if not exists idx_unanswered_demand_history_ws
  on public.unanswered_demand_history (workspace_id, created_at desc);

alter table public.unanswered_demand_history enable row level security;

drop policy if exists unanswered_demand_history_member_all on public.unanswered_demand_history;
create policy unanswered_demand_history_member_all
  on public.unanswered_demand_history
  for all
  using (public.is_member(workspace_id))
  with check (public.is_member(workspace_id));
