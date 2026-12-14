// Servidor de E2E: hereda el entorno, fija el restaurante del seed y confía
// en el origen real (Playwright puede usar otro puerto que BETTER_AUTH_URL).
import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';

const env = { ...process.env };

if (existsSync('e2e/seed.json')) {
  try {
    const seed = JSON.parse(readFileSync('e2e/seed.json', 'utf8'));
    if (seed.restaurantId) env.PUBLIC_RESTAURANT_ID = seed.restaurantId;
  } catch {
    /* seed inválido: se usa la inferencia normal */
  }
}

const port = env.PORT || '3000';
env.ADDITIONAL_TRUSTED_ORIGINS =
  env.ADDITIONAL_TRUSTED_ORIGINS || `http://127.0.0.1:${port}`;

const child = spawn(
  process.execPath,
  ['node_modules/next/dist/bin/next', 'start'],
  {
    stdio: 'inherit',
    env,
  },
);

child.on('exit', (code) => process.exit(code ?? 0));
for (const signal of ['SIGTERM', 'SIGINT']) {
  process.on(signal, () => child.kill(signal));
}
