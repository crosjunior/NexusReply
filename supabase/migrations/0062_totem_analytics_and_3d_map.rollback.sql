-- Rollback Migration 0062
begin;

drop table if exists public.crmv2_totem_feedback;

drop index if exists public.idx_crmv2_map_search_logs_totem;
drop index if exists public.idx_crmv2_map_search_logs_event_type;

alter table public.crmv2_map_search_logs
  drop column if exists totem_id,
  drop column if exists session_id,
  drop column if exists event_type,
  drop column if exists idle_duration_seconds;

alter table public.crmv2_totems
  drop column if exists image_url,
  drop column if exists active_date,
  drop column if exists ad_schedule;

alter table public.crmv2_stores
  drop column if exists phone,
  drop column if exists website,
  drop column if exists area_sqm,
  drop column if exists map_rect,
  drop column if exists map_door,
  drop column if exists map_height,
  drop column if exists store_kind;

alter table public.crmv2_map_floors
  drop column if exists plan_data,
  drop column if exists source_file_url,
  drop column if exists source_file_type,
  drop column if exists source_page_number;

commit;
notify pgrst, 'reload schema';
