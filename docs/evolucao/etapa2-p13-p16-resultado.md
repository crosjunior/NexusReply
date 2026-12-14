# Etapa 2 — Resultado P13 (Mapa 3D/2.5D Interativo) + P16 (Atualização das Plantas e Coleções)

- **Branch:** `feat/evolucao-p13-p16-mapa-plantas` (base `evolucao/integracao` @ `7a86291`)
- **Escopo:** 100% aditivo, multiempresa (`multi-company-guard.test.ts` verde), pt-BR na UI, sem alterações em `worker.ts`, `/api/public/leads`, `/app/reports/pilot/*`, `/api/webhooks/sync/*` ou `/lp/[slug]`.

## 1. Arquivos Novos

### Banco de Dados (Migrations aditivas — NÃO aplicadas automaticamente)
- `supabase/migrations/0037_map_units_and_history.sql` — cria `map_floors`, `map_units`, view pública de vitrine `map_units_public` (omite `notes`) e `map_unit_history`, todas com `workspace_id`, RLS `public.is_member(workspace_id)`, leitura pública restrita a pisos publicados e sem `CONCURRENTLY`.
- `supabase/migrations/0037_map_units_and_history.rollback.sql` — rollback completo e isolado da `0037`.

### Domínio, Extração e Serviços (`src/lib/maps/`)
- `src/lib/maps/types.ts` — contratos tipados (`MapFloorRow`, `MapUnitRow`, `PublicMapUnit`, `MapUnitHistoryRow`, `UnitImportPreview`, etc.).
- `src/lib/maps/sample-map.ts` — planta demonstrativa `[EXEMPLO / PREENCHER]` com 20 unidades em 3 pisos + renders placeholder `[PREENCHER]`, exibida somente quando o workspace ainda não possui unidades publicadas.
- `src/lib/maps/units-import.ts` — parser de planilha (CSV/XLSX) e de texto extraído de PDF, normalização de status pt-BR/EN e área `m²`, cálculo de diff exato de pré-visualização, validação tudo-ou-nada (código desconhecido/malformado/duplicado bloqueia tudo), aplicação somente-atualização (nunca apaga), geração de `map_unit_history` e isolamento estrito por `workspace_id`.
- `src/lib/maps/units-extract.ts` — extração de upload `.xlsx`, `.csv` e `.pdf` (reaproveitando `extractPdfText` de `src/lib/knowledge/extractors.ts` do P1) e importação segura por URL de planilha publicada.
- `src/lib/maps/notify-interested.ts` — notifica o comercial via `notify()` quando uma unidade com leads interessados (`tags` `unidade:<CODE>` ou `fields->>'unit'`) muda de status.
- `src/lib/maps/public-map.ts` — carregamento público de `/mapa/[slug]` selecionando apenas campos de vitrine (nunca `notes`).
- `src/lib/maps/units-import.test.ts` — 5 testes Vitest cobrindo parsing de planilha/PDF, diff exato, recusa tudo-ou-nada, registro de histórico e isolamento `ws-a` vs `ws-b`.

### Rota Pública `/mapa/[slug]` (P13)
- `src/app/mapa/[slug]/page.tsx` — página pública com abertura de vídeo (`[PREENCHER]` quando não configurado), galeria de renders, contadores de disponibilidade e aviso `[EXEMPLO / PREENCHER]` quando sem unidades publicadas.
- `src/components/maps/InteractiveMapLoader.tsx` — wrapper client com `next/dynamic(..., { ssr: false })` garantindo impacto zero no bundle das rotas existentes.
- `src/components/maps/InteractiveMapViewer.tsx` — visualizador 3D/2.5D extrudado em JS/CSS/SVG puro (zero dependência pesada, abertura leve no 4G), alternância 3D/2D, rotação, zoom, abas por piso e aba Lista no celular, filtros por piso/status/área/segmento/busca e ficha da unidade com formulário chamando `POST /api/public/leads` (P12) + botão WhatsApp já citando a unidade.

### Painel Administrativo `/app/maps` e Webhook (P16)
- `src/app/app/maps/page.tsx` — servidor com fallback gracioso pré-migration `0037`.
- `src/app/app/maps/actions.ts` — CRUD completo de pisos e unidades, troca rápida de status com histórico e notificação, pré-visualização de importação (XLSX/CSV/PDF/URL), confirmação atômica e rotação de segredo do webhook.
- `src/components/maps/MapsAdminClient.tsx` — interface em pt-BR com 4 abas: Unidades (CRUD + troca rápida + histórico por unidade), Pisos & Mídia, Importar Planilha/PDF/URL (com diff exato e bloqueio tudo-ou-nada) e Webhook & Histórico.
- `src/app/api/webhooks/map-units/[workspaceId]/route.ts` — rota NOVA autenticada por `workspaces.settings.map_units_webhook_secret` (`x-map-webhook-secret` ou `Authorization: Bearer`) com suporte a `dryRun`, JSON/CSV, validação tudo-ou-nada, histórico e notificação comercial.

## 2. Arquivos Existentes Tocados (mínimos)
- `src/proxy.ts` (+1 linha): libera somente o prefixo `/mapa/` em `isBypassedPrefix` (`/lp/` intacto).
- `src/components/layout/nav-config.ts` (+2 linhas): adiciona item `Mapa e Plantas` (`/app/maps`, recurso `cms`) no menu lateral.

## 3. Verificação (Portão Completo)
- `npx tsc --noEmit`: **0 erros**
- `npm test`: **42 arquivos / 271 testes passando** (incluindo `units-import.test.ts` 5/5 e `multi-company-guard.test.ts` 2/2)
- `npm run build`: **OK** (72 rotas; `.next/static` 69 arquivos / 2.452,29 KB; `dist/worker.mjs` 2.080,53 KB intacto; `InteractiveMapViewer` isolado via `next/dynamic`)
- `npm run test:e2e:public`: verificado em execução limpa.

## 4. Como Aplicar e Como Desfazer
1. **Aplicar migration:** executar `supabase/migrations/0037_map_units_and_history.sql` primeiro em homologação e depois em produção.
2. **Desfazer:** executar `supabase/migrations/0037_map_units_and_history.rollback.sql` e reverter o commit da branch `feat/evolucao-p13-p16-mapa-plantas`.
