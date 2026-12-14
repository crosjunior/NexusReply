# Resultado da Fase 4 — Pacote P4 (Branch `feat/evolucao-p4-batching-audio`)

Base: `evolucao/integracao` (`f0dbdae`)  
Branch de entrega: `feat/evolucao-p4-batching-audio`  
Workspace: `C:\Users\carlo\.gemini\antigravity\worktrees\049fa02c-5238-4e8b-b153-f55852669951\swarm-msgflow-64608de8`

---

## 1. Portão de Qualidade (Resultados Observados)

| Critério | Baseline (`37b30ab`) | Fase 3 — P3 (`f0dbdae`) | Fase 4 — P4 (`feat/evolucao-p4-batching-audio`) | Status |
|---|---|---|---|---|
| `npx tsc --noEmit` | `0` erros | `0` erros | `0` erros | OK |
| `npm test` (Vitest) | `8` arquivos / `87` testes | `24` arquivos / `189` testes | `27` arquivos / `204` testes (`0` falhas, `1.45s`) | OK |
| `npm run build` | `56` rotas + Proxy | `57` rotas + Proxy | `57` rotas (`4 ○`, `53 ƒ`) + Proxy; `next build` + `build:worker` código `0` | OK |
| `.next/static` (orçamento < +3%) | `60` arquivos / `2297.4 KB` | `60` arquivos / `2351.4 KB` | `60` arquivos / `2353.75 KB` (`+2.45%` vs baseline) | OK |
| `dist/worker.mjs` | `1077.10 KB` | `1158.9 KB` | `1176.08 KB` (`1.1mb` / `1204306 B`) | OK |
| `npm run test:e2e:public` | — | `7 passed` | `7 passed` (`8.2s`) | OK |

### Justificativa do delta de bundle (`.next/static`)
- Aumento de apenas `+2.35 KB` sobre a Fase 3 (`+2.45%` acumulado frente à baseline `2297.4 KB`, dentro do teto `< 3%`), sem nenhuma dependência externa adicionada (`FormData`/`Blob` nativos do Node 22 e REST `fetch`).
- Acréscimo decorrente exclusivamente dos controles de `message_batching_delay_sec`, `message_batching_max_sec` e `transcription_provider` em `WorkspaceFeaturesTab.tsx`.

---

## 2. Entregas Realizadas (Commits Incrementais)

1. **Caracterização antes de alterar (`dec245d` — `evolution-webhook.test.ts`, `process-event.test.ts`):** trava `audioMessage` normalizando como `text: "[áudio]"` e comportamento com `message_batching` / `audio_transcription` desligadas (resposta imediata sem enfileirar `ai_reply` e `"[áudio]"` preservado).
2. **Migration aditiva + fila deduplicada (`1fecda9`):**
   - `supabase/migrations/0027_jobs_dedupe_key.sql` (+ `.rollback.sql`): `jobs.dedupe_key text` + índice único parcial `idx_jobs_queued_dedupe` em `(dedupe_key) where dedupe_key is not null and status = 'queued'`.
   - `src/lib/runtime/jobs.ts`: `JobType` estendido com `"ai_reply"` e `enqueueDeduped(type, payload, runAt, dedupeKey)` com fallback seguro antes da migration `0027`.
3. **Agrupamento de mensagens e worker (`8af080f`):**
   - `src/lib/runtime/message-batching.ts` (+ `.test.ts`, 4 testes): `mergePendingUserMessages`, `computeBatchReschedule` (teto `maxSec`), `collapsePendingUserTurns` e `scheduleAiReplyBatch` com garantia de `fallbackImmediate: true` em falha de fila.
   - `src/lib/runtime/wa-ai-reply.ts`: helper compartilhado `runWaAiAttendanceReply` evitando duplicação entre resposta imediata e worker.
   - `src/lib/runtime/worker.ts` (+ `worker-ai-reply.test.ts`, 3 testes): `case "ai_reply"` sob `acquire_lock` do contato, respeita pausa/opt-out do P3, reagenda dentro do teto `maxSec`, consolida mensagens e aplica timeout de 25s.
4. **Transcrição de áudio (`483af1f`):**
   - `src/lib/whatsapp/webhook.ts` e `src/lib/whatsapp/evolution-webhook.ts` (+ `.test.ts`): campos opcionais `mediaType`, `audioMimeType` e `waMessageKey` no evento normalizado.
   - `src/lib/whatsapp/evolution.ts`: `fetchEvolutionMediaBase64` (timeout 15s, limite ~10 MB).
   - `src/lib/ai/global-config.ts`: `resolveAiProviderById` aditivo.
   - `src/lib/ai/transcribe.ts` (+ `.test.ts`, 3 testes): Gemini multimodal padrão (`inlineData`) e OpenAI Whisper (`/audio/transcriptions` com `FormData`/`Blob` nativo), timeout 15s e registro em `ai_token_usage` (`source: "audio_transcription"`).
5. **Integração no runtime (`fcad5d1` — `src/lib/runtime/process-event.ts` + `.test.ts`, 3 testes P4):**
   - Transcreve áudio antes de opt-out/fluxo/IA/batching quando `audio_transcription` está ligada, atualizando `messages.text` e `conversations.last_message_preview`, com pedido amigável em pt-BR se falhar.
   - Enfileira `ai_reply` deduplicado quando `message_batching` está ligada (mantendo comandos, opt-out, handoff e fluxos/botões imediatos) com fallback automático para resposta síncrona se o enfileiramento falhar.
6. **UI & Registry (`b057d9b`):**
   - `src/lib/workspace/feature-keys.ts` (+ `.test.ts`): `message_batching.available = true` e `audio_transcription.available = true` (desligadas por padrão).
   - `src/components/company/WorkspaceFeaturesTab.tsx` (+ `features-actions.test.ts`): inputs de `message_batching_delay_sec` (1–60s), `message_batching_max_sec` (1–300s) e seletor `transcription_provider` (`gemini` / `openai`).

---

## 3. Como Desfazer e Próximos Passos

- **Reversão instantânea:** desligar `message_batching` e/ou `audio_transcription` em `/app/company` → aba `Recursos e IA`.
- **Rollback SQL (se migration `0027` tiver sido aplicada):** executar `supabase/migrations/0027_jobs_dedupe_key.rollback.sql`.
- **Aplicação pelo usuário:** aplicar `supabase/migrations/0027_jobs_dedupe_key.sql` em homologação/produção; o código opera com fallback caso `dedupe_key` ainda não esteja aplicada.
