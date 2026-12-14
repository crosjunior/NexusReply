# Operação, Monitoramento, Homologação e Deploy (P17)

Documento operacional complementar ao [RUNBOOK.md](../RUNBOOK.md), seguindo as decisões aprovadas em [DECISOES.md](./DECISOES.md).

---

## 1. Diagnóstico de Disco (Somente Leitura)

Execute na EC2 apenas comandos de leitura para identificar o que está consumindo espaço antes de qualquer limpeza:

```bash
# Uso geral de partições (meta após limpeza: < 70%)
df -h

# Uso do Docker (imagens, containers, volumes e build cache)
docker system df -v

# Listar imagens locais (conferir se replyflow:prev e replyflow:latest existem)
docker images --format "table {{.Repository}}\t{{.Tag}}\t{{.Size}}\t{{.CreatedAt}}"

# Maiores diretórios em /var, /opt e /home
sudo du -h --max-depth=2 /var/lib/docker 2>/dev/null | sort -hr | head -n 20
sudo du -sh /opt/replyflow /root/supabase /home/ec2-user/backups /var/log/* 2>/dev/null

# Tamanho de logs de containers e journald
sudo find /var/lib/docker/containers -name "*-json.log" -exec ls -lh {} + 2>/dev/null
journalctl --disk-usage
```

---

## 2. Proposta de Limpeza Segura (Meta: Disco < 70%)

> **REGRA CRÍTICA:** **NUNCA** execute `docker volume prune` nem `docker system prune --volumes` — isso pode destruir os volumes de dados do PostgreSQL/Supabase.  
> **Sempre preserve** a tag `replyflow:prev` para manter o rollback imediato operacional.

Sequência recomendada após revisar o diagnóstico:

```bash
# 1. Confirmar que a tag de rollback replyflow:prev existe
docker images replyflow

# 2. Limpar apenas cache de build antigo do Docker (seguro, não remove volumes nem imagens em uso)
docker builder prune -f

# 3. Remover containers já parados (verifique antes com `docker ps -a`)
docker container prune -f

# 4. Remover apenas imagens sem tag (<none> / dangling), preservando replyflow:latest e replyflow:prev
docker image prune -f

# 5. Reduzir logs antigos do systemd journal mantendo últimos 7 dias
sudo journalctl --vacuum-time=7d

# 6. Verificar resultado no disco (meta < 70%)
df -h
```

Se logs `*-json.log` estiverem muito grandes (ex.: > 1 GB), aplique a rotação de logs abaixo (seção 3) e recrie o container (`docker compose up -d`). Como medida emergencial pontual **sem** apagar o container em execução:

```bash
sudo truncate -s 0 /var/lib/docker/containers/<CONTAINER_ID>/<CONTAINER_ID>-json.log
```

---

## 3. Proposta de Rotação de Logs para `docker-compose.yml` (Apenas Revisão)

> **Nota:** o arquivo `docker-compose.yml` do repositório **não** foi alterado automaticamente. Aplique manualmente em revisão quando for atualizar a VPS.

Trecho sugerido para os serviços `app` e `worker` em `docker-compose.yml`:

```yaml
services:
  app:
    # ... configuração existente ...
    logging:
      driver: json-file
      options:
        max-size: "20m"
        max-file: "5"

  worker:
    # ... configuração existente ...
    logging:
      driver: json-file
      options:
        max-size: "20m"
        max-file: "5"
```

---

## 4. Monitoramento Externo Gratuito e Teste de Parada do Worker

### 4.1 Configuração do Alerta (Intervalo ≤ 5 min)

O endpoint `GET /api/health` preserva o contrato HTTP `200` + `{ ok: true, db_ms, jobs_due, webhook_failed }` (sem derrubar o `HEALTHCHECK` do container `app` caso o worker pare) e adiciona os campos:

- `worker_ok`: `true` (tick recente), `false` (tick ausente ou acima de `WORKER_HEARTBEAT_STALE_SECONDS`, padrão `120`s) ou `null` (migration `0023` ainda não aplicada).
- `worker_last_tick_at`: timestamp ISO do último tick registrado em `public.worker_heartbeats`.
- `worker_age_s`: idade em segundos desde o último tick.

**Opção padrão recomendada (custo zero): UptimeRobot (plano Free) ou Healthchecks.io**

