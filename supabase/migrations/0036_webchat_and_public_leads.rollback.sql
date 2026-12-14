-- =====================================================================
-- Rollback da Migration 0036: Webchat do Site, Ponte WhatsApp e API de Leads (P12)
-- Atenção: restaura CHECK constraints apenas se não houver registros com channel='site'.
-- =====================================================================

drop function if exists public.consume_public_rate(text, int);
drop table if exists public.public_rate_buckets;

drop policy if exists "site_whatsapp_bridges_member" on public.site_whatsapp_bridges;
drop table if exists public.site_whatsapp_bridges;

drop policy if exists "webchat_configs_member" on public.webchat_configs;
drop table if exists public.webchat_configs;

drop policy if exists "workspace_public_keys_member" on public.workspace_public_keys;
drop table if exists public.workspace_public_keys;

-- Só restaura CHECKs se não existirem linhas com channel = 'site'
do $$
begin
  if not exists (select 1 from public.conversations where channel = 'site') then
    alter table public.conversations drop constraint if exists conversations_channel_check;
    alter table public.conversations
      add constraint conversations_channel_check
      check (channel in ('instagram', 'whatsapp'));
  end if;

  if not exists (select 1 from public.contacts where channel = 'site') then
    alter table public.contacts drop constraint if exists contacts_channel_check;
    alter table public.contacts
      add constraint contacts_channel_check
      check (channel in ('instagram', 'whatsapp', 'manual'));
  end if;
end;
$$;
