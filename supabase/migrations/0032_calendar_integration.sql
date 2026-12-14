-- =====================================================================
-- NexusReply — Migration 0032: Agenda real Google/Microsoft e lembretes (P8)
-- 100% aditiva e idempotente. NÃO altera appointments_status_check nem
-- policies existentes. Toda leitura em runtime degrada com try/catch caso
-- a migration ainda não tenha sido aplicada.
-- =====================================================================

-- 1. Coluna nullable de executivo em calendar_connections
alter table public.calendar_connections
  add column if not exists user_id uuid references auth.users(id) on delete set null;

create index if not exists idx_calendar_conns_ws_user
  on public.calendar_connections (workspace_id, user_id);

-- 2. Colunas aditivas e nullable em appointments (sem tocar appointments_status_check)
alter table public.appointments
  add column if not exists user_id uuid references auth.users(id) on delete set null;

alter table public.appointments
  add column if not exists meeting_type text;

alter table public.appointments
  add column if not exists meeting_url text;

alter table public.appointments
  add column if not exists reminder_24h_sent_at timestamptz;

alter table public.appointments
  add column if not exists reminder_1h_sent_at timestamptz;

alter table public.appointments
  add column if not exists attendance_status text;

create index if not exists idx_appointments_reminders
  on public.appointments (status, start_time)
  where status = 'scheduled';

-- 3. Tipos de agendamento configuráveis por workspace
create table if not exists public.appointment_types (
  id               uuid primary key default gen_random_uuid(),
  workspace_id     uuid not null references public.workspaces(id) on delete cascade,
  name             text not null,
  duration_minutes int not null default 30,
  buffer_minutes   int not null default 15,
  min_notice_hours int not null default 2,
  business_hours   jsonb not null default '{"start":"09:00","end":"18:00","days":[1,2,3,4,5]}'::jsonb,
  mode             text not null default 'online',
  is_active        boolean not null default true,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

create index if not exists idx_appointment_types_ws
  on public.appointment_types (workspace_id, is_active);

alter table public.appointment_types enable row level security;

drop policy if exists "appointment_types_member" on public.appointment_types;
create policy "appointment_types_member" on public.appointment_types
  for all using (public.is_member(workspace_id))
  with check (public.is_member(workspace_id));
