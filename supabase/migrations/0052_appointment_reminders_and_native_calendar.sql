-- =============================================================================
-- NexusReply — Migration 0052: Lembretes Configuráveis de Agendamento & Agenda Híbrida Nativa
-- -----------------------------------------------------------------------------
-- 100% aditiva e idempotente.
--  • appointment_reminder_settings   : chave global, horário de silêncio, limites e opt-out
--  • appointment_reminder_rules      : regras por escopo (toda empresa, etapa do funil, categoria/tag)
--  • appointment_reminder_dispatches : idempotência atômica (dedupe_key único) e auditoria de envios
--  • calendar_schedules              : grade de horários de atendimento por setor ou por usuário
--  • calendar_blocks                 : bloqueios manuais e eventos importados (.ics, .xlsx, .csv)
--  • appointments                    : colunas aditivas area, source e reminder_2h_sent_at
-- =============================================================================

-- 1. Configurações globais de lembretes por workspace
create table if not exists public.appointment_reminder_settings (
  workspace_id                    uuid primary key references public.workspaces(id) on delete cascade,
  enabled                         boolean not null default true,
  quiet_hours_enabled             boolean not null default true,
  quiet_start                     text not null default '21:00',
  quiet_end                       text not null default '08:00',
  timezone                        text not null default 'America/Sao_Paulo',
  max_reminders_per_appointment   int not null default 2 check (max_reminders_per_appointment between 1 and 10),
  min_interval_minutes_per_contact int not null default 60 check (min_interval_minutes_per_contact between 0 and 10080),
  respect_optout                  boolean not null default true,
  append_optout_footer            boolean not null default true,
  optout_footer_text              text not null default 'Caso não queira mais receber lembretes, responda SAIR.',
  updated_at                      timestamptz not null default now()
);

alter table public.appointment_reminder_settings enable row level security;

drop policy if exists "appointment_reminder_settings_member" on public.appointment_reminder_settings;
create policy "appointment_reminder_settings_member" on public.appointment_reminder_settings
  for all using (public.is_member(workspace_id))
  with check (public.is_member(workspace_id));

-- 2. Regras de lembrete de agendamento (escopo global, etapa do funil ou categoria/tag do contato)
create table if not exists public.appointment_reminder_rules (
  id                       uuid primary key default gen_random_uuid(),
  workspace_id             uuid not null references public.workspaces(id) on delete cascade,
  name                     text not null,
  is_active                boolean not null default true,
  priority                 int not null default 100,
  scope_type               text not null default 'all' check (scope_type in ('all', 'pipeline_stage', 'contact_category')),
  pipeline_stage_ids       text[] not null default '{}',
  exclude_closed_deals     boolean not null default true,
  contact_tags             text[] not null default '{}',
  contact_lead_statuses    text[] not null default '{}',
  service_areas            text[] not null default '{}',
  steps                    jsonb not null default '[
    {"key":"24h","label":"24 horas antes","hours_before":24,"enabled":true,"template":"Olá {{nome}}! Lembrando que sua reunião *{{titulo}}* é amanhã ({{data}} às {{hora}}).{{link_bloco}}"},
    {"key":"2h","label":"2 horas antes","hours_before":2,"enabled":true,"template":"Olá {{nome}}! Sua reunião *{{titulo}}* começa em 2 horas ({{hora}}).{{link_bloco}}"}
  ]'::jsonb,
  max_sends_per_appointment int not null default 2 check (max_sends_per_appointment between 1 and 10),
  respect_optout           boolean not null default true,
  append_optout_footer     boolean not null default true,
  created_at               timestamptz not null default now(),
  updated_at               timestamptz not null default now()
);

create index if not exists idx_appt_reminder_rules_ws
  on public.appointment_reminder_rules (workspace_id, is_active, priority);

alter table public.appointment_reminder_rules enable row level security;

drop policy if exists "appointment_reminder_rules_member" on public.appointment_reminder_rules;
create policy "appointment_reminder_rules_member" on public.appointment_reminder_rules
  for all using (public.is_member(workspace_id))
  with check (public.is_member(workspace_id));

-- 3. Registro de disparos de lembrete com idempotência atômica (dedupe_key único)
create table if not exists public.appointment_reminder_dispatches (
  id              uuid primary key default gen_random_uuid(),
  workspace_id    uuid not null references public.workspaces(id) on delete cascade,
  appointment_id  uuid not null references public.appointments(id) on delete cascade,
  rule_id         uuid references public.appointment_reminder_rules(id) on delete set null,
  contact_id      uuid references public.contacts(id) on delete set null,
  step_key        text not null,
  dedupe_key      text not null unique,
  status          text not null default 'claiming' check (status in ('claiming', 'sent', 'skipped', 'failed')),
  skip_reason     text,
  message_text    text,
  wa_mid          text,
  error           text,
  sent_at         timestamptz,
  created_at      timestamptz not null default now()
);

create index if not exists idx_appt_reminder_dispatches_ws_created
  on public.appointment_reminder_dispatches (workspace_id, created_at desc);

create index if not exists idx_appt_reminder_dispatches_appt
  on public.appointment_reminder_dispatches (appointment_id, status);

create index if not exists idx_appt_reminder_dispatches_contact_sent
  on public.appointment_reminder_dispatches (workspace_id, contact_id, sent_at desc)
  where status = 'sent';

