-- ============================================================================
-- NexusReply - Detalhes completos das Filas de Atendimento + Multi-área por Canal
-- ============================================================================

alter table public.queues add column if not exists responsible_user_id uuid references auth.users(id) on delete set null;
alter table public.queues add column if not exists responsible_name text;
alter table public.queues add column if not exists phone text;
alter table public.queues add column if not exists email text;
alter table public.queues add column if not exists service_period text;

alter table public.whatsapp_accounts add column if not exists default_areas text[] not null default '{commercial}';
alter table public.ig_accounts add column if not exists default_areas text[] not null default '{commercial}';
