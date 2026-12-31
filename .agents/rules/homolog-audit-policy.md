---
trigger: model_decision
description: "Aplicar ao executar auditorias E2E de homologação ou interagir com ambientes, banco de dados e caixa de e-mail de homologação."
---

# Política de Segurança para Auditoria em Homologação

- **Nunca execute contra produção:** confirme `TARGET_BASE_URL` contra
  `.agents/homolog-audit.config.json` (`homologHosts`) antes de qualquer teste
  online. Se a lista estiver vazia ou o host não constar (exceto `localhost` e
  `127.0.0.1`), interrompa e peça confirmação ao usuário.
- **Somente leitura no banco:** no Supabase/Postgres execute exclusivamente
  `SELECT` (ou transações `SET TRANSACTION READ ONLY` com `ROLLBACK`). Nunca
  aplique migrações, `INSERT`, `UPDATE`, `DELETE`, `ALTER`, `DROP` ou
  `TRUNCATE` durante a auditoria.
- **Dados sintéticos rastreáveis:** qualquer registro criado pela UI/API de
  homologação deve usar o prefixo `qa_e2e_<run_id>_` e ser removido no teardown.
- **LGPD e sigilo:** nunca grave senhas, tokens, chaves de API, cookies, CPFs
  reais ou dados sensíveis em relatórios, screenshots ou evidências. Qualquer
  vazamento em claro no e-mail ao suporte é **P0 (Bloqueador Crítico)**.
- **Scripts como caixa-preta:** execute scripts de auditoria com `--help` antes
  de inspecionar o código-fonte.
