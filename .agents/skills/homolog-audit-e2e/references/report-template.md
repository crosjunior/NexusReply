# Relatório de Auditoria Completa E2E — Ambiente de Homologação

**Aplicação:** <Nome da Aplicação> | **URL:** <TARGET_BASE_URL>  
**Versão / Commit Auditado:** <git-sha> | **Run ID:** <RUN_ID> | **Data/Hora:** <ISO-8601>  
**Decisão Recomendada de Release:** `[ ] APROVADO PARA PRODUÇÃO` | `[ ] APROVADO COM RESSALVAS` | `[ ] BLOQUEADO (REPROVADO)`

> **Conformidade LGPD:** este relatório não contém senhas, tokens, chaves
> privadas, CPFs reais ou PII sensível em claro.

## 1. Resumo Executivo e Scorecard ISO/IEC 25010:2023

| Característica ISO/IEC 25010:2023 | Foco da Auditoria | Nota / Status | Bloqueadores (P0/P1) |
| --- | --- | --- | --- |
| Adequação Funcional (Functional Suitability) | Completude, corretude e aderência às regras de negócio | <Status> | <Qtd> |
| Confiabilidade (Reliability) | Ausência de falhas, disponibilidade, tolerância a falhas e recuperação | <Status> | <Qtd> |
| Segurança (Security) | RLS / Security Rules, BOLA, headers, LGPD nos logs/e-mails, OWASP | <Status> | <Qtd> |
| Segurança Operacional (Safety) | Fail-safe, avisos de risco, prevenção de corrupção e alert storm | <Status> | <Qtd> |
| Eficiência de Performance (Performance Efficiency) | Core Web Vitals (LCP/INP/CLS), k6 p95/p99, Explain, FinOps | <Status> | <Qtd> |
| Capacidade de Interação (Interaction Capability) | Layout responsivo (390px–1440px), WCAG 2.1 AA, UX de erro amigável | <Status> | <Qtd> |
| Compatibilidade (Compatibility) | Integrações externas, APIs, webhooks, e-mail transacional | <Status> | <Qtd> |
| Manutenibilidade (Maintainability) | Arquitetura, separação de camadas, observabilidade (`correlationId`) | <Status> | <Qtd> |
| Flexibilidade (Flexibility) | Escalabilidade de tabelas/coleções, ausência de hotspots, portabilidade | <Status> | <Qtd> |

## 2. Matriz Completa de Funcionalidades e Fluxos de Atendimento

| ID | Funcionalidade | Descrição do que Faz | Fluxo E2E | Tratamento de Erro & UX Amigável | E-mail ao Suporte & LGPD | Tabelas/Coleções & Integridade | Performance & Custo | Status Final |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| FN-001 | <Nome> | <Objetivo e regra principal> | <OK/Falha/BLOQUEADO> | <OK/Falha> | <OK/Falha/BLOQUEADO> | <OK/Órfãos> | <LCP/p95/Queries> | <APROVADO / COM RESSALVAS / REPROVADO / BLOQUEADO> |

## 3. Catálogo de Erros, Falhas e Riscos Operacionais com Melhor Solução

**Classificação de Severidade:**
- **P0 (Bloqueador Crítico):** vazamento LGPD/segurança, tabela sem RLS,
  corrupção de dados, erro sem tratamento/alerta ou fluxo core quebrado.
- **P1 (Alto):** falha funcional relevante, órfãos em tabelas/coleções,
  `SECURITY DEFINER` inseguro ou loop de custo.
- **P2 (Médio):** degradação de performance/acessibilidade ou ressalva de UX.
- **P3 (Baixo):** melhoria preventiva ou dívida técnica.

### [P0/P1/P2/P3] <ID do Achado> — <Título Objetivo do Problema>
- **Funcionalidade(s) Afetada(s):** `<FN-xxx>`
- **Camada:** `<Arquitetura | Código | Tabelas/Coleções | Erro/E-mail | Layout/A11y | Performance | Custo>`
- **Descrição do Erro / Risco Operacional:** <O que aconteceu, onde e qual o impacto>
- **Evidência Coletada:** <Screenshot / trace / payload sanitizado / plano EXPLAIN / log com `correlationId`>
- **Causa Raiz:** `<arquivo:linha ou configuração de banco/infra>`
- **Melhor Solução Recomendada:**

```text
<Explicação objetiva + patch de código, SQL ou regra pronta para aplicar>
```

## 4. Resumo de Integridade Referencial e Projeção de Custos (FinOps)

- **Tabelas/Coleções Auditadas:** <Lista> | **Órfãos / Referências Quebradas:** <Total>
- **Tabelas sem RLS / Policies Permissivas / BOLA:** <Lista>
- **Queries com `Seq Scan`/`COLLSCAN` ou sem `.range()`/`.limit()`:** <Lista>
- **Canais Realtime sem cleanup / Worker / Cron / Tokens IA:** <Lista>
- **Triggers/Functions com risco de loop infinito:** <Lista>
- **Estimativa de Economia Após Remediações:** <Redução projetada em consultas, egress, tokens IA ou custo mensal>

## 5. Itens Bloqueados / Pendências de Ambiente

- <Listar testes não executados por falta de `EMAIL_SINK_API_URL`, `HOMOLOG_PG_URI`, credenciais dual-user, `k6`, etc., e o passo exato para desbloqueio.>
