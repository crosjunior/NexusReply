-- =============================================================================
-- NexusReply — Migration 0017: Plataforma Unificada (CMS + Agentes + Webhook)
-- -----------------------------------------------------------------------------
-- Organização = workspaces (organizacao_id ⇒ workspace_id em todas as tabelas).
-- Fonte única para Landing Pages + Agentes, com permissão por empreendimento,
-- rastreamento de links (ROI), webhooks de sincronização e observabilidade.
-- Idempotente: pode ser executada mais de uma vez com segurança.
-- =============================================================================

create extension if not exists vector with schema extensions;

-- -----------------------------------------------------------------------------
-- A. Governança e permissões do CMS (extensão da tabela de membros existente)
-- -----------------------------------------------------------------------------
alter table public.workspace_members
  add column if not exists cms_papel text
    check (cms_papel is null or cms_papel in ('admin_geral', 'gestor_unidade', 'editor_conteudo'));
alter table public.workspace_members
  add column if not exists empreendimentos_permitidos uuid[] not null default '{}';

-- -----------------------------------------------------------------------------
-- B. Empreendimentos (configuração geral da unidade)
-- -----------------------------------------------------------------------------
create table if not exists public.empreendimentos (
  id                          uuid primary key default gen_random_uuid(),
  workspace_id                uuid not null references public.workspaces(id) on delete cascade,
  nome                        text not null,
  apelidos_unidade            text[] not null default '{}',
  slug                        text not null,
  tipo_negocio                text not null default 'shopping',
  dominio_ou_rota_lp          text,
  identidade_lp               jsonb not null default '{}'::jsonb,
  contatos                    jsonb not null default '{}'::jsonb,
  horarios_padrao             jsonb not null default '[]'::jsonb,
  horarios_especiais          jsonb not null default '[]'::jsonb,
  estacionamento_e_acesso     text,
  servicos_e_facilidades      text[] not null default '{}',
  links_fallback              jsonb not null default '{}'::jsonb,
  base_conhecimento_padrao_id uuid references public.knowledge_bases(id) on delete set null,
  agente_customizado_id       uuid references public.ai_agents(id) on delete set null,
  ordem                       int not null default 0,
  cache_version               bigint not null default 0,
  ativo                       boolean not null default true,
  criado_em                   timestamptz not null default now(),
  atualizado_em               timestamptz not null default now()
);
create unique index if not exists uq_empreendimentos_slug on public.empreendimentos (slug);
create index if not exists idx_empreendimentos_ws on public.empreendimentos (workspace_id, ativo, ordem);

-- Toda alteração direta na unidade invalida o cache (app e worker).
create or replace function public.cms_touch_empreendimento()
returns trigger language plpgsql as $$
begin
  new.cache_version := coalesce(old.cache_version, 0) + 1;
  new.atualizado_em := now();
  return new;
end $$;

drop trigger if exists trg_empreendimentos_touch on public.empreendimentos;
create trigger trg_empreendimentos_touch
  before update on public.empreendimentos
  for each row execute function public.cms_touch_empreendimento();

-- Qualquer gravação em coleções filhas incrementa cache_version da unidade.
create or replace function public.cms_bump_cache_version()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_emp uuid;
begin
  if tg_op = 'DELETE' then
    v_emp := old.empreendimento_id;
  else
    v_emp := new.empreendimento_id;
  end if;
  if v_emp is not null then
    update public.empreendimentos set cache_version = cache_version + 1 where id = v_emp;
  end if;
  if tg_op = 'UPDATE' and old.empreendimento_id is distinct from new.empreendimento_id and old.empreendimento_id is not null then
    update public.empreendimentos set cache_version = cache_version + 1 where id = old.empreendimento_id;
  end if;
  return null;
end $$;

