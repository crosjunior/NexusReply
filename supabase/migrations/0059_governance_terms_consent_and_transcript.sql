-- =============================================================================
-- NexusReply — Migration 0059: Governança de Termos por Canal, Aceite LGPD e
-- Registro de Transcrições de Conversa por E-mail
-- -----------------------------------------------------------------------------
-- 100% aditiva e idempotente.
--  • workspace_channel_governance : configuração por canal (webchat, whatsapp,
--    instagram, default) de aceite obrigatório, termos de privacidade / isenção
--    de IA e rodapé jurídico para transcrições enviadas por e-mail.
--  • governance_consent_logs      : trilha imutável de aceites de termos e
--    envios de transcrição solicitados pelo lead/usuário.
-- =============================================================================

create table if not exists public.workspace_channel_governance (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  channel text not null check (channel in ('webchat', 'whatsapp', 'instagram', 'default')),
  require_terms_acceptance boolean not null default true,
  show_terms_link boolean not null default true,
  allow_email_transcript boolean not null default true,
  terms_version text not null default '1.0',
  terms_title text not null,
  terms_content text not null,
  email_legal_footer text not null,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  unique (workspace_id, channel)
);

create index if not exists idx_workspace_channel_governance_workspace
  on public.workspace_channel_governance (workspace_id, channel);

alter table public.workspace_channel_governance enable row level security;

drop policy if exists "workspace_channel_governance_member" on public.workspace_channel_governance;
create policy "workspace_channel_governance_member" on public.workspace_channel_governance
  for all
  using (public.is_member(workspace_id))
  with check (public.is_member(workspace_id));

create table if not exists public.governance_consent_logs (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  channel text not null default 'webchat',
  event_type text not null check (event_type in ('terms_accepted', 'transcript_emailed')),
  session_id text,
  conversation_id uuid,
  contact_id uuid,
  lead_name text,
  lead_email text,
  terms_version text,
  terms_snapshot text,
  ip_address text,
  user_agent text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_governance_consent_logs_workspace_created
  on public.governance_consent_logs (workspace_id, created_at desc);

create index if not exists idx_governance_consent_logs_session
  on public.governance_consent_logs (workspace_id, session_id)
  where session_id is not null;

create index if not exists idx_governance_consent_logs_event_type
  on public.governance_consent_logs (workspace_id, event_type, created_at desc);

alter table public.governance_consent_logs enable row level security;

drop policy if exists "governance_consent_logs_member" on public.governance_consent_logs;
create policy "governance_consent_logs_member" on public.governance_consent_logs
  for all
  using (public.is_member(workspace_id))
  with check (public.is_member(workspace_id));

notify pgrst, 'reload schema';
