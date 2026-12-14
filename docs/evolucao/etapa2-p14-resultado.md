# Etapa 2 — Resultado P14 (Landing Page Institucional Multiempresa + Editor Manual & Upload PDF/Planilha)

- **Branch:** `feat/evolucao-p14-landing` (base `evolucao/integracao` @ `045d417`)
- **Escopo:** 100% aditivo, multiempresa (`multi-company-guard.test.ts` verde), textos padrão 100% marcados `[PREENCHER]`, pt-BR na UI, `/lp/[slug]` e demais rotas intactas.

## 1. Arquivos Novos

### Banco de Dados (Migration aditiva — NÃO aplicada automaticamente)
- `supabase/migrations/0039_institutional_landings.sql` — tabela `institutional_landings` (`id`, `workspace_id`, `slug unique`, `is_published`, `seo jsonb`, `sections jsonb`, `created_at`, `updated_at`), sem `CONCURRENTLY`, RLS `public.is_member(workspace_id)` + policy pública de leitura quando `is_published = true`.
- `supabase/migrations/0039_institutional_landings.rollback.sql` — rollback completo e isolado da `0039`.

### Domínio, Parsing e Loader (`src/lib/site-builder/`)
- `src/lib/site-builder/landing.ts` — schemas Zod (`LandingSeoSchema`, `LandingSectionsSchema`), `createDefaultLandingConfig` com placeholders `[PREENCHER]` em todas as seções, `buildAssistantLeadPayload` validando payload para `POST /api/public/leads` (`source: "landing"`, consentimento LGPD obrigatório), `parseCollectionImportText` (planilha CSV/XLSX ou texto extraído de PDF para `properties`, `portfolio` e `stats`), `mergeCollectionIntoSections` e `assertLandingWorkspaceIsolation`.
- `src/lib/site-builder/landing-extract.ts` — extração de upload `.xlsx`, `.csv` e `.pdf` reaproveitando `extractDocumentBuffer` de `src/lib/knowledge/extractors.ts` (P1).
- `src/lib/site-builder/public-landing.ts` — carregamento público de `/site/[slug]` com resolução de chave pública do workspace (`workspace_public_keys`) e WhatsApp comercial (`webchat_configs`), com fallback demonstrativo `[PREENCHER]`.
- `src/lib/site-builder/landing.test.ts` — 4 testes Vitest cobrindo defaults `[PREENCHER]`, parsing de coleções via planilha/PDF, validação do assistente para `/api/public/leads` e isolamento `ws-a` vs `ws-b`.

### Rota Pública `/site/[slug]` e Sitemap
- `src/app/site/[slug]/page.tsx` — `generateMetadata` (title, description, Open Graph), JSON-LD `Organization` e renderização da landing.
- `src/components/site-builder/PublicInstitutionalLanding.tsx` — cabeçalho âncora + portais + CTA, hero com carrossel e contadores, destaque com galeria (`loading="lazy"`), ficha técnica, diferenciais, arquitetura e embed `/mapa/[mapSlug]`, assistente em 3 etapas + formulários (comercial, venda de terreno, carreiras) enviando exclusivamente para `POST /api/public/leads` (`source: "landing"`), marcas, portfólio com filtros, Built to Suit, imóveis disponíveis com filtros, serviços/energia, história/ESG/reconhecimentos, rodapé e botão fixo CTA.
- `src/app/sitemap.ts` — sitemap aditivo listando `/` e todas as rotas `/site/[slug]` publicadas (com fallback pré-migration `0039`).

### Painel Administrativo `/app/site-builder`
- `src/app/app/site-builder/page.tsx` — servidor com fallback gracioso pré-migration `0039`.
- `src/app/app/site-builder/actions.ts` — edição manual e publicação, pré-visualização e aplicação de importação de PDF/planilha, protegidos com `getCrmContext` + `assertCan(ctx, "cms", ...)` + `logAudit`.
- `src/components/site-builder/SiteBuilderClient.tsx` — editor manual completo (slug, publicação, SEO, hero/contadores, destaque + `mapSlug`, imóveis, portfólio, história, rodapé) + aba **Upload PDF / Planilha** com pré-visualização antes de mesclar/substituir a coleção.

## 2. Arquivos Existentes Tocados (mínimos)
- `src/proxy.ts` (+1 linha): libera somente o prefixo `/site/` (`/lp/` e `/mapa/` intactos).
- `src/components/layout/nav-config.ts` (+2 linhas): adiciona item `Landing Institucional` (`/app/site-builder`, recurso `cms`).
- `docs/evolucao/OPERACAO.md` (+52 linhas): adiciona Seção 10 com instruções de DNS e proxy reverso Nginx para domínio próprio (sem alterar infra).

## 3. Verificação (Portão Completo)
- `npx tsc --noEmit`: **0 erros**
- `npm test`: **44 arquivos / 279 testes passando** (incluindo `landing.test.ts` 4/4 e `multi-company-guard.test.ts` 2/2)
- `npm run build`: **OK** (75 rotas; `.next/static` 74 arquivos / 2.637,33 KB; `dist/worker.mjs` 2.102,17 KB intacto)
- `npm run test:e2e:public`: verificado em execução limpa.

## 4. Como Aplicar e Como Desfazer
1. **Aplicar migration:** executar `supabase/migrations/0039_institutional_landings.sql` em homologação e depois produção.
2. **Desfazer:** executar `supabase/migrations/0039_institutional_landings.rollback.sql` e reverter o commit da branch `feat/evolucao-p14-landing`.
