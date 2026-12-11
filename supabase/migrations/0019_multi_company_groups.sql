-- =====================================================================
-- Migration 0019: Multi-Empresa, Grupos (Workspaces) e Perfil Completo
-- Aditiva e idempotente. Permite que usuários criem perfis completos,
-- administrem múltiplas empresas, agrupem empresas em Grupos (Workspaces)
-- e convidem empresas por CNPJ + e-mail do administrador com aprovação.
-- =====================================================================

-- 1. Perfil completo do usuário na aplicação
create table if not exists public.user_profiles (
  user_id       uuid primary key references auth.users(id) on delete cascade,
  full_name     text not null,
  email         text not null,
  company_name  text,
  job_title     text,
  department    text,
  avatar_url    text,
  bio           text,
  phone         text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create index if not exists idx_user_profiles_email
  on public.user_profiles (lower(email));

-- 2. Grupos (Workspaces) que agregam uma ou mais empresas (public.workspaces)
create table if not exists public.workspace_groups (
  id             uuid primary key default gen_random_uuid(),
  name           text not null,
  description    text,
  owner_user_id  uuid not null references auth.users(id) on delete cascade,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

-- 3. Administradores do Grupo (Workspace)
create table if not exists public.workspace_group_admins (
  group_id    uuid not null references public.workspace_groups(id) on delete cascade,
  user_id     uuid not null references auth.users(id) on delete cascade,
  role        text not null default 'owner' check (role in ('owner', 'admin')),
  created_at  timestamptz not null default now(),
  primary key (group_id, user_id)
);

create index if not exists idx_workspace_group_admins_user
  on public.workspace_group_admins (user_id, group_id);

-- 4. Vínculo entre Grupos e Empresas com aprovação bilateral e controle de edição
create table if not exists public.workspace_group_companies (
  id                    uuid primary key default gen_random_uuid(),
  group_id              uuid not null references public.workspace_groups(id) on delete cascade,
  workspace_id          uuid not null references public.workspaces(id) on delete cascade,
  status                text not null default 'pending' check (status in ('pending', 'accepted', 'rejected', 'revoked')),
  access_mode           text not null default 'read_only' check (access_mode in ('read_only', 'full_admin')),
  direction             text not null default 'group_invite' check (direction in ('group_invite', 'company_request')),
  requested_by_user_id  uuid references auth.users(id) on delete set null,
  requested_by_email    text,
  target_cnpj           text,
  target_admin_email    text,
  decided_by_user_id    uuid references auth.users(id) on delete set null,
  decided_at            timestamptz,
  expires_at            timestamptz,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  unique (group_id, workspace_id)
);

create index if not exists idx_wgc_workspace_status
  on public.workspace_group_companies (workspace_id, status);

create index if not exists idx_wgc_group_status
  on public.workspace_group_companies (group_id, status);

-- Índice funcional por dígitos do CNPJ para busca instantânea no convite
create index if not exists idx_workspaces_cnpj_digits
  on public.workspaces ((regexp_replace(coalesce(cnpj, ''), '\D', '', 'g')))
  where cnpj is not null and cnpj <> '';

-- 5. RLS (leitura para o próprio usuário / administradores envolvidos; escrita via service role nas Server Actions)
alter table public.user_profiles enable row level security;
alter table public.workspace_groups enable row level security;
alter table public.workspace_group_admins enable row level security;
alter table public.workspace_group_companies enable row level security;

drop policy if exists user_profiles_self_select on public.user_profiles;
create policy user_profiles_self_select on public.user_profiles
  for select to authenticated using (user_id = auth.uid());

drop policy if exists user_profiles_self_upsert on public.user_profiles;
create policy user_profiles_self_upsert on public.user_profiles
  for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists wg_admin_select on public.workspace_groups;
create policy wg_admin_select on public.workspace_groups
  for select to authenticated using (
    owner_user_id = auth.uid()
    or exists (
      select 1 from public.workspace_group_admins a
      where a.group_id = workspace_groups.id and a.user_id = auth.uid()
    )
    or exists (
      select 1 from public.workspace_group_companies c
      join public.workspace_members m on m.workspace_id = c.workspace_id
      where c.group_id = workspace_groups.id and m.user_id = auth.uid()
    )
  );

drop policy if exists wga_select on public.workspace_group_admins;
create policy wga_select on public.workspace_group_admins
  for select to authenticated using (user_id = auth.uid());

drop policy if exists wgc_select on public.workspace_group_companies;
create policy wgc_select on public.workspace_group_companies
  for select to authenticated using (
    exists (
      select 1 from public.workspace_group_admins a
      where a.group_id = workspace_group_companies.group_id and a.user_id = auth.uid()
    )
    or exists (
      select 1 from public.workspace_members m
      where m.workspace_id = workspace_group_companies.workspace_id and m.user_id = auth.uid()
    )
  );

notify pgrst, 'reload schema';
