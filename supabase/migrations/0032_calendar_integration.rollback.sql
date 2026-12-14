-- =====================================================================
-- Rollback da Migration 0032: Agenda real Google/Microsoft e lembretes (P8)
-- =====================================================================

drop policy if exists "appointment_types_member" on public.appointment_types;
drop table if exists public.appointment_types;

drop index if exists public.idx_appointments_reminders;
alter table public.appointments drop column if exists attendance_status;
alter table public.appointments drop column if exists reminder_1h_sent_at;
alter table public.appointments drop column if exists reminder_24h_sent_at;
alter table public.appointments drop column if exists meeting_type;
alter table public.appointments drop column if exists user_id;

drop index if exists public.idx_calendar_conns_ws_user;
alter table public.calendar_connections drop column if exists user_id;
