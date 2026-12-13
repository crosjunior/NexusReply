# Relatório de Reconhecimento — Fluxo de Atendimento, CRM Automático, Controle Bot/Humano, Agrupamento/Áudio e Instagram IA

**Escopo:** Fase 0 (somente leitura) — Pacotes **P2, P3, P4 e P5** + análise transversal de configuração por workspace, fila de jobs/worker, schema, latência de webhooks e detecção de eco.  
**Branch:** `evolucao/integracao`  
**Princípio multiempresa:** Todo recurso, chave de feature flag, regra de negócio e configuração deve ser isolado por `workspace_id`, sem IDs, nomes ou regras fixas de cliente específico.

---

## Parte I — Análise Transversal

### (a) Configuração por workspace, helper único de Feature Flags e UI de toggles

#### 1. Mecanismo existente
- A tabela `public.workspaces` possui a coluna `settings jsonb not null default '{}'::jsonb` (`supabase/migrations/0010_crm_omnichannel.sql:44`).
- Chaves já armazenadas em `workspaces.settings`:
  - `business_hours` (`days`, `start`, `end`, `holidays`): gravada em `src/app/app/company/actions.ts:118-136`, editada em `src/components/company/CompanyAdminManager.tsx:288-292`, lida em `src/lib/crm/defaults.ts:103-112` e `src/lib/crm/tickets-server.ts:39`.
  - `channel_routing` (`Record<accountId, { area, areas, queue_id, agent_id }>`): gravada em `src/app/app/settings/routing-actions.ts:26-47`, lida em `src/lib/crm/areas.ts:118-130`, `src/app/app/settings/page.tsx:71-100` e `src/lib/runtime/process-event.ts:275-276, 439-440`.
- Como `workspaces.settings` é lido e cacheado hoje:
  - **Sessão autenticada (RSC / Server Actions):** `getSessionContext()` (`src/lib/supabase/server.ts:48-259`) usa `React.cache(...)` (deduplicado por request) + `workspaceMemberCache` (`TtlCache` de `60_000` ms em `src/lib/cache/server-ttl.ts:81`), que é invalidado via `invalidateWorkspaceCache(workspaceId)` (`src/lib/cache/server-ttl.ts:86-90`) ao salvar perfil/expediente/roteamento. Expõe `session.settings` em `src/lib/supabase/server.ts:253` e `ctx.settings` em `src/lib/crm/context.ts:41`.
  - **Runtime de webhooks (sem sessão):** `loadWorkspaceSettings(workspaceId)` em `src/lib/runtime/process-event.ts:30-38` mantém um `Map` local (`wsSettingsCache`) com TTL de `15_000` ms, **sem** invalidação compartilhada com `server-ttl.ts`.

#### 2. Proposta de helper único de Feature Flags por workspace
- **Arquivo novo proposto:** `src/lib/workspace/features.ts` (com definições/tipos puros exportáveis ou em `src/lib/workspace/feature-keys.ts` para uso seguro tanto em Client Components quanto no worker Node sem conflito com `"server-only"`).
- **Estrutura em `workspaces.settings`:**
  ```jsonc
  {
    "business_hours": { ... },
    "channel_routing": { ... },
    "features": {
      "auto_deal_from_conversation": false,
      "bot_control_v2": false,
      "optout_lgpd": false,
      "message_batching": false,
      "audio_transcription": false,
      "instagram_ai_agent": false
    },
    "feature_config": {
      "auto_deal_pipeline_id": null,
      "bot_pause_hours": 12,
      "optout_keywords": ["SAIR", "PARAR", "CANCELAR", "NÃO QUERO MAIS RECEBER"],
      "message_batching_delay_sec": 8,
      "message_batching_max_sec": 30
    }
  }
  ```
- **Assinatura proposta:**
  - `export type WorkspaceFeatureKey = "auto_deal_from_conversation" | "bot_control_v2" | "optout_lgpd" | "message_batching" | "audio_transcription" | "instagram_ai_agent" | ...`
  - `export function isFeatureEnabled(settings: Record<string, unknown> | null | undefined, key: WorkspaceFeatureKey): boolean` — retorna `true` **somente** se `settings?.features?.[key] === true` (default sempre `false`, desligado).
  - `export function getFeatureConfig(settings: Record<string, unknown> | null | undefined): WorkspaceFeatureConfig` — retorna defaults seguros e tipados sem dados fixos de cliente.
  - `export const loadWorkspaceSettingsCached = cache(async (workspaceId: string): Promise<Record<string, unknown>> => ...)` — usa `React.cache` por request no Next.js **combinado** com `workspaceSettingsCache` (`TtlCache` de `15_000` ms em `src/lib/cache/server-ttl.ts`) para o worker Node (`scripts/worker.ts`) e rotas sem `requireSession()`, invalidado por `invalidateWorkspaceCache(workspaceId)`.
  - `export async function isWorkspaceFeatureEnabled(workspaceId: string, key: WorkspaceFeatureKey): Promise<boolean>` — encapsula `try/catch` e devolve `false` em caso de falha na leitura.
  - Em `src/lib/runtime/process-event.ts:31-38`, substituir o `wsSettingsCache` local pela chamada ao helper único (mantendo comportamento idêntico para `channel_routing`).

#### 3. Onde há UI de configurações do workspace para os toggles
1. **Local principal recomendado: `/app/company`** (`src/app/app/company/page.tsx:21-94`, `src/components/company/CompanyAdminManager.tsx:172-182, 361-388`):
   - Já é a tela de Administração da Empresa, já seleciona `workspaces.settings` (`page.tsx:31`) e possui controle de permissão `canManageCompany` (`ctx.can("company_profile", "U")`).
   - Adicionar uma nova aba **"Recursos e IA"** (ou **"Módulos"**) no array de abas em `CompanyAdminManager.tsx:361-373`, salvando via nova Server Action em `src/app/app/company/actions.ts` com `assertCan(ctx, "company_profile", "U")`, `logAudit(...)` e `invalidateWorkspaceCache(ctx.workspaceId)`.
2. **Complemento / atalho em `/app/settings`** (`src/app/app/settings/page.tsx:71, 102-219`):
   - A página `/app/settings` ("Canais de Conexão") já lê `workspaces.settings` para `ChannelRoutingCard`, mas é focada em conexões/canais. Conectar nela apenas um link/aviso discreto para `/app/company` (ou configurar lá apenas preferências por canal, se necessário) evita dispersar configurações globais do workspace em duas telas.

---

### (b) Fila de jobs / worker (`jobs`, `run_at`, deduplicação, registro e concorrência)

- **Schema da fila (`public.jobs`):** `supabase/migrations/0001_init.sql:204-236`.
  - Colunas: `id`, `type`, `payload` (`jsonb`), `run_at` (`timestamptz`), `status` (`queued | running | done | failed`), `attempts`, `max_attempts` (default `5`), `last_error`, `locked_at`, `created_at`.
  - Índice existente: `create index on public.jobs (run_at) where status = 'queued'` (`0001_init.sql:216`).
  - Função RPC `public.claim_jobs(batch int)` (`0001_init.sql:218-236`):
    - Libera jobs travados (`status = 'running' and locked_at < now() - interval '5 minutes'`).
    - Seleciona `where status = 'queued' and run_at <= now() order by run_at limit batch for update skip locked`.
    - Marca `status = 'running', locked_at = now(), attempts = j.attempts + 1`.
