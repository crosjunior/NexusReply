-- =====================================================================
-- NexusCRM — Migration 0078: Campos de Diagnóstico de OKRs em contacts
-- Reaproveita public.contacts (origem em lead_source, tags em tags[],
-- timestamps em created_at/updated_at) e adiciona apenas os campos de
-- maturidade ausentes. 100% aditiva e idempotente.
-- =====================================================================

alter table public.contacts
  add column if not exists score_maturidade smallint,
  add column if not exists nivel_maturidade text,
  add column if not exists oferta_sugerida text,
  add column if not exists tamanho_time text,
  add column if not exists prioridade text;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'contacts_score_maturidade_check'
      and conrelid = 'public.contacts'::regclass
  ) then
    alter table public.contacts
      add constraint contacts_score_maturidade_check
      check (score_maturidade is null or (score_maturidade >= 5 and score_maturidade <= 15));
  end if;

  if not exists (
    select 1
    from pg_constraint
    where conname = 'contacts_nivel_maturidade_check'
      and conrelid = 'public.contacts'::regclass
  ) then
    alter table public.contacts
      add constraint contacts_nivel_maturidade_check
      check (nivel_maturidade is null or nivel_maturidade in ('Figurativo', 'Operacional', 'Estratégico'));
  end if;

  if not exists (
    select 1
    from pg_constraint
    where conname = 'contacts_prioridade_check'
      and conrelid = 'public.contacts'::regclass
  ) then
    alter table public.contacts
      add constraint contacts_prioridade_check
      check (prioridade is null or prioridade in ('media', 'alta', 'urgente'));
  end if;
end $$;

create index if not exists idx_contacts_ws_email_lower
  on public.contacts (workspace_id, lower(email))
  where email is not null and deleted_at is null;
