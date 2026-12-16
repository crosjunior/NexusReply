-- =============================================================================
-- NexusReply — Migration 0049: Enxerto do Novo Módulo CMS Multiempresa
-- -----------------------------------------------------------------------------
-- Consolida:
--   • 01_schema.sql (cms_admins, cms_sites, cms_collections, cms_items, cms_sections, cms_audit, cms_ad_stats)
--   • 03_storage.sql (bucket público cms-media)
--   • 04_modulos_layouts.sql (cms_sites.modules)
--   • 05_admins.sql + 06_admins_privacidade.sql (cms_is_owner, cms_list_users, cms_set_role)
--   • Integração NexusReply: vínculos opcionais empreendimento_id / workspace_id em cms_sites
--     e suporte a auditoria via app.cms_actor (BFF autenticado do NexusReply)
-- Preserva integralmente todas as tabelas legadas usadas pelos Agentes IA e CRM.
-- Idempotente.
-- =============================================================================

begin;

-- 1. Administradores do CMS (por e-mail do Supabase Auth)
create table if not exists public.cms_admins (
  email text primary key,
  name text,
  role text not null default 'editor' check (role in ('owner', 'editor')),
  created_at timestamptz not null default now()
);

create or replace function public.cms_is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.cms_admins a
    where lower(a.email) = lower(coalesce(auth.jwt() ->> 'email', ''))
  );
$$;

create or replace function public.cms_is_owner() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.cms_admins a
    where lower(a.email) = lower(coalesce(auth.jwt() ->> 'email', ''))
      and a.role = 'owner'
  );
$$;

-- 2. Landing pages (cada uma com seu layout e módulos)
create table if not exists public.cms_sites (
  slug text primary key,
  name text not null,
  layout text not null,                 -- visitantes | comercial | corporativo | custom layout key
  url text,
  published boolean not null default true,
  settings jsonb not null default '{}'::jsonb,
  modules text[] not null default '{}',
  empreendimento_id uuid references public.empreendimentos(id) on delete set null,
  workspace_id uuid references public.workspaces(id) on delete set null,
  updated_at timestamptz not null default now()
);

alter table public.cms_sites add column if not exists modules text[] not null default '{}';
alter table public.cms_sites add column if not exists empreendimento_id uuid references public.empreendimentos(id) on delete set null;
alter table public.cms_sites add column if not exists workspace_id uuid references public.workspaces(id) on delete set null;

create index if not exists idx_cms_sites_empreendimento on public.cms_sites(empreendimento_id);
create index if not exists idx_cms_sites_workspace on public.cms_sites(workspace_id);

-- 3. Coleções (tipos de conteúdo dinâmicos com campos em JSON)
create table if not exists public.cms_collections (
  key text primary key,
  name text not null,
  singular text,
  icon text default '📄',
  description text,
  fields jsonb not null default '[]'::jsonb,
  title_field text default 'titulo',
  sort int not null default 100,
  system boolean not null default false,
  updated_at timestamptz not null default now()
);

-- 4. Itens de todas as coleções
create table if not exists public.cms_items (
  id uuid primary key default gen_random_uuid(),
  collection text not null references public.cms_collections(key) on update cascade on delete cascade,
  title text not null,
  data jsonb not null default '{}'::jsonb,
  categories uuid[] not null default '{}',
  sites text[] not null default '{}',
  status text not null default 'published' check (status in ('draft', 'published', 'archived')),
  featured boolean not null default false,
  sort int not null default 0,
  starts_at timestamptz,
  ends_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by text
);
create index if not exists items_collection_idx on public.cms_items(collection, sort);
create index if not exists items_sites_idx on public.cms_items using gin(sites);
create index if not exists items_status_idx on public.cms_items(status);

-- 5. Seções de cada landing page
create table if not exists public.cms_sections (
  id uuid primary key default gen_random_uuid(),
  site text not null references public.cms_sites(slug) on update cascade on delete cascade,
  key text not null,
  type text not null default 'native', -- native | text_image | cards | banner | gallery | html | collection
  label text not null,
  visible boolean not null default true,
  sort int not null default 0,
  data jsonb not null default '{}'::jsonb,
  source jsonb,
  updated_at timestamptz not null default now(),
  unique (site, key)
);
create index if not exists idx_cms_sections_site_sort on public.cms_sections(site, sort);

-- 6. Histórico de alterações
create table if not exists public.cms_audit (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  actor text,
  entity text not null,
  entity_id text,
  action text not null,
  summary text
);
create index if not exists idx_cms_audit_at on public.cms_audit(at desc);

