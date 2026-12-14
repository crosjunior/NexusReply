-- Rollback da Migration 0038: Meta Ads, Atribuição UTM e Metas (P15)

drop index if exists public.idx_deals_ws_utm_campaign;
drop index if exists public.idx_contacts_ws_utm_campaign;

alter table public.deals
  drop column if exists ad_id,
  drop column if exists utm_content,
  drop column if exists utm_campaign,
  drop column if exists utm_medium,
  drop column if exists utm_source;

alter table public.contacts
  drop column if exists ad_id,
  drop column if exists utm_content,
  drop column if exists utm_campaign,
  drop column if exists utm_medium,
  drop column if exists utm_source;

drop table if exists public.marketing_goals;
drop table if exists public.meta_ad_insights_daily;
drop table if exists public.meta_ad_connections;
