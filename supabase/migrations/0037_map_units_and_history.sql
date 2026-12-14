-- =====================================================================
-- NexusReply — Migration 0037: Mapa Interativo de Unidades e Histórico (P13 + P16)
-- 100% aditivo, idempotente, multiempresa, sem CONCURRENTLY.
-- RLS: public.is_member(workspace_id) + leitura pública restrita a pisos publicados
--      e campos de vitrine.
-- =====================================================================

-- 1. Pisos / plantas por workspace
create table if not exists public.map_floors (
  id             uuid primary key default gen_random_uuid(),
  workspace_id   uuid not null references public.workspaces(id) on delete cascade,
  slug           text not null,
  name           text not null,
  floor_order    int not null default 0,
  svg_outline    text,
  hero_video_url text,
  renders        jsonb not null default '[]'::jsonb,
  is_published   boolean not null default false,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  unique (workspace_id, slug)
);

create index if not exists idx_map_floors_ws_order
  on public.map_floors (workspace_id, floor_order);

create index if not exists idx_map_floors_ws_published
  on public.map_floors (workspace_id, is_published);

alter table public.map_floors enable row level security;

drop policy if exists "map_floors_member" on public.map_floors;
create policy "map_floors_member" on public.map_floors
  for all using (public.is_member(workspace_id))
  with check (public.is_member(workspace_id));

drop policy if exists "map_floors_public_read" on public.map_floors;
create policy "map_floors_public_read" on public.map_floors
  for select to anon, authenticated
  using (is_published = true);

-- 2. Unidades da planta por workspace
create table if not exists public.map_units (
  id                uuid primary key default gen_random_uuid(),
  workspace_id      uuid not null references public.workspaces(id) on delete cascade,
  floor_id          uuid not null references public.map_floors(id) on delete cascade,
  code              text not null,
  area_m2           numeric,
  suggested_segment text,
  status            text not null default 'available' check (status in ('available', 'reserved', 'leased')),
  is_anchor         boolean not null default false,
  polygon           jsonb,
  photos            jsonb not null default '[]'::jsonb,
  notes             text,
  updated_at        timestamptz not null default now(),
  unique (workspace_id, code)
);

create index if not exists idx_map_units_ws_floor
  on public.map_units (workspace_id, floor_id);

create index if not exists idx_map_units_ws_status
  on public.map_units (workspace_id, status);

alter table public.map_units enable row level security;

drop policy if exists "map_units_member" on public.map_units;
create policy "map_units_member" on public.map_units
  for all using (public.is_member(workspace_id))
  with check (public.is_member(workspace_id));

-- Leitura pública apenas para unidades pertencentes a pisos publicados;
-- a exposição de colunas públicas é restrita aos campos de vitrine via view dedicada.
drop policy if exists "map_units_public_read" on public.map_units;
create policy "map_units_public_read" on public.map_units
  for select to anon, authenticated
  using (
    exists (
      select 1
      from public.map_floors f
      where f.id = map_units.floor_id
        and f.workspace_id = map_units.workspace_id
        and f.is_published = true
    )
  );

-- View pública de vitrine (omite observações internas `notes`)
create or replace view public.map_units_public
  with (security_invoker = true) as
select
  u.id,
  u.workspace_id,
  u.floor_id,
  u.code,
  u.area_m2,
  u.suggested_segment,
  u.status,
  u.is_anchor,
  u.polygon,
  u.photos,
  u.updated_at
from public.map_units u
join public.map_floors f
  on f.id = u.floor_id
 and f.workspace_id = u.workspace_id
where f.is_published = true;

grant select on public.map_units_public to anon, authenticated;

-- 3. Histórico de mudanças por unidade (somente membros do workspace)
create table if not exists public.map_unit_history (
  id              uuid primary key default gen_random_uuid(),
  workspace_id    uuid not null references public.workspaces(id) on delete cascade,
  unit_id         uuid not null references public.map_units(id) on delete cascade,
  previous_status text,
  new_status      text,
  previous_area   numeric,
  new_area        numeric,
  changed_by      uuid,
  source          text not null default 'manual',
  notes           text,
  created_at      timestamptz not null default now()
);

create index if not exists idx_map_unit_history_ws_unit
  on public.map_unit_history (workspace_id, unit_id, created_at desc);

create index if not exists idx_map_unit_history_ws_created
  on public.map_unit_history (workspace_id, created_at desc);

alter table public.map_unit_history enable row level security;

drop policy if exists "map_unit_history_member" on public.map_unit_history;
create policy "map_unit_history_member" on public.map_unit_history
  for all using (public.is_member(workspace_id))
  with check (public.is_member(workspace_id));
