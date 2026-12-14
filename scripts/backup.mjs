// Backup completo de la base del cliente con pg_dump.
// Uso: npm run db:backup   (DATABASE_URL en env o .env.local)
// Salida: backups/lumen-YYYYMMDD-HHmmss.dump (BACKUP_DIR para cambiarla).
// Si BACKUP_S3_BUCKET (o S3_BUCKET) está definido, además lo sube a S3/R2.
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, unlinkSync } from 'node:fs';
import { resolve, dirname, basename } from 'node:path';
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

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  console.error('Falta DATABASE_URL (env o .env.local).');
  process.exit(1);
}

const dir = resolve(root, process.env.BACKUP_DIR || 'backups');
mkdirSync(dir, { recursive: true });
const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
const file = resolve(dir, `lumen-${stamp}.dump`);

const pgDump = process.env.PG_DUMP || 'pg_dump';
const result = spawnSync(
  pgDump,
  ['--format=custom', '--no-owner', '--no-privileges', '--file', file, connectionString],
  { stdio: 'inherit' },
);

if (result.error?.code === 'ENOENT') {
  console.error(`No se encontró ${pgDump}. Instalá postgresql-client o definí PG_DUMP.`);
  process.exit(1);
}
if (result.status !== 0) {
  console.error('pg_dump falló.');
  process.exit(result.status ?? 1);
}

/* Retención local: no acumular dumps para siempre en el contenedor. */
const retentionDays = Number(process.env.BACKUP_RETENTION_DAYS) || 14;
const cutoff = Date.now() - retentionDays * 24 * 60 * 60 * 1000;
for (const name of readdirSync(dir)) {
  if (!/^lumen-.*\.dump$/.test(name)) continue;
  const path = resolve(dir, name);
  try {
    if (statSync(path).mtimeMs < cutoff) unlinkSync(path);
  } catch {
    /* un archivo que no se puede borrar no debe romper el backup */
  }
}

const bucket = process.env.BACKUP_S3_BUCKET || process.env.S3_BUCKET;
if (bucket) {
  try {
    const { S3Client, PutObjectCommand, ListObjectsV2Command, DeleteObjectsCommand } =
      await import('@aws-sdk/client-s3');
    const client = new S3Client({
      region: process.env.S3_REGION || 'auto',
      endpoint: process.env.S3_ENDPOINT || undefined,
      forcePathStyle: process.env.S3_FORCE_PATH_STYLE === '1',
      credentials:
        process.env.S3_ACCESS_KEY_ID && process.env.S3_SECRET_ACCESS_KEY
          ? {
              accessKeyId: process.env.S3_ACCESS_KEY_ID,
              secretAccessKey: process.env.S3_SECRET_ACCESS_KEY,
            }
          : undefined,
    });
    const prefix = (process.env.BACKUP_S3_PREFIX || 'backups/').replace(/^\/+/, '');
    const key = `${prefix}${basename(file)}`;
    await client.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: key,
        Body: readFileSync(file),
        ContentType: 'application/octet-stream',
      }),
    );
    console.log(`Backup remoto OK: s3://${bucket}/${key}`);

    /* Retención remota bajo el mismo prefijo. */
    const listed = await client.send(
      new ListObjectsV2Command({ Bucket: bucket, Prefix: prefix }),
    );
    const expired = (listed.Contents ?? [])
      .filter(
        (object) =>
          object.Key &&
          object.LastModified &&
          object.LastModified.getTime() < cutoff &&
          object.Key !== key,
      )
      .map((object) => ({ Key: object.Key }));
    if (expired.length > 0) {
      await client.send(
        new DeleteObjectsCommand({
          Bucket: bucket,
          Delete: { Objects: expired, Quiet: true },
        }),
      );
      console.log(`Retención remota: ${expired.length} backup(s) eliminado(s).`);
    }
  } catch (error) {
    console.error(
      'El backup local se creó, pero falló la subida fuera de la VPS:',
      error instanceof Error ? error.message : error,
    );
    process.exit(1);
  }
} else {
  console.warn(
    'AVISO: backup solo local. Definí BACKUP_S3_BUCKET (o S3_BUCKET) para cumplir el backup fuera de la VPS.',
  );
}

console.log(`Backup OK: ${file}`);
