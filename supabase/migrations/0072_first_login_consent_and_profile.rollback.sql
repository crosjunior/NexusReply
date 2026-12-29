-- Rollback Migration 0072
alter table public.user_profiles
  drop column if exists onboarding_tour_completed_at,
  drop column if exists profile_completed_at,
  drop column if exists public_profile_consent_at,
  drop column if exists public_profile_consent,
  drop column if exists terms_version,
  drop column if exists terms_accepted_at;
