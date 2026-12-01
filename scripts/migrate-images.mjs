// Migra fotos de menú y logos guardados como data URL a S3/R2.
// Uso: npm run migrate:images
// Requiere DATABASE_URL y las variables S3_* en el entorno o .env.local.
import { existsSync, readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { PutObjectCommand, S3Client } from '@aws-sdk/client-s3';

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

const {
  DATABASE_URL,
  S3_ENDPOINT,
  S3_REGION,
  S3_BUCKET,
  S3_ACCESS_KEY_ID,
  S3_SECRET_ACCESS_KEY,
  S3_PUBLIC_URL,
  S3_FORCE_PATH_STYLE,
} = process.env;

if (!DATABASE_URL) {
  console.error('Falta DATABASE_URL.');
  process.exit(1);
}
if (
  !S3_BUCKET ||
  !S3_ACCESS_KEY_ID ||
  !S3_SECRET_ACCESS_KEY ||
  !S3_PUBLIC_URL
) {
  console.error(
    'Falta configuración S3/R2 (S3_BUCKET, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY, S3_PUBLIC_URL).',
  );
  process.exit(1);
}

const ALLOWED = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/avif',
]);
const EXT = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/avif': 'avif',
};

function sslFor(url) {
  if (/[?&]sslmode=(disable|allow|prefer)\b/i.test(url)) return undefined;
  if (
    /[?&]sslmode=(require|verify-ca|verify-full)\b/i.test(url) ||
    url.includes('neon.tech')
  ) {
    return { rejectUnauthorized: false };
  }
  return undefined;
}

function parseDataUrl(value) {
  if (!value.startsWith('data:image/')) return null;
  const comma = value.indexOf(',');
  if (comma === -1) return null;
  const header = value.slice(5, comma);
  if (!header.includes('base64')) return null;
  const mime = (header.split(';', 1)[0] || '').toLowerCase();
  if (!ALLOWED.has(mime)) return null;
  const buffer = Buffer.from(value.slice(comma + 1), 'base64');
  if (buffer.length === 0 || buffer.length > 2_000_000) return null;
  return { mime, buffer, extension: EXT[mime] ?? 'jpg' };
}

function safeUserId(userId) {
  return String(userId).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 80) || 'restaurant';
}

const s3 = new S3Client({
  region: S3_REGION || 'auto',
  endpoint: S3_ENDPOINT || undefined,
  forcePathStyle: S3_FORCE_PATH_STYLE === '1',
  credentials: {
    accessKeyId: S3_ACCESS_KEY_ID,
    secretAccessKey: S3_SECRET_ACCESS_KEY,
  },
});
const publicBase = S3_PUBLIC_URL.replace(/\/+$/, '');

async function upload(userId, folder, dataUrl) {
  const parsed = parseDataUrl(dataUrl);
  if (!parsed) return null;
  const suffix = Math.random().toString(36).slice(2, 10);
  const key = `restaurants/${safeUserId(userId)}/${folder}/${Date.now()}-${suffix}.${parsed.extension}`;
  await s3.send(
    new PutObjectCommand({
      Bucket: S3_BUCKET,
      Key: key,
      Body: parsed.buffer,
      ContentType: parsed.mime,
      CacheControl: 'public, max-age=31536000, immutable',
    }),
  );
  return `${publicBase}/${key}`;
}

const client = new pg.Client({
  connectionString: DATABASE_URL,
  ssl: sslFor(DATABASE_URL),
});
await client.connect();

try {
  const items = await client.query(
    `SELECT id, user_id, image_url FROM menu_items
     WHERE image_url LIKE 'data:image/%'`,
  );
  let migratedItems = 0;
  for (const row of items.rows) {
    try {
      const url = await upload(row.user_id, 'menu', row.image_url);
      if (!url) {
        console.warn(`Item ${row.id}: imagen inválida o grande, se omite.`);
        continue;
      }
      await client.query(
        `UPDATE menu_items SET image_url = $1, updated_at = NOW()
         WHERE id = $2 AND user_id = $3`,
        [url, row.id, row.user_id],
      );
      migratedItems += 1;
    } catch (error) {
      console.error(`Item ${row.id}: ${error.message}`);
    }
  }

  const logos = await client.query(
    `SELECT user_id, logo_url FROM restaurant_settings
     WHERE logo_url LIKE 'data:image/%'`,
  );
  let migratedLogos = 0;
  for (const row of logos.rows) {
    try {
      const url = await upload(row.user_id, 'branding', row.logo_url);
      if (!url) {
        console.warn(`Logo de ${row.user_id}: inválido o grande, se omite.`);
        continue;
      }
      await client.query(
        `UPDATE restaurant_settings SET logo_url = $1, updated_at = NOW()
         WHERE user_id = $2`,
        [url, row.user_id],
      );
      migratedLogos += 1;
    } catch (error) {
      console.error(`Logo de ${row.user_id}: ${error.message}`);
    }
  }

  console.log(
    `Migración de imágenes OK: ${migratedItems} fotos y ${migratedLogos} logos.`,
  );
} finally {
  await client.end();
}
