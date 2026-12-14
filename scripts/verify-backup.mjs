// Verificación no destructiva de un backup: pg_restore --list valida que el
// archivo se pueda leer y que contenga tablas/datos. Un backup sin probar no
// cuenta como backup.
// Uso: npm run db:verify -- --file backups/lumen-....dump
import { existsSync, readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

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

const fileArg = process.argv.indexOf('--file');
const file =
  fileArg >= 0 && process.argv[fileArg + 1]
    ? resolve(process.argv[fileArg + 1])
    : undefined;

if (!file || !existsSync(file)) {
  console.error('Falta --file <backup.dump> o el archivo no existe.');
  process.exit(1);
}

const pgRestore = process.env.PG_RESTORE || 'pg_restore';
const result = spawnSync(pgRestore, ['--list', file], { encoding: 'utf8' });

if (result.error?.code === 'ENOENT') {
  console.error(`No se encontró ${pgRestore}. Instalá postgresql-client o definí PG_RESTORE.`);
  process.exit(1);
}
if (result.status !== 0) {
  console.error('El backup no se puede leer con pg_restore.');
  process.exit(result.status ?? 1);
}

const lines = (result.stdout || '').split('\n');
const tables = lines.filter((line) => /TABLE DATA/.test(line)).length;
const schema = lines.filter((line) => /SCHEMA -/.test(line)).length;
if (tables === 0) {
  console.error('El backup no contiene datos de tablas.');
  process.exit(1);
}

console.log(`Backup verificable OK: ${tables} tablas con datos, ${schema} schema(s).`);
console.log('Próximo paso obligatorio: restore mensual en una base limpia (ver docs/continuidad.md).');
