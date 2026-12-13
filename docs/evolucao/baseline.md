# Linha de Base — Fase 0 (`evolucao/integracao`)

Data da medição: `2026-12-13`  
Branch atual: `evolucao/integracao`  
Commit HEAD: `37b30ab` (`chore: linha de base antes da evolucao (orchestrator, knowledge search) + documento de evolucao`)  
Ambiente: Windows / PowerShell 5.1, Node.js, Next.js `16.5.0` (Turbopack), Vitest `5.0.5`, TypeScript `5.9.0`.

> **Regra da Fase 0:** Nenhuma alteração de código, migration, banco ou correção foi executada. Todos os comandos abaixo foram executados apenas para registro da linha de base.

---

## 1. `git status --short`

```text
?? deploy-ssm.json
```

Branch verificada com `git branch --show-current`: `evolucao/integracao`.  
Arquivo não rastreado pré-existente: `deploy-ssm.json` (mantido intocado).

---

## 2. `npx tsc --noEmit`

- **Resultado:** Sucesso (código de saída `0`)
- **Erros:** `0`
- **Saída:** sem erros nem avisos.

---

## 3. `npm test` (`vitest run`)

- **Resultado:** Sucesso (código de saída `0`)
- **Arquivos de teste:** `8 passed (8)`
- **Testes:** `87 passed (87)`
- **Falhas:** `0`
- **Duração:** `1.20s` (import `59%`, transform `27%`, tests `10%`, worker `4%`)

Detalhamento por arquivo observado na saída do Vitest:

| Arquivo | Testes | Status |
|---|---:|---|
| `src/lib/instagram/webhook.test.ts` | 2 | Passou |
| `src/lib/whatsapp/evolution-webhook.test.ts` | 6 | Passou |
| `src/lib/contacts/constants.test.ts` | 4 | Passou |
| `src/lib/company/multi-company.test.ts` | 7 | Passou |
| `src/lib/engine/core.test.ts` | 12 | Passou |
| `src/lib/crm/crm.test.ts` | 34 | Passou |
| `src/lib/knowledge/knowledge.test.ts` | 7 | Passou |
| `src/lib/cms/cms.test.ts` | 15 | Passou |
| **Total** | **87** | **8/8 arquivos** |

---

## 4. `npm run build` (`next build && npm run build:worker`)

- **Resultado:** Sucesso (código de saída `0`)
- **Next.js:** `16.5.0 (Turbopack)`
- **Tempos observados:**
  - `next.config.ts`: `175ms`
  - Compilação: `2.1s`
  - TypeScript: `3.2s`
  - Geração de páginas estáticas (`15/15` com 21 workers): `449ms`
  - Build do worker (`esbuild scripts/worker.ts ... --outfile=dist/worker.mjs`): `140ms`

### 4.1. Rotas reportadas pelo `next build`

> **Nota sobre o orçamento de bundle no Next.js 16.5.0 (Turbopack):** A saída padrão do `next build` no Next.js 16.5.0 com Turbopack não exibe a coluna `First Load JS` por rota (informa apenas o tipo `○ Static` vs `ƒ Dynamic` e o uso de `ƒ Proxy (Middleware)`). Por isso, além da tabela de rotas e do tamanho do bundle do worker (`dist/worker.mjs`), registramos na seção 4.2 os tamanhos reais de `.next/static` e dos maiores chunks em `.next/static/chunks/` como métrica objetiva de orçamento de bundle.

Total de entradas na tabela de rotas do `next build`: **57** (`3` estáticas `○`, `54` dinâmicas `ƒ`) + `ƒ Proxy (Middleware)`.

