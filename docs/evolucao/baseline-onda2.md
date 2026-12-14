# Linha de Base — Onda 2 (`evolucao/integracao`)

- **Data / Commit:** `2026-12-14` | `d13084b` (`chore: salvar baseline antes da onda 2 (slugs, brand, user menu, migrations 0028-0029)`)
- **`git status --short`:** apenas `?? deploy-ssm.json` (pré-existente)
- **`npx tsc --noEmit`:** OK (`0` erros)
- **`npm test` (Vitest 5.0.5):** `29` arquivos, `217` testes passed, `0` falhas (`1.57s`)
- **`npm run build` (`next build` + `build:worker`):** OK (Next.js `16.5.0` Turbopack; `58` rotas: `3 ○`, `55 ƒ` + `ƒ Proxy (Middleware)`)
- **`.next/static`:** `61` arquivos / **`2310.92 KB`**
- **`dist/worker.mjs`:** **`1193.72 KB`** (`1.2mb` no esbuild, `152ms`)
- **Orçamento de referência (Onda 2):** manter `tsc = 0`, `vitest = 100%` (≥ 217 testes), `build = OK`, sem libs pesadas no cliente em `.next/static`.
