# Reconhecimento Onda 2 (P7–P12) — `evolucao/integracao`

Base: próximo número livre de migration = **`0030`** (após `0029_user_manager_and_platform_brand.sql`).
`feature-keys.ts:1-8` possui 7 chaves (P2–P6). Novas chaves: `qualification_v2`, `round_robin`, `no_reply_radar` (P7), `calendar_integration` (P8), `proactive_agents` (P9), `proposals` (P11). P10/P12 sem chave.

---

## P7. Qualificação, handoff com resumo e distribuição
- **Já existe:**
  - Scoring atual: `lead_scoring_models`, `lead_scores` (`0010:409-445`), `src/lib/crm/lead-scoring.ts:142-200`, `src/lib/crm/lead-features.ts:13-84`, `src/app/app/lead-intelligence/actions.ts:22-129`.
  - Handoff & tags ocultas: `matchesHandoffKeyword` (`src/lib/ai/agent-service.ts:80-88`); handoff WA (`src/lib/runtime/process-event.ts:1105-1132`) e IG (`src/lib/runtime/ig-agent-reply.ts:188-229`) atualizam `conversations.status='human'`, `human_handoff=true` e disparam `runAutomations(..., "conversation_handoff")` (`src/lib/crm/automation-runner.ts:26`). Remoção/parsing de `[[ROUTE]]`, `[[OPEN_TICKET]]`, `[[SCHEDULE]]`, `[[SEND_IMAGE]]` em `src/lib/runtime/wa-ai-reply.ts:92-187` e `ig-agent-reply.ts`.
  - Filas/áreas/membros/SLA/notificações: `src/lib/crm/areas.ts:1-131`, `queues` (`0010:242`, `0013:14`, `0014:5-9`), `src/lib/crm/ticket-routing.ts:126-181` (classifica chamados por palavra-chave), `loadMembers` (`src/lib/crm/members.ts:14-31`), `user_profiles.manager_user_id` (`0029:7-8`), `src/lib/crm/sla-monitor.ts:31-91` (só `tickets`), `notify()` (`src/lib/crm/audit.ts:56-76`).
- **Extensão mínima + chaves:**
  - `src/lib/workspace/feature-keys.ts`: `qualification_v2`, `round_robin`, `no_reply_radar` (todas `false` por padrão) + config opcional (prazo radar, horário comercial, limite alertas).
  - `src/lib/ai/agent-service.ts:94` (`buildAgentPrompt`): injetar critérios/perguntas só se `qualification_v2=true`.
  - `src/lib/runtime/wa-ai-reply.ts` e `ig-agent-reply.ts`: parser tolerante de `[[QUALIFY:...]]` antes do envio ao cliente, gravar resposta, somar nota adicional no card (sem alterar `scoreLead()`) e gerar resumo IA no handoff + `conversation_handoff`.
  - `src/lib/runtime/worker.ts:320` (`tick`): job isolado do `no_reply_radar` com `acquire_lock` e teto de alertas; aba/lista "Sem resposta" em `src/components/inbox/Inbox.tsx`.
- **Migration `0030` (aditiva):**
  - Tabelas `qualification_configs`, `qualification_responses`, `round_robin_state` (com RLS `is_member(workspace_id)`); colunas nullable em `deals`/`conversations` (nota/resumo qualificação, `no_reply_alert_count`, `no_reply_last_alert_at`) e `workspace_members.is_absent` (`boolean default false`). **Sem alteração de enum/check/policy existente.**
- **Riscos:** `src/lib/cms/orchestrator.ts` também gera `reply` para `wa-ai-reply.ts:64`; garantir strip de `[[QUALIFY]]` no ponto único pós-LLM antes de enviar. `sla-monitor.ts:7-8` usa throttle em memória; o radar em worker multi-instância precisa de colunas persistidas + `acquire_lock`.

