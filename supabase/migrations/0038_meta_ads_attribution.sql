-- =====================================================================
-- NexusReply — Migration 0038: Meta Ads, Atribuição UTM e Metas (P15)
-- 100% aditiva e idempotente. Sem CONCURRENTLY.
-- Não altera conexões Meta existentes (Instagram / WhatsApp).
-- =====================================================================

-- 1. Conexão da conta de anúncios Meta Ads (Marketing API) por workspace
create table if not exists public.meta_ad_connections (
  id                uuid primary key default gen_random_uuid(),
  workspace_id      uuid not null unique references public.workspaces(id) on delete cascade,
  ad_account_id     text not null,
  account_name      text,
  access_token_enc  text not null,
  is_active         boolean not null default true,
  last_synced_at    timestamptz,
  last_error        text,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

alter table public.meta_ad_connections enable row level security;

drop policy if exists "meta_ad_connections_member" on public.meta_ad_connections;
create policy "meta_ad_connections_member" on public.meta_ad_connections
  for all using (public.is_member(workspace_id))
  with check (public.is_member(workspace_id));

-- 2. Insights diários importados da Marketing API (campanha / conjunto)
create table if not exists public.meta_ad_insights_daily (
  id             uuid primary key default gen_random_uuid(),
  workspace_id   uuid not null references public.workspaces(id) on delete cascade,
  date_start     date not null,
  campaign_id    text not null,
  campaign_name  text not null default '',
  adset_id       text not null default '',
  adset_name     text not null default '',
  spend          numeric(14, 2) not null default 0,
  impressions    int not null default 0,
  clicks         int not null default 0,
  leads          int not null default 0,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  unique (workspace_id, date_start, campaign_id, adset_id)
);

create index if not exists idx_meta_ad_insights_ws_date
  on public.meta_ad_insights_daily (workspace_id, date_start desc);

alter table public.meta_ad_insights_daily enable row level security;

drop policy if exists "meta_ad_insights_daily_member" on public.meta_ad_insights_daily;
create policy "meta_ad_insights_daily_member" on public.meta_ad_insights_daily
  for all using (public.is_member(workspace_id))
  with check (public.is_member(workspace_id));

-- 3. Metas de marketing por período e workspace
create table if not exists public.marketing_goals (
  id                uuid primary key default gen_random_uuid(),
  workspace_id      uuid not null references public.workspaces(id) on delete cascade,
  period_start      date not null,
  period_end        date not null,
  target_leads      int,
  target_qualified  int,
  target_meetings   int,
  target_won        int,
  updated_at        timestamptz not null default now(),
  unique (workspace_id, period_start, period_end)
);

create index if not exists idx_marketing_goals_ws_period
  on public.marketing_goals (workspace_id, period_start desc, period_end desc);

alter table public.marketing_goals enable row level security;

drop policy if exists "marketing_goals_member" on public.marketing_goals;
create policy "marketing_goals_member" on public.marketing_goals
  for all using (public.is_member(workspace_id))
  with check (public.is_member(workspace_id));

-- 4. Colunas aditivas nullable de atribuição UTM / anúncio em contacts e deals
alter table public.contacts
  add column if not exists utm_source text,
  add column if not exists utm_medium text,
  add column if not exists utm_campaign text,
  add column if not exists utm_content text,
  add column if not exists ad_id text;

alter table public.deals
  add column if not exists utm_source text,
  add column if not exists utm_medium text,
  add column if not exists utm_campaign text,
  add column if not exists utm_content text,
  add column if not exists ad_id text;

create index if not exists idx_contacts_ws_utm_campaign
  on public.contacts (workspace_id, utm_campaign)
  where utm_campaign is not null;

create index if not exists idx_deals_ws_utm_campaign
  on public.deals (workspace_id, utm_campaign)
  where utm_campaign is not null;
