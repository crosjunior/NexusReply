-- Rollback Migration 0074
drop trigger if exists trg_products_validate_and_search on public.products;
drop function if exists public.trg_fn_products_validate_and_search();
drop index if exists public.idx_products_ws_parent_unit_code;
drop index if exists public.idx_products_ws_type_seg_floor;
drop index if exists public.idx_products_ws_parent_type;
alter table public.products drop constraint if exists products_product_type_check;
alter table public.products
  drop column if exists map_unit_id,
  drop column if exists map_reference,
  drop column if exists gallery_urls,
  drop column if exists total_units_count,
  drop column if exists segment,
  drop column if exists floor_label,
  drop column if exists area_m2,
  drop column if exists unit_code,
  drop column if exists product_type,
  drop column if exists parent_product_id;