- **Suporte a `run_at`:** **Já existe.** `enqueue(type, payload, runAt = new Date())` (`src/lib/runtime/jobs.ts:6-9`) grava `run_at: runAt.toISOString()`. Já é usado com atraso em `src/app/api/webhooks/instagram/route.ts:65` (+10s), `src/lib/runtime/process-event.ts:816` (+3s), `src/lib/runtime/effects.ts:101, 241`.
- **Suporte a deduplicação:** **Não existe hoje** na tabela `jobs` nem em `enqueue()`.
  - **Menor extensão aditiva possível (migration):**
    1. `alter table public.jobs add column if not exists dedupe_key text;`
    2. `create unique index if not exists idx_jobs_queued_dedupe on public.jobs (dedupe_key) where dedupe_key is not null and status = 'queued';`
    - Usar `status = 'queued'` (em vez de `queued, running`) permite que, se um job `ai_reply` estiver `running` e chegar uma nova mensagem no meio da geração, um novo job `queued` ainda possa ser enfileirado (ou `onConflict: "dedupe_key"` atualize/ignore apenas enquanto estiver `queued`).
- **Como registrar um job novo:**
  1. Adicionar o tipo na union `JobType` em `src/lib/runtime/jobs.ts:4` (hoje: `"process_event" | "resume_session" | "send_effects" | "refresh_tokens"`).
  2. Adicionar o `case` correspondente no `switch (job.type)` de `runJob(job)` em `src/lib/runtime/worker.ts:46-81`.
  3. Se o job for recorrente no `tick()` (`src/lib/runtime/worker.ts:135-186`), adicioná-lo em bloco `try/catch` isolado no final do `tick()`, seguindo o padrão de `checkAllSlas()` (`worker.ts:172-177`).
- **Como evitar execução duplicada entre instâncias do worker:**
  - O projeto pode rodar múltiplas réplicas de `scripts/worker.ts` (`scripts/worker.ts:3-4`) além do cron HTTP `GET/POST /api/cron/tick` (`src/app/api/cron/tick/route.ts:9-19`).
  - Jobs da tabela `jobs` já são protegidos por `FOR UPDATE SKIP LOCKED` em `claim_jobs` (`0001_init.sql:232`).
  - Varreduras periódicas no `tick()` (como o futuro job de devolução ao bot do P3) **não** devem depender apenas de `Map` em memória (como `lastSlaCheck` em `src/lib/crm/sla-monitor.ts:7-18` ou `lastKnowledgePurgeAt` em `src/lib/runtime/worker.ts:111`), pois cada réplica tem memória própria. Devem usar `admin().rpc("acquire_lock", { lock_key: "...", ttl_seconds: 55 })` (`0001_init.sql:272-282`) e/ou atualizações condicionais atômicas (`update ... where ... is not null and ... <= now() returning ...`).
  - A execução de eventos por contato já usa `acquire_lock("contact:...", 60)` (`process-event.ts:59-61, 375-377`), que deve também envolver o futuro job `ai_reply` do P4.
  - **Atenção ao orçamento do `tick()`:** `scripts/worker.ts:24` chama `tick(20_000)` e `worker.ts:156` executa até 25 jobs em `Promise.all(...)`. Um job lento (ex.: LLM com timeout de 20s) atrasa o encerramento do lote; recomenda-se manter timeout curto e não rodar jobs lentos de IA em lotes grandes sem limite.

---

### (c) Schema relevante e próximo número de migration

- **Última migration existente:** `supabase/migrations/0022_company_domain_ownership.sql`.
- **Próximo número livre:** **`0023`** (com par obrigatório `0023_<nome>.sql` e `0023_<nome>.rollback.sql`).
- **Nota:** Não há conexão MCP Supabase ativa nesta sessão; toda inspeção de schema foi feita diretamente sobre os arquivos `supabase/migrations/0001_*.sql` a `0022_*.sql`.

| Tabela | Colunas-chave e constraints relevantes | Observações para P2–P5 |
|---|---|---|
| `public.contacts` | `channel text not null default 'instagram' check (channel in ('instagram','whatsapp','manual'))` (`0008:6-8`); `ig_account_id`, `igsid` nullable (`0003:28-29`), `unique(ig_account_id, igsid)` (`0001:91`); `wa_account_id`, `phone_number`, `wa_jid` (`0003:30-33`, `0006:15`); `lifecycle_stage` (`default 'lead'`), `lead_status`, `score`, `consent_whatsapp`, `consent_marketing`, `deleted_at` (`0010:121-134`) | **Sem** coluna `opted_out_at`. Índice `idx_contacts_wa (wa_account_id, phone_number)` (`0003:33`) e `idx_contacts_phone_ws (workspace_id, phone_number)` (`0008:22`). |
| `public.conversations` | `status text not null default 'bot' check (status in ('bot','human','closed'))` (`0001:135` — **CHECK constraint, não enum**); `unique (contact_id)` (`0001:141`); `channel text not null default 'instagram' check (channel in ('instagram','whatsapp'))` (`0003:38`); `priority`, `queue_id`, `ticket_id`, `deal_id`, `subject`, `csat`, `conv_tags text[]` (`0010:363-369`); `area text default 'commercial'` (`0013:7`); `topic`, `first_inbound_at`, `first_response_at`, `resolved_at`, `human_handoff`, `reopen_count` (`0015:5-10`); `empreendimento_id` (`0017:483`) | **1 conversa por contato** (`unique(contact_id)`). **Não** alterar o CHECK de `status`. **Sem** coluna `bot_paused_until`. |
| `public.messages` | `direction text not null check (direction in ('in','out'))`; `source text not null check (source in ('user','bot','agent','system'))`; `mid text unique`; `kind text not null default 'text'` (sem CHECK); `text text`; `payload jsonb`; `created_at timestamptz` (`0001:145-157`) | Índice apenas `(conversation_id, created_at)` (`0001:157`) e `unique(mid)`. Se adicionar índice novo em `messages` ou `conversations`, usar migration separada com `create index concurrently`. |
| `public.pipelines` / `pipeline_stages` | `pipelines`: `is_default boolean`, `archived boolean`, `position int` (`0010:158-172`). `pipeline_stages`: `pipeline_id`, `position int`, `required_fields text[]`, `is_won boolean`, `is_lost boolean` (`0010:174-191`) | Criados sob demanda via `ensureCrmDefaults(workspaceId)` (`src/lib/crm/defaults.ts:51-75`), **não** na criação do workspace. |
| `public.deals` | `pipeline_id`, `stage_id`, `contact_id`, `conversation_id` (sem FK), `status text not null default 'open' check (status in ('open','won','lost'))` (`0010:207` — **CHECK constraint**), `source text`, `deleted_at timestamptz` (`0010:193-224`) | Índices: `idx_deals_ws`, `idx_deals_stage`, `idx_deals_contact (contact_id)` (`0010:221-223`). **Não** existe índice único garantindo 1 deal aberto por contato. |
| `public.privacy_requests` | `contact_id` (`on delete set null`), `requester_name`, `requester_email`, `type text check (type in ('access','correction','deletion','portability','anonymization','revoke_consent','information'))`, `status text default 'open' check (status in ('open','in_progress','done','rejected'))`, `due_at`, `notes`, `resolved_at` (`0010:520-533`) | Já suporta `contact_id` e `type = 'revoke_consent'` nativamente, e já tem UI em `/app/company` -> aba `LGPD & Auditoria`. |
| `public.jobs` | `type text`, `payload jsonb`, `run_at timestamptz`, `status text check ('queued','running','done','failed')`, `attempts`, `max_attempts`, `locked_at` (`0001:204-216`) | Sem `dedupe_key`. |

---

### (d) Caminho de latência dos webhooks (WhatsApp Evolution e Instagram) até a resposta da IA

