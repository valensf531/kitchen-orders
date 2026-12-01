import {
  DeleteObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';

const ALLOWED_MIME = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/avif',
]);

const MIME_EXTENSION: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/avif': 'avif',
};

/* 2 MB decodificados: una foto comprimida en el navegador entra de sobra. */
const MAX_IMAGE_BYTES = 2_000_000;
const MAX_DATA_URL_CHARS = 3_000_000;

export interface ParsedImage {
  mime: string;
  buffer: Buffer;
  extension: string;
}

export function isDataImageUrl(value: string): boolean {
  return value.startsWith('data:image/');
}

export function parseImageDataUrl(value: string): ParsedImage | null {
  if (!isDataImageUrl(value) || value.length > MAX_DATA_URL_CHARS) return null;
  const comma = value.indexOf(',');
  if (comma === -1) return null;
  const header = value.slice(5, comma);
  if (!header.includes('base64')) return null;
  const mime = (header.split(';', 1)[0] || '').toLowerCase();
  if (!ALLOWED_MIME.has(mime)) return null;
  let buffer: Buffer;
  try {
    buffer = Buffer.from(value.slice(comma + 1), 'base64');
  } catch {
    return null;
  }
  if (buffer.length === 0 || buffer.length > MAX_IMAGE_BYTES) return null;
  return { mime, buffer, extension: MIME_EXTENSION[mime] ?? 'jpg' };
}

export function isObjectStorageConfigured(): boolean {
  return Boolean(
    process.env.S3_BUCKET &&
      process.env.S3_ACCESS_KEY_ID &&
      process.env.S3_SECRET_ACCESS_KEY &&
      process.env.S3_PUBLIC_URL,
  );
}

function publicBase(): string {
  return (process.env.S3_PUBLIC_URL || '').replace(/\/+$/, '');
}

function safeUserId(userId: string): string {
  return userId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 80) || 'restaurant';
}

let client: S3Client | null = null;

function getClient(): S3Client | null {
  if (!isObjectStorageConfigured()) return null;
  if (!client) {
    client = new S3Client({
      region: process.env.S3_REGION || 'auto',
      endpoint: process.env.S3_ENDPOINT || undefined,
      forcePathStyle: process.env.S3_FORCE_PATH_STYLE === '1',
      credentials: {
        accessKeyId: process.env.S3_ACCESS_KEY_ID as string,
        secretAccessKey: process.env.S3_SECRET_ACCESS_KEY as string,
      },
    });
  }
  return client;
}

function buildPublicUrl(key: string): string {
  return `${publicBase()}/${key}`;
}

export async function storeObjectImage(
  userId: string,
  folder: 'menu' | 'branding',
  dataUrl: string,
): Promise<string> {
  const parsed = parseImageDataUrl(dataUrl);
  if (!parsed) {
    throw new Error('Imagen inválida o demasiado grande (máx. 2 MB).');
  }
  const s3 = getClient();
  if (!s3) {
    throw new Error('El almacenamiento de imágenes no está configurado.');
  }
  const suffix = Math.random().toString(36).slice(2, 10);
  const key = `restaurants/${safeUserId(userId)}/${folder}/${Date.now()}-${suffix}.${parsed.extension}`;
  try {
    await s3.send(
      new PutObjectCommand({
        Bucket: process.env.S3_BUCKET,
        Key: key,
        Body: parsed.buffer,
        ContentType: parsed.mime,
        CacheControl: 'public, max-age=31536000, immutable',
      }),
    );
  } catch (error) {
    console.error('Failed to upload image:', error);
    throw new Error('No se pudo subir la imagen al storage.');
  }
  return buildPublicUrl(key);
}

/* Si no hay storage configurado, devuelve la data URL original: la app sigue
   funcionando en local y el dueño puede activar R2/S3 sin migrar el código. */
export async function resolveMenuImage(
  userId: string,
  imageUrl: string | undefined,
): Promise<string | undefined> {
  if (!imageUrl) return undefined;
  if (!isDataImageUrl(imageUrl)) return imageUrl;
  if (!isObjectStorageConfigured()) return imageUrl;
  return storeObjectImage(userId, 'menu', imageUrl);
}

export async function resolveBrandingLogo(
  userId: string,
  imageUrl: string | null | undefined,
): Promise<string | null> {
  if (!imageUrl) return null;
  if (!isDataImageUrl(imageUrl)) return imageUrl;
  if (!isObjectStorageConfigured()) return imageUrl;
  return storeObjectImage(userId, 'branding', imageUrl);
}

export async function deleteStoredImage(url: string | null | undefined): Promise<void> {
  if (!url || !isObjectStorageConfigured()) return;
  const base = publicBase();
  if (!base || !url.startsWith(`${base}/`)) return;
  const key = decodeURIComponent(url.slice(base.length + 1).split('?')[0]);
  if (!key) return;
  try {
    const s3 = getClient();
    if (!s3) return;
    await s3.send(
      new DeleteObjectCommand({
        Bucket: process.env.S3_BUCKET,
        Key: key,
      }),
    );
  } catch (error) {
    /* La foto vieja puede quedar huérfana: no bloquea la edición del menú. */
    console.error('Failed to delete stored image:', error);
  }
}