-- -----------------------------------------------------------------------------
-- Coleções do CMS das Landing Pages (fonte única para LP + Agente)
-- -----------------------------------------------------------------------------
create table if not exists public.lp_banners_carrossel (
  id                  uuid primary key default gen_random_uuid(),
  workspace_id        uuid not null references public.workspaces(id) on delete cascade,
  empreendimento_id   uuid not null references public.empreendimentos(id) on delete cascade,
  local_exibicao      text not null default 'hero_carrossel'
    check (local_exibicao in ('hero_carrossel', 'banner_meio', 'carrossel_destaques')),
  ordem               int not null default 0,
  titulo              text,
  subtitulo           text,
  texto_apoio         text,
  imagem_desktop_url  text,
  imagem_mobile_url   text,
  video_url           text,
  cta_texto           text,
  cta_url             text,
  data_inicio         date,
  data_fim            date,
  visivel_para_agente boolean not null default true,
  ativo               boolean not null default true,
  atualizado_em       timestamptz not null default now()
);
create index if not exists idx_lp_banners_emp on public.lp_banners_carrossel (empreendimento_id, ativo, local_exibicao, ordem);

create table if not exists public.lp_blocos_conteudo (
  id                  uuid primary key default gen_random_uuid(),
  workspace_id        uuid not null references public.workspaces(id) on delete cascade,
  empreendimento_id   uuid not null references public.empreendimentos(id) on delete cascade,
  secao_chave         text not null,
  ordem               int not null default 0,
  tipo_bloco          text not null default 'texto_rico'
    check (tipo_bloco in ('texto_rico', 'lista_topicos', 'video_destaque', 'galeria_imagens', 'links_uteis')),
  titulo              text,
  conteudo_texto      text,
  topicos             jsonb not null default '[]'::jsonb,
  midias              jsonb not null default '[]'::jsonb,
  links               jsonb not null default '[]'::jsonb,
  visivel_para_agente boolean not null default true,
  ativo               boolean not null default true,
  atualizado_em       timestamptz not null default now()
);
create index if not exists idx_lp_blocos_emp on public.lp_blocos_conteudo (empreendimento_id, ativo, ordem);

create table if not exists public.diretorio_itens (
  id                   uuid primary key default gen_random_uuid(),
  workspace_id         uuid not null references public.workspaces(id) on delete cascade,
  empreendimento_id    uuid not null references public.empreendimentos(id) on delete cascade,
  nome                 text not null,
  categoria            text,
  subcategoria         text,
  apelidos_busca       text[] not null default '{}',
  palavras_chave       text[] not null default '{}',
  termos_busca         text,
  localizacao          text,
  descricao_curta      text,
  horario_especifico   text,
  telefone_whatsapp    text,
  site_ou_instagram    text,
  logo_url             text,
  destaque_lp          boolean not null default false,
  origem_dados         text not null default 'manual' check (origem_dados in ('manual', 'webhook', 'api', 'importador')),
  integracao_id        uuid,
  external_id          text,
  ultima_sincronizacao timestamptz,
  ativo                boolean not null default true,
  atualizado_em        timestamptz not null default now()
);
create index if not exists idx_diretorio_emp on public.diretorio_itens (empreendimento_id, ativo);

create table if not exists public.agenda_eventos (
  id                         uuid primary key default gen_random_uuid(),
  workspace_id               uuid not null references public.workspaces(id) on delete cascade,
  empreendimento_id          uuid not null references public.empreendimentos(id) on delete cascade,
  titulo                     text not null,
  categoria                  text,
  descricao_curta            text,
  local_interno              text,
  data_inicio                date not null,
  data_fim                   date not null,
  horarios_texto             text,
  gratuito                   boolean not null default true,
  valor_ou_regra             text,
  link_detalhes_ou_inscricao text,
  imagem_url                 text,
  video_url                  text,
  origem_dados               text not null default 'manual' check (origem_dados in ('manual', 'webhook', 'api', 'importador')),
  integracao_id              uuid,
  external_id                text,
  ultima_sincronizacao       timestamptz,
  ativo                      boolean not null default true,
  atualizado_em              timestamptz not null default now(),
  constraint chk_agenda_datas check (data_fim >= data_inicio)
);
create index if not exists idx_agenda_emp_fim on public.agenda_eventos (empreendimento_id, ativo, data_fim);