## P8. Agenda real com Google e Microsoft, confirmação e lembretes
- **Já existe:**
  - Tabelas: `calendar_connections` (`0004:97-116`, `provider check ('google','outlook')`, `access_token_enc`, `refresh_token_enc`, `token_expires_at`, **sem `user_id`**) e `appointments` (`0004:119-138` + `0010:18-20` `description`, `provider_event_id`, `deal_id`; `status check ('scheduled','cancelled','rescheduled')`).
  - Código: `src/lib/calendar/service.ts:45-175` (só monta URL estática de convite `calendar.google.com/calendar/render` / `outlook.live.com`; `getNextAvailableSlots` gera slots fixos 10/14/16h sem freebusy), `src/components/settings/CalendarConnectionsCard.tsx:17-126`, `src/app/app/connections/actions.ts:10-85` (salva placeholder cifrado), `src/lib/crypto.ts:13-51` (`encrypt`/`decrypt`/`signState`/`readState`), `agent-service.ts:144-206` (`[[SCHEDULE:ISO|Título]]`), `wa-ai-reply.ts:164-180`.
- **Extensão mínima + chave:**
  - `feature-keys.ts`: `calendar_integration`.
  - Rotas OAuth novas em `/api/calendar/{google,microsoft}/{connect,callback}` (padrão `src/app/api/instagram/connect/route.ts:9-14`; `src/proxy.ts:13` já libera `/api/`) + card no perfil do usuário + vars opcionais no `.env.example`.
  - `src/lib/calendar/service.ts`: `freebusy`/Graph `getSchedule` do executivo designado (fallback para link atual se desconectado), criação de evento com Meet/Teams, remarcação/cancelamento; `jobs.ts:4` + `worker.ts` para lembretes 24h e 1h antes no WhatsApp; mover card para "Reunião marcada".
- **Migration `0031` (aditiva):**
  - Colunas nullable `user_id uuid references auth.users(id) on delete set null` em `calendar_connections` e `appointments`; colunas nullable em `appointments` (`meeting_type`, `reminder_24h_sent_at`, `reminder_1h_sent_at`, `attendance_status`); tabela `appointment_types` (por workspace, RLS `is_member`). **Sem alterar `appointments_status_check`** se status de presença ficar em `attendance_status` nullable.
- **Riscos / Bloqueio externo:** `service.ts:152` usa `setHours()` no TZ do host (UTC no `node:22-alpine`), exigindo cálculo explícito em `America/Sao_Paulo`. **Bloqueio de setup externo:** criar apps OAuth no Google Cloud e Azure com URLs de callback (pedir ao usuário conforme prompt).

## P9. Agentes proativos: aquecimento, follow-up, reativação e pós-reunião
- **Já existe:**
  - `ai_agents` (`0004:141-165`), `worker.ts:320-425` (`tick`, `acquire_lock`, `claimJobs`), `jobs.ts:4-80` (`JobType`, `enqueueDeduped` com `0027_jobs_dedupe_key.sql`), `bot_paused_until` e `opted_out_at` (`0026:10-14`), `src/lib/runtime/bot-control.ts`, `waSendText` (`src/lib/runtime/wa-send.ts:39-48`, Cloud API e Evolution via `whatsapp_accounts.provider` `0006:10`), `contacts.window_expires_at` (`0001:89`, `process-event.ts:853`).
- **Extensão mínima + chave:**
  - `feature-keys.ts`: `proactive_agents` + config (`dry_run` padrão `true`, janela de horário permitido, limite global/hora).
  - `worker.ts:320` + `jobs.ts:4`: job isolado por régua protegido por `acquire_lock` e `enqueueDeduped` (`proactive:<rule>:<contact>:<step>`), respeitando `opted_out_at`, `status === 'bot'`, `isBotPaused`, horário permitido, allowlist e `window_expires_at` (template aprovado na Cloud API fora de 24h; Evolution texto direto).
- **Migration `0032` (aditiva):**
  - Tabelas `proactive_rules`, `proactive_allowlist`, `proactive_dispatches` (com `status` incl. `'dry_run'`, `dedupe_key` unique para idempotência e RLS `is_member`). **Sem alterar tabelas existentes.**
