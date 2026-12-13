# Prompts de evolução do NexusReply para o Villamar (versão 2, para o Antigravity)

Atualizado em 13/12/2026. Substitui os 17 prompts anteriores.

## O que mudou nesta versão

- **Reconhecer antes de mudar.** Todo pacote começa por uma Fase 1 somente leitura, em que o agente mapeia o que já existe e devolve um relatório. Nada é editado antes do seu OK.
- **Evolutivo.** Só se acrescenta: arquivos novos, colunas novas, tabelas novas e um ponto de extensão mínimo nos fluxos existentes. Nada é renomeado, movido, apagado nem refatorado.
- **Chave por espaço.** Todo comportamento novo em fluxo existente nasce desligado. Com a chave desligada, o sistema se comporta exatamente como hoje.
- **Supabase protegido.** As migrations são só aditivas e idempotentes, vêm com arquivo de rollback e nunca são aplicadas pelo agente em produção.
- **Retomável.** Se o pacote já foi parcialmente feito, o agente completa o que falta em vez de duplicar.

## Como usar no Antigravity

1. Abra uma conversa nova no Antigravity, na pasta do NexusReply, em uma branch limpa.
2. Cole o **P0** e, na mesma mensagem, o prompt do pacote. Use o modo de planejamento, para que o relatório e o plano saiam como artefatos para você aprovar.
3. Leia o relatório da Fase 1 e confira se o que o agente diz que existe bate com o que você conhece. Responda "OK" ou corrija.
4. Aprove o plano da Fase 2. Só então o agente edita arquivos.
5. Aplique você mesmo as migrations, primeiro em homologação. Ligue a chave por espaço depois de validar.

Recomendação: como a aplicação já está em produção com usuários reais, faça antes dos pacotes que mexem no fluxo de mensagens (P2, P3, P4, P5, P7, P9) o item "homologação" do P17: um workspace ou projeto Supabase de teste e uma branch do Supabase, se o seu plano tiver.

## Visão geral dos pacotes

| Pacote | Semana | Depende de | Chave por espaço | Migration |
|---|---|---|---|---|
| P1 Leitura de PDF, DOCX e XLSX | 2 | nenhum | não (só novos uploads) | não |
| P2 Card automático no funil | 2 | nenhum | `auto_deal_from_conversation` | talvez |
| P3 Pausa, #off/#on e opt-out | 2 | nenhum | `bot_control_v2`, `optout_lgpd` | sim |
| P4 Agrupamento e áudio | 2 | P3 | `message_batching`, `audio_transcription` | talvez |
| P5 Agente no Instagram | 2 | P3, P4 | `instagram_ai_agent` | não |
| P6 MFA, Visualizador e auditoria | 1 | nenhum | `mfa_required_roles` | talvez |
| P7 Qualificação, handoff e distribuição | 3 | P2, P3 | `qualification_v2`, `round_robin`, `no_reply_radar` | sim |
| P8 Agenda Google e Microsoft | 4 | P7 | `calendar_integration` | sim |
| P9 Agentes proativos | 4 | P3, P7, P8 | `proactive_agents` | sim |
| P10 Dashboard e KPIs do piloto | 5 e 11 | P2, P7, P8 | não (só leitura) | sim |
| P11 Propostas comerciais | 5 | P2 | `proposals` | sim |
| P12 Chatbot do site e API de leads | 6 | P2, P5 | não (recurso novo, opt-in) | sim |
| P13 Mapa 3D do Villamar | 7 | P12 | não (rota nova) | sim |
| P14 Landing page do Grupo Mendes | 8 e 9 | P12, P13 | não (rota nova) | talvez |
| P15 Meta Ads e metas | 10 | P10 | não (opt-in por conexão) | sim |
| P16 Atualização automática das plantas | 10 | P13 | não (importação manual) | sim |
| P17 Operação e homologação | 4 | nenhum | não | sim (heartbeat) |

---

## P0. Contexto e regras (cole antes de qualquer pacote)

```text
CONTEXTO E REGRAS DO PROJETO (valem para todos os pacotes)

Você vai EVOLUIR o NexusReply, plataforma de atendimento e vendas com agentes de IA que JÁ ESTÁ EM PRODUÇÃO e funciona bem. Estamos adaptando a plataforma ao projeto Villamar (Grupo Mendes). Isto NÃO é uma reescrita: tudo o que existe hoje precisa continuar funcionando exatamente como funciona.

OBJETIVO DO PROJETO
O Villamar é um shopping do Grupo Mendes com 333 unidades em 3 pisos para locação. O público principal são lojistas e empresas interessadas em alugar espaços. A plataforma precisa:
1. responder cada lead em segundos, 24/7, por WhatsApp, Instagram e site, usando só os materiais oficiais (plantas, tabela de lojas, CDU, custo de ocupação, FAQ);
2. qualificar o lead, pontuar e entregar ao executivo comercial certo com resumo e histórico;
3. marcar a reunião na agenda do executivo e aquecer o lead até ela;
4. medir o piloto de 45 dias (tempo de primeira resposta, taxa de qualificação, reuniões, conversão);
5. publicar a landing page do grupo e o mapa 3D do Villamar, em que cada interesse vira lead no funil.
O escopo é fechado. Não crie nada além do que o pacote pede.

PRINCÍPIOS (obrigatórios, em todos os pacotes)
1. RECONHECER ANTES DE MUDAR. Antes de escrever qualquer linha, leia o código real e confirme o que existe. Os caminhos de arquivo citados nos pacotes são PISTAS vindas de uma leitura anterior e podem estar desatualizados: confirme cada um e corrija o que não bater. Não presuma nada que você não tenha visto no código.
2. ADITIVO, NUNCA SUBSTITUTIVO. Estenda em vez de reescrever: código novo vai em arquivos e módulos novos, ligado ao fluxo existente por pontos de extensão mínimos (uma chamada, um hook). Não renomeie, não mova, não apague e não mude a assinatura de funções, rotas, tabelas, colunas, tipos ou variáveis existentes. Nada de refactor oportunista, de reformatação em massa ou de atualização de dependências já instaladas.
3. CHAVE POR ESPAÇO (feature flag). Todo comportamento novo que altera um fluxo existente fica atrás de uma chave por espaço (workspace), DESLIGADA por padrão. Reaproveite o mecanismo de configuração por espaço que já existe (identifique-o na Fase 1; não crie um mecanismo paralelo). Com a chave desligada, o sistema deve se comportar de forma idêntica ao de hoje.
4. FALHA ISOLADA. Todo código novo que roda dentro de um fluxo existente (webhook, tick do worker, envio de mensagem, login) fica protegido por try/catch: se o recurso novo falhar, registre o erro e deixe o fluxo antigo seguir. O recurso novo nunca pode derrubar o atendimento, o worker ou o login.
5. RETOMÁVEL E IDEMPOTENTE. Se parte do pacote já existir (inclusive de uma execução anterior sua), reaproveite e complete o que falta. Nunca duplique tabela, rota, job, componente ou automação.
6. DADOS REAIS. Existem leads e conversas reais. Nenhuma ação sua pode alterar, apagar nem reprocessar dados existentes, nem enviar mensagem a contatos reais, sem que eu peça. Testes usam dados e contatos de teste.
7. SEGREDOS. Nunca imprima nem commite valores do .env. Variáveis novas entram só no .env.example, com nome e sem valor, e são OPCIONAIS: sem elas, a função nova fica indisponível e o restante da aplicação sobe normalmente.

BANCO DE DADOS (Supabase): REGRAS DE MIGRATION
- Confirme se o projeto usa Supabase Cloud ou self-hosted pelo .env.example e pela documentação do repositório.
- NUNCA execute SQL contra o banco de produção. Escreva a migration em supabase/migrations/ com o próximo número livre (liste os existentes; nunca edite uma migration já aplicada). Eu reviso e aplico, primeiro em homologação.
- Se houver conexão MCP com o Supabase, use-a SOMENTE para leitura (listar tabelas, colunas, policies, funções e triggers) no reconhecimento.
- Só aditivo e idempotente: create table if not exists; add column if not exists, com coluna nullable ou default seguro, para que as linhas atuais continuem válidas sem backfill; create index if not exists; funções e policies somente NOVAS.
- Proibido: drop, rename, truncate, alterar tipo de coluna, alterar ou remover policy, função ou trigger existente. Se um pacote realmente exigir mudar algo existente (por exemplo uma lista de valores de canal, perfil ou status guardada em enum ou check constraint), NÃO faça: mostre o SQL exato e o motivo na Fase 2 e espere minha aprovação explícita. Prefira colunas novas a novos valores de enum.
- Toda tabela nova: coluna workspace_id, RLS ligada e policy no mesmo padrão das tabelas atuais (identifique o padrão, por exemplo public.is_member(workspace_id)).
- Índice em tabela grande (messages, conversations): arquivo separado, com create index concurrently (fora de transação), para eu aplicar em horário calmo.
- Backfill de dados existentes: só se indispensável, em arquivo separado, em lotes e idempotente.
- Para cada migration NNNN_nome.sql, gere NNNN_nome.rollback.sql, que NÃO é aplicado e desfaz somente o que aquela migration criou.

SEQUÊNCIA OBRIGATÓRIA PARA CADA PACOTE
FASE 1. RECONHECIMENTO (somente leitura; não edite nenhum arquivo)
 a) Rode e registre a linha de base: git status limpo, npx tsc --noEmit, npm test e npm run build. Se algo já falhar, registre e NÃO conserte (fora do escopo).
 b) Investigue tudo o que o pacote lista em "Reconhecer". Procure primeiro pelo que o pacote quer criar: pode já existir, total ou parcialmente.
 c) Entregue o RELATÓRIO DE RECONHECIMENTO com: (1) o que já existe e funciona e NÃO será tocado; (2) o que existe parcialmente e será estendido; (3) o que não existe e será criado; (4) pontos de extensão mínimos, com arquivo e função; (5) riscos de regressão e quais testes existentes cobrem cada um; (6) dúvidas.
 d) PARE e espere meu OK. Se o seu modo não tiver aprovação de plano, escreva AGUARDANDO OK e não continue.
FASE 2. PLANO EVOLUTIVO
 Lista de mudanças em ordem de commit: arquivos novos, arquivos existentes que serão tocados (com o motivo e o tamanho estimado da mudança, que deve ser pequeno), migrations, chave por espaço e plano de testes. Espere minha aprovação.
FASE 3. IMPLEMENTAÇÃO
 Branch feat/villamar-<pacote>. Commits pequenos, na ordem do plano, sem push na main e sem deploy. Antes de mexer em um fluxo existente que não tenha teste, escreva testes de caracterização que travem o comportamento ATUAL; só depois acrescente o recurso novo.
FASE 4. VERIFICAÇÃO E NÃO REGRESSÃO
 Rode de novo tsc, npm test e npm run build e compare com a linha de base: nada pode piorar. Percorra o item "Não pode quebrar" do pacote, com a chave desligada (tudo igual a hoje) e depois ligada (recurso novo funcionando). Para testes com banco, use homologação ou dados de teste.
FASE 5. ENTREGA
 Resumo com: arquivos novos; arquivos existentes tocados, com o motivo e o tamanho da mudança; migrations e rollbacks; nome da chave e como ligar; como testar manualmente; o que depende de informação do cliente; e COMO DESFAZER (desligar a chave, depois o rollback SQL, depois git revert).

ESTILO
Português do Brasil na interface. Siga o estilo, os nomes e os padrões que já existem no repositório. Em caso de dúvida real, pergunte em vez de supor.
```

