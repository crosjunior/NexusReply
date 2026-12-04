-- =====================================================================
-- ReplyFlow — Migration 0008: CRM Completo de Contatos & Templates de Mensagens
-- =====================================================================

-- 1. Expansão da tabela contacts com campos completos de CRM
alter table public.contacts drop constraint if exists contacts_channel_check;
alter table public.contacts add constraint contacts_channel_check
  check (channel in ('instagram', 'whatsapp', 'manual'));

alter table public.contacts add column if not exists email text;
alter table public.contacts add column if not exists company text;
alter table public.contacts add column if not exists birth_date date;
alter table public.contacts add column if not exists address jsonb not null default '{}'::jsonb;
alter table public.contacts add column if not exists lead_source text;
alter table public.contacts add column if not exists social_links jsonb not null default '{}'::jsonb;
alter table public.contacts add column if not exists interest text;
alter table public.contacts add column if not exists responsible text;
alter table public.contacts add column if not exists notes text;
alter table public.contacts add column if not exists updated_at timestamptz not null default now();

create index if not exists idx_contacts_email on public.contacts (workspace_id, email);
create index if not exists idx_contacts_phone_ws on public.contacts (workspace_id, phone_number);

-- 2. Templates de mensagens para preenchimento rápido
create table if not exists public.message_templates (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  name         text not null,
  category     text not null default 'Geral',
  channel      text not null default 'all' check (channel in ('all', 'whatsapp', 'instagram')),
  content      text not null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create index if not exists idx_message_templates_ws on public.message_templates (workspace_id, category);

alter table public.message_templates enable row level security;
drop policy if exists "message_templates_member" on public.message_templates;
create policy "message_templates_member" on public.message_templates
  for all using (public.is_member(workspace_id))
  with check (public.is_member(workspace_id));
