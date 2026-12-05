-- =====================================================================
-- NexusReply — Migration 0010: Evolução CRM Omnichannel (PRD v1.8)
-- Módulos: Administração da Empresa, CRM (empresas, produtos, atividades),
-- Funis/Negócios, Chamados & SLA, Automações, Lead Intelligence,
-- Importações, Auditoria, Notificações, LGPD e campos customizados.
-- Todas as alterações são ADITIVAS e não quebram o funcionamento atual.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 0. Correções de colunas usadas pelo código atual
-- ---------------------------------------------------------------------
alter table public.knowledge_documents add column if not exists updated_at timestamptz not null default now();
alter table public.knowledge_documents add column if not exists error_message text;
alter table public.knowledge_documents add column if not exists review_status text not null default 'published';
alter table public.knowledge_documents add column if not exists valid_until date;
alter table public.knowledge_documents add column if not exists owner_name text;

alter table public.appointments add column if not exists description text;
alter table public.appointments add column if not exists provider_event_id text;
alter table public.appointments add column if not exists deal_id uuid;

-- ---------------------------------------------------------------------
-- 1. Empresa (tenant): cadastro institucional, marca, configurações
-- ---------------------------------------------------------------------
alter table public.workspaces add column if not exists legal_name text;
alter table public.workspaces add column if not exists trade_name text;
alter table public.workspaces add column if not exists cnpj text;
alter table public.workspaces add column if not exists segment text;
alter table public.workspaces add column if not exists company_size text;
alter table public.workspaces add column if not exists service_nature text;
alter table public.workspaces add column if not exists country text not null default 'BR';
alter table public.workspaces add column if not exists language text not null default 'pt-BR';
alter table public.workspaces add column if not exists timezone text not null default 'America/Sao_Paulo';
alter table public.workspaces add column if not exists currency text not null default 'BRL';
alter table public.workspaces add column if not exists website text;
alter table public.workspaces add column if not exists phone text;
alter table public.workspaces add column if not exists contact_email text;
alter table public.workspaces add column if not exists address jsonb not null default '{}'::jsonb;
alter table public.workspaces add column if not exists dpo_name text;
alter table public.workspaces add column if not exists dpo_email text;
alter table public.workspaces add column if not exists privacy_policy_url text;
alter table public.workspaces add column if not exists terms_url text;
alter table public.workspaces add column if not exists brand jsonb not null default '{}'::jsonb;
alter table public.workspaces add column if not exists settings jsonb not null default '{}'::jsonb;
alter table public.workspaces add column if not exists onboarding jsonb not null default '{}'::jsonb;
alter table public.workspaces add column if not exists updated_at timestamptz not null default now();

