-- =====================================================================
-- Migration 0020: Dados Institucionais de Workspaces (Grupos),
-- Status Ativo/Desativado em Empresas e Provisionamento Grupo Mendes
-- Idempotente e aditiva.
-- =====================================================================

-- 1. Status ativo/desativado nas empresas (workspaces)
alter table public.workspaces
  add column if not exists is_active boolean not null default true;

create index if not exists idx_workspaces_active
  on public.workspaces (is_active);

-- 2. Metadados e dados institucionais dos Grupos (Workspaces)
alter table public.workspace_groups
  add column if not exists group_type text not null default 'empresa_grupo'
    check (group_type in ('empresa_grupo', 'integrador')),
  add column if not exists legal_name text,
  add column if not exists cnpj text,
  add column if not exists segment text,
  add column if not exists website text,
  add column if not exists phone text,
  add column if not exists contact_email text,
  add column if not exists address text,
  add column if not exists logo_url text,
  add column if not exists metadata jsonb not null default '{}'::jsonb;

-- 3. Provisionamento idempotente: Grupo Mendes + Villamar Shopping (ativa)
--    + Praiamar Shopping, Brisamar Shopping e Praiamar Corporate (desativadas para testes)
do $$
declare
  v_carlos_id uuid;
  v_carlos_email text := 'carlos@conexaoagil.com.br';
  v_villamar_ws uuid := '466cff5e-cd5b-4283-a5b2-1663b120ecb3';
  v_dup_ws_1 uuid := 'b3806bad-9d6a-4e69-a0f3-2b370bfee6f5';
  v_dup_ws_2 uuid := '7b40f617-4cd1-4fa5-adf6-d6e2ea176109';
  v_dup_ws_3 uuid := '338e6a33-d97b-4b7b-8f61-bbc0359de5f0';
  v_group_id uuid;
  v_ws_id uuid;
  v_now timestamptz := now();
  r record;
