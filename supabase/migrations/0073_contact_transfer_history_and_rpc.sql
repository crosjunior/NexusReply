-- =====================================================================
-- NexusCRM — Migration 0073: Histórico de transferências de contatos e
-- RPC transacional em cascata (contatos, negócios abertos, conversas e
-- atividades pendentes).
-- Aditiva, idempotente e retrocompatível.
-- =====================================================================

create table if not exists public.contact_transfer_history (
  id                        uuid primary key default gen_random_uuid(),
  workspace_id              uuid not null references public.workspaces(id) on delete cascade,
  contact_id                uuid not null references public.contacts(id) on delete cascade,
  from_user_id              uuid references auth.users(id) on delete set null,
  from_user_name            text,
  to_user_id                uuid not null references auth.users(id) on delete cascade,
  to_user_name              text not null,
  transferred_by            uuid references auth.users(id) on delete set null,
  transferred_by_name       text not null,
  reason                    text not null,
  moved_deals_count         int not null default 0,
  moved_conversations_count int not null default 0,
  moved_activities_count    int not null default 0,
  created_at                timestamptz not null default now()
);

create index if not exists idx_contact_transfer_history_ws_contact
  on public.contact_transfer_history (workspace_id, contact_id, created_at desc);

alter table public.contact_transfer_history enable row level security;

drop policy if exists "contact_transfer_history_member_read" on public.contact_transfer_history;
create policy "contact_transfer_history_member_read" on public.contact_transfer_history
  for select using (public.is_member(workspace_id));

drop policy if exists "contact_transfer_history_member_insert" on public.contact_transfer_history;
create policy "contact_transfer_history_member_insert" on public.contact_transfer_history
  for insert with check (public.is_member(workspace_id));

create or replace function public.transfer_contact_ownership(
  p_workspace_id        uuid,
  p_contact_id          uuid,
  p_to_user_id          uuid,
  p_to_user_name        text,
  p_transferred_by      uuid,
  p_transferred_by_name text,
  p_reason              text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_prev_owner_id   uuid;
  v_prev_owner_name text;
  v_moved_deals     int := 0;
  v_moved_convs     int := 0;
  v_moved_acts      int := 0;
  v_history_id      uuid;
  v_now             timestamptz := now();
  v_clean_reason    text := btrim(coalesce(p_reason, ''));
begin
  if char_length(v_clean_reason) < 5 then
    raise exception 'Justificativa obrigatória (mínimo 5 caracteres).';
  end if;

  select c.owner_user_id, c.responsible
    into v_prev_owner_id, v_prev_owner_name
    from public.contacts c
   where c.id = p_contact_id
     and c.workspace_id = p_workspace_id
   for update;

  if not found then
    raise exception 'Contato não encontrado neste workspace.';
  end if;

  update public.contacts
     set owner_user_id = p_to_user_id,
         responsible   = p_to_user_name,
         updated_at    = v_now
   where id = p_contact_id
     and workspace_id = p_workspace_id;

  update public.deals
     set previous_executive_user_id = owner_user_id,
         owner_user_id              = p_to_user_id,
         updated_at                 = v_now
   where contact_id = p_contact_id
     and workspace_id = p_workspace_id
     and status = 'open'
     and deleted_at is null;
  get diagnostics v_moved_deals = row_count;

  update public.conversations
     set assigned_to = p_to_user_id
   where contact_id = p_contact_id
     and workspace_id = p_workspace_id
     and status <> 'closed';
  get diagnostics v_moved_convs = row_count;

  update public.activities
     set owner_user_id = p_to_user_id,
         updated_at    = v_now
   where contact_id = p_contact_id
     and workspace_id = p_workspace_id
     and completed_at is null;
  get diagnostics v_moved_acts = row_count;

  insert into public.contact_transfer_history (
    workspace_id,
    contact_id,
    from_user_id,
    from_user_name,
    to_user_id,
    to_user_name,
    transferred_by,
    transferred_by_name,
    reason,
    moved_deals_count,
    moved_conversations_count,
    moved_activities_count,
    created_at
  ) values (
    p_workspace_id,
    p_contact_id,
    v_prev_owner_id,
    v_prev_owner_name,
    p_to_user_id,
    p_to_user_name,
    p_transferred_by,
    p_transferred_by_name,
    v_clean_reason,
    v_moved_deals,
    v_moved_convs,
    v_moved_acts,
    v_now
  )
  returning id into v_history_id;

  return jsonb_build_object(
    'id', v_history_id,
    'contact_id', p_contact_id,
    'from_user_id', v_prev_owner_id,
    'from_user_name', v_prev_owner_name,
    'to_user_id', p_to_user_id,
    'to_user_name', p_to_user_name,
    'transferred_by', p_transferred_by,
    'transferred_by_name', p_transferred_by_name,
    'reason', v_clean_reason,
    'moved_deals_count', v_moved_deals,
    'moved_conversations_count', v_moved_convs,
    'moved_activities_count', v_moved_acts,
    'created_at', v_now
  );
end;
$$;

revoke all on function public.transfer_contact_ownership(uuid, uuid, uuid, text, uuid, text, text) from public;
grant execute on function public.transfer_contact_ownership(uuid, uuid, uuid, text, uuid, text, text) to service_role;
