# Resultado da Fase 2 — Pacote P2 (Branch `feat/evolucao-p2-auto-deal`)

Base: `evolucao/integracao` (`bbb62c3`)  
Branch de entrega: `feat/evolucao-p2-auto-deal`  
Workspace: `C:\Users\carlo\.gemini\antigravity\worktrees\049fa02c-5238-4e8b-b153-f55852669951\swarm-msgflow-64608de8`

---

## 1. Portão de Qualidade (Resultados Observados)

| Critério | Baseline (`37b30ab`) | Fase 1 (`bbb62c3`) | Fase 2 — P2 (`feat/evolucao-p2-auto-deal`) | Status |
|---|---|---|---|---|
| `npx tsc --noEmit` | `0` erros | `0` erros | `0` erros | OK |
| `npm test` (Vitest) | `8` arquivos / `87` testes | `14` arquivos / `107` testes | `17` arquivos / `126` testes (`0` falhas, `2.10s`) | OK (+19 testes) |
| `npm run build` | `56` rotas + Proxy | `56` rotas + Proxy | `56` rotas (`4 ○`, `52 ƒ`) + Proxy; `next build` + `build:worker` código `0` | OK |
| `.next/static` (orçamento < +3%) | `60` arquivos / `2297.4 KB` | `60` arquivos / `2303.67 KB` | `60` arquivos / `2319.24 KB` (`+15.57 KB` vs Fase 1; `+0.95%` vs baseline) | OK |
| `dist/worker.mjs` | `1077.10 KB` | `1077.87 KB` | `1097.61 KB` (`+19.74 KB` vs Fase 1) | OK |
| `npm run test:e2e:public` | — | `7 passed` | `7 passed` (`10.0s`) | OK |

### Justificativa do delta de bundle (`.next/static`)
- Aumento de `+15.57 KB` sobre a Fase 1 (`+0.95%` acumulado frente à baseline `2297.4 KB`), abaixo do teto de `3%`.
- O acréscimo corresponde exclusivamente aos componentes client `OriginBadge.tsx`, seletores de configuração de funil/áreas em `WorkspaceFeaturesTab.tsx` e ícones/links nos cards de `DealsBoard.tsx`, `ContactsManager.tsx` e leitura de `?conversation=` em `Inbox.tsx`, sem bibliotecas externas novas.

---

## 2. Entregas Realizadas (Commits Incrementais)

1. **Caracterização antes de alterar (`fea0811` — `src/lib/runtime/process-event.test.ts`):** trava o comportamento atual com `auto_deal_from_conversation` desligada (WhatsApp, `fromMe`, Instagram e resposta rápida `200` + `after()` dos webhooks sem tocar `deals`).
2. **Migration aditiva (`9bbf2bf` — `supabase/migrations/0025_contacts_origin.sql` + `0025_contacts_origin.rollback.sql`):** adiciona `contacts.origin text` nullable sem mexer em `deals` (evitando quebra com dados legados) e sem executar SQL em produção.
3. **Helper puro de origem (`38ee468` — `src/lib/crm/contact-origin.ts` + `.test.ts`):** resolve `manual`, `import`, `whatsapp`, `instagram`, `site` a partir de `origin ?? channel` com rótulos pt-BR e estilos padronizados.
4. **Registro de origem no cadastro/importação (`6facd3f` — `src/app/app/contacts/actions.ts`, `src/app/app/imports/actions.ts`):** grava `origin: "manual"` e `origin: "import"` com fallback automático caso a coluna `origin` ainda não exista no banco antes da migration `0025`.
5. **Motor de card automático + guarda em automação (`555708e` — `src/lib/crm/auto-deal.ts` + `.test.ts`, `src/lib/crm/automation-runner.ts`):**
   - `ensureAutoDealForContact`: age apenas com `auto_deal_from_conversation === true` e `area` dentro de `auto_deal_areas` (padrão `["commercial"]`); adquire `acquire_lock("auto_deal:" + contactId, 30)`; verifica negócio aberto existente (`status = 'open' and deleted_at is null`); cria no funil escolhido (ou padrão via `ensureCrmDefaults`) na 1ª etapa com `source = channel`, `conversation_id`, histórico em `deal_stage_history` e vínculo em `conversations.deal_id`; isolado em `try/catch` + `release_lock`.
   - `automation-runner.ts` (`create_deal`): evita duplicar quando já existe negócio aberto para o `contact_id`.
6. **Ponto de extensão mínimo no runtime (`191cd6a` — `src/lib/runtime/process-event.ts` + `.test.ts`):** sinaliza `isNewContact` em `upsertContact` (IG) e `processWaEvent` (WA), grava `origin` (`"instagram"` / `"whatsapp"` com fallback seguro pré-migration) e, somente para contato recém-criado por mensagem recebida com a flag ligada, executa pós-resposta (antes de `release_lock`, sem `after()` para compatibilidade com `scripts/worker.ts`) `runAutomations("contact_created")` + `ensureAutoDealForContact` em `try/catch` isolado.
7. **UI & UX (`889e828`):**
   - `src/lib/workspace/feature-keys.ts` (+ `.test.ts`): somente `auto_deal_from_conversation.available = true` (segue desligada por padrão).
   - `src/app/app/company/features-actions.ts` (+ `.test.ts`) e `src/components/company/WorkspaceFeaturesTab.tsx`: action `listWorkspacePipelinesForFeaturesAction` e seletores de `auto_deal_pipeline_id` e `auto_deal_areas`.
   - `src/components/crm/OriginBadge.tsx`, `src/app/app/deals/page.tsx`, `src/components/crm/DealsBoard.tsx`, `src/app/app/deals/[id]/page.tsx`, `src/components/contacts/ContactsManager.tsx`: exibição da origem (`manual`, `importado`, `whatsapp`, `instagram`, `site`) com fallback seguro pré-migration `0025` e link direto `/app/inbox?conversation=<id>`.
   - `src/app/app/inbox/page.tsx` e `src/components/inbox/Inbox.tsx`: suporte a `?conversation=<id>` selecionando a conversa automaticamente (inclusive buscando por ID se estiver fora das 30 mais recentes).

---

## 3. Como Desfazer e Próximos Passos

- **Reversão instantânea:** desligar a chave `auto_deal_from_conversation` em `/app/company` → aba `Recursos e IA`.
- **Rollback SQL (se migration `0025` tiver sido aplicada):** rodar `supabase/migrations/0025_contacts_origin.rollback.sql`.
- **Rollback de código:** `git revert` dos commits da branch `feat/evolucao-p2-auto-deal`.
- **Aplicação pelo usuário:** revisar e aplicar `supabase/migrations/0025_contacts_origin.sql` primeiro em homologação; o código já opera com fallback seguro caso a coluna ainda não esteja aplicada.