---

## P1. Leitura de PDF, DOCX e XLSX na base de conhecimento

Semana 2. Sem dependência. Sem chave: só afeta novos uploads. Itens: #7.

```text
PACOTE P1: leitura de PDF, DOCX e XLSX na base de conhecimento. Siga o P0 (Fases 1 a 5).

POR QUE: os materiais do Villamar (plantas, tabela de lojas, CDU, custo de ocupação) chegam em PDF e planilha. Hoje, segundo a leitura anterior, esses formatos indexam só um texto genérico e o agente responde sem eles. Isto bloqueia o marco de 25%.

FASE 1. RECONHECER (somente leitura)
Pistas de onde olhar: src/lib/knowledge/parser.ts, src/lib/knowledge/limits.ts, src/lib/knowledge/knowledge.test.ts, src/app/app/knowledge/actions.ts (importKnowledgeItemAction), src/components/knowledge/UniversalKnowledgeUploader.tsx.
- Como cada tipo de fonte é tratado hoje (markdown, link, imagem, PDF, DOCX, XLSX, CSV): qual parser, como o texto vira chunks, em quais tabelas e colunas é gravado, e como a busca usa esses chunks (texto, embeddings ou ambos). Se houver embeddings, fontes novas devem gerar os mesmos campos.
- Quais tipos já funcionam de verdade e quais só gravam texto genérico. Confirme isso lendo, não presuma.
- Limites vigentes (tamanho por arquivo, 30 fontes por base, arquivamento de 30 dias) e onde são aplicados.
- Dependências de leitura de arquivo já instaladas (não adicione outra se já houver uma que sirva) e a compatibilidade com o build do Next e com a imagem Docker (serverExternalPackages, runtime Node).
- Existem fontes reais de PDF, DOCX ou XLSX gravadas hoje? Elas NÃO serão reprocessadas automaticamente.

FASE 2/3. EVOLUIR (aditivo)
1. Crie um módulo novo de extração por tipo (por extensão ou mime), chamado pelo parser existente SOMENTE para PDF, DOCX e XLSX/CSV. O caminho de markdown, link e imagem não muda.
2. PDF: biblioteca em JS puro, compatível com Node e com o build; marque "Página N" e mantenha a ordem. PDF sem texto (escaneado): falhe com a mensagem "Este PDF é uma imagem; envie a versão com texto ou um XLSX/markdown", sem criar a fonte.
3. DOCX: texto bruto, com títulos em linhas próprias.
4. XLSX/CSV: cada aba vira "## Aba"; cada linha vira "Coluna: valor; Coluna: valor", para a busca achar a loja pelo número, área ou valor. Não perca números nem unidades.
5. Reaproveite o chunking atual e todos os limites existentes. Importe a dependência nova de forma preguiçosa (dentro da função), para não pesar no bundle de outras rotas.
6. Erros sempre amigáveis no uploader; o item com falha continua na lista, como hoje.
7. Opcional e só se for simples: botão "Reprocessar" por item. Nunca reprocesse fontes antigas automaticamente.

NÃO PODE QUEBRAR (teste antes e depois)
- Importar markdown, link e imagem funciona como hoje.
- Limite de tamanho, limite de 30 fontes e arquivamento continuam iguais.
- Fontes e bases existentes ficam intactas; faça 3 perguntas a uma base atual e confirme respostas equivalentes às de antes.
- npm run build e a imagem Docker continuam funcionando com a dependência nova.

ACEITE
- XLSX com tabela de lojas: perguntar a área e o valor de uma loja devolve a resposta certa.
- PDF de regras com várias páginas: trechos de páginas diferentes aparecem na busca.
- PDF escaneado é recusado com a mensagem amigável.
- Testes vitest para a conversão de planilha em texto e para o PDF vazio.
```

---

## P2. Card automático no funil a cada conversa nova

Semana 2. Sem dependência. Chave: `auto_deal_from_conversation`. Itens: #12.

