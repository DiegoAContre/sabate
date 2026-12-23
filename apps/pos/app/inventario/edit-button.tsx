'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import type { Product } from '@/db/schema';
import { photoUrl } from '@/lib/photo-url';
import { Modal } from '../modal';
import { PhotoField, syncPhoto, type PhotoChange } from './photo-field';
import { useTags } from './tags-context';

interface SizeRow {
  size: string;
  quantity: string;
}

export function EditButton({
  product,
  sizes: initialSizes,
}: {
  product: Product;
  sizes: { size: string; quantity: number }[];
}) {
  const router = useRouter();
  // Del contexto, no de las props: antes cada fila repetía las dos listas.
  const { categories, brands } = useTags();
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [form, setForm] = useState({
    name: product.name,
    code: product.code ?? '',
    categoryId: product.categoryId ?? '',
    brandId: product.brandId ?? '',
    price: (product.price / 100).toString(),
    lowStockThreshold: product.lowStockThreshold.toString(),
  });
  const [sizes, setSizes] = useState<SizeRow[]>(
    initialSizes.length > 0
      ? initialSizes.map((s) => ({
          size: s.size,
          quantity: s.quantity.toString(),
        }))
      : [{ size: 'ÚNICA', quantity: '0' }],
  );
  const [photo, setPhoto] = useState<PhotoChange>({ file: null, remove: false });

  function setSizeRow(i: number, patch: Partial<SizeRow>) {
    setSizes((rows) => rows.map((r, idx) => (idx === i ? { ...r, ...patch } : r)));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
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
      const res = await fetch(`/api/products/${product.id}`, {
        method: 'PATCH',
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
        setError(data?.error ?? 'No se pudo actualizar el producto');
        return;
      }
      const photoError = await syncPhoto(product.id, photo);
      if (photoError) {
        // Los datos del producto sí se guardaron: refrescamos la tabla y
        // dejamos el modal abierto para que se pueda reintentar la foto.
        setError(photoError);
        router.refresh();
        return;
      }
      setOpen(false);
      router.refresh();
    } catch {
      setError('No se pudo actualizar el producto');
    } finally {
      setLoading(false);
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs font-medium text-slate-600 transition hover:bg-slate-50"
      >
        Editar
      </button>
      <Modal open={open} onClose={() => setOpen(false)} title="Editar producto">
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
              onClick={() =>
                setSizes((rows) => [...rows, { size: '', quantity: '0' }])
              }
              className="mt-2 rounded-lg border border-slate-200 bg-white px-3 py-1 text-sm text-slate-600 transition hover:bg-slate-50"
            >
              + Agregar talla
            </button>
            <p className="mt-1 text-xs text-slate-400">
              Cambiar aquí las existencias deja un movimiento de auditoría.
            </p>
          </div>

          <PhotoField
            current={photoUrl(product.id, product.photo)}
            onChange={setPhoto}
            disabled={loading}
          />

          {error && <p className="text-sm text-red-600">{error}</p>}
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setOpen(false)}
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
              {loading ? 'Guardando…' : 'Guardar'}
            </button>
          </div>
        </form>
      </Modal>
    </>
  );
}
