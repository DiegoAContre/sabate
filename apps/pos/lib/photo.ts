import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { eq } from 'drizzle-orm';
import { db, products } from '@/db/client';

// Product photos are files in UPLOADS_DIR — outside the app directory, so a
// deploy never touches them. `products.photo` only keeps the generated file
// name, so the bytes never travel with a `SELECT * FROM products`.
export const PHOTO_MAX_BYTES = 4 * 1024 * 1024;

const EXTENSIONS: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

const CONTENT_TYPES: Record<string, string> = {
  jpg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
};

const FILE_NAME = /^[0-9a-f-]+\.(jpg|png|webp)$/;

export class PhotoError extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}

/** What a multipart field must look like — duck-typed on purpose: `File` is not
 *  a global on every Node the app has to run on (the store box is Node 18). */
export interface PhotoUpload {
  type: string;
  size: number;
  arrayBuffer(): Promise<ArrayBuffer>;
}

export function uploadsDir(): string {
  if (process.env.UPLOADS_DIR) return process.env.UPLOADS_DIR;
  // Sin la variable, la carpeta de fotos vive al lado de la DB: en producción
  // eso es /var/lib/sabate-pos/uploads (que el usuario `pos` sí puede escribir),
  // no dentro del directorio de la app. En dev cae en ./data/uploads.
  const dbPath = process.env.SQLITE_PATH;
  return dbPath
    ? path.join(path.dirname(path.resolve(dbPath)), 'uploads')
    : path.join(process.cwd(), 'data', 'uploads');
}

/** Absolute path of a stored photo. Names are always server-generated; anything
 *  else (traversal, another extension) is treated as "not found". */
export function photoPath(fileName: string): string {
  if (!FILE_NAME.test(fileName) || path.basename(fileName) !== fileName) {
    throw new PhotoError('Foto no encontrada', 404);
  }
  return path.join(uploadsDir(), fileName);
}

export function photoContentType(fileName: string): string {
  return CONTENT_TYPES[path.extname(fileName).slice(1)] ?? 'application/octet-stream';
}

function currentPhoto(productId: string): string | null {
  const row = db.select().from(products).where(eq(products.id, productId)).get();
  if (!row) throw new PhotoError('Producto no encontrado', 404);
  return row.photo;
}

async function removeFile(fileName: string | null): Promise<void> {
  if (!fileName) return;
  try {
    await fs.rm(photoPath(fileName), { force: true });
  } catch {
    // An orphan file is harmless: nothing references it again.
  }
}

/** Stores the thumbnail, points the product at it and drops the previous file. */
export async function setProductPhoto(
  productId: string,
  file: PhotoUpload,
): Promise<string> {
  const previous = currentPhoto(productId);

  const extension = EXTENSIONS[file.type];
  if (!extension) throw new PhotoError('Formato no soportado: usa JPG, PNG o WebP');
  if (file.size === 0) throw new PhotoError('El archivo está vacío');
  if (file.size > PHOTO_MAX_BYTES) {
    throw new PhotoError('La foto supera los 4 MB', 413);
  }

  const bytes = Buffer.from(await file.arrayBuffer());
  const fileName = `${randomUUID()}.${extension}`;
  const dir = uploadsDir();
  await fs.mkdir(dir, { recursive: true });
  // Write then rename, so a crash never leaves a half-written photo in place.
  const temp = path.join(dir, `.tmp-${fileName}`);
  await fs.writeFile(temp, bytes);
  await fs.rename(temp, photoPath(fileName));

  db.update(products).set({ photo: fileName }).where(eq(products.id, productId)).run();
  await removeFile(previous);
  return fileName;
}

/** Quita la foto del producto (y el archivo). Sin foto es un no-op. */
export async function clearProductPhoto(productId: string): Promise<void> {
  const previous = currentPhoto(productId);
  if (!previous) return;
  db.update(products).set({ photo: null }).where(eq(products.id, productId)).run();
  await removeFile(previous);
}

/** Bytes + content type, or null when the product has no readable photo. */
export async function readProductPhoto(productId: string): Promise<{
  fileName: string;
  contentType: string;
  bytes: Buffer;
} | null> {
  const fileName = currentPhoto(productId);
  if (!fileName) return null;
  try {
    const bytes = await fs.readFile(photoPath(fileName));
    return { fileName, contentType: photoContentType(fileName), bytes };
  } catch (err) {
    // The column points at a file that isn't there (a restore that lost the
    // uploads folder): behave as «sin foto» instead of breaking the page.
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw err;
  }
}
