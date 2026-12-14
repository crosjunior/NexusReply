-- =====================================================================
-- Rollback — Migration 0031: Propostas comerciais (P11)
-- Remove apenas os objetos aditivos criados pela 0031.
-- =====================================================================

drop policy if exists "proposals_storage_member_delete" on storage.objects;
drop policy if exists "proposals_storage_member_update" on storage.objects;
drop policy if exists "proposals_storage_member_insert" on storage.objects;
drop policy if exists "proposals_storage_member_read" on storage.objects;

delete from storage.buckets
where id = 'proposals'
  and not exists (select 1 from storage.objects where bucket_id = 'proposals');

drop table if exists public.proposals;
drop table if exists public.proposal_templates;
