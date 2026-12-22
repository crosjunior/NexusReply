-- =====================================================================
-- Migration 0066: Formulários Omnichannel Personalizáveis,
-- Gatilhos por Canal (Bloco / Passo a Passo / Link) e Submissões
-- =====================================================================

-- 1. Tabela de definição dos formulários (estilo Google Forms)
create table if not exists public.crm_forms (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  slug text not null,
  title text not null,
  description text,
  purpose text not null default 'custom' check (purpose in ('meeting_confirmation', 'qualification', 'custom')),
  is_active boolean not null default true,
  deleted_at timestamptz,
  fields jsonb not null default '[]'::jsonb,
  settings jsonb not null default '{}'::jsonb,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, slug)
);

create index if not exists idx_crm_forms_ws_active
  on public.crm_forms (workspace_id, is_active, created_at desc)
  where deleted_at is null;

create index if not exists idx_crm_forms_slug
  on public.crm_forms (slug)
  where deleted_at is null and is_active = true;

-- 2. Vínculo e gatilho de envio por canal (WhatsApp, Instagram, Webchat)
create table if not exists public.channel_form_triggers (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  channel text not null check (channel in ('whatsapp', 'instagram', 'webchat')),
  account_id text not null,
  form_id uuid not null references public.crm_forms(id) on delete cascade,
  trigger_type text not null default 'meeting_accepted' check (
    trigger_type in ('meeting_accepted', 'qualification', 'keyword', 'first_contact')
  ),
  trigger_keywords text[] not null default '{}'::text[],
  delivery_mode text not null default 'block' check (
    delivery_mode in ('block', 'step_by_step', 'link')
  ),
  is_active boolean not null default true,
  intro_message text,
  success_message text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, channel, account_id, trigger_type)
);

create index if not exists idx_channel_form_triggers_lookup
  on public.channel_form_triggers (workspace_id, channel, account_id, is_active);

-- 3. Envios, progresso conversacional e submissões concluídas
create table if not exists public.crm_form_submissions (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  form_id uuid not null references public.crm_forms(id) on delete cascade,
  contact_id uuid references public.contacts(id) on delete set null,
  conversation_id uuid references public.conversations(id) on delete set null,
  meeting_id uuid references public.crmv2_meetings(id) on delete set null,
  channel text not null default 'web' check (
    channel in ('whatsapp', 'instagram', 'webchat', 'web', 'dashboard')
  ),
  channel_account_id text,
  delivery_mode text not null default 'link' check (
    delivery_mode in ('block', 'step_by_step', 'link')
  ),
  trigger_key text,
  status text not null default 'sent' check (
    status in ('sent', 'in_progress', 'completed', 'abandoned')
  ),
  answers jsonb not null default '{}'::jsonb,
  current_step_index int not null default 0,
  metadata jsonb not null default '{}'::jsonb,
  sent_at timestamptz not null default now(),
  started_at timestamptz,
  completed_at timestamptz,
  duration_seconds int,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_crm_form_submissions_form
  on public.crm_form_submissions (workspace_id, form_id, status, created_at desc);

create index if not exists idx_crm_form_submissions_conv_open
  on public.crm_form_submissions (conversation_id, status, created_at desc)
  where status in ('sent', 'in_progress');

create index if not exists idx_crm_form_submissions_contact
  on public.crm_form_submissions (workspace_id, contact_id, created_at desc);

-- 4. RLS estrito por workspace_id
alter table public.crm_forms enable row level security;
alter table public.channel_form_triggers enable row level security;
alter table public.crm_form_submissions enable row level security;

drop policy if exists "crm_forms_member_all" on public.crm_forms;
create policy "crm_forms_member_all"
  on public.crm_forms for all
  using (public.is_member(workspace_id))
  with check (public.is_member(workspace_id));

drop policy if exists "channel_form_triggers_member_all" on public.channel_form_triggers;
create policy "channel_form_triggers_member_all"
  on public.channel_form_triggers for all
  using (public.is_member(workspace_id))
  with check (public.is_member(workspace_id));

drop policy if exists "crm_form_submissions_member_all" on public.crm_form_submissions;
create policy "crm_form_submissions_member_all"
  on public.crm_form_submissions for all
  using (public.is_member(workspace_id))
  with check (public.is_member(workspace_id));

-- 5. Habilita Realtime nas tabelas de formulários
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'crm_forms'
    ) then
      alter publication supabase_realtime add table public.crm_forms;
    end if;
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'channel_form_triggers'
    ) then
      alter publication supabase_realtime add table public.channel_form_triggers;
    end if;
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'crm_form_submissions'
    ) then
      alter publication supabase_realtime add table public.crm_form_submissions;
    end if;
  end if;