- **Riscos:** risco alto de disparo real indevido — manter `proactive_agents=false` e `dry_run=true` + allowlist obrigatória por padrão. `consume_rate` (`0001:248`) exige FK em `ig_accounts`, portanto limite global/hora deve consultar `proactive_dispatches`.

## P10. Dashboard e KPIs do piloto, relatório final
- **Já existe:**
  - `src/app/app/reports/page.tsx:19-180` (consulta `deals`, `pipeline_stages`, `tickets`, `conversations`, `ai_token_usage`, `queues`, `knowledge_documents`, `automations`, `audit_logs`, `privacy_requests`; `channelFilter` restrito a `whatsapp|instagram|all` na L27).
  - `src/lib/crm/agent-analytics.ts:81-180` + `0015_agent_analytics.sql:5-16` (`conversations.first_inbound_at`, `first_response_at`, `resolved_at`, `human_handoff`, `reopen_count`).
  - `messages` (`0001:145-157`, só índice `(conversation_id, created_at)`), `deal_stage_history` (`0010:225-237`), `lead_scores` (`0010:429-445`), `appointments` (`0004:119`).
- **Extensão mínima:**
  - Sem chave em `feature-keys.ts` (somente leitura). Aba/rota nova (`/app/reports/pilot` ou aba em `reports/page.tsx` sem alterar queries atuais).
  - Exportação via `@media print` ou mesma lib PDF do P11.
- **Migrations `0033` (objetos) + `0034` (índices concorrentes):**
  - `0033`: tabela `pilot_configs` (data início do piloto, metas configuráveis, RLS `is_member`) + views/funções SQL agregadas (1ª resposta bot vs humano via `messages.source`, mediana/`percentile_cont`, qualificação, reuniões, conversão, proativos).
  - `0034` (arquivo separado, **sem** transação, `CREATE INDEX CONCURRENTLY`): `messages(workspace_id, direction, source, created_at)` e `conversations(workspace_id, created_at)`.
  - **Atenção enum/check:** `appointments.status` (`0004:130`) só aceita `('scheduled','cancelled','rescheduled')`; para "realizadas/no-show", ler `attendance_status` (P8) ou aprovar alteração do CHECK.
- **Riscos:** `conversations.first_response_at` (`src/lib/runtime/effects.ts:51-56`) grava apenas o 1º outbound (bot ou humano juntos); separar bot vs humano exige agregar `messages`, tornando os índices `CONCURRENTLY` obrigatórios.

## P11. Propostas comerciais
- **Já existe:**
  - `src/components/crm/DealEditor.tsx:77-120`, `src/app/app/deals/[id]/page.tsx:21-120`, `src/app/app/deals/actions.ts:109` (`moveDealStage`), `deals.products` jsonb (`0010:214`).
  - Catálogo: `products` (`0010:136-153`, `0011:10-44` com `attributes`, `offer_type`, `availability_status`, `price`) e `src/lib/crm/products.ts:83-160`.
  - Storage: padrão bucket + policies em `0009_knowledge_images_and_edit.sql:14-26` (`knowledge-media`).
  - WhatsApp: `waSendText`/`waSendImage` (`src/lib/runtime/wa-send.ts:39-71`), `whatsapp/api.ts:90-149`, `whatsapp/evolution.ts:293-313` — **não existe envio de documento/PDF**.
  - PDF: `package.json:29` tem apenas `unpdf` (leitura). **Nenhuma lib de geração de PDF instalada.**
- **Extensão mínima + chave:**
  - `feature-keys.ts`: `proposals`.
  - `wa-send.ts` + `whatsapp/api.ts` + `whatsapp/evolution.ts`: adicionar `waSendDocument` (`type: "document"` na Cloud API / `mediatype: "document"` na Evolution).
  - `DealEditor.tsx` / `deals/[id]/page.tsx`: botão condicional "Gerar proposta" (atrás de `proposals`), atividade automática e atualização de status refletindo no funil via `moveDealStage`.
