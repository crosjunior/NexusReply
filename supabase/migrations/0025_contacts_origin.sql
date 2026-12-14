-- =====================================================================
-- NexusReply — Migration 0025: Origem do contato (P2)
-- Adiciona coluna nullable `origin` em `public.contacts` para distinguir
-- contatos criados manualmente, por importação ou por canal (whatsapp,
-- instagram, site). Contatos legados com `origin is null` derivam de
-- `contacts.channel`. Aditiva e idempotente.
-- =====================================================================

alter table public.contacts
  add column if not exists origin text;