```text
PACOTE P2: cada conversa nova vira um card no funil Kanban. Siga o P0 (Fases 1 a 5).

POR QUE: o executivo precisa ver todos os leads no funil sem cadastro manual. Segundo a leitura anterior, o card só nasce por cadastro ou por automação, e a automação "contato criado" não dispara quando o contato nasce de uma mensagem.

FASE 1. RECONHECER (somente leitura)
Pistas: src/lib/runtime/process-event.ts (upsertContact e criação de conversa, WhatsApp e Instagram), src/lib/crm/automation-runner.ts (ação create_deal), src/lib/crm/pipelines.ts, src/app/app/deals, src/components/crm/DealsBoard.tsx, migration 0010 (deals, pipelines, pipeline_stages).
- Como e onde hoje nascem contatos, conversas e negócios (cadastro manual, importação, automações, mensagem recebida).
- Em que momento runAutomations("contact_created") dispara e em que momento NÃO dispara.
- Quais automações já existem em espaços reais com create_deal ou com gatilho de contato criado. Risco de duplicar: se o espaço já cria o negócio por automação, o recurso novo precisa respeitar isso.
- Como são definidos o funil e a etapa padrão, e como o espaço guarda configurações (mecanismo de chave por espaço).
- Que campo do negócio guarda a origem (canal) e se o card tem link para a conversa.

FASE 2/3. EVOLUIR (aditivo)
1. Chave por espaço `auto_deal_from_conversation`, desligada por padrão, com escolha do funil.
2. Quando ligada: no ponto em que um contato é criado por mensagem recebida (WhatsApp, Instagram e, depois, site), dispare o mesmo evento "contato criado" que o cadastro manual usa, e crie o negócio na primeira etapa SE o contato não tiver negócio aberto. Isso deve ser uma única função nova, chamada de um ponto de extensão mínimo.
3. Idempotência real: nunca dois negócios abertos para o mesmo contato, inclusive quando uma automação existente já criou um. Em caso de corrida, vale o primeiro.
4. Origem = canal (whatsapp, instagram, site). No card, mostre o canal e o link para a conversa, se isso ainda não existir.
5. Nada de alterar os negócios, os funis nem as automações existentes.

NÃO PODE QUEBRAR
- Cadastro manual de contato e de negócio continua igual, e as automações atuais disparam como hoje.
- Com a chave desligada, nenhuma conversa nova cria card (comportamento atual).
- Contatos e negócios existentes não são alterados.
- O tempo de resposta do webhook não piora: a criação do card não pode atrasar a resposta ao lead (use after() ou fila, se for o padrão do projeto).

ACEITE
- Chave ligada, primeira mensagem de um número novo: aparece um card na primeira etapa, com origem WhatsApp.
- Mais mensagens do mesmo número: nenhum card duplicado.
- Espaço com automação create_deal já ativa: um único card.
- Testes vitest para a regra de idempotência.
```

---

## P3. Controle bot e humano: pausa, #off/#on e opt-out

Semana 2. Sem dependência. Chaves: `bot_control_v2` (pausa e comandos) e `optout_lgpd`. Itens: #10, #11, #13.

```text
PACOTE P3: pausa automática, comandos #off e #on e opt-out (LGPD). Siga o P0 (Fases 1 a 5).

POR QUE: o executivo responde muitas vezes pelo próprio celular, e hoje o bot continua respondendo junto. Também não há como o lead sair da conversa automatizada, exigência da LGPD prevista na proposta.

FASE 1. RECONHECER (somente leitura)
Pistas: src/lib/runtime/process-event.ts (bloco "if (ev.fromMe)", que só grava a mensagem), src/app/app/actions.ts (envio pela inbox, que muda o status para human), tabelas contacts, conversations e privacy_requests (migration 0010), src/lib/runtime/worker.ts.
- Quais valores de status a conversa tem, quem os altera e se o status é enum ou check no banco. NÃO acrescente valor de status.
- Como as mensagens de saída do bot são gravadas (id da mensagem, mid, flag de origem) e como distinguir o ECO de uma mensagem do próprio bot de uma resposta humana feita pelo celular. Este é o ponto mais delicado: pausar por engano em cima do eco do bot quebraria o atendimento.
- Como o bot decide se responde hoje (status diferente de bot, outras condições).
- O que privacy_requests guarda hoje e se algo já o usa.
- Como o tick do worker é organizado e como um job novo é registrado.

FASE 2/3. EVOLUIR (aditivo)
1. Colunas novas e nullable: conversations.bot_paused_until e contacts.opted_out_at. Use colunas novas em vez de novos status.
2. Chave `bot_control_v2` (desligada). Quando ligada:
   a) Mensagem fromMe que NÃO é eco do bot marca a conversa como humana e grava bot_paused_until = agora + N horas (configurável por espaço, padrão 12 h).
   b) O worker devolve ao bot as conversas com prazo vencido e sem mensagem humana recente, com mensagem de sistema na conversa. Esse job novo roda isolado (try/catch), para nunca derrubar o tick.
   c) Comandos "#off" (pausa indefinida) e "#on" (devolve ao bot), vindos do atendente pelo celular ou pela inbox. Pela inbox, o comando não é entregue ao cliente; pelo celular, apenas registre.
3. Chave `optout_lgpd` (desligada). Quando ligada: palavras configuráveis (padrão SAIR, PARAR, CANCELAR, "não quero mais receber"), casadas com cuidado para NÃO dar falso positivo em frases como "quero sair do aluguel atual". Ao receber: marca o contato (opted_out_at), registra em privacy_requests, envia UMA confirmação, para o bot, as automações e os follow-ups desse contato, e mostra o selo "Saiu (LGPD)" na inbox. Nova mensagem espontânea do contato reabre só para atendimento humano.
4. Migration aditiva com as duas colunas, mais o rollback.

NÃO PODE QUEBRAR
- Responder pela inbox continua pausando o bot como hoje.
- Eco de mensagem do bot nunca pausa a conversa (teste explícito).
- Com as chaves desligadas, o comportamento é idêntico ao atual, inclusive para a palavra "SAIR".
- Conversas e contatos existentes continuam válidos sem backfill.
- Mensagens fromMe continuam sendo gravadas como hoje.

ACEITE
- Responder pelo celular: o bot não responde à próxima mensagem do cliente e volta depois do prazo.
- #off e #on funcionam pelo celular e pela inbox.
- "SAIR" gera a confirmação, para tudo e aparece na inbox.
- Testes vitest para a detecção de comandos, a detecção de eco e as palavras de saída, com casos de falso positivo.
```

---

## P4. Agrupamento de mensagens e transcrição de áudio

Semana 2. Depende do P3. Chaves: `message_batching` e `audio_transcription`. Itens: #9, #14.

