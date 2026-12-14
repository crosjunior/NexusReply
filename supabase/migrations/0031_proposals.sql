-- =====================================================================
-- NexusReply — Migration 0031: Propostas comerciais (P11)
-- Tabelas aditivas `proposal_templates` e `proposals` + bucket privado
-- `proposals` no Supabase Storage com políticas por workspace.
-- 100% aditiva e idempotente; não altera `deals` nem `products`.
-- =====================================================================

-- 1. Modelos de proposta por empresa (workspace)
create table if not exists public.proposal_templates (
  id            uuid primary key default gen_random_uuid(),
  workspace_id  uuid not null references public.workspaces(id) on delete cascade,
  name          text not null,
  header_text   text,
  body_template text,
  terms_text    text,
  validity_days int not null default 15 check (validity_days between 1 and 365),
  is_default    boolean not null default false,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create index if not exists idx_proposal_templates_ws
  on public.proposal_templates (workspace_id, is_default desc, updated_at desc);

alter table public.proposal_templates enable row level security;

drop policy if exists "proposal_templates_member" on public.proposal_templates;
create policy "proposal_templates_member" on public.proposal_templates
  for all
  using (public.is_member(workspace_id))
  with check (public.is_member(workspace_id));

-- 2. Propostas geradas (numeradas e versionadas por negócio)
create table if not exists public.proposals (
  id               uuid primary key default gen_random_uuid(),
  workspace_id     uuid not null references public.workspaces(id) on delete cascade,
  deal_id          uuid not null references public.deals(id) on delete cascade,
  template_id      uuid references public.proposal_templates(id) on delete set null,
  number           text not null,
  version          int not null default 1 check (version >= 1),
  status           text not null default 'draft' check (status in ('draft', 'sent', 'accepted', 'rejected')),
  storage_path     text,
  total_amount     numeric(14,2) not null default 0,
  recurring_amount numeric(14,2) not null default 0,
  validity_date    date,
  items            jsonb not null default '[]'::jsonb,
  loss_reason      text,
  notes            text,
  sent_at          timestamptz,
  responded_at     timestamptz,
  created_by       uuid references auth.users(id) on delete set null,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (workspace_id, number, version)
);

create index if not exists idx_proposals_ws_deal
  on public.proposals (workspace_id, deal_id, created_at desc);

create index if not exists idx_proposals_ws_status
  on public.proposals (workspace_id, status, created_at desc);

alter table public.proposals enable row level security;

drop policy if exists "proposals_member" on public.proposals;
create policy "proposals_member" on public.proposals
  for all
  using (public.is_member(workspace_id))
  with check (public.is_member(workspace_id));

-- 3. Bucket privado para PDFs de propostas comerciais
insert into storage.buckets (id, name, public)
values ('proposals', 'proposals', false)
on conflict (id) do nothing;

drop policy if exists "proposals_storage_member_read" on storage.objects;
create policy "proposals_storage_member_read"
  on storage.objects for select
  using (
    bucket_id = 'proposals'
    and (storage.foldername(name))[1] ~ '^[0-9a-fA-F-]{36}$'
    and public.is_member(((storage.foldername(name))[1])::uuid)
  );

drop policy if exists "proposals_storage_member_insert" on storage.objects;
create policy "proposals_storage_member_insert"
  on storage.objects for insert
  with check (
    bucket_id = 'proposals'
    and (storage.foldername(name))[1] ~ '^[0-9a-fA-F-]{36}$'
    and public.is_member(((storage.foldername(name))[1])::uuid)
  );

drop policy if exists "proposals_storage_member_update" on storage.objects;
create policy "proposals_storage_member_update"
  on storage.objects for update
  using (
    bucket_id = 'proposals'
    and (storage.foldername(name))[1] ~ '^[0-9a-fA-F-]{36}$'
    and public.is_member(((storage.foldername(name))[1])::uuid)
  )
  with check (
    bucket_id = 'proposals'
    and (storage.foldername(name))[1] ~ '^[0-9a-fA-F-]{36}$'
    and public.is_member(((storage.foldername(name))[1])::uuid)
  );

drop policy if exists "proposals_storage_member_delete" on storage.objects;
create policy "proposals_storage_member_delete"
  on storage.objects for delete
  using (
    bucket_id = 'proposals'
    and (storage.foldername(name))[1] ~ '^[0-9a-fA-F-]{36}$'
    and public.is_member(((storage.foldername(name))[1])::uuid)
  );