1. **WhatsApp Evolution (`src/app/api/webhooks/evolution/route.ts:34-97`):**
   - Síncrono (antes do HTTP 200): parse JSON + `timingSafeEqual` da `apikey` (`lines 36-47`) → `normalizeEvolutionWebhook` (`line 63`) → `await ensureEvolutionAccount({ instanceName })` (`line 67`, faz SELECT em `whatsapp_accounts`) → `await admin().from("webhook_events").upsert(...)` (`lines 76-79`) → registra `after(async () => { for (const id of ids) await processStoredEvent(id); })` (`lines 87-89`) → retorna HTTP 200.
   - Assíncrono (`after()` no Next.js 16 — `node_modules/next/dist/docs/app/api-reference/functions/after.md:6-55` — ou retry em `worker.ts:141-151` após 60s):
     - `processStoredEvent` (`process-event.ts:783-821`) → `processWaEvent` (`line 363`).
     - `acquire_lock` (`lines 375-377`) → lookup/insert `contacts` (`lines 390-437`) → `loadWorkspaceSettings` (cache 15s, `line 439`) → lookup/insert `conversations` (`lines 442-483`) → `insertInbound` (`lines 500-508`) → `markEvolutionRead` sem `await` (`lines 513-518`) → checa `status !== "bot"` (`line 524`) → sessões/gatilhos (`lines 538-549`) → `findActiveAgentForChannel` (`lines 552-555`) → `loadHistory` + `loadCustomerIdentityContext` (`lines 588-591`) → `runCmsUnifiedAttendance` (`lines 594-613`, com cache de 10 min do bundle CMS + embedding/busca híbrida + `callLlmWithUsage` com `timeoutMs: 20_000`) ou fallback `buildAgentPrompt` + `generateReply` (`lines 621-644`, `timeoutMs: 20_000`) → `waSendText` (`sendEvolutionText` aplica `delay: 1200` ms na Evolution API — `src/lib/whatsapp/evolution.ts:279` + `timeout: 20_000`) → `recordOutbound` (`line 746`) → `release_lock` (`line 776`).
2. **Instagram (`src/app/api/webhooks/instagram/route.ts:26-76`):**
   - Síncrono (antes do HTTP 200): `verifyMetaSignature` (`line 28`) → `normalizeWebhook` (`line 40`) → `upsert` em `webhook_events` (`lines 51-54`) → se `isEcho`, `await enqueue("process_event", ..., +10s)` (`lines 62-65`); se inbound real, `after(() => processStoredEvent(id))` (`lines 71-73`) → retorna HTTP 200.
   - Assíncrono: `processEvent` (`process-event.ts:43-145`):
     - `acquire_lock` (`lines 59-61`) → `upsertContact` (se novo, chama `getUserProfile` da Graph API de forma síncrona em `line 237`) → `upsertConversation` (`line 73`) → `insertInbound` (`lines 85-93`) → checa `status !== "bot"` (`line 95`) → postback / waiting session / triggers (`story_mention`, `story_reply`, `dm_keyword`, `default_reply`) → `release_lock` (`line 143`).
3. **Onde código novo NÃO pode atrasar:**
   - **Antes do HTTP 200 dos webhooks (`route.ts`):** nunca fazer download de mídia, transcrição, LLM, criação de negócio ou disparo de automações antes do `return NextResponse.json({ ok: true })`.
   - **Antes da resposta da IA ao lead:** criação de negócio e `runAutomations("contact_created")` (P2) têm múltiplas queries e possíveis webhooks externos (`signal: AbortSignal.timeout(5000)` em `automation-runner.ts:238`). Não podem bloquear o envio da resposta ao lead.
   - **Cuidado crítico com `after()` dentro de `process-event.ts`:** `after()` de `next/server` só é suportado dentro de Route Handlers, Server Components, Server Actions e Proxy (`after.md:8`). Quando `processStoredEvent` for executado pelo **worker standalone** (`scripts/worker.ts`), chamar `after()` dentro de `process-event.ts` falharia (sem request scope do Next). Portanto, tarefas pós-resposta iniciadas dentro de `processWaEvent`/`processEvent` devem usar **`enqueue(...)` na tabela `jobs`** ou execução pós-envio protegida por `try/catch` (depois de enviar a resposta ao lead e antes de `release_lock`, ou em background fire-and-forget no worker / `enqueue`).
   - **P4 (áudio):** a transcrição precisa ocorrer antes do LLM apenas quando `kind === "audio"` e `audio_transcription` estiver ligada, usando timeout explícito (ex. 12–15s) e fallback imediato sem travar texto/imagem.

---

### (e) Distinção entre eco de mensagem do bot e `fromMe` humano

- **Como o bot grava suas saídas hoje:**
  - WhatsApp: `waSendText` / `waSendImage` / `waSendMessage` (`src/lib/runtime/wa-send.ts:39-93`) obtêm `mid` da resposta da API (`sent.key?.id` na Evolution; `sent.messages?.[0]?.id` na Cloud API) e chamam `recordOutbound(ctx, { mid, ..., direction: "out", source: "bot" })` (`src/lib/runtime/effects.ts:22-58`), que executa `upsert` em `messages` com `{ onConflict: "mid", ignoreDuplicates: true }`.
  - Instagram: `sendMessage` (`src/lib/instagram/api.ts:414-433`) retorna `sent.message_id`, gravado por `recordOutbound` (`effects.ts:169-176`) com `source: "bot"`.
  - Inbox (humano): `sendAgentMessage` (`src/app/app/actions.ts:191-193, 217-233`) grava `recordOutbound` com `source: "agent"` e altera `conversations.status` para `"human"`.
- **Diferença crítica atual entre Instagram e Evolution (risco de corrida):**
  - **No Instagram (`src/app/api/webhooks/instagram/route.ts:62-66`):** quando `isEcho` chega, o webhook **não** processa na hora — ele agenda `enqueue("process_event", { eventId: r.id }, new Date(Date.now() + 10_000))` (`// espera o envio do bot ser registrado antes de classificar o echo`). Depois, em `processEvent` (`process-event.ts:76-80`), chama `insertInbound(..., { mid: ev.mid, direction: "out", source: "agent" })`. Se o bot enviou, o `mid` já existe com `source = "bot"` e o `ignoreDuplicates: true` preserva o registro original (embora `processEvent` hoje não cheque se o `mid` já era do bot!).
  - **No WhatsApp Evolution (`src/app/api/webhooks/evolution/route.ts:85-90`):** **NÃO existe atraso para `fromMe`!** O evento `fromMe: true` entra em `after()` imediatamente. Se a Evolution API entregar o webhook `MESSAGES_UPSERT` (`fromMe: true`) **antes** do `await sendEvolutionText(...)` + `await recordOutbound(...)` terminar de gravar o `mid` em `messages`, `insertInbound` (`process-event.ts:488-497`) gravará primeiro com `source: "agent"` e, se P3 pausar o bot nessa condição, **o eco do próprio bot pausará a conversa por engano**.
  - **Como distinguir com segurança em P3:**
    1. Para `fromMe` na Evolution (`src/app/api/webhooks/evolution/route.ts`), quando `bot_control_v2` estiver ativo (ou sempre para `fromMe`), enfileirar com atraso curto (ex.: 5–8s) semelhante ao Instagram, **ou** manter rastreio antes do envio + atraso de segurança;
    2. Em `processWaEvent` (`ev.fromMe`) e `processEvent` (`ev.isEcho`), consultar `messages` pelo `mid` **antes** (ou verificar o `source` da linha existente):
       - Se `messages` já tem `mid` com `source = "bot"` → **é eco do bot**: não grava novamente e **não pausa**.
       - Se `messages` já tem `mid` com `source = "agent"` → é eco da própria Inbox (já está humano/registrado): não duplica.
       - Se `mid` **não** existe em `messages` (após a janela de registro) → **é mensagem humana enviada pelo celular / WhatsApp Web / app do Instagram**: grava como `source: "agent"` e aplica a pausa do P3 / comandos `#off` e `#on`.

---

## Parte II — Relatório de Reconhecimento por Pacote

### PACOTE P2 — Card automático no funil a cada conversa nova (`auto_deal_from_conversation`)