```text
PACOTE P4: agrupar mensagens seguidas e entender áudio. Siga o P0 (Fases 1 a 5). Pré-requisito: P3 aplicado (confirme na Fase 1; se não estiver, pare e me avise).

POR QUE: o lead costuma mandar "oi", "tudo bem?", "quero saber das lojas do piso 2" em sequência. Hoje cada mensagem gera uma resposta, o que parece robótico e gasta tokens. Áudio vira o texto "[áudio]" e o agente não entende.

FASE 1. RECONHECER (somente leitura)
Pistas: src/lib/runtime/process-event.ts (processWaEvent, trecho que chama agente e orquestrador), src/lib/runtime/jobs.ts e worker.ts, src/lib/whatsapp/evolution-webhook.ts, src/lib/ai/client.ts e providers.ts.
- O caminho exato de uma mensagem recebida até a resposta da IA hoje, e quanto tempo leva.
- Se a fila de jobs já suporta execução agendada (run_at) e chave de deduplicação. Se não suportar, descreva a menor extensão aditiva possível (coluna nova nullable ou tabela nova).
- Como o áudio chega pela Evolution API (formato, como baixar a mídia) e se algum provedor de transcrição já está configurado.
- Como o custo de tokens é registrado.

FASE 2/3. EVOLUIR (aditivo)
1. Chave `message_batching` (desligada). Quando ligada, em vez de responder na hora, enfileire um job "ai_reply" por conversa, com execução em N segundos (padrão 8 s) e deduplicação por conversa. Ao rodar, se chegou mensagem depois do agendamento, reagende (teto total de 30 s). Junte as mensagens do usuário desde a última resposta do bot e gere UMA resposta. Respeite a pausa do P3 no momento de executar.
2. FALLBACK DE SEGURANÇA: se o job falhar ou não rodar, o lead não pode ficar sem resposta. Preveja um caminho que responda mesmo assim (o fluxo imediato de hoje).
3. Chave `audio_transcription` (desligada). Quando ligada: baixe a mídia, transcreva com um provedor configurado (ex.: Whisper), grave a transcrição na mensagem e use-a como texto. Se falhar, peça ao lead que escreva. Item recomendado, fora do Anexo I.
4. Com as chaves desligadas, o caminho atual (resposta imediata e "[áudio]") fica intocado.

NÃO PODE QUEBRAR
- Com a chave desligada, cada mensagem continua gerando resposta imediata, como hoje.
- Mensagem isolada recebe resposta em até cerca de 10 s com a chave ligada.
- Pausa do bot (P3), opt-out e atendimento humano continuam prevalecendo.
- O worker não é bloqueado por job de IA lento (timeout e isolamento).
- Texto, imagem e demais tipos de mensagem continuam como hoje.

ACEITE
- Três mensagens em 5 segundos geram uma resposta.
- Áudio com uma pergunta sobre lojas recebe resposta coerente.
- Falha da transcrição gera o pedido amigável e não gera erro para o lead.
- Testes para a junção das mensagens pendentes e para o reagendamento.
```

---

## P5. Agente de IA no Instagram

Semana 2. Depende de P3 e P4. Chave: `instagram_ai_agent`. Itens: #2.

```text
PACOTE P5: agente de IA respondendo DMs do Instagram. Siga o P0 (Fases 1 a 5). Pré-requisitos: P3 e P4 aplicados (confirme na Fase 1).

POR QUE: a proposta prevê o Instagram Business conectado ao mesmo atendimento. Hoje o Instagram só tem fluxos e resposta padrão.

FASE 1. RECONHECER (somente leitura)
Pistas: src/lib/runtime/process-event.ts (processEvent para Instagram e processWaEvent para WhatsApp, que já chama agente e orquestrador), src/lib/ai/agent-service.ts (findActiveAgentForChannel), src/lib/instagram/api.ts, src/lib/runtime/effects.ts.
- Passo a passo do que o Instagram faz hoje ao receber DM e comentário (fluxos, gatilhos, resposta padrão) e a ordem dessas etapas.
- Como o WhatsApp chama o agente e o orquestrador, e quais partes são realmente específicas do canal.
- Se o cadastro de agentes já permite selecionar o canal Instagram e como findActiveAgentForChannel trata esse canal.
- Regras da Meta já tratadas no código (janela de 24 h, texto até 1000 caracteres, botões até 3, envio de imagem).
- Testes existentes que cobrem o fluxo do WhatsApp.

FASE 2/3. EVOLUIR (aditivo)
1. NÃO refatore o processWaEvent. Se for preciso extrair uma função de "responder com agente" compartilhada, faça em dois passos: primeiro escreva testes de caracterização do fluxo atual do WhatsApp; depois extraia sem mudar comportamento, em commit separado; só então use no Instagram. Se o risco for alto, prefira uma função nova que chame os mesmos serviços de baixo nível (agent-service), sem tocar no fluxo do WhatsApp.
2. Chave `instagram_ai_agent` (desligada). Quando ligada, o DM do Instagram passa por fluxos e gatilhos existentes PRIMEIRO e, se nada responder, pelo agente do canal "instagram", respeitando janela de 24 h, limite de 1000 caracteres e envio de imagens do Instagram.
3. Aplique pausa, opt-out e agrupamento (P3 e P4) também no Instagram, se estiverem ligados.
4. Comentários continuam como estão (fluxos e private reply).

NÃO PODE QUEBRAR
- WhatsApp continua exatamente igual (testes existentes verdes, mais os de caracterização).
- Fluxos e gatilhos do Instagram continuam respondendo antes do agente.
- Com a chave desligada, o Instagram se comporta como hoje.
- Comentários e private replies continuam funcionando.

ACEITE
- Chave ligada: um DM de teste recebe resposta do agente com base no conhecimento.
- Responder pela inbox pausa o bot no Instagram.
- Um fluxo existente continua tendo prioridade sobre o agente.
```

---

## P6. Segurança: MFA, perfil Visualizador e auditoria

Semana 1. Sem dependência. Chave: `mfa_required_roles` (exigência). Itens: #4, #5, #6.

```text
PACOTE P6: MFA, perfil Visualizador e trilha de auditoria. Siga o P0 (Fases 1 a 5).

POR QUE: a proposta promete acesso seguro com MFA, perfis Administrador, Gestor, Atendente e Visualizador e trilha de auditoria. Cuidado máximo: este pacote toca o LOGIN. Um erro aqui pode trancar todo mundo para fora.

FASE 1. RECONHECER (somente leitura)
Pistas: src/proxy.ts e src/lib/supabase/*, src/app/login/page.tsx, src/app/app/settings/page.tsx, src/lib/crm/rbac.ts (PROFILES, can()), src/lib/crm/audit.ts (logAudit), src/components/company/CompanyAdminManager.tsx.
- Como a sessão e o login funcionam hoje, e o que o middleware faz em /app.
- Se o MFA do Supabase Auth está habilitado no projeto e se algo de MFA já existe no código.
- Quais perfis existem em PROFILES, onde o perfil é guardado (enum, check constraint ou texto livre), e onde can() é usada (~59 pontos). Acrescentar perfil NÃO pode mudar a decisão de nenhum perfil atual.
- O que logAudit registra hoje, a tabela audit_logs e a tela de auditoria que existe, se existir.
- Existe um caminho de recuperação de acesso (administrador que perde o fator)?

FASE 2/3. EVOLUIR (aditivo)
1. MFA com o TOTP nativo do Supabase Auth: tela de ativação com QR code em Configurações e etapa de código no login SOMENTE para quem tiver fator ativo. Quem não ativou continua entrando exatamente como hoje.
2. Chave `mfa_required_roles` (desligada): "Exigir MFA para Administradores e Gestores". Quando ligada, quem não tiver fator é levado à ativação, com um caminho de recuperação documentado para o administrador (sem isso, NÃO ligue a exigência).
3. Perfil "visualizador": somente leitura em todos os recursos, sem exportar e sem segredos. Acrescente em PROFILES e nos selects de perfil sem alterar os perfis atuais. Se o perfil for guardado em enum ou check constraint, aplique a regra do P0 e peça minha aprovação do SQL.
4. Auditoria: acrescente chamadas de logAudit em login e falha de login, ativar e desativar MFA, mudança de perfil ou usuário, conexão e desconexão de canal, alteração de agente e base, transferência de conversa e exportações. A auditoria NUNCA pode quebrar a ação: logAudit com try/catch. A tela de auditoria filtra por usuário, ação e data (nova ou estendida, sem mudar o que existe).

NÃO PODE QUEBRAR
- Login e sessão de usuários sem MFA ficam idênticos aos de hoje.
- can() devolve o mesmo resultado para os perfis atuais (teste de tabela completa antes e depois).
- Nenhuma ação existente falha por causa da auditoria.
- Teste com uma conta de teste: nenhum usuário real é obrigado a ativar MFA enquanto a chave estiver desligada.

ACEITE
- Ativar MFA em uma conta de teste: o login seguinte pede o código.
- Usuário Visualizador não consegue editar nada (teste de uma ação de escrita).
- As ações listadas aparecem na auditoria.
- Testes vitest para as permissões do Visualizador e para a tabela de permissões dos perfis atuais.
```

