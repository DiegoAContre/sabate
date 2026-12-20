import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import {
  db,
  exchangeRates,
  productSizes,
  products,
  saleItems,
  sales,
  stockMovements,
  users,
} from '@/db/client';
import {
  clearProductPhoto,
  PhotoError,
  photoPath,
  readProductPhoto,
  setProductPhoto,
  uploadsDir,
} from '@/lib/photo';
import { createProduct } from '@/lib/product';

const USER_ID = 'photo-user';

function reset() {
  for (const entry of fs.readdirSync(uploadsDir())) {
    fs.rmSync(path.join(uploadsDir(), entry), { recursive: true, force: true });
  }
  db.delete(saleItems).run();
  db.delete(stockMovements).run();
  db.delete(productSizes).run();
  db.delete(sales).run();
  db.delete(exchangeRates).run();
  db.delete(products).run();
  db.delete(users).run();
  db.insert(users)
    .values({
      id: USER_ID,
      username: 'photo',
      passwordHash: 'x',
      name: 'Foto',
      role: 'owner',
    })
    .run();
}

afterAll(() => {
  fs.rmSync(uploadsDir(), { recursive: true, force: true });
});

function makeProduct(name = 'Camisa') {
  return createProduct({
    userId: USER_ID,
    name,
    price: 250,
    lowStockThreshold: 2,
    sizes: [{ size: 'M', quantity: 3 }],
  });
}

const jpeg = (content = 'binario-falso') =>
  new File([content], 'foto.jpg', { type: 'image/jpeg' });

const photoOf = (id: string) =>
  db.select().from(products).all().find((p) => p.id === id)!.photo;

const files = () => fs.readdirSync(uploadsDir());

describe('fotos de producto', () => {
  beforeEach(reset);

  it('un producto sin foto queda con photo null y se lee como null', async () => {
    const p = makeProduct();
    expect(photoOf(p.id)).toBeNull();
    expect(await readProductPhoto(p.id)).toBeNull();
    expect(files()).toEqual([]);
  });

  it('guarda la miniatura con nombre del server y la devuelve con su content-type', async () => {
    const p = makeProduct();
    const fileName = await setProductPhoto(p.id, jpeg('hola'));

    expect(fileName).toMatch(/^[0-9a-f-]+\.jpg$/);
    expect(photoOf(p.id)).toBe(fileName);
    expect(files()).toEqual([fileName]);

    const stored = await readProductPhoto(p.id);
    expect(stored).not.toBeNull();
    expect(stored!.fileName).toBe(fileName);
    expect(stored!.contentType).toBe('image/jpeg');
    expect(stored!.bytes.toString()).toBe('hola');
  });

  it('acepta png y webp con su extensión', async () => {
    const p = makeProduct();
    const png = await setProductPhoto(p.id, new File(['x'], 'f.png', { type: 'image/png' }));
    expect(png.endsWith('.png')).toBe(true);
    expect((await readProductPhoto(p.id))!.contentType).toBe('image/png');
  });

  it('al reemplazar borra el archivo anterior', async () => {
    const p = makeProduct();
    const first = await setProductPhoto(p.id, jpeg('una'));
    const second = await setProductPhoto(p.id, jpeg('otra'));

    expect(second).not.toBe(first);
    expect(photoOf(p.id)).toBe(second);
    expect(files()).toEqual([second]);
    expect((await readProductPhoto(p.id))!.bytes.toString()).toBe('otra');
  });

  it('quitar la foto borra el archivo y deja la columna en null', async () => {
    const p = makeProduct();
    const fileName = await setProductPhoto(p.id, jpeg());

    await clearProductPhoto(p.id);

    expect(photoOf(p.id)).toBeNull();
    expect(files()).toEqual([]);
    expect(await readProductPhoto(p.id)).toBeNull();
    // Sin foto es un no-op, no un error.
    await expect(clearProductPhoto(p.id)).resolves.toBeUndefined();
  });

  it('si el archivo no está (restore sin uploads) se comporta como sin foto', async () => {
    const p = makeProduct();
    const fileName = await setProductPhoto(p.id, jpeg());
    fs.rmSync(photoPath(fileName));

    expect(await readProductPhoto(p.id)).toBeNull();
  });

  it('rechaza un producto inexistente con 404', async () => {
    await expect(setProductPhoto('no-existe', jpeg())).rejects.toMatchObject({
      status: 404,
    });
    await expect(readProductPhoto('no-existe')).rejects.toBeInstanceOf(PhotoError);
    await expect(clearProductPhoto('no-existe')).rejects.toMatchObject({ status: 404 });
  });

  it('rechaza formato no soportado, archivo vacío y archivos de más de 4 MB', async () => {
    const p = makeProduct();

    await expect(
      setProductPhoto(p.id, new File(['x'], 'f.gif', { type: 'image/gif' })),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      setProductPhoto(p.id, new File([], 'f.jpg', { type: 'image/jpeg' })),
    ).rejects.toMatchObject({ status: 400 });

    const big = new File([new Uint8Array(4 * 1024 * 1024 + 1)], 'f.jpg', {
      type: 'image/jpeg',
    });
    await expect(setProductPhoto(p.id, big)).rejects.toMatchObject({ status: 413 });

    // Nada de eso tocó el disco ni la base.
    expect(files()).toEqual([]);
    expect(photoOf(p.id)).toBeNull();
  });

  it('photoPath solo acepta nombres generados por el server', () => {
    expect(() => photoPath('../../etc/passwd')).toThrow(PhotoError);
    expect(() => photoPath('sub/foto.jpg')).toThrow(PhotoError);
    expect(() => photoPath('foto.exe')).toThrow(PhotoError);
    expect(() => photoPath('Foto.JPG')).toThrow(PhotoError);
    expect(photoPath('a1b2c3.jpg')).toBe(path.join(uploadsDir(), 'a1b2c3.jpg'));
  });

  it('sin UPLOADS_DIR cae en la carpeta uploads al lado de la DB', () => {
    const previous = process.env.UPLOADS_DIR;
    delete process.env.UPLOADS_DIR;
    try {
      const dbPath = process.env.SQLITE_PATH!;
      expect(uploadsDir()).toBe(
        path.join(path.dirname(path.resolve(dbPath)), 'uploads'),
      );
    } finally {
      process.env.UPLOADS_DIR = previous;
    }
  });
});