#### (1) Existe e funciona e NÃO será tocado
- Tabelas `pipelines`, `pipeline_stages`, `deals` e `deal_stage_history` (`supabase/migrations/0010_crm_omnichannel.sql:158-237`), com `deals.conversation_id` (vínculo lógico) e `deals.source`.
- `ensureCrmDefaults(workspaceId)` (`src/lib/crm/defaults.ts:51-75`) cria funil padrão, SLAs e filas se o workspace ainda não tiver.
- Criação manual e movimentação de negócios em `saveDeal` / `moveDealStage` (`src/app/app/deals/actions.ts:35-168`), além de `quickDealFromInbox` (`src/app/app/inbox/context-actions.ts:87-104`).
- `runAutomations(workspaceId, trigger, payload, opts)` (`src/lib/crm/automation-runner.ts:24-97`), incluindo ação `create_deal` (`lines 210-230`).
- Importação de contatos e negócios (`src/app/app/imports/actions.ts:132-249`) e cadastro manual (`src/app/app/contacts/actions.ts:108-200`).

#### (2) Existe parcialmente e será estendido
- **Evento `"contact_created"`:**
  - O gatilho `"contact_created"` existe em `src/lib/crm/automation.ts:7, 20` e a função `triggerContactCreated(contactId)` existe em `src/app/app/crm/actions.ts:518-522`, porém **não há nenhuma chamada** a `triggerContactCreated` nem a `runAutomations(..., "contact_created", ...)` em todo o repositório (nem no cadastro manual `src/app/app/contacts/actions.ts:185-199`, nem em `processEvent`, nem em `processWaEvent`).
  - No `processEvent` (Instagram: `src/lib/runtime/process-event.ts:208-256`) e `processWaEvent` (WhatsApp: `src/lib/runtime/process-event.ts:390-437`), quando um contato novo é criado, não há retorno indicando `isNewContact` nem disparo de `"contact_created"`.
- **Ação `create_deal` em `automation-runner.ts` (`lines 210-230`):**
  - Cria o deal na 1ª etapa do funil padrão, com `source: "automação"` e sem `conversation_id`, e **não verifica se o contato já possui um negócio aberto** (`status = 'open' and deleted_at is null`). Se um espaço já tiver automação ativa com `create_deal` no gatilho `contact_created`, há risco real de duplicação caso a nova função e a automação não compartilhem a checagem de idempotência (ou `create_deal` respeite unicidade quando aplicável).
- **Kanban / Card e Detalhe do Negócio:**
  - `src/app/app/deals/page.tsx:44-50` não seleciona `source` nem `conversation_id` na query de `deals`.
  - `BoardDeal` e o card em `src/components/crm/DealsBoard.tsx:25-42, 255-287` não exibem badge de `source` (canal de origem) nem link direto para a conversa no `/app/inbox`.
  - `DealDetailPage` (`src/app/app/deals/[id]/page.tsx:21-26, 115-127`) já carrega `deal.*` (incluindo `conversation_id` e `source`), mas no card lateral só linka para Contato e Empresa, sem link para a conversa.
- **Inbox (`src/components/inbox/Inbox.tsx:460-470` / `src/app/app/inbox/page.tsx`):**
  - O componente `Inbox` hoje não lê `?conversationId=` ou `?contactId=` da URL para abrir uma conversa específica diretamente ao clicar de um card do funil. (Se o link do card apontar para `/app/inbox`, ou abrir `/app/inbox?conversation=...`, vale checar se a abertura direta por query param é desejada).

#### (3) Não existe e será criado
- Chave por espaço `auto_deal_from_conversation` (default `false`) e configuração `auto_deal_pipeline_id` em `workspaces.settings.features` / `feature_config` via helper único (`src/lib/workspace/features.ts`) + toggle e seletor de funil na UI de configurações do workspace.
- Módulo/função única nova (ex.: `src/lib/crm/auto-deal.ts` — `ensureAutoDealForContact(...)`) que:
  1. Garante `ensureCrmDefaults(workspaceId)` caso o workspace nunca tenha aberto o CRM;
  2. Resolve o funil configurado (ou `is_default` / primeiro ativo) e sua primeira etapa (`order("position", { ascending: true })`);
  3. Verifica idempotência: se já existe `deals` com `workspace_id`, `contact_id`, `status = 'open'`, `deleted_at is null`, não cria outro;
  4. Cria o deal com `source` igual ao canal (`"whatsapp"`, `"instagram"`, `"site"`), `conversation_id` preenchido, `owner_user_id` se houver, registra `deal_stage_history` e `conversations.deal_id`.
- Garantia de unicidade contra corrida no banco (migration aditiva opcional/recomendada: `create unique index if not exists idx_deals_one_open_per_contact on public.deals (workspace_id, contact_id) where contact_id is not null and status = 'open' and deleted_at is null;` — **atenção:** validar antes em produção/homologação se já não existem contatos com 2+ deals abertos hoje!). Se já existirem dados legados com 2+ deals abertos para o mesmo contato, um índice único falharia ao aplicar a migration; alternativa segura é lock por contato (já existente via `acquire_lock` no webhook) + `acquire_lock("auto_deal:" + contactId)` na função.

#### (4) Pontos de extensão mínimos (arquivo e função)
- `src/lib/runtime/process-event.ts`:
  - `upsertContact` (`lines 208-256`, IG) e criação de contato no `processWaEvent` (`lines 419-437`, WA): retornar/sinalizar se o contato foi recém-criado.
  - Em `processEvent` (após `upsertConversation`, exceto `isEcho`, `line 74`) e `processWaEvent` (após criar conversa, exceto `fromMe`, `line 485`): se `isFeatureEnabled(wsSettings, "auto_deal_from_conversation")`, agendar via job `enqueue` (ou executar após envio da resposta em `try/catch` isolado) o disparo de `runAutomations(workspaceId, "contact_created", ...)` **e** `ensureAutoDealForContact(...)`.
- `src/app/app/deals/page.tsx:45` e `src/components/crm/DealsBoard.tsx:25-42, 265-272`: incluir `source` e `conversation_id` no SELECT e exibir badge discreto do canal + link para a conversa no card.
- `src/app/app/deals/[id]/page.tsx:125`: exibir link para a conversa quando `deal.conversation_id` existir.

#### (5) Riscos de regressão e testes que cobrem cada um
- **Risco 1 — Atraso no tempo de resposta do webhook/IA:** disparar `runAutomations` síncrono antes do LLM atrasaria a resposta em segundos. *Cobertura existente:* nenhuma. *Mitigação:* executar pós-resposta ou via job em fila + `try/catch`.
- **Risco 2 — Duplicidade de card (automação `create_deal` existente + `auto_deal_from_conversation` + mensagens concorrentes):** *Cobertura existente:* nenhuma (`src/lib/crm/crm.test.ts` não testa `automation-runner.ts` nem `deals/actions.ts`). *Mitigação:* `runAutomations("contact_created", ...)` roda antes (ou depois) e `ensureAutoDealForContact` + lock por contato checam deal aberto existente; verificar se `automation-runner.ts:210` precisa respeitar a mesma regra quando `contact_id` já tem deal aberto.
- **Risco 3 — Workspace novo sem funil criado:** um workspace que só usava bot e nunca abriu `/app/deals` não terá registro em `pipelines` até chamar `ensureCrmDefaults` (`src/lib/crm/defaults.ts:51`).
- **Risco 4 — Migration com índice único falhar se houver contatos antigos com >1 deal aberto.** *Mitigação:* não criar `unique index` em `deals` sem checar dados reais antes; preferir lock + consulta dentro de `ensureAutoDealForContact`.

#### (6) Dúvidas para confirmar antes da Fase 2
1. Quando `auto_deal_from_conversation` estiver **ligada** e um contato **já existir** (ex.: importado ou cadastrado manualmente sem negócio aberto) e mandar a primeira mensagem, ele também deve ganhar card automático, ou apenas contatos recém-criados pela mensagem?
2. Se o workspace usar áreas (`commercial`, `relationship`, `public` — `src/lib/crm/areas.ts`), conversas da área `public` (Visitantes) ou `relationship` (Relacionamento B2B / chamados) devem criar card no funil comercial automaticamente ou podemos opcionalmente filtrar por área/canal?
3. O link para a conversa no card deve abrir `/app/inbox` com seleção automática daquela conversa (`?conversation=<id>`)? (Hoje `Inbox.tsx` não lê `conversation` da URL).