---

## P7. Qualificação, handoff com resumo e distribuição

Semana 3. Depende de P2 e P3. Chaves: `qualification_v2`, `round_robin`, `no_reply_radar`. Itens: #15, #17, #18, #20.

```text
PACOTE P7: qualificação com pontuação, handoff com resumo, distribuição e radar de sem resposta. Siga o P0 (Fases 1 a 5). Pré-requisitos: P2 e P3 aplicados (confirme na Fase 1).

POR QUE: é a promessa central para o time comercial do Villamar: o executivo só recebe o lead qualificado, com resumo, nota e histórico, e ninguém fica sem retorno.

FASE 1. RECONHECER (somente leitura)
Pistas: src/lib/crm/lead-scoring.ts, lead-features.ts e src/app/app/lead-intelligence, src/lib/runtime/process-event.ts (handoff por palavra-chave e marcações [[SCHEDULE]], [[SEND_IMAGE]], abertura de chamado), src/lib/cms/orchestrator.ts, src/lib/ai/agent-service.ts, src/lib/crm/automation-runner.ts (conversation_handoff), src/lib/crm/sla-monitor.ts, src/lib/crm/audit.ts (notify), src/lib/kickoff/villamar-questions.ts.
- Como a nota do lead é calculada hoje (fórmula, tabela lead_scores, quando recalcula) e onde aparece. A fórmula atual NÃO muda.
- Como a transferência para humano funciona hoje (palavra-chave, automação, aviso) e quem é o destinatário.
- Como o agente emite marcações ocultas e onde o servidor as remove antes de enviar ao cliente.
- Como funcionam filas, áreas e atribuição hoje (só para chamados?), e o que o monitor de SLA cobre.
- Como as notificações funcionam e como evitar notificação em excesso.

FASE 2/3. EVOLUIR (aditivo)
1. Configuração por espaço (tabela nova ou chave nas settings existentes) para critérios de qualificação: perguntas com pesos e nota mínima de entrega. Use valores de exemplo, marcados como exemplo, até o cliente definir.
2. Chave `qualification_v2` (desligada). Quando ligada, o agente registra cada resposta com a marcação oculta [[QUALIFY:{"campo":"valor"}]]; o servidor remove a marcação (a remoção deve funcionar mesmo se o agente errar o formato), grava a resposta, calcula a nota ADICIONAL e atualiza o card do P2. O prompt do agente só muda quando a chave estiver ligada.
3. Handoff (por nota mínima, pedido do lead ou palavra-chave): gere um resumo com a IA (quem é, o que quer, respostas, nota, próximos passos), grave no card e na conversa, notifique e dispare conversation_handoff. O handoff por palavra-chave que existe hoje continua funcionando como está. Caso crítico (reclamação, jurídico) vai para a fila do setor configurado.
4. Chave `round_robin` (desligada): rodízio entre os membros ativos da área, pulando ausentes. Desligada, mantém a atribuição atual.
5. Chave `no_reply_radar` (desligada): o worker, em job isolado, procura conversas humanas sem resposta do executivo além do prazo (padrão 30 min em horário comercial), notifica o executivo e, no dobro do prazo, o gestor; com limite de notificações por conversa. Lista "Sem resposta" na inbox, sem mexer na inbox atual.

NÃO PODE QUEBRAR
- A nota atual de lead (lead-scoring e a tela Lead Intelligence) continua dando os mesmos números para os mesmos dados.
- O handoff por palavra-chave e a automação conversation_handoff atuais continuam funcionando.
- O monitor de SLA de chamados e as filas atuais não mudam.
- Com as chaves desligadas, o prompt do agente e o fluxo são idênticos aos de hoje.
- A marcação oculta nunca chega ao cliente.

ACEITE
- Conversa de teste completa as perguntas, a nota nova aparece no card e o lead é entregue com resumo ao executivo da vez.
- Dois leads seguidos vão para executivos diferentes (com round_robin ligado).
- Conversa sem retorno gera alerta, sem repetir sem limite.
- Testes para o cálculo da nota nova, o parsing de [[QUALIFY]] (com formato errado) e o rodízio.
```

---

## P8. Agenda real com Google e Microsoft, confirmação e lembretes

Semana 4. Depende do P7. Chave: `calendar_integration`. Itens: #21, #22.

```text
PACOTE P8: agenda real do executivo com sala automática, confirmação e lembretes. Siga o P0 (Fases 1 a 5). Pré-requisito: P7 aplicado (confirme na Fase 1).

POR QUE: fecha o ciclo comercial do Villamar. Hoje o lead recebe só um link de "adicionar à agenda"; nada entra na agenda do executivo e não há sala de reunião.

FASE 1. RECONHECER (somente leitura)
Pistas: src/lib/calendar/service.ts e types.ts (createAppointment, getNextAvailableSlots, link de convite), src/lib/ai/agent-service.ts (horários oferecidos no prompt), o tratamento de [[SCHEDULE:ISO|Título]] em process-event.ts, migration 0004 (conexões de agenda e agendamentos), src/lib/crypto.ts.
- O que já existe de conexão de agenda e agendamento (tabelas, colunas, telas) e o que realmente funciona.
- Como o horário livre é calculado hoje e como o agente os oferece.
- Como o fuso horário é tratado (esperado: America/Sao_Paulo).
- Como as variáveis de ambiente e os callbacks OAuth existentes são organizados.

FASE 2/3. EVOLUIR (aditivo)
1. Chave `calendar_integration` (desligada). Sem conexão de agenda, o fluxo atual (link de "adicionar à agenda") continua como FALLBACK.
2. OAuth por executivo, em rotas novas:
   - Google: Calendar API (eventos e freebusy), com Google Meet (conferenceData).
   - Microsoft: Graph (Calendars.ReadWrite e OnlineMeetings), com Teams (isOnlineMeeting).
   Tokens e refresh tokens cifrados com crypto.ts, renovação automática, tela "Conectar agenda" no perfil do usuário. Variáveis novas OPCIONAIS no .env.example (sem valores).
3. Estenda as tabelas de agendamento só com colunas novas e nullable (tipo de reunião, link da sala, id do evento externo, status de lembrete). Tipos de agendamento por espaço: nome, duração, intervalo, antecedência mínima, horário comercial, presencial ou online.
4. Horários livres reais (freebusy ou getSchedule) do executivo designado no P7. O agente oferece 3 opções; ao confirmar, cria o evento com sala, convida o lead (e-mail, se houver), grava o agendamento ligado ao contato e ao card e move o card para "Reunião marcada".
5. Mensagens no WhatsApp: confirmação imediata com data, hora e link; lembretes 24 h e 1 h antes via jobs isolados; aviso ao executivo. Cancelar ou remarcar atualiza o evento.

NÃO PODE QUEBRAR
- Agendamentos já existentes continuam válidos e visíveis.
- O fluxo atual de [[SCHEDULE]] e do link de convite continua funcionando para quem não conectou agenda.
- A aplicação sobe normalmente sem as variáveis novas.
- Tokens nunca aparecem em logs nem em respostas de API.

ACEITE
- Executivo conecta Google (e Outlook em conta de teste), o agente oferece horários livres reais e o evento aparece na agenda com link de Meet ou Teams.
- Os lembretes chegam nos horários.
- Testes para o cálculo de horários livres com fuso America/Sao_Paulo.

PREPARAÇÃO NECESSÁRIA (me peça): criar o app OAuth no Google Cloud e no Azure, com as URLs de callback do domínio de produção. Você não faz isso, só indica os passos.
```

---

## P9. Agentes proativos: aquecimento, follow-up, reativação e pós-reunião

Semana 4. Depende de P3, P7 e P8. Chave: `proactive_agents` (com modo simulação). Itens: #23.

