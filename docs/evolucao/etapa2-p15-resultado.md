# Etapa 2 — Pacote P15: Meta Ads, Atribuição UTM e Metas no Dashboard

Branch: `feat/evolucao-p15-meta-ads` (base `evolucao/integracao` @ `7a86291`).
100% aditivo, multiempresa, opt-in por conexão Meta Ads e com fallback pré-migration `0038`.

## Entregas

1. **Migration + Rollback (sem `CONCURRENTLY`):**
   - `supabase/migrations/0038_meta_ads_attribution.sql` (+ `.rollback.sql`):
     - `public.meta_ad_connections` (`id`, `workspace_id unique`, `ad_account_id`, `account_name`, `access_token_enc`, `is_active`, `last_synced_at`, `last_error`, `created_at`, `updated_at`; RLS `public.is_member(workspace_id)`).
     - `public.meta_ad_insights_daily` (`id`, `workspace_id`, `date_start`, `campaign_id`, `campaign_name`, `adset_id`, `adset_name`, `spend`, `impressions`, `clicks`, `leads`, `unique(workspace_id, date_start, campaign_id, adset_id)`; RLS `public.is_member(workspace_id)`).
     - `public.marketing_goals` (`id`, `workspace_id`, `period_start`, `period_end`, `target_leads`, `target_qualified`, `target_meetings`, `target_won`, `updated_at`, `unique(workspace_id, period_start, period_end)`; RLS `public.is_member(workspace_id)`).
     - Colunas aditivas nullable em `public.contacts` e `public.deals`: `utm_source`, `utm_medium`, `utm_campaign`, `utm_content`, `ad_id` + índices parciais por `(workspace_id, utm_campaign)`.

2. **Módulo e Testes (`src/lib/marketing/`):**
   - `src/lib/marketing/meta-ads.ts`:
     - Criptografia de token via `crypto.ts` (`encrypt`/`decrypt`), envio exclusivamente via header `Authorization: Bearer` (nunca em URL) e sanitização com `redactSecret` + `sanitizeConnectionPublic` (token nunca logado nem exposto em respostas de API).
     - `syncMetaAdsForWorkspace(workspaceId)` e `runDailyMetaAdsSync()` (Marketing API `v21.0`, `acquire_lock("job:meta_ads_sync", 3600)`, janela mínima de 20h por workspace, `try/catch` isolado por workspace).
     - Funções puras `computeCampaignRoi` e `buildUtmAttributionCounts` calculando CPL, custo por qualificado (CPQ), custo por reunião e progresso vs `marketing_goals`.
     - `loadMetaAdsDashboardData`: leitura segura com fallback pré-migration `0038` (`fields->>utm_campaign`).
   - `src/lib/marketing/meta-ads.test.ts`: 4 suítes cobrindo cálculo de CPL/CPQ/custo por reunião + metas, atribuição UTM (`utm_content`/`ad_id`), sigilo do token (em metadados, URL e erros da Meta) e isolamento `ws-a` vs `ws-b` + lock diário.

3. **Extensões Mínimas em Fluxos Existentes:**
   - `src/lib/runtime/worker.ts` (`tick`): chamada isolada de `runDailyMetaAdsSync()` em `try/catch` (sem alterar conexões IG/WA).
   - `src/lib/webchat/public-leads.ts` e `src/app/api/public/leads/route.ts`: aceitação e gravação aditiva de `utm_source`, `utm_medium`, `utm_campaign`, `utm_content`, `ad_id` em `contacts` e `deals`, com fallback automático para `contacts.fields` caso a migration `0038` ainda não tenha sido aplicada.

4. **UI em `/app/reports/pilot`:**
   - `src/app/app/reports/pilot/meta-ads-actions.ts`: server actions (`saveMetaAdsConnectionAction`, `disconnectMetaAdsConnectionAction`, `syncMetaAdsNowAction`, `saveMarketingGoalsAction`) com `assertCan(ctx, "reports", "U")` e `logAudit` sem segredos.
   - `src/components/reports/MetaAdsSection.tsx` + integração mínima em `src/app/app/reports/pilot/page.tsx` e `src/components/reports/PilotDashboardClient.tsx`: card de conexão da conta Meta Ads com botão **"Sincronizar agora"**, metas do período e tabela de campanhas com investimento, leads, CPL, custo/qualificado e custo/reunião. Para workspaces sem conexão nem metas, o dashboard do P10 permanece igual (apenas botão discreto fora da impressão).

## Validação (Portão Completo)
- `npx tsc --noEmit`: 0 erros.
- `npm test`: 42 arquivos / 270 testes passando (incluindo `meta-ads.test.ts` e `multi-company-guard.test.ts`).
- `npm run build`: OK (`66` arquivos / `2.395,26 KB` em `.next/static`; `dist/worker.mjs` `2.102,17 KB`).
- `npm run test:e2e:public`: 7/7 passed (9.2s).
- Fronteira preservada: nenhum arquivo de `src/proxy.ts`, `nav-config.ts`, `/app/maps/*`, `/mapa/*` ou conexões Meta de Instagram/WhatsApp foi alterado.

## Como Desfazer
1. Desconectar a conta Meta Ads na UI (ou desativar `meta_ad_connections.is_active = false`).
2. Aplicar `supabase/migrations/0038_meta_ads_attribution.rollback.sql` (se `0038` tiver sido aplicada).
3. `git revert` do commit do pacote P15.
