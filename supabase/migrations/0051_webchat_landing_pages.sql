-- =============================================================================
-- NexusReply — Migration 0051: Exibição do Chatbot nas Landing Pages da Empresa
-- -----------------------------------------------------------------------------
-- Adiciona controle explícito por Landing Page em `public.webchat_configs`:
--   • show_on_landing_pages: liga/desliga a injeção automática do script do chat
--     nas Landing Pages da empresa (/lp/<slug>).
--   • landing_page_slugs: lista de slugs selecionados (suporta 1 ou N LPs).
-- Idempotente.
-- =============================================================================

alter table public.webchat_configs
  add column if not exists show_on_landing_pages boolean not null default false;

alter table public.webchat_configs
  add column if not exists landing_page_slugs text[] not null default '{}';

-- Backfill seguro: preserva o comportamento atual para empresas que já tinham
-- webchat ativo e ao menos 1 Landing Page publicada vinculada ao workspace.
with ws_lps as (
  select workspace_id, array_agg(slug order by slug) as slugs
  from public.cms_sites
  where workspace_id is not null
  group by workspace_id
)
update public.webchat_configs wc
set
  show_on_landing_pages = true,
  landing_page_slugs = ws_lps.slugs,
  updated_at = now()
from ws_lps
where wc.workspace_id = ws_lps.workspace_id
  and wc.is_enabled = true
  and wc.show_on_landing_pages = false
  and cardinality(wc.landing_page_slugs) = 0;

notify pgrst, 'reload schema';