```text
PACOTE P9: disparo proativo dos agentes de aquecimento, follow-up, reativação e pós-reunião. Siga o P0 (Fases 1 a 5). Pré-requisitos: P3, P7 e P8 aplicados (confirme na Fase 1).

POR QUE: a proposta prevê até 8 agentes, incluindo os que retomam o contato. Hoje os agentes só respondem quando o lead escreve.

ATENÇÃO: este é o pacote de maior risco, porque ele ENVIA mensagens por conta própria a leads reais. Nada pode ser enviado a um contato real sem que eu ligue a chave e a lista de teste esteja validada.

FASE 1. RECONHECER (somente leitura)
Pistas: src/lib/runtime/worker.ts (tick) e jobs.ts, src/lib/ai/agent-service.ts, src/app/app/agents, agendamentos do P8, opt-out e pausa do P3.
- Como os agentes são cadastrados hoje e o que diferencia os tipos de agente.
- Como o worker agenda trabalho recorrente e como evitar execução duplicada com mais de uma instância.
- Como a janela de 24 h e os modelos de mensagem são tratados para cada tipo de conexão (Evolution e API oficial).
- Onde o horário permitido de envio e o limite de tentativas poderiam ser guardados.

FASE 2/3. EVOLUIR (aditivo)
1. Chave `proactive_agents` (desligada) e MODO SIMULAÇÃO (dry-run) ligado por padrão: o job registra quem seria contatado e com qual texto, SEM enviar nada. Só depois de eu validar o relatório de simulação, o envio real é habilitado.
2. LISTA DE TESTE (allowlist): enquanto eu não liberar, só contatos dessa lista recebem mensagem real.
3. Réguas configuráveis por espaço, cada uma ligada a um agente: follow-up (lead sem resposta há X horas depois da última mensagem do bot; padrão 24 h e 72 h), reativação (card parado na etapa há X dias ou perdido por "sem retorno"), aquecimento (entre o agendamento e a reunião) e pós-reunião (X horas depois do fim da reunião).
4. O worker, em job isolado, seleciona os elegíveis; o agente gera a mensagem com o histórico e o objetivo da régua; o envio respeita: limite de tentativas por régua, limite global de mensagens por hora, horário permitido (silêncio à noite), janela de 24 h (use modelo aprovado onde a API oficial exigir) e idempotência (nunca duas vezes o mesmo disparo).
5. Nunca enviar para: contato que saiu (opt-out do P3), conversa em atendimento humano, contato fora do horário permitido ou contato que respondeu depois da elegibilidade.
6. Cada disparo é registrado na conversa e contado para o dashboard do P10.

NÃO PODE QUEBRAR
- Com a chave desligada, o worker não envia nada proativo (comportamento de hoje).
- Um erro em uma régua não impede as outras nem o restante do tick.
- Conversas existentes não são alteradas.
- Nenhum envio real a contato fora da allowlist antes da minha liberação.

ACEITE
- Modo simulação: o relatório lista elegíveis, texto e horário, sem enviar nada.
- Com um contato de teste, o lead sem resposta recebe o follow-up no prazo; se responder, os próximos são cancelados.
- Opt-out nunca recebe disparo.
- Testes para a seleção de elegíveis e para a idempotência.
```

---

## P10. Dashboard e KPIs do piloto, relatório final

Semanas 5 e 11. Depende de P2, P7 e P8. Somente leitura. Itens: #26, #27, #40.

```text
PACOTE P10: dashboard padrão, KPIs do piloto e relatório final. Siga o P0 (Fases 1 a 5). Pré-requisitos: P2, P7 e P8 aplicados (confirme na Fase 1).

POR QUE: o piloto de 45 dias e o marco final de pagamento dependem de mostrar resultado: tempo de primeira resposta, taxa de qualificação, reuniões e conversão.

FASE 1. RECONHECER (somente leitura)
Pistas: src/app/app/reports/page.tsx, src/lib/crm/agent-analytics.ts e a migration 0015 (analytics de agentes), tabelas messages, conversations, deals, deal_stage_history, lead_scores e agendamentos.
- O que a página de relatórios atual mostra, de onde vêm os números e como são calculados. Os números atuais NÃO mudam.
- Quais dados existem para calcular cada KPI (primeira resposta do bot e do humano, qualificação, reuniões, conversão) e quais NÃO existem ainda (por exemplo, a data de início do piloto).
- Tamanho das tabelas e índices existentes: o desempenho das consultas novas em messages e conversations.

FASE 2/3. EVOLUIR (aditivo)
1. Somente leitura. Não altere a página de relatórios atual: crie uma aba ou rota nova ("Piloto").
2. Views ou funções SQL NOVAS (migration aditiva) por espaço e período, com filtro por canal e executivo: tempo de primeira resposta (bot e humano separados; mediana e p90); leads novos, qualificados e taxa de qualificação; reuniões marcadas, realizadas e no-show; conversão por etapa e ganhos; desempenho por atendente; atividades da IA (mensagens, handoffs, follow-ups, custo de tokens).
3. Se faltar algum índice, entregue-o em arquivo separado com create index concurrently (regra do P0).
4. Aba "Piloto": data de início, metas configuráveis (tabela nova) e evolução semanal.
5. Exportar o relatório do período (PDF ou impressão formatada) para a reunião semanal e o relatório final.

NÃO PODE QUEBRAR
- A página de relatórios atual e seus números ficam idênticos.
- Consultas novas não podem deixar o app lento: meça com o volume real, use agregação no banco e limite o período.
- Nenhuma tabela existente é alterada.

ACEITE
- Os números batem com uma contagem manual em uma amostra.
- Mudar o período e o canal atualiza tudo.
- Testes para o cálculo de primeira resposta.
```

---

## P11. Propostas comerciais

Semana 5. Depende do P2. Chave: `proposals`. Itens: #29.

```text
PACOTE P11: geração e envio de propostas comerciais. Siga o P0 (Fases 1 a 5). Pré-requisito: P2 aplicado.

POR QUE: o CRM da proposta inclui propostas comerciais. Hoje só existe a etapa ou atividade "proposta".

FASE 1. RECONHECER (somente leitura)
Pistas: src/app/app/deals/[id], src/components/crm/DealEditor.tsx, src/lib/crm/products.ts, src/app/app/crm/products.
- O que existe hoje de "proposta" (etapa, atividade, campo, modelo, tela) e como o negócio, os itens e o catálogo de espaços se relacionam.
- Se já há geração de PDF no projeto e qual biblioteca (reuse), e compatibilidade com o runtime e a imagem Docker.
- Como o Supabase Storage é usado hoje (buckets, policies) e como enviar um arquivo pelo WhatsApp neste projeto.

FASE 2/3. EVOLUIR (aditivo)
1. Chave `proposals` (desligada). Tabelas novas: modelo de proposta por espaço (cabeçalho, texto, condições, validade, variáveis) e propostas geradas (negócio, número, versão, status, arquivo).
2. No negócio, um botão novo "Gerar proposta": escolhe espaços do catálogo (loja, área, valor de locação, CDU, custo de ocupação), gera o PDF numerado e versionado, guarda em bucket novo com policy no padrão do projeto e registra atividade. Não altera a etapa nem a atividade "proposta" que já existem.
3. Enviar pelo WhatsApp da conversa ou baixar. Status: enviada, aceita, recusada (com o motivo de perda existente). Mudar o status reflete no funil usando o mecanismo que já existe, sem criar etapas novas.

NÃO PODE QUEBRAR
- O editor de negócio, a etapa e a atividade "proposta" atuais continuam iguais para quem não usa o recurso.
- Com a chave desligada, o botão não aparece.
- A geração de PDF não pode estourar o limite de memória nem de tempo do runtime.

ACEITE
- Proposta gerada com dois espaços sai com os valores certos e chega no WhatsApp.
- A mudança de status reflete no funil.
- Testes para a numeração e a versão das propostas.
```