create table if not exists public.campanhas_ofertas (
  id                   uuid primary key default gen_random_uuid(),
  workspace_id         uuid not null references public.workspaces(id) on delete cascade,
  empreendimento_id    uuid not null references public.empreendimentos(id) on delete cascade,
  titulo               text not null,
  item_relacionado_id  uuid references public.diretorio_itens(id) on delete set null,
  descricao            text,
  regras_principais    text,
  data_inicio          date not null,
  data_fim             date not null,
  link_regulamento     text,
  imagem_url           text,
  origem_dados         text not null default 'manual' check (origem_dados in ('manual', 'webhook', 'api', 'importador')),
  integracao_id        uuid,
  external_id          text,
  ultima_sincronizacao timestamptz,
  ativo                boolean not null default true,
  atualizado_em        timestamptz not null default now(),
  constraint chk_campanhas_datas check (data_fim >= data_inicio)
);
create index if not exists idx_campanhas_emp_fim on public.campanhas_ofertas (empreendimento_id, ativo, data_fim);

create table if not exists public.programacao_dinamica (
  id                   uuid primary key default gen_random_uuid(),
  workspace_id         uuid not null references public.workspaces(id) on delete cascade,
  empreendimento_id    uuid not null references public.empreendimentos(id) on delete cascade,
  tipo_programacao     text not null default 'cinema',
  titulo               text not null,
  categoria_genero     text,
  classificacao        text,
  descricao_curta      text,
  horarios_sessoes     jsonb not null default '[]'::jsonb,
  link_externo         text,
  imagem_url           text,
  video_trailer_url    text,
  data_inicio          date not null,
  data_fim             date not null,
  origem_dados         text not null default 'manual' check (origem_dados in ('manual', 'webhook', 'api', 'importador')),
  integracao_id        uuid,
  external_id          text,
  ultima_sincronizacao timestamptz,
  ativo                boolean not null default true,
  atualizado_em        timestamptz not null default now(),
  constraint chk_programacao_datas check (data_fim >= data_inicio)
);
create index if not exists idx_programacao_emp_fim on public.programacao_dinamica (empreendimento_id, ativo, data_fim);

-- Upsert por external_id dentro de cada integração (NULLs não conflitam: itens manuais livres).
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'uq_diretorio_integracao_ext') then
    alter table public.diretorio_itens add constraint uq_diretorio_integracao_ext unique (integracao_id, external_id);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'uq_agenda_integracao_ext') then
    alter table public.agenda_eventos add constraint uq_agenda_integracao_ext unique (integracao_id, external_id);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'uq_campanhas_integracao_ext') then
    alter table public.campanhas_ofertas add constraint uq_campanhas_integracao_ext unique (integracao_id, external_id);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'uq_programacao_integracao_ext') then
    alter table public.programacao_dinamica add constraint uq_programacao_integracao_ext unique (integracao_id, external_id);
  end if;
end $$;

-- Triggers de invalidação de cache nas coleções
do $$
declare
  t text;
begin
  foreach t in array array['lp_banners_carrossel', 'lp_blocos_conteudo', 'diretorio_itens', 'agenda_eventos', 'campanhas_ofertas', 'programacao_dinamica']
  loop
    execute format('drop trigger if exists trg_%s_cache on public.%I', t, t);
    execute format(
      'create trigger trg_%s_cache after insert or update or delete on public.%I for each row execute function public.cms_bump_cache_version()',
      t, t
    );
  end loop;
end $$;

-- -----------------------------------------------------------------------------
-- C. Bases de Conhecimento (escopo + teto de 30 documentos + hash/embedding)
-- -----------------------------------------------------------------------------
alter table public.knowledge_bases
  add column if not exists escopo text not null default 'global'
    check (escopo in ('global', 'empreendimento', 'sazonal'));
alter table public.knowledge_bases
  add column if not exists empreendimento_id uuid references public.empreendimentos(id) on delete set null;
alter table public.knowledge_bases
  add column if not exists max_documentos int not null default 30 check (max_documentos between 1 and 30);
create index if not exists idx_knowledge_bases_emp on public.knowledge_bases (workspace_id, escopo, empreendimento_id);

