import fs from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// La ruta usa getSession() de next/headers, que necesita un request scope: lo
// reemplazamos por un doble para poder probar el guard de rol.
const getSession = vi.fn();
vi.mock('@/lib/auth', () => ({ getSession: () => getSession() }));

const { DELETE, GET, POST } = await import('@/app/api/products/[id]/photo/route');
const { db, productSizes, products, users } = await import('@/db/client');
const { createProduct } = await import('@/lib/product');
const { uploadsDir } = await import('@/lib/photo');

const USER_ID = 'photo-route-user';

function reset() {
  for (const entry of fs.readdirSync(uploadsDir())) {
    fs.rmSync(path.join(uploadsDir(), entry), { recursive: true, force: true });
  }
  db.delete(productSizes).run();
  db.delete(products).run();
  db.delete(users).run();
  db.insert(users)
    .values({
      id: USER_ID,
      username: 'photo-route',
      passwordHash: 'x',
      name: 'Dueño',
      role: 'owner',
    })
    .run();
}

function makeProduct() {
  return createProduct({
    userId: USER_ID,
    name: 'Camisa',
    price: 250,
    lowStockThreshold: 2,
    sizes: [{ size: 'M', quantity: 3 }],
  });
}

const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const url = 'http://localhost/api/products/x/photo';
const jpeg = (content = 'binario') =>
  new File([content], 'foto.jpg', { type: 'image/jpeg' });

function formWith(file?: File) {
  const form = new FormData();
  if (file) form.append('file', file);
  return new Request(url, { method: 'POST', body: form }) as never;
}

const asOwner = () =>
  getSession.mockResolvedValue({ userId: USER_ID, name: 'Dueño', role: 'owner' });
const asSeller = () =>
  getSession.mockResolvedValue({ userId: USER_ID, name: 'Vendedor', role: 'seller' });

describe('ruta de fotos', () => {
  beforeEach(() => {
    reset();
    getSession.mockReset();
  });

  it('solo el dueño sube o quita fotos', async () => {
    const p = makeProduct();
    asSeller();

    const post = await POST(formWith(jpeg()), ctx(p.id));
    const del = await DELETE(new Request(url, { method: 'DELETE' }) as never, ctx(p.id));

    expect(post.status).toBe(403);
    expect(del.status).toBe(403);
    expect(fs.readdirSync(uploadsDir())).toEqual([]);

    getSession.mockResolvedValue(null);
    expect((await POST(formWith(jpeg()), ctx(p.id))).status).toBe(403);
  });

  it('el dueño sube una foto y la ruta la sirve con headers de caché', async () => {
    const p = makeProduct();
    asOwner();

    const post = await POST(formWith(jpeg('hola')), ctx(p.id));
    expect(post.status).toBe(200);
    const { photo } = (await post.json()) as { photo: string };
    expect(photo).toMatch(/^[0-9a-f-]+\.jpg$/);

    const get = await GET(new Request(url) as never, ctx(p.id));
    expect(get.status).toBe(200);
    expect(get.headers.get('content-type')).toBe('image/jpeg');
    expect(get.headers.get('cache-control')).toBe('private, max-age=31536000, immutable');
    expect(get.headers.get('x-content-type-options')).toBe('nosniff');
    expect(await get.text()).toBe('hola');
  });

  it('sin foto devuelve 404', async () => {
    const p = makeProduct();
    asOwner();
    const get = await GET(new Request(url) as never, ctx(p.id));
    expect(get.status).toBe(404);
  });

  it('rechaza la subida sin archivo, con formato inválido o demasiado grande', async () => {
    const p = makeProduct();
    asOwner();

    expect((await POST(formWith(), ctx(p.id))).status).toBe(400);
    expect(
      (await POST(formWith(new File(['x'], 'f.gif', { type: 'image/gif' })), ctx(p.id))).status,
    ).toBe(400);
    const big = new File([new Uint8Array(4 * 1024 * 1024 + 1)], 'f.jpg', {
      type: 'image/jpeg',
    });
    expect((await POST(formWith(big), ctx(p.id))).status).toBe(413);
    expect((await POST(formWith(jpeg()), ctx('no-existe'))).status).toBe(404);
    expect(fs.readdirSync(uploadsDir())).toEqual([]);
  });

  it('el dueño quita la foto y el archivo desaparece', async () => {
    const p = makeProduct();
    asOwner();
    await POST(formWith(jpeg()), ctx(p.id));
    expect(fs.readdirSync(uploadsDir())).toHaveLength(1);

    const del = await DELETE(new Request(url, { method: 'DELETE' }) as never, ctx(p.id));

    expect(del.status).toBe(200);
    expect(await del.json()).toEqual({ photo: null });
    expect(fs.readdirSync(uploadsDir())).toEqual([]);
  });
});
