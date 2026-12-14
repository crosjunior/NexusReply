-- Rollback da Migration 0034: Dashboard e KPIs do Piloto (P10)

drop function if exists public.get_pilot_kpis(uuid, timestamptz, timestamptz, text, uuid);
drop table if exists public.pilot_configs;