alter table public.knowledge_chunks add column if not exists hash_conteudo text;
alter table public.knowledge_chunks add column if not exists perguntas_tipicas text[] not null default '{}';
alter table public.knowledge_chunks add column if not exists tags text[] not null default '{}';
alter table public.knowledge_chunks add column if not exists embedding extensions.vector(768);
create index if not exists idx_knowledge_chunks_hash on public.knowledge_chunks (document_id, hash_conteudo);
create index if not exists idx_knowledge_chunks_embedding
  on public.knowledge_chunks using hnsw (embedding extensions.vector_cosine_ops);

-- Trava de governança: máximo de documentos por base (padrão 30).
create or replace function public.enforce_knowledge_documents_limit()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_max int;
  v_count int;
begin
  select coalesce(max_documentos, 30) into v_max from public.knowledge_bases where id = new.knowledge_base_id;
  select count(*) into v_count from public.knowledge_documents where knowledge_base_id = new.knowledge_base_id;
  if v_count >= coalesce(v_max, 30) then
    raise exception 'Limite de % documentos por base de conhecimento atingido.', coalesce(v_max, 30)
      using errcode = 'P0001';
  end if;
  return new;
end $$;

drop trigger if exists trg_knowledge_documents_limit on public.knowledge_documents;
create trigger trg_knowledge_documents_limit
  before insert on public.knowledge_documents
  for each row execute function public.enforce_knowledge_documents_limit();

-- Busca híbrida (palavras-chave OR + vetorial) com Reciprocal Rank Fusion.
create or replace function public.search_knowledge_hybrid(
  p_workspace_id    uuid,
  p_query           text,
  p_base_ids        uuid[],
  p_query_embedding extensions.vector(768) default null,
  p_limit           int default 5
)
returns table (
  chunk_id          uuid,
  document_id       uuid,
  knowledge_base_id uuid,
  content           text,
  metadata          jsonb,
  rank              float4
)
language sql stable security definer set search_path = public, extensions as $$
  with q as (
    select nullif(replace(plainto_tsquery('portuguese', p_query)::text, '&', '|'), '') as tq
  ),
  kw as (
    select c.id, ts_rank(c.tsv, to_tsquery('portuguese', q.tq)) as r
    from public.knowledge_chunks c, q
    where q.tq is not null
      and c.workspace_id = p_workspace_id
      and c.knowledge_base_id = any(p_base_ids)
      and c.tsv @@ to_tsquery('portuguese', q.tq)
    order by r desc
    limit greatest(p_limit, 1) * 4
  ),
  vec as (
    select c.id, 1 - (c.embedding <=> p_query_embedding) as r
    from public.knowledge_chunks c
    where p_query_embedding is not null
      and c.embedding is not null
      and c.workspace_id = p_workspace_id
      and c.knowledge_base_id = any(p_base_ids)
    order by c.embedding <=> p_query_embedding
    limit greatest(p_limit, 1) * 4
  ),
  ranked as (
    select id, 1.0 / (60 + row_number() over (order by r desc)) as score from kw
    union all
    select id, 1.0 / (60 + row_number() over (order by r desc)) as score from vec
  ),
  fused as (
    select id, sum(score) as score from ranked group by id
  )
  select c.id, c.document_id, c.knowledge_base_id, c.content, c.metadata, f.score::float4
  from fused f
  join public.knowledge_chunks c on c.id = f.id
  order by f.score desc
  limit greatest(p_limit, 1);
$$;

-- -----------------------------------------------------------------------------
-- D. Rastreamento e persistência de links (prova de ROI)
-- -----------------------------------------------------------------------------
create table if not exists public.links_rastreaveis (
  id                   uuid primary key default gen_random_uuid(),
  codigo_curto         text not null unique,
  workspace_id         uuid not null references public.workspaces(id) on delete cascade,
  empreendimento_id    uuid references public.empreendimentos(id) on delete cascade,
  url_destino_original text not null,
  origem_tipo          text not null default 'faq'
    check (origem_tipo in ('evento', 'campanha', 'programacao', 'banner', 'diretorio', 'fallback', 'faq')),
  origem_id            text,
  utm_source           text not null default 'agente_ia',
  utm_medium           text not null default 'whatsapp',
  utm_campaign         text,
  total_envios         bigint not null default 0,
  total_cliques        bigint not null default 0,
  criado_em            timestamptz not null default now()
);
create unique index if not exists uq_links_reuso on public.links_rastreaveis (
  workspace_id, coalesce(empreendimento_id, '00000000-0000-0000-0000-000000000000'::uuid),
  url_destino_original, origem_tipo, coalesce(origem_id, ''), utm_medium
);
create index if not exists idx_links_emp on public.links_rastreaveis (empreendimento_id, origem_tipo);