1. **UptimeRobot (Keyword Monitor, intervalo 5 min):**
   - URL: `https://<SEU-DOMINIO>/api/health`
   - Monitor Type: **Keyword**
   - Keyword: `"worker_ok":true` (Alert When: *Keyword Not Exists*)
   - Assim, tanto queda do `app` (HTTP 5xx/timeout) quanto parada do `worker` (`"worker_ok":false`) geram alerta por e-mail em ≤ 5 minutos.
2. **Healthchecks.io (plano Free, alternativo):**
   - Criar check com período de `2m` e grace `3m` (alerta ≤ 5 min).
   - Agendar um ping simples na EC2 via cron (`* * * * *`) que só envia sucesso para `https://hc-ping.com/<UUID>` quando `/api/health` retornar `"ok":true` e `"worker_ok":true`.
3. **Alternativa futura (AWS CloudWatch):**
   - Publicar métrica customizada ou alarme de Route 53 Health Check / Lambda sintética a cada 1–5 min com envio via SNS.

### 4.2 Teste de Parada do Worker (Homologação / Validação)

Execute em janela controlada para comprovar o disparo do alerta em ≤ 5 min:

```bash
cd /opt/replyflow

# 1. Confirmar estado saudável inicial
curl -s http://127.0.0.1:3001/api/health
# Esperado: "ok":true ... "worker_ok":true

# 2. Parar apenas o worker (a aplicação web continua respondendo 200)
docker compose stop worker

# 3. Aguardar > 120s (WORKER_HEARTBEAT_STALE_SECONDS) e confirmar worker_ok:false
sleep 130
curl -s http://127.0.0.1:3001/api/health
# Esperado: "ok":true ... "worker_ok":false

# 4. Aguardar o ciclo do monitor externo (≤ 5 min) e confirmar recebimento do alerta

# 5. Subir novamente o worker e validar recuperação
docker compose start worker
sleep 10
curl -s http://127.0.0.1:3001/api/health
# Esperado: "worker_ok":true
```

---

## 5. Estratégia de Homologação

Conforme decisão aprovada (custo zero após limpeza de disco):

1. **Ambiente de homologação inicial (mesma stack):**
   - Criar um **workspace isolado de homologação** (ex.: `"Empresa Teste Homologação"`).
   - Conectar **exclusivamente** um número WhatsApp (instância Evolution separada) e/ou conta Instagram de **teste**, nunca utilizando leads, grupos ou canais reais de produção.
   - Todas as novas chaves em `workspaces.settings.features` permanecem desligadas em produção e são validadas primeiro apenas no workspace de homologação.
   - Verificar também no Supabase Auth (`.env` do GoTrue em `/root/supabase/docker`) se `GOTRUE_MFA_TOTP_ENROLL_ENABLED=true` e `GOTRUE_MFA_TOTP_VERIFY_ENABLED=true` estão ativos antes de testar P6.
2. **Evolução futura (segunda stack isolada):**
   - Quando houver margem de disco/RAM ou segunda instância, provisionar banco Supabase e containers `app`/`worker` separados apontando para subdomínio `homolog.<dominio>` com `.env` independente.

---

## 6. Checklist de Deploy Seguro

Siga esta ordem em toda atualização:

1. **Backup prévio:** executar `/home/ec2-user/scripts/backup-replyflow.sh` e confirmar geração do `.sql.gz`.
2. **Aplicar migrations antes do código novo:** revisar o arquivo `supabase/migrations/NNNN_nome.sql` (e manter `NNNN_nome.rollback.sql` pronto) e aplicar no banco em homologação/produção.
3. **Preservar imagem de rollback:**
   ```bash
   docker tag replyflow:latest replyflow:prev
   ```
4. **Build e subida controlada:**
   ```bash
   cd /opt/replyflow
   git pull origin evolucao/integracao   # ou main conforme branch de deploy
   docker compose build app
   docker compose up -d app worker
   ```
5. **Validar saúde:**
   ```bash
   sleep 5
   curl -fsS http://127.0.0.1:3001/api/health
   # Conferir ok:true, db_ms, worker_ok:true
   ```