- **Migration `0035` (aditiva):**
  - Tabelas `proposal_templates` e `proposals` (`deal_id`, `number`, `version`, `status`, `storage_path`, `snapshot` jsonb; RLS `is_member`) + bucket privado `'proposals'` em `storage.buckets` com policies por workspace em `storage.objects`. **Sem alterar `deals` nem `products`.**
- **Riscos / Dependência nova:** `Dockerfile:2,23` (`node:22-alpine`) + `next.config.ts:13` (`output: "standalone"`) impedem Chromium/Puppeteer ou binários pesados; `pdfkit` exige cuidado com fontes `.afm` no standalone. **Recomendação leve:** **`pdf-lib`** (JS pura, zero deps nativas, StandardFonts embutidas, baixo consumo de memória/CPU).

## P12. Chatbot do site, ponte para WhatsApp e API de leads
- **Já existe:**
  - `src/proxy.ts:11-22` (`isBypassedPrefix` libera `/api/`, `/lp/`, `/portal/`, `/kickoff`, `/r/`).
  - `src/app/api/public/lp/[slug]/route.ts:6-36` (padrão público com CORS).
  - `consume_rate` (`0001:248-261`) + `rate_buckets` (`0001:241-246`).
  - `ensureAutoDealForContact` (`src/lib/crm/auto-deal.ts:10,28-32` já suporta `"site"`) e `ContactOrigin` (`src/lib/crm/contact-origin.ts:1,40-46` já suporta `"site"`).
  - Pontos que assumem só `whatsapp`/`instagram` (ou `else => instagram`): `src/components/inbox/Inbox.tsx:31,83-87,115-117,365`, `src/app/app/actions.ts:199`, `src/components/contacts/ContactsManager.tsx:526-527`, `src/app/app/reports/page.tsx:27,185-186`, `src/lib/runtime/effects.ts:138,158`, `src/lib/runtime/types.ts:31,51,79`. `src/lib/cms/orchestrator.ts:633` já aceita `"webchat"`.
- **Extensão mínima:**
  - Sem chave em `feature-keys.ts` (opt-in por widget/API key).
  - Rotas novas: `POST /api/public/leads`, `GET /widget.js`, rotas públicas de chat do site (se não ficarem sob `/api/*`, liberar só as rotas novas em `src/proxy.ts:11-22`).
  - Ponte WhatsApp em `src/lib/runtime/process-event.ts:829+` (`processWaEvent`): checagem de código curto isolada em `try/catch` para unificar contato/histórico.
  - Tratar `channel === "site"` explicitamente em `Inbox.tsx`, `actions.ts`, `effects.ts`, `reports/page.tsx`, `types.ts`.
- **Migration `0036` (EXIGE APROVAÇÃO P0 PARA ALTERAR CHECKS EXISTENTES):**
  - **Alteração de CHECKs existentes:** `contacts_channel_check` (`0008:6-8`, hoje `('instagram','whatsapp','manual')`) e `conversations_channel_check` (`0003:38`, hoje `('instagram','whatsapp')`) precisam incluir `'site'`.
  - **Aditivo:** `workspace_public_keys`, `webchat_configs`, `site_whatsapp_bridges`, `public_rate_buckets` + RPC `consume_public_rate(bucket_key text, max_per_hour int)`.
- **Riscos críticos:**
  1. `rate_buckets` (`0001:242`) tem **FK para `ig_accounts(id)`** — chamar `consume_rate` com IP/workspace quebrará por FK; obrigatório criar `public_rate_buckets` + `consume_public_rate`.
  2. `actions.ts:199`, `Inbox.tsx:115,365` e `effects.ts:158` assumem `else => instagram`; sem tratar `"site"`, respostas da Inbox ao canal `"site"` falharão na API do Instagram.
  3. Variáveis novas opcionais no `.env.example` para reCAPTCHA v3 (`RECAPTCHA_V3_SITE_KEY` / `RECAPTCHA_V3_SECRET_KEY`).
