#!/usr/bin/env node
// .agents/skills/homolog-audit-e2e/scripts/local-email-sink.mjs
// Servidor SMTP + HTTP local (zero dependências, compatível com Mailpit /api/v1/messages)
// para validar envio e sanitização LGPD de e-mails de suporte em homologação/testes locais.

if (process.argv.includes('--help') || process.argv.includes('-h')) {
  console.log(`
Uso: node local-email-sink.mjs [--smtp-port 1025] [--http-port 8025]

Inicia um servidor SMTP em 127.0.0.1:<smtp-port> e uma API HTTP em
127.0.0.1:<http-port> compatível com o contrato de polling do Playwright:
  GET    /health           -> { ok: true }
  GET    /api/v1/messages  -> { total, messages: [...] }
  DELETE /api/v1/messages  -> limpa as mensagens armazenadas em memória
`);
  process.exit(0);
}

import net from 'node:net';
import http from 'node:http';

function getArg(flag, fallback) {
  const idx = process.argv.indexOf(flag);
  return idx !== -1 && process.argv[idx + 1] ? process.argv[idx + 1] : fallback;
}

const SMTP_PORT = Number(getArg('--smtp-port', process.env.EMAIL_SINK_SMTP_PORT || '1025'));
const HTTP_PORT = Number(getArg('--http-port', process.env.EMAIL_SINK_HTTP_PORT || '8025'));
const HOST = '127.0.0.1';

const messages = [];

function decodeQuotedPrintable(input) {
  const joined = input.replace(/=\r?\n/g, '');
  const bytes = [];
  for (let i = 0; i < joined.length; i++) {
    if (joined[i] === '=' && /^[0-9A-Fa-f]{2}$/.test(joined.slice(i + 1, i + 3))) {
      bytes.push(parseInt(joined.slice(i + 1, i + 3), 16));
      i += 2;
    } else {
      bytes.push(joined.charCodeAt(i));
    }
  }
  return Buffer.from(bytes).toString('utf8');
}

function decodeMimeWord(headerVal) {
  return String(headerVal || '').replace(
    /=\?([^?]+)\?([BbQq])\?([^?]*)\?=/g,
    (_, _charset, enc, data) => {
      if (enc.toUpperCase() === 'B') {
        return Buffer.from(data, 'base64').toString('utf8');
      }
      return decodeQuotedPrintable(data.replace(/_/g, ' '));
    },
  );
}

function extractDecodedBody(raw) {
  const parts = [];
  const boundaryMatch = raw.match(/boundary="?([^"\r\n;]+)"?/i);
  if (boundaryMatch) {
    const boundary = boundaryMatch[1];
    const sections = raw.split(`--${boundary}`).slice(1);
    for (const section of sections) {
      if (section.startsWith('--')) break;
      const splitIdx = section.search(/\r?\n\r?\n/);
      if (splitIdx === -1) continue;
      const headers = section.slice(0, splitIdx);
      let body = section.slice(splitIdx).replace(/^\r?\n\r?\n/, '').trim();
      if (/Content-Transfer-Encoding:\s*base64/i.test(headers)) {
        body = Buffer.from(body.replace(/\s+/g, ''), 'base64').toString('utf8');
      } else if (/Content-Transfer-Encoding:\s*quoted-printable/i.test(headers)) {
        body = decodeQuotedPrintable(body);
      }
      parts.push(body);
    }
  } else {
    const splitIdx = raw.search(/\r?\n\r?\n/);
    if (splitIdx !== -1) {
      const headers = raw.slice(0, splitIdx);
      let body = raw.slice(splitIdx).replace(/^\r?\n\r?\n/, '').trim();
      if (/Content-Transfer-Encoding:\s*base64/i.test(headers)) {
        body = Buffer.from(body.replace(/\s+/g, ''), 'base64').toString('utf8');
      } else if (/Content-Transfer-Encoding:\s*quoted-printable/i.test(headers)) {
        body = decodeQuotedPrintable(body);
      }
      parts.push(body);
    }
  }
  return parts.join('\n\n');
}

