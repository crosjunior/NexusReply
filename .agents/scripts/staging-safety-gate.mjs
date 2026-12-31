// .agents/scripts/staging-safety-gate.mjs
// Hook PreToolUse fail-closed:
// - forbiddenTargets (infra legada/errada), comandos destrutivos e SQL/MCP mutáveis -> "deny"
// - productionTargets (deploy/operação em produção sob demanda) -> "force_ask" (1 clique, sem cache)
// - Qualquer exceção ou entrada inválida -> "deny" com exit code 0.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

function out(obj) {
  process.stdout.write(JSON.stringify(obj));
  process.exit(0);
}

function deny(reason) {
  out({ decision: 'deny', reason });
}

function normalizeList(value) {
  return Array.isArray(value)
    ? value.map((item) => String(item).trim().toLowerCase()).filter(Boolean)
    : [];
}

function loadConfig() {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const cfgPath = path.resolve(here, '..', 'homolog-audit.config.json');
  if (!fs.existsSync(cfgPath)) {
    return { homologHosts: [], productionTargets: [], forbiddenTargets: [] };
  }
  const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
  return {
    homologHosts: normalizeList(parsed.homologHosts),
    productionTargets: normalizeList(parsed.productionTargets),
    forbiddenTargets: normalizeList(parsed.forbiddenTargets),
  };
}

try {
  const raw = fs.readFileSync(0, 'utf8');
  if (!raw || !raw.trim()) {
    deny('Payload stdin vazio no portão de segurança (fail-closed).');
  }
  const payload = JSON.parse(raw);
  if (!payload || typeof payload !== 'object') {
    deny('Payload stdin inválido no portão de segurança (fail-closed).');
  }

  const config = loadConfig();
  const toolName = String(payload.toolCall?.name || '').toLowerCase();
  const args = payload.toolCall?.args && typeof payload.toolCall.args === 'object'
    ? payload.toolCall.args
    : {};

  const isCommand = /command|shell|terminal/.test(toolName);
  const isMcp = /mcp/.test(toolName);
  const isBrowser = /browser|navigate|url|playwright/.test(toolName);

  // Não inspeciona leitura/escrita de arquivos locais (docs da própria skill citam termos SQL).
  if (!isCommand && !isMcp && !isBrowser) {
    out({ decision: 'allow' });
  }

  let text = '';
  if (isCommand) {
    text = String(args.CommandLine ?? args.command ?? '');
  } else if (isMcp) {
    text = JSON.stringify({
      ServerName: args.ServerName ?? '',
      ToolName: args.ToolName ?? '',
      Arguments: args.Arguments ?? {},
    });
  } else {
    text = JSON.stringify(args);
  }

  const lowerText = text.toLowerCase();

  // 1. Bloqueio rígido de infraestrutura legada/errada (nunca usar)
  for (const token of config.forbiddenTargets) {
    if (token && lowerText.includes(token)) {
      deny(`Bloqueado pelo portão de segurança: alvo proibido/legado detectado ("${token}").`);
    }
  }

  // 2. Comandos destrutivos / catastróficos (bloqueio rígido)
  if (isCommand) {
    const destructivePatterns = [
      /\bdrop\s+(database|schema|table)\b/i,
      /\btruncate\s+(table\s+)?\w/i,
      /db\.dropdatabase/i,
      /firestore:delete\s+.*--all-collections/i,
      /rm\s+-rf\s+\/(\s|$)/i,
      /supabase\s+db\s+reset\s+.*--linked/i,
    ];
    for (const rx of destructivePatterns) {
      if (rx.test(text)) {
        deny(`Bloqueado pelo portão de segurança: comando destrutivo (${rx.source}).`);
      }
    }
  }

  // 3. Ferramentas MCP mutáveis ou SQL de escrita (bloqueio rígido em auditoria)
  if (isMcp) {
    const mcpTool = String(args.ToolName || toolName).toLowerCase();
    const mutatingRx =
      /(delete|drop|remove|truncate|deploy|apply_migration|merge_branch|reset_branch|rebase_branch|pause_project|restore_project|create_project|update_rules)/;
    if (mutatingRx.test(mcpTool)) {
      deny(`Ferramenta MCP mutável bloqueada em auditoria: "${mcpTool}".`);
    }
    if (mcpTool === 'execute_sql') {
      const sql = String(args.Arguments?.query ?? args.Arguments?.sql ?? '');
      const writeSqlRx =
        /\b(insert|update|delete|alter|drop|truncate|create|grant|revoke|comment|vacuum)\b/i;
      if (writeSqlRx.test(sql)) {
        deny('Query SQL mutável bloqueada em auditoria (somente SELECT permitido).');
      }
    }
  }

  // 4. Alvos de PRODUÇÃO: exige confirmação explícita em 1 clique (force_ask, ignora cache)
  for (const token of config.productionTargets) {
    if (token && lowerText.includes(token)) {
      out({
        decision: 'force_ask',
        reason: `Ação em PRODUÇÃO detectada ("${token}"). Só execute se o usuário solicitou explicitamente; confirme abaixo.`,
      });
    }
  }

  // 5. Allowlist de hosts no navegador (para hosts fora de homologHosts e fora de productionTargets)
  if (isBrowser && config.homologHosts.length > 0) {
    const urls = text.match(/https?:\/\/[^\s"'\\]+/gi) || [];
    for (const rawUrl of urls) {
      let host = '';
      try {
        host = new URL(rawUrl).hostname.toLowerCase();
      } catch {
        continue;
      }
      if (host === 'localhost' || host === '127.0.0.1' || host === '::1') continue;
      if (!config.homologHosts.includes(host)) {
        deny(
          `Host fora da allowlist de homologação bloqueado no navegador: "${host}".`,
        );
      }
    }
  }

  out({ decision: 'allow' });
} catch (err) {
  deny(`Falha interna no portão de segurança (fail-closed): ${err?.message || String(err)}`);
}
