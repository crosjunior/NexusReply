-- =====================================================================
-- Rollback da Migration 0039: Landing Pages Institucionais (P14)
-- NÃO aplicar automaticamente. Usar somente para reverter a 0039.
-- =====================================================================

drop policy if exists "institutional_landings_public_read" on public.institutional_landings;
drop policy if exists "institutional_landings_member" on public.institutional_landings;
drop index if exists public.idx_institutional_landings_published_slug;
drop index if exists public.idx_institutional_landings_ws;
drop table if exists public.institutional_landings;
