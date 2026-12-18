-- Rollback da Migration 0061: Diretório de Lojas, Wayfinding Indoor & Totens
begin;

drop table if exists public.crmv2_totems cascade;
drop table if exists public.crmv2_map_search_logs cascade;
drop table if exists public.crmv2_stores cascade;
drop table if exists public.crmv2_map_edges cascade;
drop table if exists public.crmv2_map_nodes cascade;
drop table if exists public.crmv2_map_floors cascade;

drop function if exists public.crmv2_touch_updated_at();
drop function if exists public.crmv2_can_manage_enterprise(uuid);

commit;
notify pgrst, 'reload schema';