6. **Smoke pós-deploy:** validar rotas públicas (`/`, `/login`, `/api/health`) e testar 1 fluxo no workspace de homologação com contato de teste.
7. **Plano de Rollback (se houver erro):**
   - Desligar a chave de recurso afetada no workspace (`Administração da Empresa → Recursos e IA`).
   - Reverter container para `replyflow:prev`:
     ```bash
     docker tag replyflow:prev replyflow:latest
     docker compose up -d app worker
     ```
   - Se necessário desfazer a migration, revisar e aplicar o arquivo `NNNN_nome.rollback.sql`.

---

## 7. Roteiro de Treinamento do Time Comercial e Atendimento

Guia genérico aplicável a qualquer empresa cadastrada na plataforma:

### 7.1 Inbox Omnichannel (`/app/inbox`)
- **Filtros:** use as abas de Área (*Comercial*, *Relacionamento B2B*, *Visitantes*), Canal (*WhatsApp*, *Instagram*) e Status (*Todas*, *Humano*, *Bot*, *Fechadas*).
- **Assumir e devolver ao bot:** ao responder diretamente pela caixa de texto na Inbox, a conversa passa automaticamente para o modo **Humano** (bot pausado). Use o botão **Devolver ao bot** quando encerrar a intervenção humana e quiser que o agente de IA volte a atender.
- **Painel lateral (Contexto CRM 360°):** visualize telefone, e-mail, empresa, score do lead, negócios vinculados e chamados abertos sem sair da conversa.

### 7.2 Comandos Rápidos (`#off` e `#on`) *(quando módulo P3 ativado na empresa)*
- **`#off`:** pausa o atendimento automático da IA por tempo indeterminado naquela conversa (funciona pela Inbox — sem enviar o comando ao cliente — ou pelo celular conectado).
- **`#on`:** encerra a pausa e devolve a conversa imediatamente para o agente de IA.
- **Resposta pelo celular conectado:** ao responder manualmente pelo WhatsApp Web/celular, o agente pausa automaticamente pelo prazo configurado da empresa (padrão 12h) para evitar respostas simultâneas.

### 7.3 Funis e Negócios (`/app/deals`)
- **Visualização Kanban / Tabela / Previsão:** acompanhe negócios abertos por etapa, valor total, valor ponderado e alertas de cartões parados acima do limite de dias da etapa.
- **Movimentação de etapas:** arraste o cartão no Kanban ou selecione a etapa no seletor do cartão. Etapas com campos obrigatórios (ex.: Valor, Data estimada de fechamento) exibem aviso claro se faltar preenchimento; retrocessos e perdas exigem motivo para alimentação dos relatórios.
- **Detalhe do negócio (`/app/deals/[id]`):** registre notas, tarefas/atividades e acompanhe o histórico completo de mudanças de etapa e valor.

### 7.4 Agenda e Reuniões (`/app/settings` e Inbox/Negócio)
- **Conexão da agenda:** conecte a agenda corporativa em **Conexões e canais** (`/app/settings`).
- **Agendamento pelo atendimento:** quando o agente confirma interesse em reunião, o sistema gera o convite com base nos horários disponíveis configurados para a empresa e vincula o compromisso ao contato.

---

## 8. MFA (TOTP) no Supabase Auth Self-Hosted e Recuperação

O módulo de autenticação em duas etapas (MFA TOTP) usa nativamente o Supabase Auth (GoTrue). Antes de exigir MFA por workspace, confirme que o serviço de autenticação está com TOTP habilitado.

### 8.1 Variáveis obrigatórias no GoTrue (Supabase Self-Hosted)

No `.env` / `docker-compose` do Supabase Auth (container `auth` / GoTrue), verifique:

```env
GOTRUE_MFA_TOTP_ENROLL_ENABLED=true
GOTRUE_MFA_TOTP_VERIFY_ENABLED=true
```

Se estiverem ausentes ou `false`, a tela **Meu Perfil e MFA** (`/app/company?aba=user_profile`) exibirá uma mensagem amigável informando que o MFA não está habilitado no servidor de autenticação, sem quebrar o login dos usuários.

### 8.2 Recuperação administrativa via UI

Outro usuário com perfil **`administrador`** no mesmo workspace pode remover fatores TOTP de um membro bloqueado (ex.: perda de celular) em **Administração da Empresa → LGPD & Auditoria → Política de MFA**, clicando em **Resetar MFA**. Toda redefinição registra evento `mfa_reset` em `audit_logs`.

### 8.3 Recuperação administrativa via CLI (emergência / único admin trancado)

