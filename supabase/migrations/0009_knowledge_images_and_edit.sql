-- =====================================================================
-- NexusReply — Migration 0009: Imagens na Base de Conhecimento & Recência
-- =====================================================================

-- 1. Permite source_type = 'image' em knowledge_documents
alter table public.knowledge_documents
  drop constraint if exists knowledge_documents_source_type_check;

alter table public.knowledge_documents
  add constraint knowledge_documents_source_type_check
  check (source_type in ('pdf', 'docx', 'xlsx', 'csv', 'md', 'txt', 'url', 'gdrive', 'onedrive', 'image'));

-- 2. Bucket público para fotos/mídias da Base de Conhecimento
insert into storage.buckets (id, name, public)
values ('knowledge-media', 'knowledge-media', true)
on conflict (id) do update set public = true;

drop policy if exists "knowledge_media_public_read" on storage.objects;
create policy "knowledge_media_public_read"
  on storage.objects for select
  using (bucket_id = 'knowledge-media');

drop policy if exists "knowledge_media_auth_write" on storage.objects;
create policy "knowledge_media_auth_write"
  on storage.objects for insert
  with check (bucket_id = 'knowledge-media');
