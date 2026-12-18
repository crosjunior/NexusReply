-- =============================================================================
-- Migration 0060: Landing Page Analytics Events
-- -----------------------------------------------------------------------------
-- 100% additive and idempotent. No destructive statements.
-- Tracks Landing Page visits, dwell time heartbeats, link/section clicks,
-- and search bar queries (including results count) scoped by site_slug.
-- =============================================================================

create table if not exists public.lp_analytics_events (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid references public.workspaces(id) on delete cascade,
  empreendimento_id uuid references public.empreendimentos(id) on delete set null,
  site_slug text not null,
  session_id text,
  event_type text not null check (event_type in ('pageview', 'heartbeat', 'click_link', 'click_section', 'search')),
  page_path text not null default '/',
  section_key text,
  link_label text,
  link_url text,
  dwell_seconds integer not null default 0,
  search_query text,
  results_count integer,
  created_at timestamptz not null default now()
);

create index if not exists idx_lp_analytics_events_site_created
  on public.lp_analytics_events (site_slug, created_at desc);

create index if not exists idx_lp_analytics_events_ws_site_type_created
  on public.lp_analytics_events (workspace_id, site_slug, event_type, created_at desc);

create index if not exists idx_lp_analytics_events_site_search
  on public.lp_analytics_events (site_slug, event_type, search_query)
  where event_type = 'search';

alter table public.lp_analytics_events enable row level security;

do $$
begin
  if not exists (
    select 1
    from pg_policies
    where schemaname = 'public'
      and tablename = 'lp_analytics_events'
      and policyname = 'lp_analytics_events_member'
  ) then
    create policy "lp_analytics_events_member" on public.lp_analytics_events
      for all
      using (public.is_member(workspace_id))
      with check (public.is_member(workspace_id));
  end if;
end $$;

notify pgrst, 'reload schema';
