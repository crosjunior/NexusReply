-- =====================================================================
-- Rollback da Migration 0068: Roteamento por Marca e Base de Prospecção
-- Remove apenas os objetos criados pela 0068.
-- =====================================================================

drop table if exists public.distribution_queue cascade;
drop table if exists public.occupancy_units cascade;
drop table if exists public.occupancies cascade;

drop index if exists public.idx_activities_ws_batch;
drop index if exists public.idx_activities_ws_external_id;
alter table public.activities
  drop column if exists import_batch_id,
  drop column if exists imported_at,
  drop column if exists is_imported,
  drop column if exists note_kind,
  drop column if exists external_id;

drop index if exists public.idx_deals_ws_batch;
drop index if exists public.idx_deals_ws_imported;
drop index if exists public.idx_deals_ws_brand;
drop index if exists public.idx_deals_ws_external_id;
alter table public.deals
  drop column if exists user_edited_fields,
  drop column if exists import_batch_id,
  drop column if exists imported_at,
  drop column if exists is_imported,
  drop column if exists source_row,
  drop column if exists alerts,
  drop column if exists origin_lists,
  drop column if exists last_contact_at_source,
  drop column if exists last_contact_at,
  drop column if exists included_at_source,
  drop column if exists included_at,
  drop column if exists brand_name_raw,
  drop column if exists previous_executive_user_id,
  drop column if exists brand_id,
  drop column if exists external_id;

drop index if exists public.idx_pipeline_stages_ws_pipe_ext;
alter table public.pipeline_stages
  drop column if exists description,
  drop column if exists stage_status,
  drop column if exists external_id;

drop table if exists public.commercial_units cascade;
drop table if exists public.brand_aliases cascade;
drop table if exists public.brands cascade;

drop function if exists public.normalize_brand_key(text);
