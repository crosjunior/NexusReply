-- =====================================================================
-- NexusReply — Migration 0036: Webchat do Site, Ponte WhatsApp e API de Leads (P12)
-- Alteração de CHECK constraints APROVADA pelo usuário (regra P0):
--   - contacts_channel_check: inclui 'site'
--   - conversations_channel_check: inclui 'site'
-- Demais objetos 100% aditivos e idempotentes com RLS public.is_member(workspace_id).
-- =====================================================================

-- 1. Alteração aprovada de CHECK constraints para aceitar canal 'site'
alter table public.contacts
  drop constraint if exists contacts_channel_check;
alter table public.contacts
  add constraint contacts_channel_check
  check (channel in ('instagram', 'whatsapp', 'manual', 'site'));

alter table public.conversations
  drop constraint if exists conversations_channel_check;
alter table public.conversations
  add constraint conversations_channel_check
  check (channel in ('instagram', 'whatsapp', 'site'));

-- 2. Chaves públicas e domínios CORS permitidos por workspace
create table if not exists public.workspace_public_keys (
  id              uuid primary key default gen_random_uuid(),
  workspace_id    uuid not null references public.workspaces(id) on delete cascade,
  public_key      text not null unique,
  allowed_origins text[] not null default '{}',
  is_active       boolean not null default true,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

create index if not exists idx_workspace_public_keys_ws
  on public.workspace_public_keys (workspace_id);

alter table public.workspace_public_keys enable row level security;

drop policy if exists "workspace_public_keys_member" on public.workspace_public_keys;
create policy "workspace_public_keys_member" on public.workspace_public_keys
  for all using (public.is_member(workspace_id))
  with check (public.is_member(workspace_id));

-- 3. Configuração visual e comportamental do balão de chat (webchat) por workspace
create table if not exists public.webchat_configs (
  workspace_id            uuid primary key references public.workspaces(id) on delete cascade,
  is_enabled              boolean not null default false,
  title                   text not null default 'Atendimento Online',
  greeting                text not null default 'Olá! Como podemos ajudar você hoje?',
  primary_color           text not null default '#4f46e5',
  avatar_url              text,
  position                text not null default 'right' check (position in ('left', 'right')),
  whatsapp_number         text,
  whatsapp_bridge_enabled boolean not null default true,
  updated_at              timestamptz not null default now()
);

alter table public.webchat_configs enable row level security;

drop policy if exists "webchat_configs_member" on public.webchat_configs;
create policy "webchat_configs_member" on public.webchat_configs
  for all using (public.is_member(workspace_id))
  with check (public.is_member(workspace_id));

-- 4. Ponte Site -> WhatsApp por código curto [REF:XXXXXX]
create table if not exists public.site_whatsapp_bridges (
  id              uuid primary key default gen_random_uuid(),
  workspace_id    uuid not null references public.workspaces(id) on delete cascade,
  code            text not null unique,
  contact_id      uuid not null references public.contacts(id) on delete cascade,
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  expires_at      timestamptz not null,
  consumed_at     timestamptz,
  created_at      timestamptz not null default now()
);

create index if not exists idx_site_wa_bridges_ws_code
  on public.site_whatsapp_bridges (workspace_id, code);

alter table public.site_whatsapp_bridges enable row level security;

drop policy if exists "site_whatsapp_bridges_member" on public.site_whatsapp_bridges;
create policy "site_whatsapp_bridges_member" on public.site_whatsapp_bridges
  for all using (public.is_member(workspace_id))
  with check (public.is_member(workspace_id));

-- 5. Rate limit público por chave (IP ou workspace) sem FK em ig_accounts
create table if not exists public.public_rate_buckets (
  bucket_key   text not null,
  window_start timestamptz not null,
  count        int not null default 0,
  primary key (bucket_key, window_start)
);

alter table public.public_rate_buckets enable row level security;

create or replace function public.consume_public_rate(p_bucket_key text, p_max_per_hour int)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  b timestamptz := date_trunc('hour', now());
  c int;
begin
  insert into public.public_rate_buckets (bucket_key, window_start, count)
  values (p_bucket_key, b, 1)
  on conflict (bucket_key, window_start)
  do update set count = public.public_rate_buckets.count + 1
  returning count into c;

  if c > p_max_per_hour then
    update public.public_rate_buckets
       set count = count - 1
     where bucket_key = p_bucket_key
       and window_start = b;
    return false;
  end if;

  return true;
end;
$$;

revoke execute on function public.consume_public_rate(text, int) from public, anon, authenticated;
grant execute on function public.consume_public_rate(text, int) to service_role;