function parseHeaders(raw) {
  const splitIdx = raw.search(/\r?\n\r?\n/);
  const head = splitIdx === -1 ? raw : raw.slice(0, splitIdx);
  const unfolded = head.replace(/\r?\n[ \t]+/g, ' ');
  const get = (name) => {
    const re = new RegExp(`^${name}:\\s*(.*)$`, 'im');
    const m = unfolded.match(re);
    return m ? decodeMimeWord(m[1].trim()) : '';
  };
  return {
    subject: get('Subject'),
    from: get('From'),
    to: get('To'),
  };
}

const smtpServer = net.createServer((socket) => {
  socket.setEncoding('utf8');
  let buffer = '';
  let inData = false;
  let dataLines = [];
  let envelopeFrom = '';
  let envelopeTo = [];

  const send = (line) => {
    if (!socket.destroyed) socket.write(`${line}\r\n`);
  };

  send('220 local-email-sink ESMTP Ready');

  socket.on('data', (chunk) => {
    buffer += chunk;
    let idx;
    while ((idx = buffer.indexOf('\n')) !== -1) {
      const rawLine = buffer.slice(0, idx).replace(/\r$/, '');
      buffer = buffer.slice(idx + 1);

      if (inData) {
        if (rawLine === '.') {
          inData = false;
          const raw = dataLines.join('\r\n');
          const hdr = parseHeaders(raw);
          const text = extractDecodedBody(raw);
          const msg = {
            id: `msg-${Date.now()}-${messages.length + 1}`,
            receivedAt: new Date().toISOString(),
            from: hdr.from || envelopeFrom,
            to: hdr.to || envelopeTo.join(', '),
            subject: hdr.subject,
            text,
            raw,
          };
          messages.unshift(msg);
          if (messages.length > 200) messages.pop();
          dataLines = [];
          envelopeFrom = '';
          envelopeTo = [];
          send('250 2.0.0 Ok: queued');
        } else {
          dataLines.push(rawLine.startsWith('..') ? rawLine.slice(1) : rawLine);
        }
        continue;
      }

      const upper = rawLine.toUpperCase();
      if (upper.startsWith('EHLO') || upper.startsWith('HELO')) {
        send('250-local-email-sink');
        send('250 OK');
      } else if (upper.startsWith('MAIL FROM:')) {
        envelopeFrom = rawLine.slice(10).trim();
        send('250 2.1.0 Ok');
      } else if (upper.startsWith('RCPT TO:')) {
        envelopeTo.push(rawLine.slice(8).trim());
        send('250 2.1.5 Ok');
      } else if (upper === 'DATA') {
        inData = true;
        dataLines = [];
        send('354 End data with <CR><LF>.<CR><LF>');
      } else if (upper === 'RSET') {
        envelopeFrom = '';
        envelopeTo = [];
        dataLines = [];
        send('250 2.0.0 Ok');
      } else if (upper === 'NOOP') {
        send('250 2.0.0 Ok');
      } else if (upper === 'QUIT') {
        send('221 2.0.0 Bye');
        socket.end();
      } else {
        send('250 OK');
      }
    }
  });

  socket.on('error', () => {
    // ignora reset de conexão de cliente SMTP
  });
});

const httpServer = http.createServer((req, res) => {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  const url = (req.url || '/').split('?')[0];

  if (req.method === 'GET' && url === '/health') {
    res.writeHead(200);
    res.end(JSON.stringify({ ok: true, count: messages.length }));
    return;
  }

  if (req.method === 'GET' && url === '/api/v1/messages') {
    res.writeHead(200);
    res.end(JSON.stringify({ total: messages.length, messages }));
    return;
  }

  if (req.method === 'DELETE' && url === '/api/v1/messages') {
    messages.length = 0;
    res.writeHead(200);
    res.end(JSON.stringify({ ok: true }));
    return;
  }

  res.writeHead(404);
  res.end(JSON.stringify({ error: 'not_found' }));
});

smtpServer.listen(SMTP_PORT, HOST, () => {
  console.log(`[local-email-sink] SMTP listening on smtp://${HOST}:${SMTP_PORT}`);
});
httpServer.listen(HTTP_PORT, HOST, () => {
  console.log(`[local-email-sink] HTTP API listening on http://${HOST}:${HTTP_PORT}/api/v1/messages`);
});

function shutdown() {
  smtpServer.close();
  httpServer.close();
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
