---
trigger: model_decision
description: "Aplicar ao executar auditorias E2E de homologação ou interagir com ambientes, produção, banco de dados e caixa de e-mail."
---

# Política de Segurança para Homologação e Produção

- **Ambiente atual é PRODUÇÃO:** `crm.nexusia.work`, EC2 `i-01da7492f7f1b1f72` e
  banco `nr-supabase-db` são produção (a homologação será clonada após a
  estabilização).
- **Deploy em produção somente sob pedido explícito:** nunca dispare deploys ou
  comandos na EC2 de produção de forma autônoma. Quando o usuário pedir
  explicitamente, o hook `PreToolUse` usa `force_ask` para confirmação em 1
  clique na interface.
- **Alvos proibidos (bloqueio rígido `deny`):** nunca utilize a VM legada
  `34.95.194.233` nem o antigo Supabase Cloud `mbitkbgpkkrbilrdwawq`.
- **Somente leitura em auditorias:** no Supabase/Postgres execute
  exclusivamente `SELECT` (ou transações `SET TRANSACTION READ ONLY` com
  `ROLLBACK`) durante auditorias. Nunca execute comandos destrutivos.
- **Dados sintéticos rastreáveis:** qualquer registro criado pela UI/API em
  testes deve usar o prefixo `qa_e2e_<run_id>_` e ser removido no teardown.
- **LGPD e sigilo:** nunca grave senhas, tokens, chaves de API, cookies, CPFs
  reais ou dados sensíveis em relatórios, screenshots ou evidências. Qualquer
  vazamento em claro no e-mail ao suporte é **P0 (Bloqueador Crítico)**.
- **Scripts como caixa-preta:** execute scripts de auditoria com `--help` antes
  de inspecionar o código-fonte.