-- ---------------------------------------------------------------------
-- 2. Pessoas e acesso: perfis RBAC (Administrador … Atendente) e equipes
-- ---------------------------------------------------------------------
create table if not exists public.teams (
  id              uuid primary key default gen_random_uuid(),
  workspace_id    uuid not null references public.workspaces(id) on delete cascade,
  name            text not null,
  description     text,
  kind            text not null default 'atendimento',
  manager_user_id uuid references auth.users(id) on delete set null,
  skills          text[] not null default '{}',
  capacity        int not null default 5,
  business_hours  jsonb not null default '{}'::jsonb,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create index if not exists idx_teams_ws on public.teams (workspace_id);

alter table public.workspace_members add column if not exists access_profile text not null default 'administrador';
alter table public.workspace_members add column if not exists status text not null default 'active';
alter table public.workspace_members add column if not exists display_name text;
alter table public.workspace_members add column if not exists job_title text;
alter table public.workspace_members add column if not exists email text;
alter table public.workspace_members add column if not exists team_id uuid references public.teams(id) on delete set null;
alter table public.workspace_members add column if not exists capacity int not null default 5;
alter table public.workspace_members add column if not exists skills text[] not null default '{}';
alter table public.workspace_members add column if not exists last_seen_at timestamptz;
alter table public.workspace_members add column if not exists updated_at timestamptz not null default now();

-- Perfis customizados (clonados dos perfis padrão)
create table if not exists public.access_profiles (
  id            uuid primary key default gen_random_uuid(),
  workspace_id  uuid not null references public.workspaces(id) on delete cascade,
  key           text not null,
  name          text not null,
  description   text,
  origin        text not null default 'custom' check (origin in ('default','cloned','custom')),
  base_profile  text,
  permissions   jsonb not null default '{}'::jsonb,
  status        text not null default 'active',
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (workspace_id, key)
);

-- ---------------------------------------------------------------------
-- 3. CRM: empresas/contas, contatos (expansão), produtos, atividades
-- ---------------------------------------------------------------------
create table if not exists public.companies (
  id             uuid primary key default gen_random_uuid(),
  workspace_id   uuid not null references public.workspaces(id) on delete cascade,
  name           text not null,
  trade_name     text,
  cnpj           text,
  segment        text,
  size           text,
  website        text,
  domain         text,
  phone          text,
  email          text,
  address        jsonb not null default '{}'::jsonb,
  parent_id      uuid references public.companies(id) on delete set null,
  owner_user_id  uuid references auth.users(id) on delete set null,
  tags           text[] not null default '{}',
  custom_fields  jsonb not null default '{}'::jsonb,
  notes          text,
  deleted_at     timestamptz,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index if not exists idx_companies_ws on public.companies (workspace_id);
create index if not exists idx_companies_cnpj on public.companies (workspace_id, cnpj);

alter table public.contacts add column if not exists company_id uuid references public.companies(id) on delete set null;
alter table public.contacts add column if not exists document text;
alter table public.contacts add column if not exists job_title text;
alter table public.contacts add column if not exists lifecycle_stage text not null default 'lead';
alter table public.contacts add column if not exists lead_status text;
alter table public.contacts add column if not exists score int not null default 0;
alter table public.contacts add column if not exists score_details jsonb not null default '{}'::jsonb;
alter table public.contacts add column if not exists consent_marketing boolean not null default false;
alter table public.contacts add column if not exists consent_whatsapp boolean not null default false;
alter table public.contacts add column if not exists consent_updated_at timestamptz;
alter table public.contacts add column if not exists owner_user_id uuid references auth.users(id) on delete set null;
alter table public.contacts add column if not exists deleted_at timestamptz;
create index if not exists idx_contacts_company on public.contacts (company_id);
create index if not exists idx_contacts_score on public.contacts (workspace_id, score desc);

create table if not exists public.products (
  id             uuid primary key default gen_random_uuid(),
  workspace_id   uuid not null references public.workspaces(id) on delete cascade,
  name           text not null,
  sku            text,
  kind           text not null default 'product' check (kind in ('product','service')),
  category       text,
  price          numeric(14,2) not null default 0,
  currency       text not null default 'BRL',
  recurrence     text not null default 'one_time',
  sla_hours      int,
  description    text,
  documentation_url text,
  status         text not null default 'active' check (status in ('active','inactive')),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index if not exists idx_products_ws on public.products (workspace_id);

-- ---------------------------------------------------------------------
-- 4. Funis, etapas e negócios
-- ---------------------------------------------------------------------
create table if not exists public.pipelines (
  id             uuid primary key default gen_random_uuid(),
  workspace_id   uuid not null references public.workspaces(id) on delete cascade,
  name           text not null,
  objective      text,
  kind           text not null default 'custom',
  customer_type  text not null default 'B2B',
  currency       text not null default 'BRL',
  is_default     boolean not null default false,
  position       int not null default 0,
  archived       boolean not null default false,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index if not exists idx_pipelines_ws on public.pipelines (workspace_id);

create table if not exists public.pipeline_stages (
  id               uuid primary key default gen_random_uuid(),
  workspace_id     uuid not null references public.workspaces(id) on delete cascade,
  pipeline_id      uuid not null references public.pipelines(id) on delete cascade,
  name             text not null,
  position         int not null default 0,
  probability      int not null default 0,
  color            text not null default '#7c3aed',
  max_days         int,
  entry_criteria   text,
  exit_criteria    text,
  required_fields  text[] not null default '{}',
  requires_approval boolean not null default false,
  is_won           boolean not null default false,
  is_lost          boolean not null default false,
  created_at       timestamptz not null default now()
);
create index if not exists idx_stages_pipeline on public.pipeline_stages (pipeline_id, position);

create table if not exists public.deals (
  id                uuid primary key default gen_random_uuid(),
  workspace_id      uuid not null references public.workspaces(id) on delete cascade,
  pipeline_id       uuid not null references public.pipelines(id) on delete cascade,
  stage_id          uuid not null references public.pipeline_stages(id) on delete restrict,
  title             text not null,
  value             numeric(14,2) not null default 0,
  recurring_value   numeric(14,2) not null default 0,
  currency          text not null default 'BRL',
  probability       int,
  contact_id        uuid references public.contacts(id) on delete set null,
  company_id        uuid references public.companies(id) on delete set null,
  owner_user_id     uuid references auth.users(id) on delete set null,
  conversation_id   uuid, -- vínculo lógico (sem FK para não bloquear a tabela conversations em produção)
  status            text not null default 'open' check (status in ('open','won','lost')),
  lost_reason       text,
  competitor        text,
  source            text,
  expected_close_date date,
  stage_entered_at  timestamptz not null default now(),
  closed_at         timestamptz,
  products          jsonb not null default '[]'::jsonb,
  custom_fields     jsonb not null default '{}'::jsonb,
  notes             text,
  deleted_at        timestamptz,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
create index if not exists idx_deals_ws on public.deals (workspace_id);
create index if not exists idx_deals_stage on public.deals (workspace_id, stage_id);
create index if not exists idx_deals_contact on public.deals (contact_id);

create table if not exists public.deal_stage_history (
  id             uuid primary key default gen_random_uuid(),
  workspace_id   uuid not null references public.workspaces(id) on delete cascade,
  deal_id        uuid not null references public.deals(id) on delete cascade,
  from_stage_id  uuid references public.pipeline_stages(id) on delete set null,
  to_stage_id    uuid references public.pipeline_stages(id) on delete set null,
  from_value     numeric(14,2),
  to_value       numeric(14,2),
  reason         text,
  changed_by     uuid references auth.users(id) on delete set null,
  created_at     timestamptz not null default now()
);
create index if not exists idx_deal_history_deal on public.deal_stage_history (deal_id, created_at);

-- ---------------------------------------------------------------------
-- 5. Chamados, filas e SLA
-- ---------------------------------------------------------------------
create table if not exists public.queues (
  id             uuid primary key default gen_random_uuid(),
  workspace_id   uuid not null references public.workspaces(id) on delete cascade,
  name           text not null,
  description    text,
  team_id        uuid references public.teams(id) on delete set null,
  channels       text[] not null default '{}',
  distribution   text not null default 'round_robin',
  is_default     boolean not null default false,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index if not exists idx_queues_ws on public.queues (workspace_id);

create table if not exists public.sla_policies (
  id                      uuid primary key default gen_random_uuid(),
  workspace_id            uuid not null references public.workspaces(id) on delete cascade,
  name                    text not null,
  priority                text not null check (priority in ('P1','P2','P3','P4')),
  first_response_minutes  int not null,
  update_minutes          int not null,
  resolution_minutes      int not null,
  business_hours_only     boolean not null default true,
  is_default              boolean not null default true,
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now()
);
create index if not exists idx_sla_ws on public.sla_policies (workspace_id, priority);

create table if not exists public.tickets (
  id                     uuid primary key default gen_random_uuid(),
  workspace_id           uuid not null references public.workspaces(id) on delete cascade,
  number                 int,
  subject                text not null,
  description            text,
  category               text,
  subcategory            text,
  type                   text not null default 'incident' check (type in ('incident','request','problem','change','question')),
  impact                 text not null default 'individual' check (impact in ('individual','group','company','service_down')),
  urgency                text not null default 'medium' check (urgency in ('low','medium','high','critical')),
  priority               text not null default 'P3' check (priority in ('P1','P2','P3','P4')),
  status                 text not null default 'new' check (status in ('new','triage','in_progress','pending_customer','pending_third_party','escalated','resolved','closed','cancelled','reopened')),
  channel                text not null default 'manual',
  contact_id             uuid references public.contacts(id) on delete set null,
  company_id             uuid references public.companies(id) on delete set null,
  product_id             uuid references public.products(id) on delete set null,
  queue_id               uuid references public.queues(id) on delete set null,
  assignee_user_id       uuid references auth.users(id) on delete set null,
  conversation_id        uuid, -- vínculo lógico com conversations
  sla_policy_id          uuid references public.sla_policies(id) on delete set null,
  first_response_due_at  timestamptz,
  resolution_due_at      timestamptz,
  first_response_at      timestamptz,
  resolved_at            timestamptz,
  closed_at              timestamptz,
  sla_paused_at          timestamptz,
  sla_paused_minutes     int not null default 0,
  sla_breached           boolean not null default false,
  sla_warning_level      int not null default 0,
  csat                   int check (csat between 1 and 5),
  cause                  text,
  solution_code          text,
  solution               text,
  tags                   text[] not null default '{}',
  requester_name         text,
  requester_email        text,
  created_by             uuid references auth.users(id) on delete set null,
  deleted_at             timestamptz,
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now()
);
create index if not exists idx_tickets_ws on public.tickets (workspace_id, status);
create index if not exists idx_tickets_priority on public.tickets (workspace_id, priority);
create index if not exists idx_tickets_number on public.tickets (workspace_id, number);
create index if not exists idx_tickets_contact on public.tickets (contact_id);

-- Numeração sequencial por empresa é calculada na aplicação (src/lib/crm/tickets-server.ts).

create table if not exists public.ticket_events (
  id              uuid primary key default gen_random_uuid(),
  workspace_id    uuid not null references public.workspaces(id) on delete cascade,
  ticket_id       uuid not null references public.tickets(id) on delete cascade,
  type            text not null,
  content         text,
  from_value      text,
  to_value        text,
  is_public       boolean not null default false,
  author_user_id  uuid references auth.users(id) on delete set null,
  author_name     text,
  created_at      timestamptz not null default now()
);
create index if not exists idx_ticket_events_ticket on public.ticket_events (ticket_id, created_at);

-- ---------------------------------------------------------------------
-- 6. Atividades e tarefas
-- ---------------------------------------------------------------------
create table if not exists public.activities (
  id              uuid primary key default gen_random_uuid(),
  workspace_id    uuid not null references public.workspaces(id) on delete cascade,
  type            text not null default 'task' check (type in ('task','call','meeting','message','note','email')),
  title           text not null,
  description     text,
  due_at          timestamptz,
  completed_at    timestamptz,
  priority        text not null default 'medium' check (priority in ('low','medium','high')),
  result          text,
  contact_id      uuid references public.contacts(id) on delete cascade,
  company_id      uuid references public.companies(id) on delete cascade,
  deal_id         uuid references public.deals(id) on delete cascade,
  ticket_id       uuid references public.tickets(id) on delete cascade,
  owner_user_id   uuid references auth.users(id) on delete set null,
  created_by      uuid references auth.users(id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create index if not exists idx_activities_ws on public.activities (workspace_id, due_at);
create index if not exists idx_activities_owner on public.activities (workspace_id, owner_user_id);

-- ---------------------------------------------------------------------
-- 7. Conversas: vínculos com CRM/Chamados (sem alterar status existentes)
-- ---------------------------------------------------------------------
alter table public.conversations add column if not exists priority text not null default 'medium';
alter table public.conversations add column if not exists queue_id uuid;
alter table public.conversations add column if not exists ticket_id uuid;
alter table public.conversations add column if not exists deal_id uuid;
alter table public.conversations add column if not exists subject text;
alter table public.conversations add column if not exists csat int;
alter table public.conversations add column if not exists conv_tags text[] not null default '{}';

-- ---------------------------------------------------------------------
-- 8. Automações (gatilho → condições → ações) e execuções
-- ---------------------------------------------------------------------
create table if not exists public.automations (
  id              uuid primary key default gen_random_uuid(),
  workspace_id    uuid not null references public.workspaces(id) on delete cascade,
  name            text not null,
  description     text,
  trigger_type    text not null,
  conditions      jsonb not null default '[]'::jsonb,
  actions         jsonb not null default '[]'::jsonb,
  status          text not null default 'active' check (status in ('active','paused','draft')),
  version         int not null default 1,
  run_count       int not null default 0,
  last_run_at     timestamptz,
  created_by      uuid references auth.users(id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create index if not exists idx_automations_ws on public.automations (workspace_id, trigger_type, status);

create table if not exists public.automation_runs (
  id              uuid primary key default gen_random_uuid(),
  workspace_id    uuid not null references public.workspaces(id) on delete cascade,
  automation_id   uuid references public.automations(id) on delete cascade,
  trigger_type    text not null,
  entity_type     text,
  entity_id       uuid,
  status          text not null check (status in ('success','skipped','failed','dry_run')),
  steps           jsonb not null default '[]'::jsonb,
  error           text,
  created_at      timestamptz not null default now()
);
create index if not exists idx_automation_runs_ws on public.automation_runs (workspace_id, created_at desc);

-- ---------------------------------------------------------------------
-- 9. Lead Intelligence: modelos versionados de scoring e scores
-- ---------------------------------------------------------------------
create table if not exists public.lead_scoring_models (
  id                     uuid primary key default gen_random_uuid(),
  workspace_id           uuid not null references public.workspaces(id) on delete cascade,
  name                   text not null default 'Modelo de Lead Scoring',
  version                int not null default 1,
  status                 text not null default 'draft' check (status in ('draft','active','archived')),
  weights                jsonb not null default '{"propensity":50,"value":25,"urgency":15,"fit":10}'::jsonb,
  rules                  jsonb not null default '[]'::jsonb,
  top_bucket_percent     int not null default 10,
  conversion_definition  text,
  scoring_window         text not null default 'week',
  prohibited_fields      text[] not null default '{}',
  notes                  text,
  published_at           timestamptz,
  created_by             uuid references auth.users(id) on delete set null,
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now()
);
create index if not exists idx_lsm_ws on public.lead_scoring_models (workspace_id, status);

create table if not exists public.lead_scores (
  id                uuid primary key default gen_random_uuid(),
  workspace_id      uuid not null references public.workspaces(id) on delete cascade,
  contact_id        uuid not null references public.contacts(id) on delete cascade,
  model_id          uuid references public.lead_scoring_models(id) on delete set null,
  model_version     int,
  propensity        numeric(5,4) not null default 0,
  priority_score    int not null default 0,
  rank              int,
  top_bucket        boolean not null default false,
  confidence_band   text not null default 'baixa',
  reason_codes      jsonb not null default '[]'::jsonb,
  recommended_action text,
  scored_at         timestamptz not null default now()
);
create index if not exists idx_lead_scores_ws on public.lead_scores (workspace_id, scored_at desc);
create index if not exists idx_lead_scores_contact on public.lead_scores (contact_id, scored_at desc);

-- ---------------------------------------------------------------------
-- 10. Campos customizados no-code
-- ---------------------------------------------------------------------
create table if not exists public.custom_field_definitions (
  id            uuid primary key default gen_random_uuid(),
  workspace_id  uuid not null references public.workspaces(id) on delete cascade,
  object        text not null check (object in ('contact','company','deal','ticket','product')),
  key           text not null,
  label         text not null,
  field_type    text not null default 'text',
  options       jsonb not null default '[]'::jsonb,
  required      boolean not null default false,
  sensitive     boolean not null default false,
  help_text     text,
  position      int not null default 0,
  created_at    timestamptz not null default now(),
  unique (workspace_id, object, key)
);

-- ---------------------------------------------------------------------
-- 11. Auditoria, notificações, importações e LGPD
-- ---------------------------------------------------------------------
create table if not exists public.audit_logs (
  id              uuid primary key default gen_random_uuid(),
  workspace_id    uuid not null references public.workspaces(id) on delete cascade,
  actor_user_id   uuid,
  actor_email     text,
  action          text not null,
  entity          text not null,
  entity_id       text,
  summary         text,
  before          jsonb,
  after           jsonb,
  source          text not null default 'ui',
  severity        text not null default 'info',
  created_at      timestamptz not null default now()
);
create index if not exists idx_audit_ws on public.audit_logs (workspace_id, created_at desc);

create table if not exists public.notifications (
  id            uuid primary key default gen_random_uuid(),
  workspace_id  uuid not null references public.workspaces(id) on delete cascade,
  user_id       uuid,
  type          text not null,
  title         text not null,
  body          text,
  link          text,
  severity      text not null default 'info',
  read_at       timestamptz,
  created_at    timestamptz not null default now()
);
create index if not exists idx_notifications_ws on public.notifications (workspace_id, created_at desc);

create table if not exists public.data_imports (
  id              uuid primary key default gen_random_uuid(),
  workspace_id    uuid not null references public.workspaces(id) on delete cascade,
  object          text not null,
  file_name       text,
  status          text not null default 'done',
  dedupe_strategy text not null default 'skip',
  total_rows      int not null default 0,
  created_rows    int not null default 0,
  updated_rows    int not null default 0,
  skipped_rows    int not null default 0,
  error_rows      int not null default 0,
  errors          jsonb not null default '[]'::jsonb,
  created_ids     jsonb not null default '[]'::jsonb,
  created_by      uuid,
  created_at      timestamptz not null default now(),
  finished_at     timestamptz
);
create index if not exists idx_imports_ws on public.data_imports (workspace_id, created_at desc);

create table if not exists public.privacy_requests (
  id               uuid primary key default gen_random_uuid(),
  workspace_id     uuid not null references public.workspaces(id) on delete cascade,
  contact_id       uuid references public.contacts(id) on delete set null,
  requester_name   text not null,
  requester_email  text,
  type             text not null check (type in ('access','correction','deletion','portability','anonymization','revoke_consent','information')),
  status           text not null default 'open' check (status in ('open','in_progress','done','rejected')),
  due_at           timestamptz,
  notes            text,
  resolved_at      timestamptz,
  created_at       timestamptz not null default now()
);
create index if not exists idx_privacy_ws on public.privacy_requests (workspace_id, status);

-- ---------------------------------------------------------------------
-- 12. RLS: isolamento por tenant em todas as novas tabelas
-- ---------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array[
    'teams','access_profiles','companies','products','pipelines','pipeline_stages','deals',
    'deal_stage_history','queues','sla_policies','tickets','ticket_events','activities',
    'automations','automation_runs','lead_scoring_models','lead_scores','custom_field_definitions',
    'audit_logs','notifications','data_imports','privacy_requests'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I on public.%I', t || '_member', t);
    execute format(
      'create policy %I on public.%I for all using (public.is_member(workspace_id)) with check (public.is_member(workspace_id))',
      t || '_member', t
    );
  end loop;
end $$;