-- 7. Triggers de atualização e auditoria
create or replace function public.cms_touch() returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  if tg_table_name = 'cms_items' then
    new.updated_by := coalesce(
      nullif(auth.jwt() ->> 'email', ''),
      nullif(current_setting('app.cms_actor', true), ''),
      new.updated_by
    );
  end if;
  return new;
end $$;

create or replace function public.cms_log() returns trigger language plpgsql security definer set search_path = public as $$
declare
  rid text;
  lbl text;
  act text;
begin
  if tg_op = 'DELETE' then
    rid := coalesce(to_jsonb(old) ->> 'id', to_jsonb(old) ->> 'slug', to_jsonb(old) ->> 'key');
    lbl := coalesce(to_jsonb(old) ->> 'title', to_jsonb(old) ->> 'label', to_jsonb(old) ->> 'name');
  else
    rid := coalesce(to_jsonb(new) ->> 'id', to_jsonb(new) ->> 'slug', to_jsonb(new) ->> 'key');
    lbl := coalesce(to_jsonb(new) ->> 'title', to_jsonb(new) ->> 'label', to_jsonb(new) ->> 'name');
  end if;
  act := coalesce(
    nullif(auth.jwt() ->> 'email', ''),
    nullif(current_setting('app.cms_actor', true), ''),
    case when tg_table_name = 'cms_items' and tg_op <> 'DELETE' then nullif(to_jsonb(new) ->> 'updated_by', '') else null end
  );
  insert into public.cms_audit(actor, entity, entity_id, action, summary)
  values (act, tg_table_name, rid, lower(tg_op), lbl);
  return coalesce(new, old);
end $$;

do $$ declare t text; begin
  foreach t in array array['sites', 'collections', 'items', 'sections'] loop
    execute format('drop trigger if exists %1$s_touch on public.cms_%1$s; create trigger %1$s_touch before update on public.cms_%1$s for each row execute function public.cms_touch();', t);
    execute format('drop trigger if exists %1$s_log on public.cms_%1$s; create trigger %1$s_log after insert or update or delete on public.cms_%1$s for each row execute function public.cms_log();', t);
  end loop;
end $$;

-- 8. Contadores de publicidade
create table if not exists public.cms_ad_stats (
  item_id uuid references public.cms_items(id) on delete cascade,
  site text,
  day date not null default current_date,
  views int not null default 0,
  clicks int not null default 0,
  primary key (item_id, site, day)
);

create or replace function public.cms_track_ad(p_item uuid, p_site text, p_kind text) returns void
language sql security definer set search_path = public as $$
  insert into public.cms_ad_stats(item_id, site, day, views, clicks)
  values (p_item, p_site, current_date, (p_kind = 'view')::int, (p_kind = 'click')::int)
  on conflict (item_id, site, day) do update
    set views = public.cms_ad_stats.views + excluded.views,
        clicks = public.cms_ad_stats.clicks + excluded.clicks;
$$;

-- 9. Gestão de administradores (privacidade: lista apenas quem tem perfil no CMS)
drop function if exists public.cms_list_users();
create function public.cms_list_users()
returns table (
  id uuid,
  email text,
  name text,
  role text,
  created_at timestamptz,
  last_sign_in_at timestamptz,
  confirmed boolean
)
language plpgsql stable security definer set search_path = public, auth as $$
begin
  if auth.role() <> 'service_role' and not public.cms_is_owner() then
    raise exception 'Somente administradores podem gerenciar acessos.' using errcode = '42501';
  end if;
  return query
    select u.id,
           a.email,
           coalesce(a.name, u.raw_user_meta_data ->> 'name', u.raw_user_meta_data ->> 'full_name')::text,
           a.role,
           coalesce(u.created_at, a.created_at),
           u.last_sign_in_at,
           (u.email_confirmed_at is not null)
      from public.cms_admins a
      left join auth.users u on lower(u.email) = lower(a.email) and u.deleted_at is null
     order by (a.role <> 'owner'), lower(a.email);
end $$;

create or replace function public.cms_set_role(
  p_email text,
  p_role text,
  p_name text default null,
  p_actor_email text default null
)
returns void language plpgsql security definer set search_path = public, auth as $$
declare
  me text := lower(coalesce(nullif(p_actor_email, ''), auth.jwt() ->> 'email', ''));
  em text := lower(trim(p_email));
