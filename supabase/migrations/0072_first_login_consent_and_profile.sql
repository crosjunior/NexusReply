-- =====================================================================
-- NexusCRM — Migration 0072: Aceite no 1o login, consentimento LGPD de
-- exibição pública e marcadores de perfil/tour de onboarding.
-- Aditiva, idempotente e retrocompatível.
-- =====================================================================

alter table public.user_profiles
  add column if not exists terms_accepted_at timestamptz,
  add column if not exists terms_version text,
  add column if not exists public_profile_consent boolean not null default false,
  add column if not exists public_profile_consent_at timestamptz,
  add column if not exists profile_completed_at timestamptz,
  add column if not exists onboarding_tour_completed_at timestamptz;
