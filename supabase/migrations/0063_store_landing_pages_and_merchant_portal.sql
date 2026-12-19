-- ============================================================================
-- Migration 0063: Landing Pages de Lojistas, Coleção `lojas` enriquecida e
--                 Portal de Gestão para Lojistas (e-mail + senha)
-- ============================================================================

-- 1. Tabela de credenciais de lojistas (acesso isolado via e-mail + senha)
create table if not exists public.cms_store_merchants (
  id uuid primary key default gen_random_uuid(),
  store_item_id uuid not null references public.cms_items(id) on delete cascade,
  site_slug text not null default '',
  email text not null,
  name text,
  password_hash text not null,
  active boolean not null default true,
  last_login_at timestamptz,
  created_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists idx_cms_store_merchants_email_lower
  on public.cms_store_merchants (lower(email));

create index if not exists idx_cms_store_merchants_store_item
  on public.cms_store_merchants (store_item_id);

create index if not exists idx_cms_store_merchants_site_slug
  on public.cms_store_merchants (site_slug);

alter table public.cms_store_merchants enable row level security;

-- Sem políticas públicas: acesso exclusivo via service_role (APIs do servidor)

create or replace function public.touch_cms_store_merchants_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_cms_store_merchants_updated_at on public.cms_store_merchants;
create trigger trg_cms_store_merchants_updated_at
  before update on public.cms_store_merchants
  for each row
  execute function public.touch_cms_store_merchants_updated_at();

-- 2. Atualiza definição da coleção `lojas` com campos completos da Landing Page
update public.cms_collections
set
  description = 'Lojas, quiosques, salas e operações exibidas nos diretórios e landing pages personalizadas das páginas.',
  fields = $fields$[
    {
      "key": "slug",
      "type": "text",
      "label": "Slug da URL personalizada",
      "width": "half",
      "help": "Gerado automaticamente a partir do nome. Ex.: minha-loja → /lp/<site>/lojas/minha-loja"
    },
    {
      "key": "lp_ativa",
      "type": "boolean",
      "label": "Landing Page da loja ativa",
      "width": "half",
      "help": "Desativada por padrão. Quando ativa, o card da loja no diretório fica clicável e abre a landing page exclusiva."
    },
    {
      "key": "tipo",
      "type": "select",
      "label": "Tipo",
      "width": "half",
      "options": ["Loja", "Quiosque", "Sala", "Âncora", "Serviço"]
    },
    {
      "key": "numero",
      "type": "text",
      "label": "Número / unidade",
      "width": "half"
    },
    {
      "key": "piso",
      "type": "text",
      "label": "Piso / andar",
      "width": "half",
      "options": ["Térreo", "1º piso", "2º piso", "3º piso", "G1", "G2"]
    },
    {
      "key": "horario",
      "type": "text",
      "label": "Horário de funcionamento",
      "width": "half",
      "help": "Ex.: Seg. a sáb. 10h às 22h · Dom. 12h às 20h"
    },
    {
      "key": "segmento",
      "type": "text",
      "label": "Segmento (texto livre)",
      "help": "Ex.: Moda feminina, Perfumaria e cosméticos, Gastronomia"
    },
    {
      "key": "descricao",
      "type": "textarea",
      "label": "Descrição da loja",
      "help": "Apresentação completa exibida na landing page personalizada da loja."
    },
    {
      "key": "logo",
      "type": "image",
      "label": "Logo em destaque"
    },
    {
      "key": "banner",
      "type": "image",
      "label": "Banner da Landing Page",
      "help": "Imagem horizontal de capa exibida no topo (Hero) da landing page da loja."
    },
    {
      "key": "imagem",
      "type": "image",
      "label": "Foto da fachada / card do diretório"
    },
    {
      "key": "whatsapp",
      "type": "text",
      "label": "WhatsApp",
      "width": "half",
      "help": "Ex.: (13) 99999-9999"
    },
    {
      "key": "telefone",
      "type": "text",
      "label": "Telefone",
      "width": "half"
    },
    {
      "key": "email",
      "type": "text",
      "label": "E-mail",
      "width": "half"
    },
    {
      "key": "site",
      "type": "url",
      "label": "Site / Link personalizado",
      "width": "half"
    },
    {
      "key": "instagram",
      "type": "url",
      "label": "Instagram",
      "width": "half"
    },
    {
      "key": "facebook",
      "type": "url",
      "label": "Facebook",
      "width": "half"
    },
    {
      "key": "tiktok",
      "type": "url",
      "label": "TikTok",
      "width": "half"
    },
    {
      "key": "youtube",
      "type": "url",
      "label": "YouTube",
      "width": "half"
    },
    {
      "key": "outras_unidades",
      "type": "repeater",
      "label": "Outras unidades",
      "help": "Informe outras filiais ou unidades da marca, se houver.",
      "fields": [
        { "key": "nome", "type": "text", "label": "Nome da unidade", "width": "half" },
        { "key": "telefone", "type": "text", "label": "Telefone / WhatsApp", "width": "half" },
        { "key": "endereco", "type": "text", "label": "Endereço completo" },
        { "key": "link", "type": "url", "label": "Link (mapa ou site)" }
      ]
    },
    {
      "key": "ofertas",
      "type": "repeater",
      "label": "Ofertas, Promoções e Cupons (até 8 cards)",
      "help": "Crie até 8 cards com imagem 1:1 (1080×1080), descrição de até 400 caracteres e link personalizado.",
      "fields": [
        { "key": "titulo", "type": "text", "label": "Título da oferta / cupom", "width": "half" },
        { "key": "badge", "type": "text", "label": "Etiqueta (ex.: 20% OFF, Cupom)", "width": "half" },
        { "key": "descricao", "type": "textarea", "label": "Descrição (máx. 400 caracteres)" },
        { "key": "imagem", "type": "image", "label": "Imagem 1:1 (1080×1080)" },
        { "key": "link", "type": "url", "label": "Link personalizado", "width": "half" },
        { "key": "cta_texto", "type": "text", "label": "Texto do botão (ex.: Resgatar cupom)", "width": "half" }
      ]
    }
  ]$fields$::jsonb,
  updated_at = now()
where key = 'lojas';

-- 3. Backfill idempotente de `slug` e `lp_ativa = false` nos itens existentes de `lojas`
with base as (
  select
    id,
    sites,
    coalesce(data, '{}'::jsonb) as cur_data,
    coalesce(
      nullif(trim(data->>'slug'), ''),
      nullif(
        trim(both '-' from regexp_replace(
          lower(translate(
            coalesce(title, 'loja'),
            'áàâãäéèêëíìîïóòôõöúùûüçñÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑ',
            'aaaaaeeeeiiiiooooouuuucnAAAAAEEEEIIIIOOOOOUUUUCN'
          )),
          '[^a-z0-9]+', '-', 'g'
        )),
        ''
      ),
      'loja'
    ) as raw_slug,
    created_at
  from public.cms_items
  where collection = 'lojas'
),
numbered as (
  select
    id,
    cur_data,
    case
      when row_number() over (partition by sites, raw_slug order by created_at asc, id asc) = 1
        then raw_slug
      else raw_slug || '-' || (row_number() over (partition by sites, raw_slug order by created_at asc, id asc))::text
    end as final_slug
  from base
)
update public.cms_items t
set data = jsonb_set(
  case when not (n.cur_data ? 'lp_ativa') then jsonb_set(n.cur_data, '{lp_ativa}', 'false'::jsonb, true) else n.cur_data end,
  '{slug}',
  to_jsonb(n.final_slug),
  true
)
from numbered n
where t.id = n.id
  and (
    not (n.cur_data ? 'lp_ativa')
    or coalesce(trim(n.cur_data->>'slug'), '') = ''
  );

-- 4. Correção dos `diferenciais` do Villamar caso os 9 valores institucionais sem imagem
--    tenham sido vinculados ao site `villamar` junto com as 6 razões oficiais
do $$
begin
  if exists (
    select 1
    from public.cms_items
    where collection = 'diferenciais'
      and 'villamar' = any(sites)
      and coalesce(data->>'imagem', '') like '%motivo-%'
  ) then
    update public.cms_items
    set sites = array_remove(sites, 'villamar')
    where collection = 'diferenciais'
      and 'villamar' = any(sites)
      and coalesce(trim(data->>'imagem'), '') = ''
      and title in (
        'Foco no cliente',
        'Integridade',
        'Comprometimento de dono',
        'Melhoria contínua',
        'Agilidade',
        'Resultado',
        'Qualidade',
        'Respeito',
        'Legado'
      );
  end if;
end;
$$;