---

### PACOTE P3 — Controle bot e humano: pausa, `#off`/`#on` e opt-out LGPD (`bot_control_v2`, `optout_lgpd`)

#### (1) Existe e funciona e NÃO será tocado
- CHECK constraint de `conversations.status in ('bot','human','closed')` (`supabase/migrations/0001_init.sql:135`).
- Envio humano pela Inbox (`sendAgentMessage` em `src/app/app/actions.ts:147-239`) que grava `source: "agent"` e muda `status` de `"bot"` para `"human"` (`lines 193, 233`).
- Botões "Assumir" / "Devolver ao bot" / "Fechar" na Inbox (`setConversationStatus` em `src/app/app/actions.ts:126-140`, `src/components/inbox/Inbox.tsx:582-595`).
- Handoff por palavra-chave configurada no agente (`matchesHandoffKeyword` em `src/lib/ai/agent-service.ts:80-88`, chamado em `process-event.ts:557-586`).
- Tabela `privacy_requests` (`0010_crm_omnichannel.sql:520-533`) já com `contact_id`, `type = 'revoke_consent'` e gestão na aba `LGPD & Auditoria` de `/app/company` (`src/components/company/CompanyAdminManager.tsx:1151-1208`, `src/app/app/company/actions.ts:557-603`).

#### (2) Existe parcialmente e será estendido
- **Tratamento de `ev.fromMe` (WhatsApp) e `ev.isEcho` (Instagram):**
  - `src/lib/runtime/process-event.ts:488-497` (`processWaEvent`): apenas chama `insertInbound(..., { mid: ev.mid, text: ev.text, kind: "text", direction: "out", source: "agent" })` e retorna `"done"` **sem** pausar o bot e **sem** detectar eco do bot quando há corrida.
  - `src/lib/runtime/process-event.ts:76-80` (`processEvent` IG): apenas chama `insertInbound(..., { mid: ev.mid, text: ev.text, kind: "text", direction: "out", source: "agent" })` e retorna `"done"` **sem** pausar o bot.
  - `src/app/api/webhooks/evolution/route.ts:85-90`: não atrasa eventos `fromMe` (diferente do Instagram `route.ts:62-65`, que atrasa `isEcho` em 10s).
- **Verificação de permissão do bot para responder:**
  - `src/lib/runtime/process-event.ts:95` (IG) e `524` (WA) verificam apenas `conversation.status !== "bot"`. Não verificam `bot_paused_until` nem `contact.opted_out_at`.
  - `src/lib/runtime/worker.ts:62` (`resume_session`) verifica `ctx.conversation.status !== "bot"`, mas não `opted_out_at` nem `bot_paused_until`; `send_effects` (`worker.ts:67-75`) não verifica nenhum dos dois.
  - `src/lib/crm/automation-runner.ts:24-97` não verifica `opted_out_at` do contato antes de executar ações de contato/envio.
- **Inbox (`src/components/inbox/Inbox.tsx`):**
  - `Conv` (`lines 27-49`), `loadConvs` (`lines 162-179`), lista (`lines 486-499`) e cabeçalho da conversa (`lines 562-580`) não selecionam nem exibem `opted_out_at` (selo `"Saiu (LGPD)"`) nem `bot_paused_until`.
  - `send()` (`lines 298-311`) / `sendAgentMessage` (`src/app/app/actions.ts:147-239`) sempre enviam o texto digitado ao cliente; para `#off`/`#on` pela Inbox, será necessário interceptar antes do envio externo.

#### (3) Não existe e será criado
- **Migration aditiva `0023_bot_control_and_optout.sql` (+ `.rollback.sql`):**
  - `alter table public.conversations add column if not exists bot_paused_until timestamptz;`
  - `alter table public.contacts add column if not exists opted_out_at timestamptz;`
  - Índice auxiliar opcional (se em `conversations`, considerar arquivo separado com `create index concurrently` conforme P0): `idx_conversations_bot_paused_until` (`where bot_paused_until is not null`).
- **Chaves por workspace** (`bot_control_v2` e `optout_lgpd`, default `false`) + configs (`bot_pause_hours` default `12`, `optout_keywords`).
- **Módulo novo** (ex.: `src/lib/runtime/bot-control.ts`) com funções puras e testáveis:
  - `parseControlCommand(text)`: detecta exatamente `#off` e `#on` (case-insensitive, trim/palavra isolada ou comando explícito, evitando falsos positivos).
  - `matchesOptOutPhrase(text, customKeywords?)`: normaliza acentos/pontuação e casa palavras/frases de opt-out (`SAIR`, `PARAR`, `CANCELAR`, `"não quero mais receber"`) apenas quando for intenção de saída (ex.: mensagem inteira/curta ou comando explícito, evitando falso positivo em `"quero sair do aluguel atual"`, `"preciso parar para pensar"`, `"cancelar minha reserva antiga"`).
  - `isBotPaused(conversation, now)` e `isContactOptedOut(contact)`.
- **Job periódico isolado no `worker.ts`** (protegido por `try/catch` e `acquire_lock`):
  - Busca conversas de workspaces com `bot_control_v2 = true` onde `status = 'human'`, `bot_paused_until is not null`, `bot_paused_until <= now()` e sem mensagem humana recente (`source = 'agent'` após `bot_paused_until - pauseHours` ou usando a própria expiração de `bot_paused_until`, que deve ser renovada a cada mensagem `agent` humana!). Atualiza `status = 'bot'`, `bot_paused_until = null` e insere mensagem de sistema (`source: "system", kind: "system"`).
- **Fluxo de opt-out LGPD:**
  - Marca `contacts.opted_out_at = now()`, `consent_whatsapp = false`, `consent_marketing = false`.
  - Insere registro em `privacy_requests` (`type: 'revoke_consent'`, `contact_id`, `requester_name`, `status: 'done'` ou `'open'` conforme política).
  - Envia **uma** mensagem de confirmação ao lead, pausa a conversa (`status = 'human'`, `bot_paused_until = null`), cancela jobs pendentes (`resume_session`, `send_effects`, e futuramente P4/P9) e bloqueia automações/follow-ups futuros para esse contato.
  - Se o contato mandar nova mensagem espontânea depois de `opted_out_at`: mantém `opted_out_at` (ou reabre apenas como `status = 'human'`, nunca devolve ao bot automaticamente).

#### (4) Pontos de extensão mínimos (arquivo e função)
- `src/app/api/webhooks/evolution/route.ts:85-90`: se `fromMe` e `bot_control_v2` (ou sempre para `fromMe`), enfileirar via `enqueue("process_event", ..., +6s)` para evitar corrida com `recordOutbound`.
- `src/lib/runtime/process-event.ts`:
  - `processEvent` (`lines 76-80` e `line 95`) e `processWaEvent` (`lines 488-497` e `line 524`): chamar helpers de `bot-control.ts` para distinguir eco (`mid` já existente com `source = 'bot'`), processar `#off`/`#on`, aplicar pausa por `fromMe`/`isEcho` humano, verificar `bot_paused_until` e `opted_out_at`, e processar opt-out antes de responder.
- `src/app/app/actions.ts`:
  - `sendAgentMessage` (`line 147`): quando `bot_control_v2` ligada e texto for `#off` ou `#on`, executar comando localmente (gravar mensagem de sistema, atualizar `status`/`bot_paused_until`) **sem** chamar `waSendText` nem `sendMessage`. Quando enviar mensagem humana normal, renovar `bot_paused_until` se aplicável.
