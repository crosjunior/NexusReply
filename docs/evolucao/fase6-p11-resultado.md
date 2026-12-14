# Resultado — Pacote P11 (Propostas comerciais em PDF + envio WhatsApp)

Branch: `feat/evolucao-p11-propostas` (base `evolucao/integracao` / `29eb30b`).

## Entregas
- **Dependência:** `pdf-lib` instalada sem alterar dependências existentes; importada dinamicamente (`await import("pdf-lib")`) exclusivamente no servidor em `src/lib/crm/proposals-pdf.ts` (`PDF_LIB_IN_CHUNKS = 0` em `.next/static/chunks`).
- **Migration aditiva:** `supabase/migrations/0031_proposals.sql` + `0031_proposals.rollback.sql` (`proposal_templates`, `proposals`, RLS `public.is_member(workspace_id)`, bucket privado `'proposals'` com policies por workspace). Nenhuma tabela existente alterada.
- **Módulos puros & PDF:** `src/lib/crm/proposals.ts`, `src/lib/crm/proposals-pdf.ts` e `src/lib/crm/proposals.test.ts` (numeração `PROP-YYYY-NNNN`, versionamento, cálculo de totais pontual/recorrente, interpolação de variáveis em pt-BR, geração real `%PDF-`, sanitização WinAnsi, mapeamento de etapas sem criar etapas novas e isolamento `ws-a` vs `ws-b`).
- **Envio WhatsApp aditivo:** `sendWaDocument` (`src/lib/whatsapp/api.ts`), `sendEvolutionDocument` (`src/lib/whatsapp/evolution.ts`) e `waSendDocument` (`src/lib/runtime/wa-send.ts`) com `recordOutbound(..., kind: "document")`; `waSendText`/`waSendImage` intactos.
- **Server Actions & UI condicional:** `src/app/app/deals/proposal-actions.ts`, `src/components/crm/DealProposalsPanel.tsx` e integração condicional em `src/app/app/deals/[id]/page.tsx` (botão "Gerar proposta" e painel ocultos quando `proposals = false`).
- **Feature key:** `proposals` adicionada em `src/lib/workspace/feature-keys.ts` (`available: true`, `false` por padrão) + `src/lib/workspace/feature-keys.test.ts`.

## Portão de validação
- `npx tsc --noEmit`: OK (`0` erros)
- `npm test`: `30` arquivos / `224` testes passed (`multi-company-guard` e `proposals.test.ts` verdes)
- `npm run build`: OK (`58` rotas + Proxy + `dist/worker.mjs`)
- `.next/static`: `61` arquivos / `2326.68 KB` (`pdf-lib` em `.next/static/chunks`: `0`)
- `dist/worker.mjs`: `1197.77 KB`
- `npm run test:e2e:public`: `7/7` passed (`5.5s`)
