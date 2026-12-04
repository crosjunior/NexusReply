-- =====================================================================
-- ReplyFlow — Migration 0006: WhatsApp via Evolution API + busca de conhecimento
-- Requer a 0003_whatsapp.sql aplicada.
-- =====================================================================

-- 1. Contas de WhatsApp podem ser da Meta Cloud API ('cloud') ou da Evolution API ('evolution').
--    Para Evolution: phone_number_id = 'evo:<instanceName>' e access_token_enc = apikey criptografada.
alter table public.whatsapp_accounts add column if not exists provider text not null default 'cloud';
alter table public.whatsapp_accounts drop constraint if exists whatsapp_accounts_provider_check;
alter table public.whatsapp_accounts add constraint whatsapp_accounts_provider_check check (provider in ('cloud', 'evolution'));
alter table public.whatsapp_accounts add column if not exists instance_name text;
alter table public.whatsapp_accounts add column if not exists api_url text;

-- 2. JID do WhatsApp do contato (pode ser '...@lid' no modo de endereçamento LID do WhatsApp)
alter table public.contacts add column if not exists wa_jid text;

-- 3. Busca textual com semântica OU (plainto_tsquery exige TODAS as palavras e quase nunca
--    casa com perguntas naturais como "qual o valor do apartamento?").
create or replace function public.search_knowledge(
  p_workspace_id uuid,
  p_query text,
  p_base_ids uuid[] default null,
  p_limit int default 5
)
returns table (
  chunk_id uuid,
  document_id uuid,
  knowledge_base_id uuid,
  content text,
  metadata jsonb,
  rank float4
)
language plpgsql stable security definer set search_path = public as $$
declare
  q tsquery;
  q_text text;
begin
  q_text := replace(plainto_tsquery('portuguese', coalesce(p_query, ''))::text, ' & ', ' | ');
  if q_text is null or q_text = '' then
    return;
  end if;
  q := to_tsquery('portuguese', q_text);

  return query
    select
      c.id,
      c.document_id,
      c.knowledge_base_id,
      c.content,
      c.metadata,
      ts_rank(c.tsv, q)
    from public.knowledge_chunks c
    where c.workspace_id = p_workspace_id
      and (p_base_ids is null or c.knowledge_base_id = any(p_base_ids))
      and c.tsv @@ q
    order by 6 desc
    limit p_limit;
end;
$$;