Caso o único administrador do workspace tenha perdido o autenticador, execute via Node/TS com as credenciais `SUPABASE_URL` e `SUPABASE_SERVICE_ROLE_KEY` (nunca exponha a chave em código versionado):

```bash
node -e '
const { createClient } = require("@supabase/supabase-js");
const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
(async () => {
  const userId = process.argv[1];
  const { data } = await sb.auth.admin.mfa.listFactors({ userId });
  for (const f of data?.factors ?? []) {
    await sb.auth.admin.mfa.deleteFactor({ id: f.id, userId });
    console.log("Removido fator:", f.id, f.factor_type);
  }
})();
' <USER_UUID>
```

Após remover os fatores, o usuário volta a autenticar em AAL1 e pode cadastrar um novo autenticador em `/app/company?aba=user_profile`.


---

## 9. OAuth de Agenda Real (Google Calendar e Microsoft Outlook — P8)

1. **Google Cloud Console:** crie/selecione um projeto → **APIs & Services → Enable APIs** (ative **Google Calendar API**) → **OAuth consent screen** (External ou Internal) → **Credentials → Create OAuth client ID (Web application)** → adicione Authorized redirect URI: `https://<SEU_DOMINIO>/api/calendar/google/callback` → copie `GOOGLE_CALENDAR_CLIENT_ID` e `GOOGLE_CALENDAR_CLIENT_SECRET` no `.env` da VPS.
2. **Microsoft Azure (Entra ID):** **App registrations → New registration** → Redirect URI (Web): `https://<SEU_DOMINIO>/api/calendar/microsoft/callback` → **Certificates & secrets** (gere Client Secret) → **API permissions → Microsoft Graph (Delegated)**: `offline_access`, `User.Read`, `Calendars.ReadWrite`, `OnlineMeetings.ReadWrite` → copie `MICROSOFT_CALENDAR_CLIENT_ID`, `MICROSOFT_CALENDAR_CLIENT_SECRET` e `MICROSOFT_CALENDAR_TENANT_ID` (`common` para multi-tenant).
3. Após reiniciar o app com as variáveis, cada executivo conecta sua agenda em **Administração da Empresa → Meu Perfil → Conectar Agenda** e ativa a chave `calendar_integration` em **Recursos e IA**.

---

## 10. Publicação de Domínio Próprio para Landing Institucional (`/site/[slug]` — P14)

> **Apenas instruções operacionais:** nenhuma configuração de DNS, Nginx/Caddy ou infraestrutura foi alterada automaticamente.

### 10.1 Registros DNS recomendados (no provedor do cliente)
1. **Domínio raiz (`exemplo.com.br`):** registre um registro `A` (ou `ALIAS`/`ANAME` no Cloudflare/Route 53) apontando para o IP público elástico da VPS/ALB da plataforma.
2. **Subdomínio `www` (`www.exemplo.com.br`):** registre `CNAME` apontando para o domínio raiz (ou para o hostname público da plataforma).
3. **CORS na API de Leads:** adicione `https://exemplo.com.br` e `https://www.exemplo.com.br` em `workspace_public_keys.allowed_origins` para que o assistente e os formulários enviem leads diretamente a `POST /api/public/leads`.

### 10.2 Exemplo de Proxy Reverso (Nginx com TLS via Certbot)

```nginx
server {
    listen 80;
    server_name exemplo.com.br www.exemplo.com.br;
    return 301 https://$host$request_uri;
}

server {
    listen 443 ssl http2;
    server_name exemplo.com.br www.exemplo.com.br;

    ssl_certificate     /etc/letsencrypt/live/exemplo.com.br/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/exemplo.com.br/privkey.pem;

    # Redireciona a raiz "/" do domínio próprio para a landing publicada "/site/<slug>"
    location = / {
        proxy_pass http://127.0.0.1:3000/site/<SLUG_DA_LANDING>;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }

    # Demais rotas públicas (/site/*, /mapa/*, /api/public/*, /_next/*, /sitemap.xml)
    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

### 10.3 Validação após apontamento
- Emitir certificado: `sudo certbot --nginx -d exemplo.com.br -d www.exemplo.com.br`
- Conferir `https://exemplo.com.br/`, `https://exemplo.com.br/sitemap.xml` e envio de lead de teste no assistente em 3 etapas.

