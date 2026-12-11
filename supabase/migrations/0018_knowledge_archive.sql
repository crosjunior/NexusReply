-- =====================================================================
-- NexusReply — Migration 0018: Arquivamento de Bases de Conhecimento
-- Bases não são mais excluídas pelo usuário: são arquivadas e podem ser
-- restauradas em até 30 dias. Depois disso, o worker as remove.
-- =====================================================================
alter table public.knowledge_bases add column if not exists archived_at timestamptz;

create index if not exists idx_knowledge_bases_archived
  on public.knowledge_bases (archived_at) where archived_at is not null;

-- Impede exclusão direta pelo cliente (o service role do worker não passa por RLS).
drop policy if exists "knowledge_bases_no_delete" on public.knowledge_bases;
create policy "knowledge_bases_no_delete" on public.knowledge_bases
  as restrictive for delete to anon, authenticated using (false);

notify pgrst, 'reload schema';
