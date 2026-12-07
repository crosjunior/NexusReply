-- =====================================================================
-- NexusReply — Migration 0011: Catálogo Genérico de Produtos & Serviços
-- Suporta qualquer modelo de negócio (lojas/imóveis, SaaS, varejo,
-- serviços, assinaturas) em uma única tabela enxuta sem JOINs extras,
-- com atributos estruturados em JSONB + busca indexada por trigram.
-- =====================================================================

create extension if not exists pg_trgm;

alter table public.products
  add column if not exists availability_status text not null default 'available'
    check (availability_status in ('available','negotiating','sold','reserved','unavailable'));

alter table public.products
  add column if not exists offer_type text not null default 'sale'
    check (offer_type in ('sale','rent','subscription','service','other'));

alter table public.products
  add column if not exists subcategory text;

alter table public.products
  add column if not exists location text;

alter table public.products
  add column if not exists tags text[] not null default '{}';

alter table public.products
  add column if not exists attributes jsonb not null default '{}'::jsonb;

alter table public.products
  add column if not exists search_text text;

create index if not exists idx_products_ws_avail
  on public.products (workspace_id, availability_status, category);

create unique index if not exists idx_products_ws_sku_uniq
  on public.products (workspace_id, sku)
  where sku is not null;

create index if not exists idx_products_attrs_gin
  on public.products using gin (attributes jsonb_path_ops);

create index if not exists idx_products_search_trgm
  on public.products using gin (search_text gin_trgm_ops);
