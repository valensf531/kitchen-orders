// Healthcheck externo para cron/uptime: consulta /api/health y, si falla,
// avisa por ALERT_WEBHOOK_URL. Sale con código != 0 para que el cron falle.
// Uso: npm run healthcheck -- https://tulocal.com
import { existsSync, readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
for (const file of ['.env.local', '.env']) {
  const path = resolve(root, file);
  if (!existsSync(path)) continue;
  for (const line of readFileSync(path, 'utf8').split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#') || !trimmed.includes('=')) continue;
    const idx = trimmed.indexOf('=');
    const key = trimmed.slice(0, idx).trim();
    let value = trimmed.slice(idx + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (!(key in process.env)) process.env[key] = value;
  }
}

const argUrl = process.argv[2];
const base =
  argUrl ||
  process.env.HEALTHCHECK_URL ||
  process.env.NEXT_PUBLIC_BASE_URL ||
  process.env.BETTER_AUTH_URL;
if (!base) {
  console.error('Falta la URL: npm run healthcheck -- https://tulocal.com');
  process.exit(1);
}

const url = base.replace(/\/+$/, '').endsWith('/api/health')
  ? base
  : `${base.replace(/\/+$/, '')}/api/health`;

async function alert(message) {
  const webhook = process.env.ALERT_WEBHOOK_URL;
  if (!webhook) return;
  try {
    await fetch(webhook, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: `[healthcheck] ${message}` }),
      signal: AbortSignal.timeout(4000),
    });
  } catch {
    /* la alerta no debe romper el healthcheck */
  }
}

try {
  const startedAt = Date.now();
  const response = await fetch(url, { signal: AbortSignal.timeout(8000) });
  const body = await response.text();
  const latency = Date.now() - startedAt;
  if (!response.ok) {
    const message = `${url} respondió ${response.status} en ${latency}ms: ${body.slice(0, 200)}`;
    console.error(message);
    await alert(message);
    process.exit(1);
  }
  console.log(`OK ${url} · ${latency}ms · ${body.slice(0, 120)}`);
} catch (error) {
  const message = `${url} inaccesible: ${error instanceof Error ? error.message : error}`;
  console.error(message);
  await alert(message);
  process.exit(1);
}
