-- Rollback Migration 0073
drop function if exists public.transfer_contact_ownership(uuid, uuid, uuid, text, uuid, text, text);
drop table if exists public.contact_transfer_history;
