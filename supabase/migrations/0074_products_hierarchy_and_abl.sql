-- =====================================================================
-- NexusCRM — Migration 0074: Catálogo unificado auto-referenciado
-- (Empreendimento -> Subprodutos/Lojas) com colunas nativas indexadas
-- para busca rápida e conciliação de ABL.
-- Aditiva, idempotente e retrocompatível.
-- =====================================================================

alter table public.products
  add column if not exists parent_product_id uuid references public.products(id) on delete cascade,
  add column if not exists product_type text not null default 'product',
  add column if not exists unit_code text,
  add column if not exists area_m2 numeric(12,2),
  add column if not exists floor_label text,
  add column if not exists segment text,
  add column if not exists total_units_count int,
  add column if not exists gallery_urls jsonb not null default '[]'::jsonb,
  add column if not exists map_reference jsonb,
  add column if not exists map_unit_id uuid references public.map_units(id) on delete set null;

do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conname = 'products_product_type_check'
       and conrelid = 'public.products'::regclass
  ) then
    alter table public.products
      add constraint products_product_type_check
      check (product_type in ('enterprise', 'unit', 'product', 'service'));
  end if;
end $$;

create index if not exists idx_products_ws_parent_type
  on public.products (workspace_id, parent_product_id, product_type);

create index if not exists idx_products_ws_type_seg_floor
  on public.products (workspace_id, product_type, segment, floor_label);

create unique index if not exists idx_products_ws_parent_unit_code
  on public.products (workspace_id, parent_product_id, unit_code)
  where unit_code is not null;

create or replace function public.trg_fn_products_validate_and_search()
returns trigger
language plpgsql
as $$
declare
  v_parent_type text;
  v_parent_ws   uuid;
  v_parent_name text := '';
begin
  if new.parent_product_id is not null then
    if new.parent_product_id = new.id then
      raise exception 'Um produto não pode referenciar a si mesmo como empreendimento pai.';
    end if;

    select p.product_type, p.workspace_id, coalesce(p.name, '')
      into v_parent_type, v_parent_ws, v_parent_name
      from public.products p
     where p.id = new.parent_product_id;

    if not found then
      raise exception 'Empreendimento pai não encontrado.';
    end if;

    if v_parent_ws <> new.workspace_id then
      raise exception 'O subproduto deve pertencer ao mesmo workspace do empreendimento pai.';
    end if;

    if v_parent_type <> 'enterprise' then
      raise exception 'A hierarquia suporta apenas 2 níveis: o pai deve ser do tipo enterprise.';
    end if;
  end if;

  new.search_text := btrim(
    concat_ws(
      ' ',
      nullif(v_parent_name, ''),
      nullif(new.unit_code, ''),
      nullif(new.sku, ''),
      nullif(new.name, ''),
      nullif(new.floor_label, ''),
      nullif(new.segment, ''),
      nullif(new.category, ''),
      nullif(new.subcategory, ''),
      nullif(new.location, ''),
      nullif(new.description, '')
    )
  );

  return new;
end;
$$;

drop trigger if exists trg_products_validate_and_search on public.products;
create trigger trg_products_validate_and_search
  before insert or update of parent_product_id, product_type, unit_code, sku, name, floor_label, segment, category, subcategory, location, description
  on public.products
  for each row
  execute function public.trg_fn_products_validate_and_search();
