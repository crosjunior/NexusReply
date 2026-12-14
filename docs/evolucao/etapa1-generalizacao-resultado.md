# Etapa 1 — Resultado da Generalização Multiempresa (Legado)

- **Branch:** `feat/evolucao-generalizacao-legado` (a partir de `evolucao/integracao` @ `9d97c6d`)
- **Escopo:** Remoção de hardcodes legados de cliente/instância da Parte 4 de `docs/evolucao/recon-plataforma.md`, preservando 100% de compatibilidade retroativa (acesso do SuperAdmin e leitura de todas as respostas gravadas em `kickoff_responses`).

## Entregas realizadas

1. **SuperAdmin e Suporte centralizados (`src/lib/platform/super-admin.ts` + `super-admin.test.ts`):**
   - `isPlatformSuperAdmin(email)` lê `SUPER_ADMIN_EMAILS` (separados por vírgula), mantendo fallback centralizado único apenas quando a variável não está definida no ambiente.
   - `getPlatformSupportEmail()` lê `NEXT_PUBLIC_SUPPORT_EMAIL`.
   - Adicionadas chaves vazias no `.env.example`: `SUPER_ADMIN_EMAILS=`, `NEXT_PUBLIC_SUPPORT_EMAIL=` e `EVOLUTION_MANAGER_URL=`.
   - Removidos hardcodes repetidos em `src/lib/supabase/server.ts`, `src/lib/company/multi-company.ts`, `src/app/app/admin/page.tsx`, `src/app/app/admin/actions.ts`, `src/app/app/admin/ai-actions.ts`, `src/app/app/admin/usage-actions.ts`, `src/app/app/admin/kickoff/page.tsx`, `src/components/admin/AdminUsersManager.tsx` e `src/app/app/layout.tsx`.
2. **Evolution API (`src/lib/whatsapp/evolution.ts`):**
   - Removido UUID fixo em `DEFAULT_MANAGER_URL`, usando `process.env.EVOLUTION_MANAGER_URL || ""`.
3. **Limpeza de placeholders, presets e stopwords (`src/components/*`, `src/app/app/*`, `src/lib/*`):**
   - Limpeza de textos/placeholders específicos sem alterar IDs, rotas ou comportamento em: `CompanyAdminManager.tsx` (`"Azul Oceano"`), `DealsBoard.tsx`, `ProductsManager.tsx`, `QueuesManager.tsx`, `KnowledgeImageUploader.tsx`, `CmsOverviewClient.tsx`, `cms/actions.ts`, `company/actions.ts`, `GroupsAndProfileTabs.tsx`, `WorkspaceHubClient.tsx`, `InstagramPhoneMockup.tsx`, `page-help.ts`, `ig-agent-reply.ts` / `wa-ai-reply.ts`, `areas.ts`, `agent-service.ts`, `ticket-routing.ts`, `intent.ts`.
   - `src/lib/knowledge/search.ts`: suporte a stopwords extras por workspace (`workspaces.settings.knowledge_stopwords` ou parâmetro `extraStopwords`), mantendo todos os testes existentes verdes + novo teste unitário.
4. **Kickoff multiempresa (preservando respostas existentes):**
   - Novos módulos genéricos `src/lib/kickoff/types.ts` (+ `types.test.ts`) e `src/lib/kickoff/questions.ts` (`villamar-questions.ts` mantido como re-export compatível).
   - `src/app/app/admin/kickoff/page.tsx` e `src/components/admin/KickoffResponsesViewer.tsx`: listam e filtram todos os `project_slug` existentes dinamicamente (sem `.eq("project_slug", "villamar")`), exibindo badge de projeto e exportando `.md` com nome baseado no slug.
   - `src/app/kickoff/page.tsx`, `actions.ts` e `KickoffFormClient.tsx`: aceitam `?projeto=<slug>`, aplicam branding genérico via `getPlatformBrand()` (`getPlatformBrandConfig()`), rascunho por slug no `localStorage` e exportações nomeadas por `projectSlug`.
5. **Guarda multiempresa (`src/lib/company/multi-company-guard.test.ts`):**
   - Allowlist reduzida de **27 arquivos** para **1 arquivo** (`src/lib/platform/super-admin.ts`, contendo apenas o fallback único de compatibilidade do SuperAdmin).
   - Zero alterações em `supabase/migrations/` (`0001`–`0036`).

## Portão de validação

| Verificação | Resultado |
|---|---|
| `npx tsc --noEmit` | Passou (`0` erros) |
| `npm test` | **41 arquivos / 266 testes** passaram |
| `npm run build` (`next build` + `build:worker`) | Passou (`dist/worker.mjs` 2.0mb) |
| `npm run test:e2e:public` | **7/7** passaram (incluindo `GET /kickoff` 200) |