begin
  if auth.role() <> 'service_role' and not public.cms_is_owner() then
    raise exception 'Somente administradores podem gerenciar acessos.' using errcode = '42501';
  end if;
  if p_role is not null and p_role not in ('owner', 'editor') then
    raise exception 'Perfil inválido: %', p_role;
  end if;
  if not exists (select 1 from auth.users u where lower(u.email) = em and u.deleted_at is null) then
    raise exception 'Este e-mail não é de um usuário cadastrado na aplicação.';
  end if;
  if em = me and coalesce(p_role, '') <> 'owner' then
    raise exception 'Você não pode tirar o seu próprio perfil de Admin.';
  end if;
  if coalesce(p_role, '') <> 'owner'
     and exists (select 1 from public.cms_admins where lower(email) = em and role = 'owner')
     and (select count(*) from public.cms_admins where role = 'owner') <= 1 then
    raise exception 'O CMS precisa ter pelo menos um Admin.';
  end if;

  if p_role is null then
    delete from public.cms_admins where lower(email) = em;
  else
    update public.cms_admins
       set role = p_role,
           name = coalesce(nullif(trim(p_name), ''), name)
     where lower(email) = em;
    if not found then
      insert into public.cms_admins(email, name, role)
      values (em, nullif(trim(p_name), ''), p_role);
    end if;
  end if;
end $$;

-- 10. Row Level Security (RLS)
alter table public.cms_admins enable row level security;
alter table public.cms_sites enable row level security;
alter table public.cms_collections enable row level security;
alter table public.cms_items enable row level security;
alter table public.cms_sections enable row level security;
alter table public.cms_audit enable row level security;
alter table public.cms_ad_stats enable row level security;

drop policy if exists pub_read on public.cms_sites;
create policy pub_read on public.cms_sites for select using (published or public.cms_is_admin());

drop policy if exists pub_read on public.cms_collections;
create policy pub_read on public.cms_collections for select using (true);

drop policy if exists pub_read on public.cms_items;
create policy pub_read on public.cms_items for select using (status = 'published' or public.cms_is_admin());

drop policy if exists pub_read on public.cms_sections;
create policy pub_read on public.cms_sections for select using (visible or public.cms_is_admin());

drop policy if exists adm_all on public.cms_sites;
create policy adm_all on public.cms_sites for all to authenticated using (public.cms_is_admin()) with check (public.cms_is_admin());

drop policy if exists adm_all on public.cms_collections;
create policy adm_all on public.cms_collections for all to authenticated using (public.cms_is_admin()) with check (public.cms_is_admin());

drop policy if exists adm_all on public.cms_items;
create policy adm_all on public.cms_items for all to authenticated using (public.cms_is_admin()) with check (public.cms_is_admin());

drop policy if exists adm_all on public.cms_sections;
create policy adm_all on public.cms_sections for all to authenticated using (public.cms_is_admin()) with check (public.cms_is_admin());

drop policy if exists adm_read on public.cms_audit;
create policy adm_read on public.cms_audit for select to authenticated using (public.cms_is_admin());

drop policy if exists own_all on public.cms_admins;
drop policy if exists adm_read on public.cms_admins;
create policy adm_read on public.cms_admins for select to authenticated using (public.cms_is_admin());

drop policy if exists adm_read on public.cms_ad_stats;
create policy adm_read on public.cms_ad_stats for select to authenticated using (public.cms_is_admin());

grant select on public.cms_sites, public.cms_collections, public.cms_items, public.cms_sections to anon;
grant select, insert, update, delete on public.cms_sites, public.cms_collections, public.cms_items, public.cms_sections to authenticated;
grant select on public.cms_admins, public.cms_audit, public.cms_ad_stats to authenticated;

revoke all on function public.cms_list_users() from public, anon;
revoke all on function public.cms_set_role(text, text, text, text) from public, anon;
grant execute on function public.cms_is_admin(), public.cms_track_ad(uuid, text, text) to anon, authenticated;
grant execute on function public.cms_is_owner(), public.cms_list_users(), public.cms_set_role(text, text, text, text) to authenticated, service_role;

-- 11. Storage bucket público "cms-media"
insert into storage.buckets (id, name, public)
values ('cms-media', 'cms-media', true)
on conflict (id) do update set public = true;

drop policy if exists cms_media_read on storage.objects;
create policy cms_media_read on storage.objects for select using (bucket_id = 'cms-media');

drop policy if exists cms_media_write on storage.objects;
create policy cms_media_write on storage.objects for all to authenticated
  using (bucket_id = 'cms-media' and public.cms_is_admin())
  with check (bucket_id = 'cms-media' and public.cms_is_admin());

-- 12. Bootstrap inicial de cms_admins a partir dos owners existentes do NexusReply
insert into public.cms_admins (email, name, role)
select distinct lower(u.email),
       coalesce(u.raw_user_meta_data ->> 'name', u.raw_user_meta_data ->> 'full_name', split_part(u.email, '@', 1)),
       'owner'
  from public.workspace_members wm
  join auth.users u on u.id = wm.user_id
 where wm.role = 'owner'
   and u.email is not null
   and u.deleted_at is null
on conflict (email) do nothing;

commit;
notify pgrst, 'reload schema';
