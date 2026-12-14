-- =====================================================================
-- Migration 0028: Slugs personalizados para Empresas (workspaces) e Grupos
-- Regra: tudo minúsculo, sem caracteres especiais/espaços, até 25 chars.
-- Idempotente e aditiva.
-- =====================================================================

alter table public.workspaces
  add column if not exists slug text;

alter table public.workspace_groups
  add column if not exists slug text;

create unique index if not exists idx_workspaces_slug_unique
  on public.workspaces (lower(slug))
  where slug is not null;

create unique index if not exists idx_workspace_groups_slug_unique
  on public.workspace_groups (lower(slug))
  where slug is not null;

-- Normaliza texto para slug: remove acentos comuns, lowercase, apenas [a-z0-9], max 25 chars
create or replace function public.normalize_company_slug(raw text)
returns text
language sql
immutable
as $$
  select left(
    regexp_replace(
      translate(
        lower(coalesce(raw, '')),
        'áàâãäéèêëíìîïóòôõöúùûüçñýÿ',
        'aaaaaeeeeiiiiooooouuuucnyy'
      ),
      '[^a-z0-9]',
      '',
      'g'
    ),
    25
  );
$$;

-- Gera slug único entre workspaces e workspace_groups
create or replace function public.generate_unique_company_slug(raw text, exclude_ws_id uuid default null, exclude_group_id uuid default null)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_base text;
  v_candidate text;
  v_suffix text;
  v_idx int := 0;
  v_reserved text[] := array[
    'app','login','api','auth','admin','kickoff','lp','portal','r',
    'favicon','robots','sitemap','assets','static','public','health','webhooks'
  ];
begin
  v_base := public.normalize_company_slug(raw);
  if v_base = '' or length(v_base) < 2 or v_base = any(v_reserved) then
    v_base := 'empresa';
  end if;

  loop
    if v_idx = 0 then
      v_candidate := left(v_base, 25);
    else
      v_suffix := v_idx::text;
      v_candidate := left(v_base, 25 - length(v_suffix)) || v_suffix;
    end if;

    if not (v_candidate = any(v_reserved))
       and not exists (
         select 1 from public.workspaces w
         where lower(w.slug) = v_candidate
           and (exclude_ws_id is null or w.id <> exclude_ws_id)
       )
       and not exists (
         select 1 from public.workspace_groups g
         where lower(g.slug) = v_candidate
           and (exclude_group_id is null or g.id <> exclude_group_id)
       )
    then
      return v_candidate;
    end if;

    v_idx := v_idx + 1;
  end loop;
end;
$$;

create or replace function public.trg_assign_workspace_slug()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.slug is null or btrim(new.slug) = '' then
    new.slug := public.generate_unique_company_slug(coalesce(new.trade_name, new.name, 'empresa'), new.id, null);
  else
    new.slug := public.normalize_company_slug(new.slug);
  end if;
  return new;
end;
$$;

drop trigger if exists trg_workspaces_auto_slug on public.workspaces;
create trigger trg_workspaces_auto_slug
  before insert on public.workspaces
  for each row
  execute function public.trg_assign_workspace_slug();

create or replace function public.trg_assign_group_slug()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.slug is null or btrim(new.slug) = '' then
    new.slug := public.generate_unique_company_slug(coalesce(new.name, 'grupo'), null, new.id);
  else
    new.slug := public.normalize_company_slug(new.slug);
  end if;
  return new;
end;
$$;

drop trigger if exists trg_workspace_groups_auto_slug on public.workspace_groups;
create trigger trg_workspace_groups_auto_slug
  before insert on public.workspace_groups
  for each row
  execute function public.trg_assign_group_slug();

-- Backfill idempotente para empresas e grupos já existentes sem slug
do $$
declare
  r record;
begin
  for r in
    select id, coalesce(trade_name, name) as label
    from public.workspaces
    where slug is null or btrim(slug) = ''
    order by created_at asc
  loop
    update public.workspaces
    set slug = public.generate_unique_company_slug(r.label, r.id, null)
    where id = r.id;
  end loop;

  for r in
    select id, name as label
    from public.workspace_groups
    where slug is null or btrim(slug) = ''
    order by created_at asc
  loop
    update public.workspace_groups
    set slug = public.generate_unique_company_slug(r.label, null, r.id)
    where id = r.id;
  end loop;
end $$;