end $$;

-- 6. Seed idempotente do formulário padrão "Confirmação de Reunião Comercial"
insert into public.crm_forms (workspace_id, slug, title, description, purpose, is_active, fields, settings)
select
  w.id,
  'confirmacao-reuniao-comercial',
  'Confirmação de Reunião Comercial',
  'Roteamento automático por marca ou distribuição prioritária (SLA 2h).',
  'meeting_confirmation',
  true,
  jsonb_build_array(
    jsonb_build_object(
      'id', 'f_scheduled_at',
      'key', 'scheduled_at',
      'label', 'Data e Horário',
      'type', 'datetime',
      'placeholder', 'Ex.: 23/12/2026 15:00',
      'required', true,
      'crm_mapping', 'meeting.scheduled_at'
    ),
    jsonb_build_object(
      'id', 'f_full_name',
      'key', 'full_name',
      'label', 'Nome Completo',
      'type', 'short_text',
      'placeholder', 'Seu nome completo',
      'required', true,
      'crm_mapping', 'contact.name'
    ),
    jsonb_build_object(
      'id', 'f_email',
      'key', 'email',
      'label', 'E-mail',
      'type', 'email',
      'placeholder', 'nome@empresa.com.br',
      'required', true,
      'crm_mapping', 'contact.email'
    ),
    jsonb_build_object(
      'id', 'f_phone',
      'key', 'phone',
      'label', 'Telefone (WhatsApp)',
      'type', 'phone',
      'placeholder', '(13) 99999-9999',
      'required', true,
      'crm_mapping', 'contact.phone_number'
    ),
    jsonb_build_object(
      'id', 'f_has_brand',
      'key', 'has_brand',
      'label', 'Você já possui uma marca / operação própria?',
      'type', 'boolean',
      'required', true,
      'options', jsonb_build_array('Sim, possuo marca', 'Não possuo marca ainda'),
      'crm_mapping', 'meeting.has_brand'
    ),
    jsonb_build_object(
      'id', 'f_brand_name',
      'key', 'brand_name',
      'label', 'Nome da Marca',
      'type', 'brand_autocomplete',
      'placeholder', 'Digite ou selecione na carteira de marcas...',
      'required', true,
      'crm_mapping', 'meeting.brand_name',
      'conditional', jsonb_build_object('depends_on_key', 'has_brand', 'operator', 'equals', 'value', 'true')
    ),
    jsonb_build_object(
      'id', 'f_looking_for_franchise',
      'key', 'looking_for_franchise',
      'label', 'Está buscando uma franquia para investir?',
      'type', 'boolean',
      'required', true,
      'options', jsonb_build_array('Sim, busco franquia', 'Não, projeto independente'),
      'crm_mapping', 'meeting.looking_for_franchise',
      'conditional', jsonb_build_object('depends_on_key', 'has_brand', 'operator', 'equals', 'value', 'false')
    )
  ),
  jsonb_build_object(
    'default_delivery_mode', 'block',
    'intro_message', 'Ótimo! Para confirmarmos sua reunião comercial, por favor me informe os dados abaixo:',
    'success_message', 'Reunião confirmada! Enviamos um e-mail com o convite e todos os detalhes para você e para o nosso executivo comercial.',
    'auto_route_meeting', true,
    'send_confirmation_email', true,
    'send_ics_invite', true,
    'notify_managers_on_unmatched', true
  )
from public.workspaces w
where not exists (
  select 1 from public.crm_forms f
  where f.workspace_id = w.id
    and f.slug = 'confirmacao-reuniao-comercial'
);