begin
  -- Localiza o usuário Carlos no auth.users (seguro em ambientes sem seed prévio)
  select id into v_carlos_id
  from auth.users
  where id = '1e4dc3c2-6d54-4f5a-aea4-c32751620001'
     or lower(email) = v_carlos_email
  order by case when id = '1e4dc3c2-6d54-4f5a-aea4-c32751620001' then 0 else 1 end
  limit 1;

  if v_carlos_id is null then
    raise notice '[0020] Usuário % não encontrado em auth.users — pulando provisionamento Grupo Mendes.', v_carlos_email;
    return;
  end if;

  -- Garante perfil completo inicial para Carlos
  insert into public.user_profiles (user_id, full_name, email, company_name, job_title)
  values (v_carlos_id, 'Carlos Silva Jr.', v_carlos_email, 'Grupo Mendes', 'Administrador Global')
  on conflict (user_id) do nothing;

  -- Renomeia o workspace principal para Villamar Shopping mantendo agentes/KBs/contatos/webhooks intactos
  if exists (select 1 from public.workspaces where id = v_villamar_ws) then
    update public.workspaces
    set
      name = 'Villamar Shopping',
      trade_name = 'Villamar Shopping',
      legal_name = coalesce(nullif(legal_name, ''), 'Villamar Shopping Praia Grande'),
      segment = coalesce(nullif(segment, ''), 'Shopping Center'),
      website = 'https://villamarshopping.com.br/',
      is_active = true,
      owner_id = v_carlos_id,
      settings = coalesce(settings, '{}'::jsonb) || jsonb_build_object(
        'city', 'Praia Grande',
        'state', 'SP',
        'neighborhood', 'Bairro Mirim',
        'address', 'Av. Presidente Kennedy (Quadrilátero Av. Álvaro dos Santos / Av. Pres. Castelo Branco / Rua 1º de Janeiro - em frente à Prefeitura)',
        'abl', '42.000 m²',
        'constructed_area', '156.000 m²',
        'stores', 345,
        'anchors', 8,
        'parking_spaces', 2000,
        'launch_forecast', 'Abril de 2028',
        'group', 'Grupo Mendes'
      ),
      updated_at = v_now
    where id = v_villamar_ws;
  end if;

  -- Desativa os 3 workspaces duplicados gerados no cadastro inicial com nome "carlos"
  update public.workspaces
  set
    is_active = false,
    name = case when name = 'carlos' then 'carlos (Desativado #1)' else name end,
    updated_at = v_now
  where id = v_dup_ws_1;

  update public.workspaces
  set
    is_active = false,
    name = case when name = 'carlos' then 'carlos (Desativado #2)' else name end,
    updated_at = v_now
  where id = v_dup_ws_2;

  update public.workspaces
  set
    is_active = false,
    name = case when name = 'carlos' then 'carlos (Desativado #3)' else name end,
    updated_at = v_now
  where id = v_dup_ws_3;

  -- Cria ou atualiza o Workspace (Grupo) "Grupo Mendes"
  select id into v_group_id
  from public.workspace_groups
  where lower(name) = 'grupo mendes'
  limit 1;

  if v_group_id is null then
    insert into public.workspace_groups (
      name,
      description,
      group_type,
      legal_name,
      cnpj,
      segment,
      website,
      phone,
      contact_email,
      address,
      owner_user_id,
      metadata
    )
    values (
      'Grupo Mendes',
      'Holding empresarial fundada em Santos (SP) por Armênio Mendes, com forte atuação em Shopping Centers (Praiamar, Brisamar e Villamar), Incorporações Imobiliárias, Empreendimentos Corporativos, Serviços e Energia.',
      'empresa_grupo',
      'GMendes Participações Ltda.',
      '25189946000179',
      'Malls, Incorporações Imobiliárias, Serviços e Energia',
      'https://grupomendes.com.br/',
      '(13) 3228-7500',
      'contato@grupomendes.com.br',
      'Alameda Armênio Mendes, 66, 24º andar, Aparecida, Santos - SP, CEP 11035-260',
      v_carlos_id,
      jsonb_build_object(
        'founder', 'Armênio Mendes',
        'founded_year', 1975,
        'headquarters', 'Santos/SP',
        'sectors', jsonb_build_array('Shopping Centers', 'Incorporações Imobiliárias', 'Serviços', 'Energia')
      )
    )
    returning id into v_group_id;
  else
    update public.workspace_groups
    set
      description = 'Holding empresarial fundada em Santos (SP) por Armênio Mendes, com forte atuação em Shopping Centers (Praiamar, Brisamar e Villamar), Incorporações Imobiliárias, Empreendimentos Corporativos, Serviços e Energia.',
      group_type = 'empresa_grupo',
      legal_name = 'GMendes Participações Ltda.',
      cnpj = '25189946000179',
      segment = 'Malls, Incorporações Imobiliárias, Serviços e Energia',
      website = 'https://grupomendes.com.br/',
      phone = '(13) 3228-7500',
      contact_email = 'contato@grupomendes.com.br',
      address = 'Alameda Armênio Mendes, 66, 24º andar, Aparecida, Santos - SP, CEP 11035-260',
      owner_user_id = v_carlos_id,
      updated_at = v_now
    where id = v_group_id;
  end if;

  -- Garante Carlos como proprietário/admin do Grupo Mendes
  insert into public.workspace_group_admins (group_id, user_id, role)
  values (v_group_id, v_carlos_id, 'owner')
  on conflict (group_id, user_id) do update set role = 'owner';

  -- Garante vínculo de Villamar Shopping ao Grupo Mendes + Carlos admin da empresa
  if exists (select 1 from public.workspaces where id = v_villamar_ws) then
    insert into public.workspace_members (workspace_id, user_id, role, access_profile, status, email)
    values (v_villamar_ws, v_carlos_id, 'owner', 'administrador', 'active', v_carlos_email)
    on conflict (workspace_id, user_id) do update
      set role = 'owner',
          access_profile = 'administrador',
          status = 'active',
          email = coalesce(public.workspace_members.email, v_carlos_email);

    insert into public.workspace_group_companies (
      group_id, workspace_id, status, access_mode, direction,
      requested_by_user_id, requested_by_email, decided_by_user_id, decided_at
    )
    values (
      v_group_id, v_villamar_ws, 'accepted', 'full_admin', 'group_invite',
      v_carlos_id, v_carlos_email, v_carlos_id, v_now
    )
    on conflict (group_id, workspace_id) do update
      set status = 'accepted',
          access_mode = 'full_admin',
          decided_by_user_id = v_carlos_id,
          decided_at = coalesce(public.workspace_group_companies.decided_at, v_now),
          updated_at = v_now;
  end if;

  -- Cadastra as 3 empresas desativadas (apenas visíveis na administração do Workspace)
  for r in
    select * from (
      values
        (
          'Praiamar Shopping',
          'Praiamar Shopping (Santos)',
          null::text,
          'Shopping Center',
          'https://praiamarshopping.com.br/',
          'Santos',
          'SP'
        ),
        (
          'Brisamar Shopping',
          'Brisamar Shopping (São Vicente)',
          null::text,
          'Shopping Center',
          'https://brisamarshopping.com.br/',
          'São Vicente',
          'SP'
        ),
        (
          'Praiamar Corporate',
          'Praiamar Corporate Empreendimentos Imobiliários Ltda.',
          '17627090000148',
          'Empreendimento Corporativo',
          'https://praiamarcorporate.com.br/',
          'Santos',
          'SP'
        )
    ) as t(company_name, legal_name, cnpj, segment, website, city, state)
  loop
    select id into v_ws_id
    from public.workspaces
    where lower(coalesce(website, '')) = lower(r.website)
       or lower(coalesce(trade_name, name)) = lower(r.company_name)
    limit 1;

    if v_ws_id is null then
      insert into public.workspaces (
        name, trade_name, legal_name, cnpj, segment, website, is_active, owner_id, settings
      )
      values (
        r.company_name,
        r.company_name,
        r.legal_name,
        r.cnpj,
        r.segment,
        r.website,
        false,
        v_carlos_id,
        jsonb_build_object('city', r.city, 'state', r.state, 'group', 'Grupo Mendes')
      )
      returning id into v_ws_id;
    else
      update public.workspaces
      set
        name = r.company_name,
        trade_name = r.company_name,
        legal_name = coalesce(nullif(legal_name, ''), r.legal_name),
        cnpj = coalesce(nullif(cnpj, ''), r.cnpj),
        segment = coalesce(nullif(segment, ''), r.segment),
        website = r.website,
        is_active = false,
        owner_id = v_carlos_id,
        updated_at = v_now
      where id = v_ws_id;
    end if;

    insert into public.workspace_members (workspace_id, user_id, role, access_profile, status, email)
    values (v_ws_id, v_carlos_id, 'owner', 'administrador', 'active', v_carlos_email)
    on conflict (workspace_id, user_id) do update
      set role = 'owner',
          access_profile = 'administrador',
          status = 'active',
          email = coalesce(public.workspace_members.email, v_carlos_email);

    insert into public.workspace_group_companies (
      group_id, workspace_id, status, access_mode, direction,
      requested_by_user_id, requested_by_email, target_cnpj, target_admin_email,
      decided_by_user_id, decided_at
    )
    values (
      v_group_id, v_ws_id, 'accepted', 'full_admin', 'group_invite',
      v_carlos_id, v_carlos_email, r.cnpj, v_carlos_email,
      v_carlos_id, v_now
    )
    on conflict (group_id, workspace_id) do update
      set status = 'accepted',
          access_mode = 'full_admin',
          decided_by_user_id = v_carlos_id,
          decided_at = coalesce(public.workspace_group_companies.decided_at, v_now),
          updated_at = v_now;
  end loop;
end
$$;
