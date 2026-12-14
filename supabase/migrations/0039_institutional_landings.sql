-- =====================================================================
-- NexusReply — Migration 0039: Landing Pages Institucionais Multiempresa (P14)
-- 100% aditivo, idempotente, multiempresa, sem CONCURRENTLY.
-- RLS: public.is_member(workspace_id) + leitura pública quando is_published = true.
-- =====================================================================

create table if not exists public.institutional_landings (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  slug         text not null unique,
  is_published boolean not null default false,
  seo          jsonb not null default '{}'::jsonb,
  sections     jsonb not null default '{}'::jsonb,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create index if not exists idx_institutional_landings_ws
  on public.institutional_landings (workspace_id);

create index if not exists idx_institutional_landings_published_slug
  on public.institutional_landings (is_published, slug);

alter table public.institutional_landings enable row level security;

drop policy if exists "institutional_landings_member" on public.institutional_landings;
create policy "institutional_landings_member" on public.institutional_landings
  for all using (public.is_member(workspace_id))
  with check (public.is_member(workspace_id));

drop policy if exists "institutional_landings_public_read" on public.institutional_landings;
create policy "institutional_landings_public_read" on public.institutional_landings
  for select to anon, authenticated
  using (is_published = true);
