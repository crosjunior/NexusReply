-- =====================================================================
-- Rollback da Migration 0025: remove apenas `public.contacts.origin`
-- =====================================================================

alter table public.contacts
  drop column if exists origin;