create table if not exists public.eventos_cliques_links (
  id                 uuid primary key default gen_random_uuid(),
  link_rastreavel_id uuid not null references public.links_rastreaveis(id) on delete cascade,
  workspace_id       uuid not null references public.workspaces(id) on delete cascade,
  empreendimento_id  uuid,
  sessao_id          text,
  canal              text,
  user_agent_resumo  text,
  clicado_em         timestamptz not null default now()
);
create index if not exists idx_cliques_emp_data on public.eventos_cliques_links (empreendimento_id, clicado_em desc);

-- Agregado diário (consultas de 30 dias baratas, sem varrer eventos brutos)
create table if not exists public.links_metricas_diarias (
  link_rastreavel_id uuid not null references public.links_rastreaveis(id) on delete cascade,
  dia                date not null,
  workspace_id       uuid not null references public.workspaces(id) on delete cascade,
  empreendimento_id  uuid,
  origem_tipo        text not null,
  envios             int not null default 0,
  cliques            int not null default 0,
  primary key (link_rastreavel_id, dia)
);
create index if not exists idx_links_metricas_emp_dia on public.links_metricas_diarias (empreendimento_id, dia desc);

create or replace function public.registrar_envio_link(p_link_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v public.links_rastreaveis%rowtype;
begin
  update public.links_rastreaveis set total_envios = total_envios + 1 where id = p_link_id returning * into v;
  if not found then return; end if;
  insert into public.links_metricas_diarias (link_rastreavel_id, dia, workspace_id, empreendimento_id, origem_tipo, envios, cliques)
  values (v.id, (now() at time zone 'America/Sao_Paulo')::date, v.workspace_id, v.empreendimento_id, v.origem_tipo, 1, 0)
  on conflict (link_rastreavel_id, dia) do update set envios = public.links_metricas_diarias.envios + 1;
end $$;

create or replace function public.registrar_clique_link(
  p_link_id uuid,
  p_canal text default null,
  p_user_agent text default null,
  p_sessao_id text default null
)
returns void language plpgsql security definer set search_path = public as $$
declare
  v public.links_rastreaveis%rowtype;
begin
  update public.links_rastreaveis set total_cliques = total_cliques + 1 where id = p_link_id returning * into v;
  if not found then return; end if;
  insert into public.eventos_cliques_links (link_rastreavel_id, workspace_id, empreendimento_id, sessao_id, canal, user_agent_resumo)
  values (v.id, v.workspace_id, v.empreendimento_id, p_sessao_id, coalesce(p_canal, v.utm_medium), left(p_user_agent, 160));
  insert into public.links_metricas_diarias (link_rastreavel_id, dia, workspace_id, empreendimento_id, origem_tipo, envios, cliques)
  values (v.id, (now() at time zone 'America/Sao_Paulo')::date, v.workspace_id, v.empreendimento_id, v.origem_tipo, 0, 1)
  on conflict (link_rastreavel_id, dia) do update set cliques = public.links_metricas_diarias.cliques + 1;
end $$;

-- -----------------------------------------------------------------------------
-- E. Integrações automáticas e perfis de agentes
-- -----------------------------------------------------------------------------
create table if not exists public.integracoes_sync (
  id                    uuid primary key default gen_random_uuid(),
  workspace_id          uuid not null references public.workspaces(id) on delete cascade,
  empreendimento_id     uuid not null references public.empreendimentos(id) on delete cascade,
  nome                  text not null,
  colecao_destino       text not null
    check (colecao_destino in ('programacao_dinamica', 'agenda_eventos', 'campanhas_ofertas', 'diretorio_itens')),
  modo                  text not null default 'webhook_inbound' check (modo in ('webhook_inbound', 'api_polling')),
  url_polling           text,
  webhook_secret_hash   text,
  webhook_secret_prefixo text,
  ultimo_status         text,
  ultimo_erro           text,
  ultimo_resumo         jsonb,
  ultima_execucao       timestamptz,
  ativo                 boolean not null default true,
  criado_em             timestamptz not null default now(),
  atualizado_em         timestamptz not null default now()
);
create index if not exists idx_integracoes_emp on public.integracoes_sync (empreendimento_id);

create table if not exists public.integracoes_sync_execucoes (
  id              uuid primary key default gen_random_uuid(),
  integracao_id   uuid not null references public.integracoes_sync(id) on delete cascade,
  workspace_id    uuid not null references public.workspaces(id) on delete cascade,
  idempotency_key text,
  status_http     int not null,
  resposta        jsonb not null default '{}'::jsonb,
  criado_em       timestamptz not null default now()
);
create unique index if not exists uq_integracoes_exec_idem
  on public.integracoes_sync_execucoes (integracao_id, idempotency_key)
  where idempotency_key is not null;
create index if not exists idx_integracoes_exec_data on public.integracoes_sync_execucoes (integracao_id, criado_em desc);

-- agentes_perfis ⇒ extensão de ai_agents (prompt = instructions, bases = knowledge_base_ids)
alter table public.ai_agents
  add column if not exists papel text
    check (papel is null or papel in ('orquestrador', 'atendimento_unidade', 'especialista_intencao'));
alter table public.ai_agents add column if not exists intencoes_atendidas text[] not null default '{}';
alter table public.ai_agents add column if not exists modelo_ia text;

-- Memória da unidade ativa na conversa (roteamento multi-unidade sem contaminação)
alter table public.conversations
  add column if not exists empreendimento_id uuid references public.empreendimentos(id) on delete set null;

-- -----------------------------------------------------------------------------
-- 5. Observabilidade estruturada por atendimento
-- -----------------------------------------------------------------------------
create table if not exists public.atendimento_logs (
  id                       uuid primary key default gen_random_uuid(),
  workspace_id             uuid not null references public.workspaces(id) on delete cascade,
  empreendimento_id        uuid,
  conversation_id          uuid,
  canal                    text,
  agente_executado         text,
  houve_delegacao          boolean not null default false,
  intencao                 text,
  colecoes_consultadas     text[] not null default '{}',
  bases_consultadas        uuid[] not null default '{}',
  links_rastreados_gerados int not null default 0,
  cache_hit                boolean not null default false,
  modelo_utilizado         text,
  tokens_entrada           int not null default 0,
  tokens_saida             int not null default 0,
  latencia_ms              int not null default 0,
  simulacao                boolean not null default false,
  criado_em                timestamptz not null default now()
);
create index if not exists idx_atendimento_logs_ws_data on public.atendimento_logs (workspace_id, criado_em desc);
create index if not exists idx_atendimento_logs_emp_data on public.atendimento_logs (empreendimento_id, criado_em desc);

-- -----------------------------------------------------------------------------
-- RLS: membros do workspace (o backend aplica a permissão por empreendimento)
-- -----------------------------------------------------------------------------
do $$
declare
  t text;
begin
  foreach t in array array[
    'empreendimentos', 'lp_banners_carrossel', 'lp_blocos_conteudo', 'diretorio_itens', 'agenda_eventos',
    'campanhas_ofertas', 'programacao_dinamica', 'links_rastreaveis', 'eventos_cliques_links',
    'links_metricas_diarias', 'integracoes_sync', 'integracoes_sync_execucoes', 'atendimento_logs'
  ]
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I on public.%I', t || '_member', t);
    execute format(
      'create policy %I on public.%I for all using (public.is_member(workspace_id)) with check (public.is_member(workspace_id))',
      t || '_member', t
    );
  end loop;
end $$;
