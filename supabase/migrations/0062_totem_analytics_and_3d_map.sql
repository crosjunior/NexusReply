-- =============================================================================
-- NexusReply — Migration 0062: Mapa 3D Dinâmico, Upload PDF/SVG e Dashboard de Totens
-- -----------------------------------------------------------------------------
-- Expande as tabelas `crmv2_*` de wayfinding e totens para suportar:
--   1. crmv2_map_floors: geometria 3D (`plan_data`), arquivo fonte PDF/SVG e paginação
--   2. crmv2_stores: metadados completos (telefone, site, área, footprint 3D)
--   3. crmv2_totems: imagem do totem, data de operação e programação de anúncios
--   4. crmv2_map_search_logs: vínculo direto com `totem_id`, sessões, acessos e tempo de inatividade
--   5. crmv2_totem_feedback: avaliação da qualidade do atendimento do totem pelos visitantes
--
-- Idempotente. Preserva integralmente os dados existentes.
-- =============================================================================

begin;

-- 1. Pisos: suporte a geometria 3D (plan_data) e upload/substituição de SVG ou PDF
alter table public.crmv2_map_floors
  add column if not exists plan_data jsonb,
  add column if not exists source_file_url text,
  add column if not exists source_file_type varchar(16) not null default 'svg',
  add column if not exists source_page_number int;

-- 2. Lojas: metadados ricos e geometria opcional 3D
alter table public.crmv2_stores
  add column if not exists phone varchar(40),
  add column if not exists website varchar(200),
  add column if not exists area_sqm numeric(10, 2),
  add column if not exists map_rect jsonb,
  add column if not exists map_door jsonb,
  add column if not exists map_height numeric(6, 2) default 3.4,
  add column if not exists store_kind varchar(24) not null default 'loja';

-- 3. Totens: imagem, data operacional e programação de anúncios
alter table public.crmv2_totems
  add column if not exists image_url text,
  add column if not exists active_date date not null default current_date,
  add column if not exists ad_schedule jsonb not null default '[]'::jsonb;

-- 4. Telemetria: vínculo explícito com totem_id, tipo de evento e tempo de inatividade
alter table public.crmv2_map_search_logs
  add column if not exists totem_id uuid references public.crmv2_totems(id) on delete set null,
  add column if not exists session_id varchar(80),
  add column if not exists event_type varchar(24) not null default 'search',
  add column if not exists idle_duration_seconds int;

create index if not exists idx_crmv2_map_search_logs_totem
  on public.crmv2_map_search_logs (enterprise_id, totem_id, created_at desc);

create index if not exists idx_crmv2_map_search_logs_event_type
  on public.crmv2_map_search_logs (enterprise_id, event_type, created_at desc);

-- 5. Avaliação da Qualidade do Atendimento do Totem pelos Visitantes
create table if not exists public.crmv2_totem_feedback (
  id              uuid primary key default gen_random_uuid(),
  enterprise_id   uuid not null references public.empreendimentos(id) on delete cascade,
  totem_id        uuid references public.crmv2_totems(id) on delete set null,
  rating          int not null check (rating between 1 and 5),
  tags            text[] not null default '{}',
  comment         text,
  search_term     varchar(200),
  route_generated boolean not null default false,
  device_type     varchar(16) not null default 'totem'
                  check (device_type in ('totem', 'mobile')),
  created_at      timestamptz not null default now()
);

create index if not exists idx_crmv2_totem_feedback_enterprise_date
  on public.crmv2_totem_feedback (enterprise_id, created_at desc);

create index if not exists idx_crmv2_totem_feedback_totem
  on public.crmv2_totem_feedback (totem_id, created_at desc)
  where totem_id is not null;

alter table public.crmv2_totem_feedback enable row level security;

drop policy if exists crmv2_totem_feedback_pub_insert on public.crmv2_totem_feedback;
create policy crmv2_totem_feedback_pub_insert on public.crmv2_totem_feedback
  for insert to anon, authenticated
  with check (true);

drop policy if exists crmv2_totem_feedback_adm_read on public.crmv2_totem_feedback;
create policy crmv2_totem_feedback_adm_read on public.crmv2_totem_feedback
  for select to authenticated
  using (public.crmv2_can_manage_enterprise(enterprise_id));

grant insert on public.crmv2_totem_feedback to anon, authenticated;
grant select on public.crmv2_totem_feedback to authenticated;

commit;
notify pgrst, 'reload schema';