---

## P12. Chatbot do site, ponte para WhatsApp e API de leads

Semana 6. Depende de P2 e P5. Recurso novo, opt-in. Itens: #30, #31, #32.

```text
PACOTE P12: balão de chat do site, ponte para o WhatsApp e API pública de leads. Siga o P0 (Fases 1 a 5). Pré-requisitos: P2 e P5 aplicados (confirme na Fase 1).

POR QUE: abre o canal site e cria a API de leads usada pelo mapa 3D (P13) e pela landing (P14).

FASE 1. RECONHECER (somente leitura)
Pistas: a função compartilhada de resposta do agente do P5, consume_rate (migration 0001), src/app/api/public (rotas públicas), src/proxy.ts.
- Que canais existem hoje e onde o canal é guardado (enum, check constraint ou texto). Acrescentar "site" NÃO pode quebrar telas nem filtros que fazem switch por canal (verifique o caso padrão de cada um).
- Como as rotas públicas e o proxy liberam rotas sem login hoje, e como o limite de requisições (consume_rate) é usado.
- Como contato, conversa e negócio são criados a partir de uma mensagem (P2).
- Se já existe algo parecido com widget, formulário público ou API de leads.

FASE 2/3. EVOLUIR (aditivo)
1. API de leads: POST /api/public/leads com nome, telefone, e-mail, interesse, unidade (opcional), origem e consentimento LGPD. Valida reCAPTCHA v3 no servidor, limite por IP e por espaço com consume_rate, CORS só para os domínios cadastrados. Cria ou atualiza o contato, cria o card (P2) e dispara o evento de contato criado. Chave pública por espaço (tabela nova). Libere no proxy SOMENTE as rotas novas.
2. Balão: script único /widget.js (embed com data-workspace) que abre um iframe com o chat; cores, avatar, saudação e posição configuráveis em Conexões. Conversas do canal "site" na inbox, com o mesmo agente e as mesmas regras de pausa. Se o canal for restrito por enum ou check, aplique a regra do P0 (SQL mostrado e aprovado).
3. Ponte para o WhatsApp: botão "Continuar no WhatsApp" que gera um código curto ligado à conversa do site; a mensagem pré-preenchida leva o código; ao chegar no WhatsApp, o processWaEvent une o contato e o histórico. Esta alteração no processWaEvent é um ponto de extensão mínimo, protegido por try/catch e atrás da existência do código.
4. Página interna com o snippet de instalação.

NÃO PODE QUEBRAR
- WhatsApp e Instagram continuam iguais; a ponte só age quando a mensagem traz um código válido.
- Rotas públicas existentes e o proxy continuam como estão; nada se torna público por engano.
- A inbox e os filtros por canal continuam funcionando com o canal novo presente.
- Nenhum dado de outro espaço é exposto (RLS e chave por espaço).

ACEITE
- Instale o balão em uma página de teste, converse e veja a conversa na inbox.
- Passar para o WhatsApp mantém o histórico no mesmo contato.
- Envio sem reCAPTCHA válido ou acima do limite é recusado.
```

---

## P13. Mapa 3D do Villamar

Semana 7. Depende do P12. Rota nova, sem chave. Itens: #33, #34.

```text
PACOTE P13: mapa 3D do Villamar. Siga o P0 (Fases 1 a 5). Pré-requisito: P12 aplicado (a API de leads).

POR QUE: é a vitrine de locação do shopping. Cada clique de interesse precisa virar lead no funil.

FASE 1. RECONHECER (somente leitura)
Pistas: src/app/lp/[slug] e src/lib/cms/public-lp.ts (CMS de empreendimentos), a API de leads do P12.
- Se já existe no projeto algum conceito de unidade, loja, planta ou empreendimento que possa ser reaproveitado (tabelas, tipos, telas), e como as páginas públicas são servidas.
- Se three.js ou react-three-fiber já estão instalados e em que versão. Não atualize versões existentes.
- Como adicionar uma rota pública nova sem afetar o bundle do restante do app.

FASE 2/3. EVOLUIR (aditivo)
1. Dados em tabelas NOVAS: unidades por espaço (código, piso, área em m², segmento sugerido, status disponível, reservada ou locada, âncora ou grande espaço, polígono em coordenadas da planta, fotos). Tela administrativa para editar o status. RLS de leitura pública apenas dos campos de vitrine.
2. Visualização em rota pública nova (embutível na landing): cada piso extrudado a partir do contorno SVG das plantas; unidades como polígonos coloridos por status; filtros por piso, status, área e segmento; rotação, zoom e clique na unidade com ficha. No celular: navegação por abas (pisos e lista) e versão 2D se o 3D ficar pesado.
3. Carregue three.js só nesta rota (importação dinâmica); o restante do app não pode ficar mais pesado.
4. Abertura com vídeo e galeria de renders do book.
5. Formulário de interesse na ficha da unidade usando a API de leads (P12), com a unidade preenchida, e botão para o WhatsApp comercial já citando a unidade.
6. Meta de desempenho: abrir em até 3 s no 4G.

INSUMOS NECESSÁRIOS (me peça antes de começar): plantas dos 3 pisos em SVG ou DWG/PDF vetorial, planilha com as 333 unidades e o status, vídeo e renders com direito de uso. Até chegarem, use uma planta de exemplo com 20 unidades, claramente marcada como exemplo. Não invente dados reais.

NÃO PODE QUEBRAR
- /lp/[slug] e o CMS de empreendimentos ficam intactos.
- O tamanho do bundle das rotas existentes não aumenta.
- Nada na rota pública expõe dados além dos campos de vitrine.

ACEITE
- As 333 unidades aparecem nos 3 pisos com o status certo.
- O interesse em uma unidade cria o card com a unidade identificada.
- Funciona no celular, com as abas.
```

---

## P14. Landing page do Grupo Mendes

Semanas 8 e 9. Depende de P12 e P13. Rota nova, sem chave. Itens: #35, #36.

```text
PACOTE P14: landing page do Grupo Mendes com destaque Villamar. Siga o P0 (Fases 1 a 5). Pré-requisitos: P12 e P13 aplicados.

POR QUE: entrega a presença institucional e uma porta de entrada de leads de lojistas. Primeiro as seções que geram leads (semana 8), depois as institucionais (semana 9).

FASE 1. RECONHECER (somente leitura)
Pistas: src/app/lp/[slug], src/lib/cms/public-lp.ts, a API de leads (P12), o mapa 3D (P13).
- Como as páginas públicas, o CMS e seus componentes visuais funcionam hoje, e o que pode ser reaproveitado SEM alterar. A landing é uma página nova, não é o CMS de empreendimentos.
- Como são tratados SEO, metadados, sitemap e imagens no projeto hoje.
- Que rotas públicas e domínios já estão em uso, para a landing não colidir com nenhuma.

FASE 2/3. EVOLUIR (aditivo)
Semana 8:
1. Cabeçalho com menu âncora, links para os portais e botão "Fale com o comercial".
2. Abertura com carrossel e contadores do grupo.
3. Destaque Villamar: galeria, ficha técnica, "Por que abrir sua operação", ficha de arquitetura e acesso ao mapa 3D.
4. Assistente Villamar em 3 etapas (segmento, área desejada, contato) enviando para a API de leads; formulário de contato com consentimento LGPD; botão fixo "Seja lojista Villamar".
Semana 9:
5. Faixa de marcas, ecossistema e malls; incorporações com filtros; Built to Suit; imóveis disponíveis com filtros e contato; serviços e energia; história, cultura, reconhecimentos e Projeto Cuidar; Venda seu terreno; Faça parte do time; rodapé.
6. Conteúdo editável por JSON ou pelo CMS no painel; SEO básico (title, description, Open Graph, sitemap, dados estruturados Organization); imagens otimizadas; Lighthouse acima de 90 no celular.
7. Publicação no domínio do cliente: escreva só as INSTRUÇÕES de DNS e de proxy. Você não altera infraestrutura.

INSUMOS NECESSÁRIOS: textos, números, fichas técnicas, logos, fotos e acesso ao DNS. Até chegarem, use textos de exemplo marcados como [PREENCHER]. Não invente dados reais.

NÃO PODE QUEBRAR
- /lp/[slug], o CMS e as demais páginas públicas continuam iguais.
- Nenhuma rota existente é sobrescrita.
- Leads do assistente e do contato usam a API de leads existente, sem criar um caminho paralelo.

ACEITE
- Leads do assistente e do contato aparecem no funil com origem "landing".
- Página aprovada no celular e no desktop.
- Lighthouse acima de 90 no celular.
```

