-- =====================================================================
-- NexusReply — Migration 0068: Roteamento por Marca e Base de Prospecção
-- 100% aditiva e idempotente. Não altera enums, checks ou policies
-- existentes. Toda tabela nova possui workspace_id, RLS e policies.
-- NÃO executar diretamente em produção sem revisão e homologação.
-- =====================================================================

create extension if not exists unaccent with schema extensions;

-- 1. Função auxiliar de normalização estrita de marca (minúsculas, sem acento,
--    sem pontuação e espaços simples). Não altera normalize_brand_name (0065).
create or replace function public.normalize_brand_key(raw text)
returns text
language sql
immutable
set search_path = public, extensions
as $$
  select trim(
    regexp_replace(
      regexp_replace(
        lower(extensions.unaccent(coalesce(raw, ''))),
        '[^a-z0-9]+',
        ' ',
        'g'
      ),
      '\s+',
      ' ',
      'g'
    )
  );
$$;

-- 2. Nova tabela: marcas (uma por marca; define o direcionamento)
create table if not exists public.brands (
  id                          uuid primary key default gen_random_uuid(),
  workspace_id                uuid not null references public.workspaces(id) on delete cascade,
  external_id                 text not null,
  name                        text not null,
  normalized_name             text not null,
  routing_mode                text not null default 'gerente_comercial'
                              check (routing_mode in ('automatico', 'gerente_comercial')),
  executive_user_id           uuid references auth.users(id) on delete set null,
  featured                    boolean not null default false,
  reference_lead_external_id  text,
  is_imported                 boolean not null default false,
  imported_at                 timestamptz,
  import_batch_id             uuid references public.data_imports(id) on delete set null,
  user_edited_fields          text[] not null default '{}',
  created_at                  timestamptz not null default now(),
  updated_at                  timestamptz not null default now(),
  unique (workspace_id, external_id)
);

create index if not exists idx_brands_ws_norm
  on public.brands (workspace_id, normalized_name);
create index if not exists idx_brands_ws_exec
  on public.brands (workspace_id, executive_user_id);
create index if not exists idx_brands_ws_batch
  on public.brands (workspace_id, import_batch_id)
  where import_batch_id is not null;

-- 3. Nova tabela: apelidos normalizados de marca (busca exata)
create table if not exists public.brand_aliases (
  id               uuid primary key default gen_random_uuid(),
  workspace_id     uuid not null references public.workspaces(id) on delete cascade,
  brand_id         uuid not null references public.brands(id) on delete cascade,
  normalized_alias text not null,
  is_imported      boolean not null default false,
  imported_at      timestamptz,
  import_batch_id  uuid references public.data_imports(id) on delete set null,
  created_at       timestamptz not null default now(),
  unique (workspace_id, normalized_alias)
);

create index if not exists idx_brand_aliases_ws_brand
  on public.brand_aliases (workspace_id, brand_id);
create index if not exists idx_brand_aliases_ws_batch
  on public.brand_aliases (workspace_id, import_batch_id)
  where import_batch_id is not null;

