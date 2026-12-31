// .agents/skills/homolog-audit-e2e/scripts/k6-homolog-smoke.js
import http from 'k6/http';
import { check, sleep } from 'k6';

const BASE_URL = (__ENV.TARGET_BASE_URL || '').replace(/\/$/, '');
const AUTH_TOKEN = __ENV.HOMOLOG_BEARER_TOKEN || '';
const ENDPOINTS = (__ENV.K6_ENDPOINTS || '/api/health')
  .split(',')
  .map((p) => p.trim())
  .filter(Boolean);

if (!BASE_URL) {
  throw new Error('TARGET_BASE_URL é obrigatória (ex.: k6 run -e TARGET_BASE_URL=https://homolog...).');
}

export const options = {
  stages: [
    { duration: '30s', target: 5 },  // Smoke inicial em homologação
    { duration: '1m', target: 15 },  // Carga moderada controlada
    { duration: '30s', target: 0 },  // Ramp-down gracioso
  ],
  thresholds: {
    http_req_duration: ['p(95)<500', 'p(99)<1500'],
    http_req_failed: ['rate<0.01'],
    checks: ['rate>0.99'],
  },
};

export default function () {
  const headers = {
    'x-request-id': `QA-K6-${__VU}-${__ITER}`,
  };
  if (AUTH_TOKEN) {
    headers.Authorization = `Bearer ${AUTH_TOKEN}`;
  }

  for (const endpoint of ENDPOINTS) {
    const url = `${BASE_URL}${endpoint.startsWith('/') ? endpoint : `/${endpoint}`}`;
    const res = http.get(url, {
      headers,
      tags: { endpoint },
    });

    check(res, {
      'status < 400': (r) => r.status >= 200 && r.status < 400,
      'sem vazamento de stack trace': (r) => {
        const body = String(r.body || '');
        return !body.includes('node_modules') && !body.includes('PostgrestError');
      },
    });
  }

  sleep(0.5);
}
