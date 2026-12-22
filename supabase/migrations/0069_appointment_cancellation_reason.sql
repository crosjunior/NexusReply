-- =============================================================================
-- Migration 0069: Motivo e justificativa obrigatórios no cancelamento de agenda
-- -----------------------------------------------------------------------------
-- 100% aditiva e idempotente.
--  • appointments.cancel_reason : código pré-cadastrado do motivo (facilita busca)
--  • appointments.cancel_notes  : descrição/justificativa livre do cancelamento
--  • appointments.cancelled_at  : data/hora do cancelamento
--  • appointments.cancelled_by  : usuário que realizou o cancelamento
-- =============================================================================

alter table public.appointments
  add column if not exists cancel_reason text,
  add column if not exists cancel_notes text,
  add column if not exists cancelled_at timestamptz,
  add column if not exists cancelled_by uuid references auth.users(id) on delete set null;

create index if not exists idx_appointments_cancel_reason
  on public.appointments (workspace_id, cancel_reason)
  where status = 'cancelled';

notify pgrst, 'reload schema';