-- 4. Nova tabela: unidades comerciais (códigos SUC; vínculo opcional com map_units)
create table if not exists public.commercial_units (
  id              uuid primary key default gen_random_uuid(),
  workspace_id    uuid not null references public.workspaces(id) on delete cascade,
  suc             text not null,
  map_unit_id     uuid references public.map_units(id) on delete set null,
  is_imported     boolean not null default false,
  imported_at     timestamptz,
  import_batch_id uuid references public.data_imports(id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (workspace_id, suc)
);

create index if not exists idx_commercial_units_ws_map
  on public.commercial_units (workspace_id, map_unit_id)
  where map_unit_id is not null;
create index if not exists idx_commercial_units_ws_batch
  on public.commercial_units (workspace_id, import_batch_id)
  where import_batch_id is not null;

-- 5. Colunas aditivas em tabelas existentes (nullable ou default seguro)
alter table public.pipeline_stages
  add column if not exists external_id text,
  add column if not exists stage_status text,
  add column if not exists description text;

create unique index if not exists idx_pipeline_stages_ws_pipe_ext
  on public.pipeline_stages (workspace_id, pipeline_id, external_id)
  where external_id is not null;

alter table public.deals
  add column if not exists external_id text,
  add column if not exists brand_id uuid references public.brands(id) on delete set null,
  add column if not exists previous_executive_user_id uuid references auth.users(id) on delete set null,
  add column if not exists brand_name_raw text,
  add column if not exists included_at date,
  add column if not exists included_at_source text,
  add column if not exists last_contact_at date,
  add column if not exists last_contact_at_source text,
  add column if not exists origin_lists text[] not null default '{}',
  add column if not exists alerts text[] not null default '{}',
  add column if not exists source_row int,
  add column if not exists is_imported boolean not null default false,
  add column if not exists imported_at timestamptz,
  add column if not exists import_batch_id uuid references public.data_imports(id) on delete set null,
  add column if not exists user_edited_fields text[] not null default '{}';

create unique index if not exists idx_deals_ws_external_id
  on public.deals (workspace_id, external_id)
  where external_id is not null;
create index if not exists idx_deals_ws_brand
  on public.deals (workspace_id, brand_id)
  where brand_id is not null and deleted_at is null;
create index if not exists idx_deals_ws_imported
  on public.deals (workspace_id, is_imported)
  where deleted_at is null;
create index if not exists idx_deals_ws_batch
  on public.deals (workspace_id, import_batch_id)
  where import_batch_id is not null;

alter table public.activities
  add column if not exists external_id text,
  add column if not exists note_kind text,
  add column if not exists is_imported boolean not null default false,
  add column if not exists imported_at timestamptz,
  add column if not exists import_batch_id uuid references public.data_imports(id) on delete set null;

create unique index if not exists idx_activities_ws_external_id
  on public.activities (workspace_id, external_id)
  where external_id is not null;
create index if not exists idx_activities_ws_batch
  on public.activities (workspace_id, import_batch_id)
  where import_batch_id is not null;

-- 6. Nova tabela: ocupacoes (reserva, proposta ou contrato ligado a um negócio)
create table if not exists public.occupancies (
  id                  uuid primary key default gen_random_uuid(),
  workspace_id        uuid not null references public.workspaces(id) on delete cascade,
  external_id         text not null,
  deal_id             uuid not null references public.deals(id) on delete cascade,
  operational_status  text,
  timeout_date        date,
  timeout_completed   boolean not null default false,
  dashboard_note      text,
  is_imported         boolean not null default false,
  imported_at         timestamptz,
  import_batch_id     uuid references public.data_imports(id) on delete set null,
  user_edited_fields  text[] not null default '{}',
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  unique (workspace_id, external_id)
);

create index if not exists idx_occupancies_ws_deal
  on public.occupancies (workspace_id, deal_id);
create index if not exists idx_occupancies_ws_timeout
  on public.occupancies (workspace_id, timeout_date)
  where timeout_completed = false and timeout_date is not null;
create index if not exists idx_occupancies_ws_batch
  on public.occupancies (workspace_id, import_batch_id)
  where import_batch_id is not null;

-- 7. Nova tabela: ocupacao_unidades (N:N entre ocupacoes e unidades)
create table if not exists public.occupancy_units (
  workspace_id    uuid not null references public.workspaces(id) on delete cascade,
  occupancy_id    uuid not null references public.occupancies(id) on delete cascade,
  unit_id         uuid not null references public.commercial_units(id) on delete cascade,
  is_imported     boolean not null default false,
  imported_at     timestamptz,
  import_batch_id uuid references public.data_imports(id) on delete set null,
  created_at      timestamptz not null default now(),
  primary key (workspace_id, occupancy_id, unit_id)
);

create index if not exists idx_occupancy_units_ws_unit
  on public.occupancy_units (workspace_id, unit_id);
create index if not exists idx_occupancy_units_ws_batch
  on public.occupancy_units (workspace_id, import_batch_id)
  where import_batch_id is not null;

-- 8. Nova tabela: fila_distribuicao (leads sem executivo para o Gerente Comercial)
create table if not exists public.distribution_queue (
  id                  uuid primary key default gen_random_uuid(),
  workspace_id        uuid not null references public.workspaces(id) on delete cascade,
  contact_id          uuid not null references public.contacts(id) on delete cascade,
  conversation_id     uuid not null references public.conversations(id) on delete cascade,
  deal_id             uuid references public.deals(id) on delete set null,
  reported_brand      text,
  suggested_brand_id  uuid references public.brands(id) on delete set null,
  reason              text not null
                      check (reason in ('sem_marca', 'marca_desconhecida', 'nome_parecido', 'gerente_comercial', 'executivo_inativo')),
  status              text not null default 'aguardando_distribuicao'
                      check (status in ('aguardando_distribuicao', 'distribuido')),
  executive_user_id   uuid references auth.users(id) on delete set null,
  distributed_by      uuid references auth.users(id) on delete set null,
  created_at          timestamptz not null default now(),
  distributed_at      timestamptz
);

create index if not exists idx_distribution_queue_ws_status
  on public.distribution_queue (workspace_id, status, created_at asc);
create index if not exists idx_distribution_queue_ws_conv
  on public.distribution_queue (workspace_id, conversation_id);

-- 9. RLS nas novas tabelas (isolamento estrito por workspace_id)
alter table public.brands enable row level security;
drop policy if exists "brands_member" on public.brands;
create policy "brands_member" on public.brands
  for select using (public.is_member(workspace_id));
drop policy if exists "brands_manage" on public.brands;
create policy "brands_manage" on public.brands
  for all using (public.can_manage_brand_assignments(workspace_id))
  with check (public.can_manage_brand_assignments(workspace_id));

alter table public.brand_aliases enable row level security;
drop policy if exists "brand_aliases_member" on public.brand_aliases;
create policy "brand_aliases_member" on public.brand_aliases
  for select using (public.is_member(workspace_id));
drop policy if exists "brand_aliases_manage" on public.brand_aliases;
create policy "brand_aliases_manage" on public.brand_aliases
  for all using (public.can_manage_brand_assignments(workspace_id))
  with check (public.can_manage_brand_assignments(workspace_id));

alter table public.commercial_units enable row level security;
drop policy if exists "commercial_units_member" on public.commercial_units;
create policy "commercial_units_member" on public.commercial_units
  for select using (public.is_member(workspace_id));
drop policy if exists "commercial_units_manage" on public.commercial_units;
create policy "commercial_units_manage" on public.commercial_units
  for all using (public.can_manage_brand_assignments(workspace_id))
  with check (public.can_manage_brand_assignments(workspace_id));

alter table public.occupancies enable row level security;
drop policy if exists "occupancies_member" on public.occupancies;
create policy "occupancies_member" on public.occupancies
  for all using (public.is_member(workspace_id))
  with check (public.is_member(workspace_id));

alter table public.occupancy_units enable row level security;
drop policy if exists "occupancy_units_member" on public.occupancy_units;
create policy "occupancy_units_member" on public.occupancy_units
  for all using (public.is_member(workspace_id))
  with check (public.is_member(workspace_id));

alter table public.distribution_queue enable row level security;
drop policy if exists "distribution_queue_manager_only" on public.distribution_queue;
create policy "distribution_queue_manager_only" on public.distribution_queue
  for all using (public.can_manage_brand_assignments(workspace_id))
  with check (public.can_manage_brand_assignments(workspace_id));