---

## P15. Meta Ads e metas no dashboard

Semana 10. Depende do P10. Opt-in por conexão. Itens: #37.

```text
PACOTE P15: indicadores de Meta Ads e metas. Siga o P0 (Fases 1 a 5). Pré-requisito: P10 aplicado.

POR QUE: o Grupo Mendes precisa ver quanto custa cada lead e cada reunião vindos das campanhas.

FASE 1. RECONHECER (somente leitura)
Pistas: a aba "Piloto" do P10, src/lib/crypto.ts, src/lib/runtime/worker.ts, a integração Meta já existente (Instagram, WhatsApp).
- Que conexão com a Meta já existe (tokens, escopos, app) e o que pode ser reaproveitado SEM alterar. A Marketing API usa credenciais próprias.
- Como UTMs e identificadores de anúncio chegam hoje (API de leads, landing, links de clique para WhatsApp) e onde guardá-los em um contato.
- Como o worker agenda tarefas diárias.

FASE 2/3. EVOLUIR (aditivo)
1. Conexão da conta de anúncios pela Marketing API (token de sistema do Business Manager, cifrado com crypto.ts), em tabelas e tela novas. Sem conexão, nada acontece.
2. Importação diária pelo worker, em job isolado: campanha, conjunto, investimento, impressões, cliques, leads. Falha da Meta nunca derruba o tick.
3. Atribuição: guarde UTM e id do anúncio dos leads em colunas novas e nullable do contato ou do negócio e cruze com as campanhas.
4. Metas por período no dashboard (leads, qualificados, reuniões, contratos) com o realizado e o custo por lead, por qualificado e por reunião.

INSUMOS NECESSÁRIOS: acesso à conta de anúncios e as metas do piloto.

NÃO PODE QUEBRAR
- Conexões Meta existentes (WhatsApp e Instagram) não são tocadas.
- O dashboard do P10 continua igual para quem não conectou anúncios.
- O token nunca aparece em log nem em resposta de API.

ACEITE
- O investimento do dia bate com o Gerenciador de Anúncios.
- O custo por lead por campanha aparece no dashboard.
```

---

## P16. Atualização automática das plantas e status

Semana 10. Depende do P13. Importação manual, sem chave. Itens: #39.

```text
PACOTE P16: atualização das plantas e do status das unidades. Siga o P0 (Fases 1 a 5). Pré-requisito: P13 aplicado.

POR QUE: o mapa só tem valor comercial se o status (disponível, reservada, locada) estiver sempre certo.

FASE 1. RECONHECER (somente leitura)
Pistas: as tabelas de unidades do P13, o webhook /api/webhooks/sync já existente, o padrão de importação de arquivos do projeto.
- O que o webhook /api/webhooks/sync faz hoje e quem o usa. NÃO o altere.
- Como importações (CSV, planilha) são feitas hoje no projeto (padrão a seguir).
- Como o mapa lê o status das unidades.

FASE 2/3. EVOLUIR (aditivo)
1. Defina com o cliente um template (planilha) com código da unidade, status, área e observações.
2. Importação pelo painel e, depois, por URL agendada (planilha publicada) ou por rota de webhook NOVA, validando códigos desconhecidos e mostrando o que vai mudar ANTES de aplicar (pré-visualização com diferenças e confirmação).
3. Histórico de mudanças por unidade (tabela nova) e aviso ao comercial quando uma unidade com leads interessados mudar de status.
4. A importação só atualiza as unidades do template; nada é apagado.

INSUMOS NECESSÁRIOS: template de plantas e status definido com o cliente.

NÃO PODE QUEBRAR
- O webhook /api/webhooks/sync atual continua igual.
- Dados e status atuais do mapa só mudam por importação confirmada.
- Uma importação malformada não altera nada (tudo ou nada).

ACEITE
- Importar o template muda as cores do mapa, depois da confirmação.
- Código inválido é recusado com mensagem clara.
- O histórico mostra quem mudou o quê e quando.
```

---

## P17. Operação: homologação, disco, monitoramento e deploy

Semana 4. Sem dependência. Recomendado antes dos pacotes que mexem no fluxo de mensagens. Itens: #25, #41.

```text
PACOTE P17: operação da plataforma durante o piloto. Siga o P0 (Fases 1 a 5).

POR QUE: hoje só existe produção, o disco da EC2 está em 96% e não há alerta se o app ou o worker pararem. Uma falha no piloto afeta o resultado medido. Como a aplicação já está em produção com usuários reais, a homologação deve existir ANTES dos pacotes que mexem no atendimento.

REGRA ESPECIAL: você NÃO acessa a AWS nem o servidor, e não executa nada de infraestrutura. Seu trabalho é analisar o repositório e PREPARAR arquivos e comandos para eu revisar e executar. Qualquer ação destrutiva ou na AWS é só proposta.

FASE 1. RECONHECER (somente leitura)
Pistas: deploy-ssm.json (local), docker-compose, Dockerfile, src/app/api/health.
- Como o deploy funciona hoje (pelos arquivos do repositório), o que o health check atual verifica, e como app e worker são executados.
- Como a configuração por ambiente é organizada (.env.example), para pensar em um segundo ambiente (homologação) sem misturar dados.
- Se já há logs com rotação, métricas ou alertas.
- O que no repositório indica o ambiente de banco (um projeto Supabase de produção) e quais variáveis o separariam de um de homologação.

FASE 2/3. EVOLUIR (aditivo)
1. Disco: um roteiro de diagnóstico (comandos de leitura para eu rodar) e uma PROPOSTA de limpeza segura (imagens antigas, cache de build, logs do Docker), mantendo a imagem de rollback. Nada é apagado por você. Proposta de rotação de logs no compose, que eu reviso antes de aplicar (reiniciar serviços é decisão minha).
2. Monitoramento: estenda /api/health SEM alterar o formato atual (campos novos, nunca remover nem renomear) e acrescente um heartbeat do worker (último tick gravado em tabela nova ou coluna nova, com migration aditiva e rollback), exposto no health. Proponha o alarme (CloudWatch ou verificação externa com aviso por e-mail) como instrução, não como execução.
3. Homologação: descreva o caminho mais barato (workspace separado no mesmo projeto ou projeto Supabase de homologação, ou branch do Supabase) com riscos de cada um, e escreva o roteiro de homologação com casos reais do Villamar. Não crie nem modifique nenhum ambiente.
4. Deploy: documente o passo a passo no repositório (migration antes, build, health, rollback), sem mudar o deploy atual.
5. Treinamento: roteiro do time comercial (inbox, #off e #on, funil, agenda).

NÃO PODE QUEBRAR
- O endpoint /api/health continua respondendo no mesmo formato para quem já o consome.
- O deploy atual, o compose e o worker permanecem como estão até eu aplicar algo.
- Nenhum comando destrutivo ou de infraestrutura é executado por você.

ACEITE
- Roteiro de limpeza revisável e com a meta de disco abaixo de 70% depois da limpeza.
- Parar o worker gera alerta em até 5 minutos (procedimento de teste descrito).
- O roteiro de homologação está pronto e a decisão do ambiente está documentada.
```
