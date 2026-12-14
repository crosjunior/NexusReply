# Resultado da Fase 2 — Pacote P1 (Leitura de PDF, DOCX, XLSX e CSV na Base de Conhecimento)

Base: `evolucao/integracao` (`bbb62c3` — merge Fase 1)  
Branch de entrega: `feat/evolucao-p1-conhecimento`  
Workspace: `C:\Users\carlo\.gemini\antigravity\worktrees\049fa02c-5238-4e8b-b153-f55852669951\swarm-knowledge-5f1c526d`

---

## 1. Portão de Qualidade (Resultados Observados)

| Critério | Fase 1 (`bbb62c3`) | Fase 2 — P1 (`feat/evolucao-p1-conhecimento`) | Status |
|---|---|---|---|
| `npx tsc --noEmit` | `0` erros | `0` erros | OK |
| `npm test` (Vitest) | `14` arquivos / `107` testes | `16` arquivos / `123` testes (`0` falhas, `2.24s`) | OK (+16 testes) |
| `npm run build` | `56` rotas (`4 ○`, `52 ƒ`) + Proxy | `56` rotas (`4 ○`, `52 ƒ`) + Proxy; `next build` + `build:worker` código `0` | OK |
| `.next/static` (orçamento < +3%) | `60` arquivos / `2303.67 KB` | `60` arquivos / `2304.18 KB` (`+0.51 KB`, `+0.02%`) | OK |
| `dist/worker.mjs` | `1077.87 KB` | `1077.87 KB` (`+0.00 KB`) | OK |
| `.next/static/chunks` sem libs pesadas | Sem libs PDF/DOCX/XLSX | Confirmado (`unpdf`/`pdfjs`/`mammoth`/`read-excel-file`/`fflate`/`xmldom` ausentes no cliente) | OK |
| `npm run test:e2e:public` | `7 passed` | `7 passed` (`10.3s`) | OK |

### Justificativa do delta de bundle (`.next/static`)
- Aumento de apenas **`+0.51 KB` (`+0.02%`)** em `.next/static` (correspondente unicamente ao envio `FormData` + referência da Server Action `importKnowledgeFileAction` no `UniversalKnowledgeUploader.tsx`).
- Todas as dependências de leitura (`unpdf`, `mammoth`, `read-excel-file/node`) são importadas dinamicamente (`await import(...)`) dentro de módulo `server-only` (`src/lib/knowledge/extractors.ts`) e foram empacotadas apenas nos chunks de servidor em `.next/standalone/.next/server/chunks/` (zero vazamento para `.next/static/chunks/` e compatível com `output: "standalone"` do `Dockerfile` sem alteração em `next.config.ts`).

---

## 2. Entregas Realizadas (Commits Incrementais)

1. **`cf76d11` — Caracterização P1 (`src/lib/knowledge/knowledge.test.ts`):**
   - Amplia a suíte travando `detectDocumentSourceType` (9 extensões), `parseAndChunkContent` (`md`, `txt`, `url`), `splitTextIntoUploadParts`, `MAX_KNOWLEDGE_FILE_BYTES` (5 MB), `KNOWLEDGE_RESTORE_DAYS` (30 dias) e 3 cenários adicionais de `rankKnowledgeChunk`.
2. **`29decd1` — Dependências JS puras (`package.json`, `package-lock.json`):**
   - Instaladas `unpdf` (`^3.1.0`), `mammoth` (`^1.13.1`) e `read-excel-file` (`^9.3.27`) — JS puro, compatível com `node:22-alpine`, **0 vulnerabilidades** (`npm audit --omit=dev`), sem atualizar dependências existentes.
3. **`5546a53` — Extratores preguiçosos (`src/lib/knowledge/extractors.ts`, `src/lib/knowledge/extractors.test.ts`):**
   - Módulo `server-only` com `await import(...)` preguiçoso por tipo:
     - **PDF (`unpdf`):** marca `## Página N` preservando ordem; recusa PDF escaneado/sem texto com a mensagem exata `"Este PDF é uma imagem; envie a versão com texto ou um XLSX/markdown"`.
     - **DOCX (`mammoth`):** extrai texto bruto preservando títulos em linhas próprias; rejeita `.doc` legado (extensão ou cabeçalho OLE2) com orientação amigável para `.docx`/`.pdf`.
     - **XLSX/CSV (`read-excel-file/node` e `parseCsv`):** cada aba vira `## <Nome da Aba>` e cada linha vira `Coluna: valor; Coluna: valor` preservando números, moedas e unidades (ex.: `m²`, `R$`), com fallback Latin-1 para CSV e erro amigável para `.xls` legado.
   - `7` testes Vitest com buffers reais de PDF multipágina, PDF vazio/escaneado, DOCX, XLSX multiaba, CSV UTF-8/Latin-1 e arquivos OLE2 legados.
4. **`75348e5` — Nova Server Action isolada (`src/app/app/knowledge/file-import-action.ts`, `src/app/app/knowledge/file-import-action.test.ts`):**
   - `importKnowledgeFileAction(formData)` valida sessão + RBAC (`getCrmContext` + `assertCan(ctx, "knowledge", "C")`), `MAX_KNOWLEDGE_FILE_BYTES`, `assertKnowledgeBaseCapacity`, extrai no servidor **sem gravar binário no Storage**, reutiliza `parseAndChunkContent` + `insertKnowledgeChunksOptimized` (mesmos `hash_conteudo` e `embedding`), limpa documento em caso de falha de chunks e chama `logAudit` em `try/catch` isolado.
   - `src/app/app/knowledge/actions.ts` e `src/lib/workspace/feature-keys.ts` permaneceram **100% intactos** (fronteira P2/P6 respeitada).
   - `4` testes Vitest cobrindo bloqueio RBAC (`visualizador`/sem permissão), limite de 5 MB, recusa de PDF escaneado sem gravar fonte/chunks e indexação válida com isolamento de falha de auditoria.
5. **`fca668e` — Uploader (`src/components/knowledge/UniversalKnowledgeUploader.tsx`):**
   - Envia arquivos `.pdf`, `.docx`, `.doc`, `.xlsx`, `.xls` e `.csv` via `FormData` para `importKnowledgeFileAction`, mantendo erros amigáveis na lista e preservando 100% inalterado o caminho de `.md`, `.txt`, `.json` (inclusive upload fatiado `> 240 KB`), links e imagens.

---

## 3. Como Testar Manualmente (Homologação) e Como Desfazer

- **Teste manual:**
  1. Abrir `/app/knowledge/<id-base-de-teste>`.
  2. Enviar uma planilha `.xlsx` com abas e valores numéricos/unidades e confirmar no card do documento os trechos gerados (`## Aba` / `Coluna: valor; ...`).
  3. Enviar um PDF com texto multipágina e confirmar marcação `Página 1`, `Página 2`, ... no visualizador da fonte.
  4. Enviar um PDF escaneado (somente imagem) e confirmar que retorna `"Este PDF é uma imagem; envie a versão com texto ou um XLSX/markdown"` sem adicionar fonte na lista.
  5. Confirmar que `.md`, links e imagens continuam idênticos ao comportamento anterior.
- **Como desfazer:** `git revert` dos commits da branch `feat/evolucao-p1-conhecimento` (não há migration SQL nem alteração em tabela/coluna/flag).
