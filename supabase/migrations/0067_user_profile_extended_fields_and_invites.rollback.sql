-- Rollback Migration 0067
drop table if exists public.user_invites;

alter table public.user_profiles
  drop column if exists address_state,
  drop column if exists address_city,
  drop column if exists address_neighborhood,
  drop column if exists address_complement,
  drop column if exists address_number,
  drop column if exists address_street,
  drop column if exists address_cep,
  drop column if exists cpf;

notify pgrst, 'reload schema';