- `src/lib/runtime/worker.ts`:
  - `runJob` (`lines 53-75`): checar `opted_out_at` / `bot_paused_until` em `resume_session` e `send_effects`.
  - `tick` (`lines 170-185`): chamar `resumeExpiredBotPauses()` em bloco `try/catch` isolado com `acquire_lock`.
- `src/lib/crm/automation-runner.ts:24-40`: se `optout_lgpd` ligada para o workspace e o payload envolver `contact_id` com `opted_out_at` preenchido, pular execução.
- `src/components/inbox/Inbox.tsx:163-165, 486-499, 562-580`: selecionar `contacts.opted_out_at` e exibir badge `"Saiu (LGPD)"` + indicador quando bot estiver pausado por prazo.

#### (5) Riscos de regressão e testes que cobrem cada um
- **Risco 1 (CRÍTICO) — Eco do bot pausar a conversa no WhatsApp Evolution:** por falta de delay no `fromMe` em `evolution/route.ts` e por `insertInbound` não checar `source = 'bot'` prévio. *Cobertura existente:* `src/lib/whatsapp/evolution-webhook.test.ts:63-74` testa apenas que `fromMe: true` é preservado na normalização; não testa `processWaEvent`.
- **Risco 2 — Falso positivo em palavras de opt-out (ex.: `"quero sair do aluguel atual"`):** *Cobertura existente:* nenhuma. Necessário suíte Vitest cobrindo frases ambíguas e comandos exatos.
- **Risco 3 — Comando `#off` ou `#on` digitado na Inbox vazar para o cliente:** *Cobertura existente:* nenhuma.
- **Risco 4 — Reenvio automático / duplicação no worker:** múltiplas réplicas de `scripts/worker.ts` reativando a mesma conversa ao mesmo tempo e gravando 2 mensagens de sistema. *Mitigação:* `acquire_lock` + `update ... where status = 'human' and bot_paused_until <= now() returning id`.

#### (6) Dúvidas para confirmar antes da Fase 2
1. Quando o lead envia `"SAIR"` (opt-out), o registro em `privacy_requests` deve entrar com `status: 'done'` (já atendido automaticamente) ou `status: 'open'` (para o DPO revisar no painel)?
2. Quando um contato com `opted_out_at` preenchido envia nova mensagem espontânea no WhatsApp/Instagram, o selo `"Saiu (LGPD)"` deve continuar visível enquanto a conversa fica em `human`, ou a nova mensagem deve limpar `opted_out_at`? (O P3 diz: *"Nova mensagem espontânea do contato reabre só para atendimento humano"* — mantemos `opted_out_at` intacto e só garantimos `status = 'human'` para o atendente decidir?).
3. Na Evolution API, mensagens enviadas pelo bot têm alguma marcação no `key.id` (ex.: prefixo `BAE5` vs `3EB0`) ou o match por `mid` na tabela `messages` + atraso de 6s no `fromMe` é suficiente? (Usar `mid` + atraso de 6s é independente de versão do Baileys, mas vale confirmar se há latência aceitável de 6s para aparecer na Inbox mensagem enviada pelo celular).

---

### PACOTE P4 — Agrupamento de mensagens e transcrição de áudio (`message_batching`, `audio_transcription`)

> **ALERTA DE PRÉ-REQUISITO (FASE 1):** O pacote P4 declara *"Pré-requisito: P3 aplicado (confirme na Fase 1; se não estiver, pare e me avise)"*. **Confirmado: P3 NÃO está aplicado ainda** (`bot_paused_until`, `opted_out_at`, `bot_control_v2` e `optout_lgpd` não existem no repositório nem nas migrations). P4 só deve avançar para Fase 2/3 após P3 aplicado.

#### (1) Existe e funciona e NÃO será tocado
- Pipeline de resposta imediata no `processWaEvent` (`src/lib/runtime/process-event.ts:552-766`) para texto, botões e fluxos.
- `jobs` e `claim_jobs` com suporte nativo a `run_at` (`supabase/migrations/0001_init.sql:204-236`, `src/lib/runtime/jobs.ts:6-9`).
- `callLlmWithUsage` / `recordAiTokenUsage` (`src/lib/ai/client.ts:163-198`, `src/lib/ai/usage.ts:142-197`) e `pricing.ts` (`src/lib/ai/pricing.ts:14-54`) registrando tokens de entrada, saída, latência e custo estimado em `ai_token_usage`.

#### (2) Existe parcialmente e será estendido
- **Fila de jobs (`src/lib/runtime/jobs.ts`, `src/lib/runtime/worker.ts`):**
  - Já suporta `run_at`, mas **não** suporta `dedupe_key` (necessário para não acumular N jobs `ai_reply` para a mesma conversa).
- **Normalização de áudio nos webhooks:**
  - Evolution (`src/lib/whatsapp/evolution-webhook.ts:108, 128-147`): hoje `if (m.audioMessage) return { text: "[áudio]", media: "audio" };` — descarta `media` e metadados de `audioMessage` (`mimetype`, `seconds`, `ptt`, `url`, `mediaKey`) e descarta `key` completo (`remoteJid`, `fromMe`, `id`) necessários se formos chamar o endpoint da Evolution `/chat/getBase64FromMediaMessage/{instance}`.
  - Cloud API (`src/lib/whatsapp/webhook.ts:147-156`): `m.type === "audio"` cai no `else` genérico e vira `text: "[audio]"` sem guardar `m.audio?.id`.
  - Instagram (`src/lib/instagram/webhook.ts:14, 101`, `process-event.ts:87, 353-358`): attachment `type: "audio"` vira `text: "[audio]"` e já preserva `payload.attachments` com `payload.url` em `messages.payload` (`process-event.ts:89`).
- **Provedores de IA (`src/lib/ai/global-config.ts:26-78`, `src/lib/env.ts:58-66`):**
  - `resolveActiveAiProvider()` já resolve API keys criptografadas de `ai_provider_configs` (incluindo `openai` e `gemini`) e `env.openaiKey` / `GEMINI_API_KEY`.
  - **Não** há cliente nem endpoint de transcrição de áudio (`whisper-1` / `gpt-4o-mini-transcribe` ou Gemini multimodal áudio). Em `src/lib/ai/client.ts:291`, modelos com `transcribe`/`audio` são explicitamente filtrados da listagem de chat.
- **Registro de custo (`src/lib/ai/pricing.ts`, `src/lib/ai/usage.ts`):**
  - `recordAiTokenUsage` grava `input_tokens`, `output_tokens`, `estimated_usd` calculado por `estimateCostUsd(provider, model, input, output)` (`pricing.ts:49-54`). Não há suporte a custo por minuto/segundo de áudio (ex.: Whisper `$0.006/min`), mas `ai_token_usage` aceita `source: "audio_transcription"` e `estimated_usd` diretamente se houver helper dedicado.

#### (3) Não existe e será criado
- **Extensão aditiva de `jobs`** (na próxima migration de P4): coluna `dedupe_key text` + índice único parcial `where dedupe_key is not null and status = 'queued'`.
- **Chaves por workspace** `message_batching` e `audio_transcription` (default `false`), com `message_batching_delay_sec` (padrão 8s) e `message_batching_max_sec` (padrão 30s).
- **Novo `JobType` `"ai_reply"`** em `src/lib/runtime/jobs.ts:4` + handler em `src/lib/runtime/worker.ts:46`:
  - Payload mínimo: `{ workspaceId, conversationId, contactId, channel, firstQueuedAt, scheduledFor }`.
  - Lógica do handler:
    1. Adquire lock do contato (`acquire_lock`).
    2. Recarrega conversa e contato; verifica pausa do bot (P3: `status !== "bot"` ou `bot_paused_until > now()`) e opt-out (`opted_out_at != null`). Se pausado/opted-out, encerra sem responder.
    3. Verifica se chegou mensagem `direction = 'in', source = 'user'` **após** `scheduledFor` (ou após o agendamento atual) **e** se `Date.now() - firstQueuedAt < maxWindowMs` (30s): se sim, reagenda novo `ai_reply` para `min(now + delay, firstQueuedAt + maxWindowMs)` e retorna.
    4. Junta todas as mensagens `direction = 'in', source = 'user'` recebidas desde a última mensagem `direction = 'out'` (`source in ('bot','agent')`) — em ordem cronológica — em um único turno de usuário (ou usando `loadHistory` já atualizado + texto agregado) e gera **UMA** resposta da IA, com envio e marcações (`[[ROUTE]]`, `[[OPEN_TICKET]]`, `[[SCHEDULE]]`, `[[SEND_IMAGE]]`).
  - **Fallback de segurança (obrigatório pelo P4):** se `enqueue("ai_reply", ...)` falhar no webhook/process-event, cair imediatamente no fluxo síncrono atual; adicionalmente, considerar se o worker estiver offline (ex.: se o job ficar atrasado > X segundos ou via `tick()` fallback) — como `after()` ou `worker.ts` executam `jobs`, se `enqueue` falhar já executa imediato.
