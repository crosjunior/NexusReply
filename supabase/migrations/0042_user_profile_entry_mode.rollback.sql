-- Rollback Migration 0042
alter table public.user_profiles
  drop column if exists default_entry_mode;
