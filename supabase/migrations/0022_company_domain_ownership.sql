-- =====================================================================
-- Migration 0022: Domínio de Empresa / Múltiplas Empresas / Workspace
-- para Produtos & Serviços e Clientes (companies), mantendo workspace_id
-- obrigatório (Empresa Principal / Dona) e índices GIN para compartilhamento.
-- Idempotente e aditiva.
-- =====================================================================

-- 1. Produtos e Serviços (public.products)
alter table public.products
  add column if not exists visibility_scope text not null default 'company'
    check (visibility_scope in ('company', 'selected_companies', 'workspace_group')),
  add column if not exists owner_group_id uuid references public.workspace_groups(id) on delete set null,
  add column if not exists shared_workspace_ids uuid[] not null default '{}';

create index if not exists idx_products_shared_ws
  on public.products using gin (shared_workspace_ids);

create index if not exists idx_products_owner_group
  on public.products (owner_group_id)
  where visibility_scope = 'workspace_group';

-- 2. Clientes B2B (public.companies)
alter table public.companies
  add column if not exists visibility_scope text not null default 'company'
    check (visibility_scope in ('company', 'selected_companies', 'workspace_group')),
  add column if not exists owner_group_id uuid references public.workspace_groups(id) on delete set null,
  add column if not exists shared_workspace_ids uuid[] not null default '{}';

create index if not exists idx_companies_shared_ws
  on public.companies using gin (shared_workspace_ids);

create index if not exists idx_companies_owner_group
  on public.companies (owner_group_id)
  where visibility_scope = 'workspace_group';