- **Módulo novo de transcrição de áudio** (ex.: `src/lib/ai/transcribe.ts`) + helper de download de mídia na Evolution (`src/lib/whatsapp/evolution.ts`, ex.: `fetchEvolutionMediaBase64(instance, messageKey)`):
  - Quando `audio_transcription` estiver ligada e a mensagem for áudio: baixa mídia (com limite de tamanho e timeout), transcreve (via OpenAI Whisper / provider configurado em `ai_provider_configs` ou `OPENAI_API_KEY`), atualiza `messages.text` com a transcrição (e preserva flag/metadado em `messages.payload`) e usa o texto transcrito no motor/batching. Se falhar ou não houver chave compatível, envia pedido amigável ao lead para escrever em texto (sem derrubar o fluxo).

#### (4) Pontos de extensão mínimos (arquivo e função)
- `src/lib/whatsapp/webhook.ts:18-26` & `src/lib/whatsapp/evolution-webhook.ts:79, 108, 132-147`: adicionar campos opcionais (`mediaType?: "audio" | ...`, `mediaKey?: ...` ou `waMessageKey` no `NormalizedWaEvent`) sem quebrar testes/eventos existentes.
- `src/lib/whatsapp/evolution.ts`: adicionar função nova `fetchEvolutionMediaBase64(...)`.
- `src/lib/runtime/process-event.ts`:
  - Antes da resposta da IA (`processWaEvent` `line 550`, após fluxos/gatilhos, e no futuro fluxo IG do P5):
    - Se `audio_transcription` ligada e for áudio: transcrever e atualizar `messages.text` antes de passar para IA / batching.
    - Se `message_batching` ligada: chamar `enqueueAiReplyBatch(...)` (com `try/catch`; se falhar, segue fluxo imediato atual!).
- `src/lib/runtime/jobs.ts:4-9` & `src/lib/runtime/worker.ts:46-81`: suportar `dedupeKey` opcional em `enqueue` e `case "ai_reply"` em `runJob`.

#### (5) Riscos de regressão e testes que cobrem cada um
- **Risco 1 — Lead ficar sem resposta se o worker estiver parado ou lento:** se `message_batching` enfileira no `jobs`, quem consome `jobs` é `scripts/worker.ts` (a cada `WORKER_IDLE_MS = 3000` ms) ou `/api/cron/tick` (1x por minuto!). Se o ambiente rodar apenas Next.js + `pg_cron` de 1 min (sem `scripts/worker.ts` contínuo), a resposta demoraria até 60s! *Mitigação:* verificar/exigir worker contínuo ativo (P17 heartbeat) ou disparar fallback, e garantir `try/catch` caindo para resposta imediata se `enqueue` falhar. *Cobertura existente:* nenhuma.
- **Risco 2 — Mensagem de áudio transcrita duplicar ou perder mídia se `audio_transcription` desligada:** *Cobertura existente:* `evolution-webhook.test.ts` testa `extractContent` de texto/ephemeral, não testa `audioMessage`.
- **Risco 3 — Bloqueio de outros jobs no `tick()` por chamada longa de IA ou download de áudio:** *Mitigação:* timeouts curtos (ex.: 15s download, 15s Whisper, 20s LLM) e `acquire_lock` por contato.
- **Risco 4 — Fluxo de `postback`, `waiting` session e `dm_keyword` afetado pelo batching:** *Mitigação:* fluxos/botões continuam respondendo imediatamente; apenas a resposta aberta da IA entra no batching (ou definir claramente na Fase 2).

#### (6) Dúvidas para confirmar antes da Fase 2
1. Para a transcrição de áudio (`audio_transcription`), se o workspace/painel global estiver configurado apenas com **Google Gemini** (sem `OPENAI_API_KEY` configurada em `ai_provider_configs` nem no `.env`), devemos suportar transcrição nativa via **Gemini multimodal** (`inlineData` áudio → texto) além de OpenAI Whisper, ou usar apenas OpenAI Whisper? (Suportar ambos — Whisper se houver chave OpenAI, Gemini se o provedor ativo for Gemini — evita exigir nova API key paga separada!).
2. Quando o lead envia 3 mensagens rápidas e uma delas dispara `dm_keyword` de fluxo ou `handoffKeyword` / opt-out, o comando/opt-out/handoff deve continuar imediato sem esperar os 8s do batching? (Recomendado: sim, opt-out e handoff sempre imediatos).
3. O ambiente de produção já roda `scripts/worker.ts` contínuo (polling 3s) ou apenas `/api/cron/tick` (1 min)? Isso define se `message_batching` de 8s responde em ~8–11s ou só no cron.

---

### PACOTE P5 — Agente de IA no Instagram (`instagram_ai_agent`)

> **ALERTA DE PRÉ-REQUISITO (FASE 1):** O pacote P5 declara *"Pré-requisitos: P3 e P4 aplicados (confirme na Fase 1)"*. **Confirmado: P3 e P4 NÃO estão aplicados ainda.** P5 só deve avançar para Fase 2/3 após P3 e P4 aplicados.

#### (1) Existe e funciona e NÃO será tocado
- Webhook `POST /api/webhooks/instagram` (`src/app/api/webhooks/instagram/route.ts:26-76`) com verificação HMAC, `webhook_events`, delay de 10s para `isEcho` e `after()`.
- Normalização `normalizeWebhook` (`src/lib/instagram/webhook.ts:73-171`) e testes em `src/lib/instagram/webhook.test.ts`.
- Fluxo de comentários (`handleComment` em `src/lib/runtime/process-event.ts:149-173`): `comment_replies`, `publicReply` e `startFlow`.
- Fluxo de botões/postbacks, sessões em espera (`latestWaitingSession`) e gatilhos de DM (`story_mention`, `story_reply`, `dm_keyword`, `default_reply`) em `src/lib/runtime/process-event.ts:98-140`.
- Cadastro e edição de agentes já permitem selecionar `"instagram"`:
  - `AgentWizard.tsx:55` (`["instagram", "whatsapp"]`).
  - `AgentEditor.tsx:74, 115, 556-564` (checkbox "Instagram Direct").
- `findActiveAgentForChannel(workspaceId, "instagram", { preferredAgentId, area })` (`src/lib/ai/agent-service.ts:42-77`) já filtra agentes ativos pelo canal `"instagram"` e área/roteamento.
- `runCmsUnifiedAttendance` (`src/lib/cms/orchestrator.ts:195-727`) já aceita `channel: "instagram"` (`line 197`) e aplica `channelRule` sem markdown pesado, máx. 900 chars (`line 640`), fatiando em 950 (`line 702`).
- `generateReply` (`src/lib/runtime/ai.ts:8-42`) já aceita `channel: "instagram"` e limita a 900/950 chars.
- Regras da Meta já tratadas:
  - Janela 24h: `contacts.window_expires_at` (`process-event.ts:65-72, 224`), `windowOpen(ctx)` (`effects.ts:60-65`), `IgApiError.isWindowClosed` (`instagram/api.ts:37-39`).
  - Limite 1000 chars: `toGraphMessage` (`instagram/api.ts:387`), `sendAgentMessage` (`actions.ts:220`).
  - Limite 3 botões / 20 chars em quick_replies: `toGraphMessage` (`instagram/api.ts:388-409`).
  - Envio de imagem: `toGraphMessage` (`instagram/api.ts:384-386`) suporta `{ attachment: { type: "image", payload: { url } } }`.
  - Indicador `typingOn` (`instagram/api.ts:443-453`, usado em `effects.ts:162`).