alter table public.appointment_reminder_dispatches enable row level security;

drop policy if exists "appointment_reminder_dispatches_member" on public.appointment_reminder_dispatches;
create policy "appointment_reminder_dispatches_member" on public.appointment_reminder_dispatches
  for all using (public.is_member(workspace_id))
  with check (public.is_member(workspace_id));

-- 4. Grades de horários de atendimento (por setor geral ou por usuário)
create table if not exists public.calendar_schedules (
  id                    uuid primary key default gen_random_uuid(),
  workspace_id          uuid not null references public.workspaces(id) on delete cascade,
  scope_type            text not null default 'sector' check (scope_type in ('sector', 'user')),
  area                  text not null default 'commercial' check (area in ('commercial', 'relationship', 'public')),
  user_id               uuid references auth.users(id) on delete cascade,
  label                 text not null default 'Agenda do Setor',
  timezone              text not null default 'America/Sao_Paulo',
  slot_duration_minutes int not null default 30 check (slot_duration_minutes between 15 and 240),
  buffer_minutes        int not null default 15 check (buffer_minutes between 0 and 120),
  min_notice_hours      int not null default 2 check (min_notice_hours between 0 and 168),
  max_days_ahead        int not null default 14 check (max_days_ahead between 1 and 90),
  default_meeting_url   text,
  weekly_hours          jsonb not null default '{
    "0":{"enabled":false,"start":"09:00","end":"18:00","breaks":[]},
    "1":{"enabled":true,"start":"09:00","end":"18:00","breaks":[{"start":"12:00","end":"13:00"}]},
    "2":{"enabled":true,"start":"09:00","end":"18:00","breaks":[{"start":"12:00","end":"13:00"}]},
    "3":{"enabled":true,"start":"09:00","end":"18:00","breaks":[{"start":"12:00","end":"13:00"}]},
    "4":{"enabled":true,"start":"09:00","end":"18:00","breaks":[{"start":"12:00","end":"13:00"}]},
    "5":{"enabled":true,"start":"09:00","end":"18:00","breaks":[{"start":"12:00","end":"13:00"}]},
    "6":{"enabled":false,"start":"09:00","end":"13:00","breaks":[]}
  }'::jsonb,
  is_active             boolean not null default true,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now()
);

create unique index if not exists idx_calendar_schedules_sector_unique
  on public.calendar_schedules (workspace_id, area)
  where scope_type = 'sector' and user_id is null;

create unique index if not exists idx_calendar_schedules_user_unique
  on public.calendar_schedules (workspace_id, user_id)
  where scope_type = 'user' and user_id is not null;

create index if not exists idx_calendar_schedules_ws
  on public.calendar_schedules (workspace_id, scope_type, area);

alter table public.calendar_schedules enable row level security;

drop policy if exists "calendar_schedules_member" on public.calendar_schedules;
create policy "calendar_schedules_member" on public.calendar_schedules
  for all using (public.is_member(workspace_id))
  with check (public.is_member(workspace_id));

-- 5. Bloqueios e eventos internos/importados (.ics, .xlsx, .csv)
create table if not exists public.calendar_blocks (
  id            uuid primary key default gen_random_uuid(),
  workspace_id  uuid not null references public.workspaces(id) on delete cascade,
  scope_type    text not null default 'sector' check (scope_type in ('sector', 'user')),
  area          text not null default 'commercial' check (area in ('commercial', 'relationship', 'public')),
  user_id       uuid references auth.users(id) on delete cascade,
  kind          text not null default 'busy' check (kind in ('busy', 'available')),
  source        text not null default 'manual' check (source in ('manual', 'ics_import', 'xlsx_import', 'csv_import')),
  external_uid  text,
  title         text not null,
  notes         text,
  start_time    timestamptz not null,
  end_time      timestamptz not null,
  all_day       boolean not null default false,
  created_by    uuid references auth.users(id) on delete set null,
  created_at    timestamptz not null default now(),
  check (end_time > start_time)
);

create index if not exists idx_calendar_blocks_ws_range
  on public.calendar_blocks (workspace_id, start_time, end_time);

create index if not exists idx_calendar_blocks_ws_user
  on public.calendar_blocks (workspace_id, user_id, start_time)
  where user_id is not null;

create unique index if not exists idx_calendar_blocks_external_uid_unique
  on public.calendar_blocks (workspace_id, coalesce(user_id, '00000000-0000-0000-0000-000000000000'::uuid), external_uid)
  where external_uid is not null;

alter table public.calendar_blocks enable row level security;

drop policy if exists "calendar_blocks_member" on public.calendar_blocks;
create policy "calendar_blocks_member" on public.calendar_blocks
  for all using (public.is_member(workspace_id))
  with check (public.is_member(workspace_id));

-- 6. Colunas aditivas em appointments (área, origem e marcador 2h)
alter table public.appointments
  add column if not exists area text default 'commercial';

alter table public.appointments
  add column if not exists source text default 'agent';

alter table public.appointments
  add column if not exists reminder_2h_sent_at timestamptz;

create index if not exists idx_appointments_ws_range
  on public.appointments (workspace_id, status, start_time, end_time)
  where status = 'scheduled';

notify pgrst, 'reload schema';
