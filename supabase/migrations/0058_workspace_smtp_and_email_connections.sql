-- =============================================================================
-- NexusReply — Migration 0058: Configuração de E-mail / SMTP por Empresa (Workspace)
-- -----------------------------------------------------------------------------
-- 100% aditiva e idempotente.
--  • workspace_email_settings : credenciais SMTP criptografadas (AES-256-GCM)
--    por workspace para envio de convites de agenda, aprovações de acesso,
--    contatos do webchat e alertas operacionais.
-- =============================================================================

create table if not exists public.workspace_email_settings (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null unique references public.workspaces(id) on delete cascade,
  enabled boolean not null default false,
  smtp_host text,
  smtp_port integer default 587 check (smtp_port is null or (smtp_port between 1 and 65535)),
  smtp_user text,
  smtp_pass_enc text,
  smtp_from text,
  smtp_secure boolean not null default false,
  updated_at timestamptz not null default now(),
  updated_by uuid
);

create index if not exists idx_workspace_email_settings_workspace
  on public.workspace_email_settings (workspace_id);

alter table public.workspace_email_settings enable row level security;

drop policy if exists "workspace_email_settings_member" on public.workspace_email_settings;
create policy "workspace_email_settings_member" on public.workspace_email_settings
  for all
  using (public.is_member(workspace_id))
  with check (public.is_member(workspace_id));