#### (2) Existe parcialmente e será estendido
- **`processEvent` (`src/lib/runtime/process-event.ts:43-145`):**
  - Hoje, se nenhum postback, sessão, `story_mention`, `story_reply`, `dm_keyword` ou `default_reply` consumir a DM (linhas 98-140), ele simplesmente retorna `"done"` sem chamar nenhum agente de IA!
  - Além disso, o `processEvent` carrega `wsSettings` apenas dentro de `upsertConversation` quando a conversa é nova (`line 275`), não no fluxo principal para `resolveChannelRouting` / feature flags / `agent_id`.
- **Envio de imagem por tag `[[SEND_IMAGE:URL|Legenda]]` no Instagram:**
  - `processWaEvent` (`lines 738-764`) trata `[[SEND_IMAGE:...]]`, `[[ROUTE:...]]`, `[[OPEN_TICKET:...]]`, `[[SCHEDULE:...]]` e `matchesHandoffKeyword` (`lines 557-586`) apenas no bloco do WhatsApp.
  - No Instagram, `toGraphMessage` (`src/lib/instagram/api.ts:384-386`) só envia `{ attachment: { type: "image", ... } }` se `!m.text`, e não há helper dedicado `igSendText` / `igSendImage` que respeite `igAcc.ig_user_id` (`opts.igUserId` em `sendMessage`) com `typingOn` + `recordOutbound`.
- **Janela de 24h no envio automático da IA:**
  - `processWaEvent` não checa janela 24h (WhatsApp Evolution não tem, Cloud API retorna erro). No Instagram DM, `sendMessage` falhará com `IgApiError.isWindowClosed` fora da janela de 24h (e para `story_mention` ou mensagens antigas é preciso respeitar `windowOpen(ctx)` antes de gastar tokens de LLM!).

#### (3) Não existe e será criado
- Chave por workspace `instagram_ai_agent` (default `false`) em `src/lib/workspace/features.ts`.
- Testes de caracterização do `processWaEvent` e `processEvent` **antes** de qualquer alteração (conforme exigência do P5 Fase 2/3 item 1).
- Função nova dedicada para atendimento por agente no Instagram (ex.: `src/lib/runtime/ig-agent-reply.ts`, evitando refatorar `processWaEvent` conforme orientação de baixo risco do P5) que:
  1. Reaproveita os mesmos serviços de baixo nível (`findActiveAgentForChannel`, `matchesHandoffKeyword`, `loadHistory`, `loadCustomerIdentityContext`, `runCmsUnifiedAttendance`, `buildAgentPrompt`, `generateReply`, `createAppointment`, `createTicketRecord`, `sendMessage`, `typingOn`, `recordOutbound`);
  2. Checa janela de 24h (`window_expires_at`), pausa do bot/opt-out (P3) e agrupamento (P4);
  3. Quebra/limita resposta para 1000 caracteres (Meta DM limit), remove marcações ocultas (`[[ROUTE]]`, `[[OPEN_TICKET]]`, `[[SCHEDULE]]`, `[[SEND_IMAGE]]`) e envia texto + imagens separadamente via `sendMessage` (com `{ igUserId: account.ig_user_id }`), tratando `IgApiError` (`isAuth` → `token_expired`, `isWindowClosed` → ignora sem crashar);
  4. Respeita a ordem estrita no `processEvent`: **fluxos e gatilhos existentes (`postback`, `waiting`, `story_mention`, `story_reply`, `dm_keyword`, `default_reply`) PRIMEIRO**; só entra no agente de IA se nenhum deles responder!

#### (4) Pontos de extensão mínimos (arquivo e função)
- `src/lib/runtime/process-event.ts` (`processEvent`, `lines 137-141`):
  - Verificar `default_reply` **antes** (ou definir se `default_reply` tem prioridade sobre o agente — no P5 diz *"passa por fluxos e gatilhos existentes PRIMEIRO e, se nada responder, pelo agente do canal 'instagram'"*). Logo após a linha 140 (quando nenhum fluxo/gatilho consumiu a DM, e apenas para `ev.kind === "message"` e `!ev.isEcho` e `conversation.status === "bot"`), chamar `if (isFeatureEnabled(wsSettings, "instagram_ai_agent")) { await handleInstagramAiReply(...); }` dentro de `try/catch` isolado.
  - Passar `wsSettings` e `igRouting` (`resolveChannelRouting`) no `processEvent` para suportar `preferredAgentId` e `area`.

#### (5) Riscos de regressão e testes que cobrem cada um
- **Risco 1 — Quebrar `processWaEvent` se tentar extrair lógica compartilhada às pressas:** *Cobertura existente:* nenhuma em `process-event.ts`. *Mitigação:* seguir a recomendação explícita do P5: **não** refatorar `processWaEvent` sem testes de caracterização prévios; preferir função nova dedicada (`ig-agent-reply.ts`) chamando os mesmos serviços de baixo nível.
- **Risco 2 — Agente atropelar fluxos/gatilhos existentes no Instagram (incluindo `default_reply` e comentários):** *Cobertura existente:* `src/lib/instagram/webhook.test.ts` (apenas normalização) e `src/lib/engine/core.test.ts` (apenas `advance()`). *Mitigação:* rodar `handleInstagramAiReply` somente após `default_reply` não ter consumido o evento, e nunca em `ev.kind === "comment"`.
- **Risco 3 — Envio falhar por limite >1000 chars ou `SEND_IMAGE` combinado com texto:** `toGraphMessage` (`instagram/api.ts:384`) ignora imagem se houver `text`. *Mitigação:* enviar texto limpo (≤ 1000 chars, ou dividido em chunks ≤ 950 chars) e cada `[[SEND_IMAGE]]` em chamada `sendMessage` separada `{ attachment: { type: "image", payload: { url } } }`.
- **Risco 4 — Gastar tokens de IA com usuário fora da janela de 24h:** checar `window_expires_at` antes de chamar o LLM.

#### (6) Dúvidas para confirmar antes da Fase 2
1. Na ordem de prioridade do Instagram: o gatilho `default_reply` (fluxo de resposta padrão) deve continuar tendo prioridade **sobre** o agente de IA do Instagram (como diz literalmente o P5: *"fluxos e gatilhos existentes PRIMEIRO e, se nada responder, pelo agente"*), ou em workspaces com agente no Instagram o agente deve ter prioridade sobre `default_reply` (como já ocorre no WhatsApp em `process-event.ts:551, 769`)? **Nota:** manter estritamente após `default_reply` garante zero quebra em contas que já usam `default_reply`, mas se um workspace tiver `default_reply` ativo, o agente não responderá até que pausar/remover esse gatilho.
2. Quando a resposta da IA no Instagram ultrapassar 1000 caracteres (mesmo com instrução de máx. 900 no prompt), devemos truncar em ~950 chars (como faz `generateReply` em `src/lib/runtime/ai.ts:41`) ou enviar em 2 mensagens sequenciais de até 950 chars?
3. No Instagram, áudios (`attachments` com `type: "audio"`) chegam com URL temporária da Meta CDN em `attachments[].payload.url`: devemos incluir download/transcrição desse formato no P5 (reaproveitando `audio_transcription` do P4) ou apenas Evolution/WhatsApp no P4?
