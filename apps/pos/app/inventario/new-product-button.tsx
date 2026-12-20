'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import type { Brand, Category } from '@/db/schema';
import { Modal } from '../modal';
import { PhotoField, syncPhoto, type PhotoChange } from './photo-field';

interface SizeRow {
  size: string;
  quantity: string;
}

const emptySize = (): SizeRow => ({ size: '', quantity: '0' });

export function NewProductButton({
  categories,
  brands,
}: {
  categories: Category[];
  brands: Brand[];
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [form, setForm] = useState({
    name: '',
    code: '',
    categoryId: '',
    brandId: '',
    price: '',
    lowStockThreshold: '5',
  });
  const [sizes, setSizes] = useState<SizeRow[]>([emptySize()]);
  const [photo, setPhoto] = useState<PhotoChange>({ file: null, remove: false });
  const [photoKey, setPhotoKey] = useState(0);
  // Si la foto falla después de crear el producto, el reintento solo sube la
  // foto: así un doble click no crea un producto duplicado.
  const [createdId, setCreatedId] = useState<string | null>(null);

  function reset() {
    setForm({
      name: '',
      code: '',
      categoryId: '',
      brandId: '',
      price: '',
      lowStockThreshold: '5',
    });
    setSizes([emptySize()]);
    setPhoto({ file: null, remove: false });
    setPhotoKey((k) => k + 1);
    setCreatedId(null);
    setError('');
  }

  function setSizeRow(i: number, patch: Partial<SizeRow>) {
    setSizes((rows) => rows.map((r, idx) => (idx === i ? { ...r, ...patch } : r)));
  }

  // Cierra conservando lo tipeado, pero sin el estado de "ya creado": si no, al
  // reabrir el botón solo reintentaría la foto del producto anterior.
  function close() {
    setCreatedId(null);
    setError('');
    setOpen(false);
  }

  async function finishPhoto(productId: string) {
    setLoading(true);
    setError('');
    const photoError = await syncPhoto(productId, photo);
    setLoading(false);
    if (photoError) {
      setError(`Producto creado, pero no se pudo guardar la foto: ${photoError}`);
      router.refresh();
      return;
    }
    setOpen(false);
    reset();
    router.refresh();
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (createdId) {
      await finishPhoto(createdId);
      return;
    }

    const price = Math.round(parseFloat(form.price) * 100);
    if (!Number.isFinite(price) || price < 0) {
      setError('Precio inválido');
      return;
    }
    const cleanSizes = sizes
      .filter((s) => s.size.trim())
      .map((s) => ({ size: s.size.trim(), quantity: Number(s.quantity) || 0 }));
    if (cleanSizes.length === 0) {
      setError('Agrega al menos una talla');
      return;
    }

    setLoading(true);
    setError('');
    try {
      const res = await fetch('/api/products', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: form.name,
          code: form.code.trim() || null,
          categoryId: form.categoryId || null,
          brandId: form.brandId || null,
          price,
          lowStockThreshold: Number(form.lowStockThreshold),
          sizes: cleanSizes,
        }),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as { error?: string } | null;
        setError(data?.error ?? 'No se pudo crear el producto');
        return;
      }
      const created = (await res.json().catch(() => null)) as {
        product?: { id: string };
      } | null;
      const id = created?.product?.id;
      if (!id) {
        setError('No se pudo crear el producto');
        return;
      }
      setCreatedId(id);
      await finishPhoto(id);
    } catch {
      setError('No se pudo crear el producto');
    } finally {
      setLoading(false);
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="btn-primary hover:bg-brand-dark"
      >
        Nuevo producto
      </button>
      <Modal open={open} onClose={close} title="Nuevo producto">
        <form onSubmit={handleSubmit} className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-sm font-medium">Nombre</label>
              <input
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                className="w-full px-3 py-2"
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium">
                Código{' '}
                <span className="font-normal text-slate-400">(opcional)</span>
              </label>
              <input
                value={form.code}
                onChange={(e) => setForm({ ...form, code: e.target.value })}
                className="w-full px-3 py-2"
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-sm font-medium">
                Categoría{' '}
                <span className="font-normal text-slate-400">(opcional)</span>
              </label>
              <select
                value={form.categoryId}
                onChange={(e) => setForm({ ...form, categoryId: e.target.value })}
                className="w-full px-3 py-2"
              >
                <option value="">Sin categoría</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium">
                Marca <span className="font-normal text-slate-400">(opcional)</span>
              </label>
              <select
                value={form.brandId}
                onChange={(e) => setForm({ ...form, brandId: e.target.value })}
                className="w-full px-3 py-2"
              >
                <option value="">Sin marca</option>
                {brands.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-sm font-medium">Precio ($)</label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={form.price}
                onChange={(e) => setForm({ ...form, price: e.target.value })}
                className="w-full px-3 py-2"
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium">
                Umbral de stock bajo
              </label>
              <input
                type="number"
                min="0"
                value={form.lowStockThreshold}
                onChange={(e) =>
                  setForm({ ...form, lowStockThreshold: e.target.value })
                }
                className="w-full px-3 py-2"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-sm font-medium">
              Tallas y existencias
            </label>
            <div className="space-y-2">
              {sizes.map((row, i) => (
                <div key={i} className="flex items-center gap-2">
                  <input
                    value={row.size}
                    onChange={(e) => setSizeRow(i, { size: e.target.value })}
                    placeholder="Talla (S, M, 32…)"
                    className="flex-1 rounded border border-slate-200 px-3 py-2"
                  />
                  <input
                    type="number"
                    min="0"
                    value={row.quantity}
                    onChange={(e) => setSizeRow(i, { quantity: e.target.value })}
                    className="w-24 px-3 py-2"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setSizes((rows) =>
                        rows.length > 1 ? rows.filter((_, idx) => idx !== i) : rows,
                      )
                    }
                    disabled={sizes.length === 1}
                    className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-sm text-slate-500 transition hover:bg-slate-50 disabled:opacity-40"
                  >
                    ✕
                  </button>
                </div>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setSizes((rows) => [...rows, emptySize()])}
              className="mt-2 rounded-lg border border-slate-200 bg-white px-3 py-1 text-sm text-slate-600 transition hover:bg-slate-50"
            >
              + Agregar talla
            </button>
            <p className="mt-1 text-xs text-slate-400">
              El stock total es la suma de las tallas. Si el producto no tiene
              tallas, usa una sola «ÚNICA».
            </p>
          </div>

          <PhotoField
            key={photoKey}
            current={null}
            onChange={setPhoto}
            disabled={loading}
          />

          {error && <p className="text-sm text-red-600">{error}</p>}
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={close}
              disabled={loading}
              className="btn-outline hover:bg-slate-50 disabled:opacity-50"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={loading}
              className="btn-primary hover:bg-brand-dark disabled:opacity-50"
            >
              {loading ? 'Guardando…' : createdId ? 'Reintentar foto' : 'Crear'}
            </button>
          </div>
        </form>
      </Modal>
    </>
  );
}
