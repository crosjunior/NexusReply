-- =====================================================================
-- Rollback da Migration 0037: Mapa Interativo de Unidades e Histórico (P13 + P16)
-- NÃO aplicar automaticamente. Usar somente para reverter a 0037.
-- =====================================================================

drop view if exists public.map_units_public;

drop policy if exists "map_unit_history_member" on public.map_unit_history;
drop index if exists public.idx_map_unit_history_ws_created;
drop index if exists public.idx_map_unit_history_ws_unit;
drop table if exists public.map_unit_history;

drop policy if exists "map_units_public_read" on public.map_units;
drop policy if exists "map_units_member" on public.map_units;
drop index if exists public.idx_map_units_ws_status;
drop index if exists public.idx_map_units_ws_floor;
drop table if exists public.map_units;

drop policy if exists "map_floors_public_read" on public.map_floors;
drop policy if exists "map_floors_member" on public.map_floors;
drop index if exists public.idx_map_floors_ws_published;
drop index if exists public.idx_map_floors_ws_order;
drop table if exists public.map_floors;