| Rota | Tipo |
|---|---|
| `/` | `○ (Static)` |
| `/_not-found` | `○ (Static)` |
| `/admin` | `ƒ (Dynamic)` |
| `/api/cron/tick` | `ƒ (Dynamic)` |
| `/api/health` | `ƒ (Dynamic)` |
| `/api/instagram/callback` | `ƒ (Dynamic)` |
| `/api/instagram/connect` | `ƒ (Dynamic)` |
| `/api/public/lp/[slug]` | `ƒ (Dynamic)` |
| `/api/webhooks/evolution` | `ƒ (Dynamic)` |
| `/api/webhooks/instagram` | `ƒ (Dynamic)` |
| `/api/webhooks/sync/[integracaoId]` | `ƒ (Dynamic)` |
| `/api/webhooks/whatsapp` | `ƒ (Dynamic)` |
| `/app` | `ƒ (Dynamic)` |
| `/app/admin` | `ƒ (Dynamic)` |
| `/app/admin/kickoff` | `ƒ (Dynamic)` |
| `/app/agents` | `ƒ (Dynamic)` |
| `/app/agents/[id]` | `ƒ (Dynamic)` |
| `/app/agents/new` | `ƒ (Dynamic)` |
| `/app/automations` | `ƒ (Dynamic)` |
| `/app/cms` | `ƒ (Dynamic)` |
| `/app/cms/[id]` | `ƒ (Dynamic)` |
| `/app/cms/usuarios` | `ƒ (Dynamic)` |
| `/app/company` | `ƒ (Dynamic)` |
| `/app/connections` | `ƒ (Dynamic)` |
| `/app/contacts` | `ƒ (Dynamic)` |
| `/app/contacts/[id]` | `ƒ (Dynamic)` |
| `/app/crm` | `ƒ (Dynamic)` |
| `/app/crm/activities` | `ƒ (Dynamic)` |
| `/app/crm/companies` | `ƒ (Dynamic)` |
| `/app/crm/companies/[id]` | `ƒ (Dynamic)` |
| `/app/crm/products` | `ƒ (Dynamic)` |
| `/app/deals` | `ƒ (Dynamic)` |
| `/app/deals/[id]` | `ƒ (Dynamic)` |
| `/app/deals/pipelines` | `ƒ (Dynamic)` |
| `/app/flows` | `ƒ (Dynamic)` |
| `/app/flows/[id]` | `ƒ (Dynamic)` |
| `/app/imports` | `ƒ (Dynamic)` |
| `/app/inbox` | `ƒ (Dynamic)` |
| `/app/knowledge` | `ƒ (Dynamic)` |
| `/app/knowledge/[id]` | `ƒ (Dynamic)` |
| `/app/lead-intelligence` | `ƒ (Dynamic)` |
| `/app/queues` | `ƒ (Dynamic)` |
| `/app/reports` | `ƒ (Dynamic)` |
| `/app/search` | `ƒ (Dynamic)` |
| `/app/settings` | `ƒ (Dynamic)` |
| `/app/templates` | `ƒ (Dynamic)` |
| `/app/tickets` | `ƒ (Dynamic)` |
| `/app/tickets/[id]` | `ƒ (Dynamic)` |
| `/app/wizard` | `ƒ (Dynamic)` |
| `/app/workspaces` | `ƒ (Dynamic)` |
| `/auth/callback` | `ƒ (Dynamic)` |
| `/kickoff` | `○ (Static)` |
| `/login` | `○ (Static)` |
| `/lp/[slug]` | `ƒ (Dynamic)` |
| `/portal/[workspaceId]` | `ƒ (Dynamic)` |
| `/r/[codigo]` | `ƒ (Dynamic)` |

Observação: na tabela acima constam 56 linhas de rota + `/_not-found`? Contagem exata da saída: `56` linhas sob `Route (app)` (`4` estáticas: `/`, `/_not-found`, `/kickoff`, `/login`; `52` dinâmicas `ƒ`) + `ƒ Proxy (Middleware)`.

### 4.2. Orçamento de Bundle (`.next/static` e `dist/worker.mjs`)

- **Worker (`dist/worker.mjs`):** `1.1mb` impresso pelo esbuild (`1077.10 KB` exatos em disco).
- **Assets estáticos (`.next/static`):** `60` arquivos, total **`2297.4 KB`**.
- **Top 15 maiores arquivos em `.next/static/chunks/`:**

| Chunk | Tamanho |
|---|---:|
| `2qvan9mb379s6.js` | `300.51 KB` |
| `0y2bxu-1lgh23.js` | `252.43 KB` |
| `3f59deov-4q1z.js` | `224.15 KB` |
| `3vtpdpri7767a.js` | `130.93 KB` |
| `0sytqxpvxd_eh.css` | `111.27 KB` |
| `0cz1d0mv5g_q7.js` | `109.96 KB` |
| `158b7vuer29qk.js` | `78.77 KB` |
| `0m8-dxv_aq39s.js` | `78.53 KB` |
| `2tuh_8yli4xot.js` | `52.44 KB` |
| `1qganplfz3hcr.js` | `49.71 KB` |
| `21mk0sba1oib-.js` | `43.92 KB` |
| `3y59n9kfrrgzq.js` | `37.98 KB` |
| `39aajl62c7lwc.js` | `34.70 KB` |
| `2-dixx9lhhcv1.js` | `34.42 KB` |
| `2k5irtwo7c35h.js` | `32.57 KB` |

---

## 5. Resumo Comparativo para as Próximas Fases

| Métrica | Linha de Base (`37b30ab`) | Regra de Portão |
|---|---:|---|
| `tsc --noEmit` | `0` erros | Deve permanecer `0` |
| `vitest` arquivos | `8` | Deve crescer (nunca regredir) |
| `vitest` testes | `87` (`0` falhas) | `100%` verde |
| `next build` | Sucesso (`4 ○`, `52 ƒ`) | Sucesso; rotas existentes sem regressão |
| `.next/static` total | `2297.4 KB` (`60` arquivos) | Sem aumento nas rotas existentes |
| `dist/worker.mjs` | `1077.10 KB` | Sem imports pesados desnecessários no cold-start |
