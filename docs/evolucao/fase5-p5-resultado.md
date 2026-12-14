# Resultado da Fase 5 — Pacote P5 (Branch `feat/evolucao-p5-instagram-ia`)

Base: `evolucao/integracao` (`a542280`)  
Branch de entrega: `feat/evolucao-p5-instagram-ia`  
Workspace: `C:\Users\carlo\.gemini\antigravity\worktrees\049fa02c-5238-4e8b-b153-f55852669951\swarm-msgflow-64608de8`

---

## 1. Portão de Qualidade (Resultados Observados)

| Critério | Baseline (`37b30ab`) | Fase 4 — P4 (`a542280`) | Fase 5 — P5 (`feat/evolucao-p5-instagram-ia`) | Status |
|---|---|---|---|---|
| `npx tsc --noEmit` | `0` erros | `0` erros | `0` erros | OK |
| `npm test` (Vitest) | `8` arquivos / `87` testes | `27` arquivos / `204` testes | `28` arquivos / `212` testes (`0` falhas, `1.96s`) | OK |
| `npm run build` | `56` rotas + Proxy | `57` rotas + Proxy | `57` rotas (`4 ○`, `53 ƒ`) + Proxy; `next build` + `build:worker` código `0` | OK |
| `.next/static` (orçamento < +3%) | `60` arquivos / `2297.4 KB` | `60` arquivos / `2353.74 KB` | `60` arquivos / `2353.75 KB` (`+2.45%` vs baseline) | OK |
| `dist/worker.mjs` | `1077.10 KB` | `1176.08 KB` | `1193.72 KB` (`1.2mb` / `1222371 B`) | OK |
| `npm run test:e2e:public` | — | `7 passed` | `7 passed` (`11.6s`) | OK |

### Justificativa do delta de bundle (`.next/static`)
- Crescimento efetivo de `0.00 KB` no cliente (`2353.75 KB`, `+2.45%` acumulado vs baseline `< 3%`); toda a lógica nova do P5 é `server-only`, sem alterações de schema nem dependências novas.

---

## 2. Entregas Realizadas (Commits Incrementais)

1. **Caracterização antes de alterar (`9092761` — `src/lib/runtime/process-event.test.ts`):** trava o fluxo do Instagram com `instagram_ai_agent` desligada (DM aberta encerra `"done"` sem chamar LLM nem `sendMessage`).
2. **Módulo dedicado `src/lib/runtime/ig-agent-reply.ts` + `.test.ts` (`fa30451`, 4 testes):**
   - `splitInstagramMessage(text, 950, 2)` divide respostas longas (> 1000 chars) em até 2 DMs de ≤ 950 chars em quebra de parágrafo/frase/espaço.
   - `isInstagramWindowOpen` verifica `window_expires_at > now` ANTES de chamar qualquer LLM (economia de tokens).
   - `transcribeInstagramAudioUrl` reutiliza `transcribeAudio` (P4) para URLs HTTPS de áudio da Meta (limite 10 MB, timeout 15s).
   - `handleInstagramAiReply`: respeita pausa e opt-out do P3, busca agente `"instagram"` via `findActiveAgentForChannel`, aplica handoff imediato, executa CMS ou `buildAgentPrompt` + `generateReply`, remove e aplica `[[ROUTE]]`, `[[OPEN_TICKET]]`, `[[SCHEDULE]]` e `[[SEND_IMAGE]]` (enviando cada imagem em chamada separada com `{ igUserId }`), envia `typingOn` e trata `IgApiError` (`isAuth` → `token_expired`, `isWindowClosed` → ignora sem crashar).
3. **Integração mínima no `processEvent` e `worker.ts` (`c5cda72`, `3d41fcd` — `processWaEvent` e `handleComment` não tocados!):**
   - `processEvent` mantém a ordem estrita: `postback` → `waiting session` → `story_mention` → `story_reply` → `dm_keyword` → `default_reply`; somente se nenhum responder e `instagram_ai_agent` estiver ligada, aciona `handleInstagramAiReply` (ou enfileira `ai_reply` com `channel: "instagram"` quando `message_batching` estiver ligada, e transcreve áudio IG quando `audio_transcription` estiver ligada).
   - `worker.ts`: `handleAiReplyJob` suporta `channel === "instagram"` chamando `handleInstagramAiReply` sob lock do contato e timeout de 25s.
   - 3 testes de integração novos em `process-event.test.ts` (prioridade do `default_reply`, resposta por agente IG + comentários intocados, batching IG + isolamento `ws-a` vs `ws-b`).
4. **Feature Registry (`8189370`):**
   - `src/lib/workspace/feature-keys.ts` (+ `.test.ts`, `features-actions.test.ts`): `instagram_ai_agent.available = true` — todas as 7 chaves da evolução agora disponíveis em `/app/company` e desligadas por padrão.

---

## 3. Como Desfazer e Próximos Passos

- **Reversão instantânea:** desligar `instagram_ai_agent` em `/app/company` → aba `Recursos e IA`.
- **SQL:** nenhuma migration necessária para o P5.
- **Rollback de código:** `git revert` dos commits da branch `feat/evolucao-p5-instagram-ia`.
