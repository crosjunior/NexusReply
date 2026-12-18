-- =============================================================================
-- NexusReply — Migration 0061: Diretório de Lojas, Wayfinding Indoor & Totens
-- -----------------------------------------------------------------------------
-- Adiciona tabelas isoladas com prefixo `crmv2_` multi-empreendimento
-- (`enterprise_id` -> public.empreendimentos.id):
--   1. crmv2_map_floors       (pisos e plantas baixas SVG)
--   2. crmv2_map_nodes        (nós do grafo: corredores, lojas, totens, qr_points,
--                              elevadores, escadas rolantes, escadas, entradas)
--   3. crmv2_map_edges        (arestas com peso em metros, acessibilidade e transição)
--   4. crmv2_stores           (diretório de lojas vinculadas ao grafo)
--   5. crmv2_map_search_logs  (telemetria comercial: demanda reprimida, origens,
--                              termômetro de interesse e acessibilidade)
--   6. crmv2_totems           (gestão completa de totens físicos, ociosidade,
--                              animações, publicidade, anunciantes e destaques)
--
-- Preserva integralmente todas as tabelas existentes. Idempotente.
-- =============================================================================

begin;

-- Helper RLS: valida se o usuário autenticado é admin do CMS ou membro do workspace do empreendimento
create or replace function public.crmv2_can_manage_enterprise(p_enterprise_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    public.cms_is_admin()
    or exists (
      select 1
      from public.empreendimentos e
      join public.workspace_members wm
        on wm.workspace_id = e.workspace_id
       and wm.user_id = auth.uid()
      where e.id = p_enterprise_id
        and (
          coalesce(array_length(wm.empreendimentos_permitidos, 1), 0) = 0
          or p_enterprise_id = any(wm.empreendimentos_permitidos)
        )
    );
$$;

-- 1. Pisos & Plantas SVG
create table if not exists public.crmv2_map_floors (
  id             uuid primary key default gen_random_uuid(),
  enterprise_id  uuid not null references public.empreendimentos(id) on delete cascade,
  name           varchar(160) not null,
  level_order    int not null default 1,
  svg_url        text not null,
  width_px       int not null default 1000 check (width_px > 0),
  height_px      int not null default 700 check (height_px > 0),
  meters_per_px  numeric(10, 4) not null default 0.1 check (meters_per_px > 0),
  is_active      boolean not null default true,
  created_at     timestamptz not null default now()
);

create index if not exists idx_crmv2_map_floors_enterprise
  on public.crmv2_map_floors (enterprise_id, level_order, is_active);

-- 2. Nós do Grafo de Navegação
create table if not exists public.crmv2_map_nodes (
  id             uuid primary key default gen_random_uuid(),
  enterprise_id  uuid not null references public.empreendimentos(id) on delete cascade,
  floor_id       uuid not null references public.crmv2_map_floors(id) on delete cascade,
  node_type      varchar(32) not null
                 check (node_type in ('corridor', 'store', 'totem', 'qr_point', 'elevator', 'escalator', 'stairs', 'entrance')),
  label          varchar(160) not null,
  pos_x          numeric(10, 2) not null,
  pos_y          numeric(10, 2) not null,
  qr_slug        varchar(120) unique,
  created_at     timestamptz not null default now()
);

create index if not exists idx_crmv2_map_nodes_enterprise_floor
  on public.crmv2_map_nodes (enterprise_id, floor_id, node_type);

create index if not exists idx_crmv2_map_nodes_qr_slug
  on public.crmv2_map_nodes (qr_slug)
  where qr_slug is not null;

-- 3. Arestas do Grafo (Corredores e Transições entre Pisos)
create table if not exists public.crmv2_map_edges (
  id               uuid primary key default gen_random_uuid(),
  enterprise_id    uuid not null references public.empreendimentos(id) on delete cascade,
  from_node_id     uuid not null references public.crmv2_map_nodes(id) on delete cascade,
  to_node_id       uuid not null references public.crmv2_map_nodes(id) on delete cascade,
  distance_weight  numeric(10, 2) not null default 1 check (distance_weight >= 0),
  is_accessible    boolean not null default true,
  is_bidirectional boolean not null default true,
  transition_type  varchar(32) not null default 'walk'
                   check (transition_type in ('walk', 'elevator', 'escalator', 'stairs')),
  created_at       timestamptz not null default now(),
  constraint chk_crmv2_map_edges_no_self_loop check (from_node_id <> to_node_id)
);

create index if not exists idx_crmv2_map_edges_enterprise
  on public.crmv2_map_edges (enterprise_id);

create index if not exists idx_crmv2_map_edges_from_to
  on public.crmv2_map_edges (from_node_id, to_node_id);

-- 4. Lojas do Diretório & Wayfinding
create table if not exists public.crmv2_stores (
  id                   uuid primary key default gen_random_uuid(),
  enterprise_id        uuid not null references public.empreendimentos(id) on delete cascade,
  floor_id             uuid references public.crmv2_map_floors(id) on delete set null,
  node_id              uuid references public.crmv2_map_nodes(id) on delete set null,
  name                 varchar(180) not null,
  category             varchar(120) not null default 'Geral',
  search_tags          text[] not null default '{}',
  unit_number          varchar(60),
  logo_url             text,
  storefront_image_url text,
  description          text,
  opening_hours        varchar(160),
  whatsapp             varchar(40),
  is_featured          boolean not null default false,
  is_active            boolean not null default true,
  created_at           timestamptz not null default now()
);

create index if not exists idx_crmv2_stores_enterprise_active
  on public.crmv2_stores (enterprise_id, is_active, category, name);

create index if not exists idx_crmv2_stores_node
  on public.crmv2_stores (node_id)
  where node_id is not null;

create index if not exists idx_crmv2_stores_tags_gin
  on public.crmv2_stores using gin (search_tags);

-- 5. Logs de Busca & Telemetria Comercial
create table if not exists public.crmv2_map_search_logs (
  id                  uuid primary key default gen_random_uuid(),
  enterprise_id       uuid not null references public.empreendimentos(id) on delete cascade,
  origin_node_id      uuid references public.crmv2_map_nodes(id) on delete set null,
  search_term         varchar(200) not null default '',
  matched_store_id    uuid references public.crmv2_stores(id) on delete set null,
  results_count       int not null default 0,
  route_generated     boolean not null default false,
  is_accessible_route boolean not null default false,
  device_type         varchar(16) not null default 'mobile'
                      check (device_type in ('totem', 'mobile')),
  created_at          timestamptz not null default now()
);

create index if not exists idx_crmv2_map_search_logs_enterprise_date
  on public.crmv2_map_search_logs (enterprise_id, created_at desc);

create index if not exists idx_crmv2_map_search_logs_demanda
  on public.crmv2_map_search_logs (enterprise_id, results_count, created_at desc);

-- 6. Gestão Completa de Totens Físicos (CMS)
create table if not exists public.crmv2_totems (
  id                   uuid primary key default gen_random_uuid(),
  enterprise_id        uuid not null references public.empreendimentos(id) on delete cascade,
  node_id              uuid references public.crmv2_map_nodes(id) on delete set null,
  code                 varchar(80) not null,
  name                 varchar(160) not null,
  location_description text,
  description          text,
  status               varchar(24) not null default 'online'
                       check (status in ('online', 'offline', 'maintenance')),
  orientation          varchar(16) not null default 'vertical'
                       check (orientation in ('vertical', 'horizontal')),
  idle_timeout_seconds int not null default 60 check (idle_timeout_seconds >= 10),
  idle_animation       varchar(32) not null default 'fade'
                       check (idle_animation in ('fade', 'slide', 'ken_burns', 'pulse', 'none')),
  idle_headline        varchar(200),
  idle_media_url       text,
  ads_enabled          boolean not null default false,
  ad_item_ids          uuid[] not null default '{}',
  ad_advertisers       jsonb not null default '[]'::jsonb,
  ad_display_format    varchar(32) not null default 'fullscreen_carousel'
                       check (ad_display_format in ('fullscreen_carousel', 'split_banner', 'sidebar_ticker', 'corner_card')),
  ad_rotation_seconds  int not null default 10 check (ad_rotation_seconds >= 3),
  highlights           jsonb not null default '[]'::jsonb,
  last_heartbeat_at    timestamptz,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  unique (enterprise_id, code)
);

create index if not exists idx_crmv2_totems_enterprise_status
  on public.crmv2_totems (enterprise_id, status);

create index if not exists idx_crmv2_totems_node
  on public.crmv2_totems (node_id)
  where node_id is not null;

-- Trigger updated_at para crmv2_totems
create or replace function public.crmv2_touch_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_crmv2_totems_touch on public.crmv2_totems;
create trigger trg_crmv2_totems_touch
  before update on public.crmv2_totems
  for each row execute function public.crmv2_touch_updated_at();

-- =============================================================================
-- Row Level Security (RLS)
-- =============================================================================
alter table public.crmv2_map_floors enable row level security;
alter table public.crmv2_map_nodes enable row level security;
alter table public.crmv2_map_edges enable row level security;
alter table public.crmv2_stores enable row level security;
alter table public.crmv2_map_search_logs enable row level security;
alter table public.crmv2_totems enable row level security;

-- Leitura pública (interface de visitantes / totens)
drop policy if exists crmv2_map_floors_pub_read on public.crmv2_map_floors;
create policy crmv2_map_floors_pub_read on public.crmv2_map_floors
  for select using (is_active = true or public.crmv2_can_manage_enterprise(enterprise_id));

drop policy if exists crmv2_map_nodes_pub_read on public.crmv2_map_nodes;
create policy crmv2_map_nodes_pub_read on public.crmv2_map_nodes
  for select using (true);

drop policy if exists crmv2_map_edges_pub_read on public.crmv2_map_edges;
create policy crmv2_map_edges_pub_read on public.crmv2_map_edges
  for select using (true);

drop policy if exists crmv2_stores_pub_read on public.crmv2_stores;
create policy crmv2_stores_pub_read on public.crmv2_stores
  for select using (is_active = true or public.crmv2_can_manage_enterprise(enterprise_id));

drop policy if exists crmv2_totems_pub_read on public.crmv2_totems;
create policy crmv2_totems_pub_read on public.crmv2_totems
  for select using (true);

-- Inserção pública de telemetria de busca
drop policy if exists crmv2_map_search_logs_pub_insert on public.crmv2_map_search_logs;
create policy crmv2_map_search_logs_pub_insert on public.crmv2_map_search_logs
  for insert to anon, authenticated
  with check (true);

-- Gestão completa para administradores/membros autorizados do empreendimento
drop policy if exists crmv2_map_floors_adm_all on public.crmv2_map_floors;
create policy crmv2_map_floors_adm_all on public.crmv2_map_floors
  for all to authenticated
  using (public.crmv2_can_manage_enterprise(enterprise_id))
  with check (public.crmv2_can_manage_enterprise(enterprise_id));

drop policy if exists crmv2_map_nodes_adm_all on public.crmv2_map_nodes;
create policy crmv2_map_nodes_adm_all on public.crmv2_map_nodes
  for all to authenticated
  using (public.crmv2_can_manage_enterprise(enterprise_id))
  with check (public.crmv2_can_manage_enterprise(enterprise_id));

drop policy if exists crmv2_map_edges_adm_all on public.crmv2_map_edges;
create policy crmv2_map_edges_adm_all on public.crmv2_map_edges
  for all to authenticated
  using (public.crmv2_can_manage_enterprise(enterprise_id))
  with check (public.crmv2_can_manage_enterprise(enterprise_id));

drop policy if exists crmv2_stores_adm_all on public.crmv2_stores;
create policy crmv2_stores_adm_all on public.crmv2_stores
  for all to authenticated
  using (public.crmv2_can_manage_enterprise(enterprise_id))
  with check (public.crmv2_can_manage_enterprise(enterprise_id));

drop policy if exists crmv2_map_search_logs_adm_read on public.crmv2_map_search_logs;
create policy crmv2_map_search_logs_adm_read on public.crmv2_map_search_logs
  for select to authenticated
  using (public.crmv2_can_manage_enterprise(enterprise_id));

drop policy if exists crmv2_totems_adm_all on public.crmv2_totems;
create policy crmv2_totems_adm_all on public.crmv2_totems
  for all to authenticated
  using (public.crmv2_can_manage_enterprise(enterprise_id))
  with check (public.crmv2_can_manage_enterprise(enterprise_id));

-- Grants
grant select on public.crmv2_map_floors, public.crmv2_map_nodes, public.crmv2_map_edges, public.crmv2_stores, public.crmv2_totems to anon;
grant insert on public.crmv2_map_search_logs to anon, authenticated;
grant select, insert, update, delete on public.crmv2_map_floors, public.crmv2_map_nodes, public.crmv2_map_edges, public.crmv2_stores, public.crmv2_totems to authenticated;
grant select on public.crmv2_map_search_logs to authenticated;
grant execute on function public.crmv2_can_manage_enterprise(uuid) to authenticated, service_role;

-- Garante bucket público "cms-media" para plantas SVG, logos e mídias de totens
insert into storage.buckets (id, name, public)
values ('cms-media', 'cms-media', true)
on conflict (id) do update set public = true;

commit;
notify pgrst, 'reload schema';
