-- Segurança (Anti-enumeração, OTP em hash, Revogação de acesso WhatsApp),
-- Anexos de mídia em chamados (foto/vídeo/áudio) e Radar de Demandas (perguntas sem resposta).

alter table public.contacts
  add column if not exists wa_trusted_until timestamptz,
  add column if not exists wa_revoked_at timestamptz,
  add column if not exists wa_access_requested_at timestamptz;

create table if not exists public.contact_otp_codes (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  contact_id uuid not null references public.contacts(id) on delete cascade,
  email text not null,
  code_hash text not null,
  attempts int not null default 0,
  expires_at timestamptz not null,
  used_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);

create unique index if not exists idx_contact_otp_code_hash_uniq
  on public.contact_otp_codes (code_hash);

create index if not exists idx_contact_otp_rate_limit
  on public.contact_otp_codes (workspace_id, contact_id, created_at desc);

create table if not exists public.ticket_attachments (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  ticket_id uuid not null references public.tickets(id) on delete cascade,
  contact_id uuid references public.contacts(id) on delete set null,
  media_type text not null check (media_type in ('image', 'video', 'audio', 'document')),
  mime_type text,
  file_url text not null,
  file_name text,
  file_size bigint,
  transcript text,
  ai_urgency text check (ai_urgency in ('low', 'medium', 'high', 'critical')),
  ai_urgency_reason text,
  created_at timestamptz not null default now()
);

create index if not exists idx_ticket_attachments_ticket
  on public.ticket_attachments (ticket_id, created_at desc);

create table if not exists public.unanswered_demands (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  empreendimento_id uuid references public.empreendimentos(id) on delete set null,
  contact_id uuid references public.contacts(id) on delete set null,
  conversation_id uuid references public.conversations(id) on delete set null,
  channel text not null default 'whatsapp',
  question text not null,
  normalized_question text not null,
  intent text,
  occurrences int not null default 1,
  status text not null default 'open' check (status in ('open', 'resolved', 'ignored')),
  last_asked_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create index if not exists idx_unanswered_demands_ws_status
  on public.unanswered_demands (workspace_id, status, occurrences desc, last_asked_at desc);

alter table public.contact_otp_codes enable row level security;
alter table public.ticket_attachments enable row level security;
alter table public.unanswered_demands enable row level security;
