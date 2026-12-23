import Link from 'next/link';
import { asc } from 'drizzle-orm';
import { db, productSizes, products } from '@/db/client';
import { getSession } from '@/lib/auth';
import { getCurrentRate } from '@/lib/rate';
import { formatBs, formatRate, formatUsd } from '@/lib/format';
import { photoUrl } from '@/lib/photo-url';
import { listTags } from '@/lib/tags';
import { NewProductButton } from './new-product-button';
import { EditButton } from './edit-button';
import { StockButton } from './stock-button';
import { DeactivateButton } from './deactivate-button';
import { TagsProvider } from './tags-context';

type SortKey = 'nombre' | 'categoria' | 'marca' | 'estado';
type Dir = 'asc' | 'desc';

const SORT_KEYS: SortKey[] = ['nombre', 'categoria', 'marca', 'estado'];
const PAGE_SIZE = 50;

export default async function InventarioPage({
  searchParams,
}: {
  searchParams: Promise<{
    q?: string;
    sort?: string;
    dir?: string;
    page?: string;
  }>;
}) {
  const params = await searchParams;
  const q = (params.q ?? '').trim();
  const sort: SortKey = SORT_KEYS.includes(params.sort as SortKey)
    ? (params.sort as SortKey)
    : 'nombre';
  const dir: Dir = params.dir === 'desc' ? 'desc' : 'asc';

  const session = await getSession();
  const isOwner = session?.role === 'owner';
  const [all, allSizes, rate] = await Promise.all([
    db.select().from(products).orderBy(asc(products.name)),
    db.select().from(productSizes).orderBy(productSizes.size),
    getCurrentRate(),
  ]);
  const categories = listTags('category');
  const brands = listTags('brand');
  const categoryNames = new Map(categories.map((c) => [c.id, c.name]));
  const brandNames = new Map(brands.map((b) => [b.id, b.name]));
  const sizesByProduct = new Map<string, { size: string; quantity: number }[]>();
  for (const s of allSizes) {
    const list = sizesByProduct.get(s.productId) ?? [];
    list.push({ size: s.size, quantity: s.quantity });
    sizesByProduct.set(s.productId, list);
  }

  const needle = q.toLowerCase();
  const rows = all
    .map((p) => ({
      product: p,
      categoryName: p.categoryId ? (categoryNames.get(p.categoryId) ?? '') : '',
      brandName: p.brandId ? (brandNames.get(p.brandId) ?? '') : '',
    }))
    .filter(
      (r) =>
        !needle ||
        r.product.name.toLowerCase().includes(needle) ||
        (r.product.code ?? '').toLowerCase().includes(needle) ||
        r.categoryName.toLowerCase().includes(needle) ||
        r.brandName.toLowerCase().includes(needle),
    )
    .sort((a, b) => {
      const byName = a.product.name.localeCompare(b.product.name, 'es');
      let cmp = 0;
      if (sort === 'nombre') cmp = byName;
      else if (sort === 'categoria')
        cmp = a.categoryName.localeCompare(b.categoryName, 'es') || byName;
      else if (sort === 'marca')
        cmp = a.brandName.localeCompare(b.brandName, 'es') || byName;
      else cmp = Number(b.product.isActive) - Number(a.product.isActive) || byName;
      return dir === 'asc' ? cmp : -cmp;
    });

  // Paginación: mandar la tabla entera era el costo más grande de la página
  // (2,4 MB de HTML y ~29.000 nodos con 200 productos). El filtro y el orden
  // siguen resolviéndose en memoria, que es lo barato.
  const pageCount = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const requested = Number.parseInt(params.page ?? '1', 10);
  const page = Number.isFinite(requested)
    ? Math.min(Math.max(requested, 1), pageCount)
    : 1;
  const pageRows = rows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const first = rows.length === 0 ? 0 : (page - 1) * PAGE_SIZE + 1;
  const last = Math.min(page * PAGE_SIZE, rows.length);

  const sortHref = (key: SortKey) => {
    const nextDir: Dir = sort === key && dir === 'asc' ? 'desc' : 'asc';
    const p = new URLSearchParams({ sort: key, dir: nextDir });
    if (q) p.set('q', q);
    return `/inventario?${p}`;
  };

  const pageHref = (target: number) => {
    const p = new URLSearchParams({ sort, dir });
    if (q) p.set('q', q);
    if (target > 1) p.set('page', String(target));
    return `/inventario?${p}`;
  };

  const header = (key: SortKey, label: string) => (
    <th className="py-2">
      <Link
        href={sortHref(key)}
        prefetch={false}
        className={
          sort === key
            ? 'font-semibold text-slate-900 hover:underline'
            : 'hover:underline'
        }
      >
        {label}
        {sort === key && (
          <span className="ml-1 text-xs">{dir === 'asc' ? '▲' : '▼'}</span>
        )}
      </Link>
    </th>
  );

  const timeFmt = new Intl.DateTimeFormat('es-VE', { timeStyle: 'short' });

  return (
    <div>
      <div className="mb-6 flex items-center justify-between">
        <h1 className="text-2xl font-bold">Inventario</h1>
        {isOwner && (
          <div className="flex items-center gap-2">
            <Link
              href="/inventario/clasificacion"
              className="btn-outline hover:bg-slate-50"
            >
              Categorías y marcas
            </Link>
            <NewProductButton categories={categories} brands={brands} />
          </div>
        )}
      </div>

      {(!rate || !rate.isValid) && (
        <div className="mb-4 flex items-start justify-between gap-3 rounded-r-xl border-l-4 border-amber-500 bg-amber-50 px-4 py-3 text-sm text-amber-800 shadow-sm">
          {rate ? (
            <>
              La tasa del día venció a las {timeFmt.format(rate.expiresAt)}.{' '}
            </>
          ) : (
            <>No hay tasa establecida. </>
          )}
          {isOwner ? (
            <Link href="/tasa" className="font-medium underline">
              {rate ? 'Actualizar tasa' : 'Establecer tasa'}
            </Link>
          ) : (
            <>Avisa al propietario para actualizarla.</>
          )}
        </div>
      )}

      <div className="mb-4 flex flex-wrap items-end gap-3">
        <form className="flex flex-wrap items-end gap-3">
          <input type="hidden" name="sort" value={sort} />
          <input type="hidden" name="dir" value={dir} />
          <label className="text-sm">
            <span className="mb-1 block text-slate-600">Buscar</span>
            <input
              type="search"
              name="q"
              defaultValue={q}
              placeholder="Nombre, código, marca o categoría"
              className="w-72 px-3 py-1.5"
            />
          </label>
          <button
            type="submit"
            className="btn-primary hover:bg-brand-dark"
          >
            Buscar
          </button>
          {q && (
            <Link
              href={`/inventario?sort=${sort}&dir=${dir}`}
              className="btn-outline hover:bg-slate-50"
            >
              Limpiar
            </Link>
          )}
        </form>
        {q && (
          <p className="pb-2 text-sm text-slate-600">
            {rows.length} resultado{rows.length === 1 ? '' : 's'} para «{q}»
          </p>
        )}
      </div>

      <TagsProvider categories={categories} brands={brands}>
        <div className="card overflow-x-auto p-4">
          <table className="w-full min-w-[52rem] text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-left text-slate-500">
                <th className="py-2">Foto</th>
                {header('nombre', 'Nombre')}
                <th className="py-2">Código</th>
                {header('categoria', 'Categoría')}
                {header('marca', 'Marca')}
                <th className="py-2">Precio ($)</th>
                <th className="py-2">Precio (Bs)</th>
                <th className="py-2">Stock</th>
                <th className="py-2">Tallas</th>
                <th className="py-2">Umbral</th>
                {header('estado', 'Estado')}
                {isOwner && <th className="py-2 text-right">Acciones</th>}
              </tr>
            </thead>
            <tbody>
              {pageRows.map(({ product: p, categoryName, brandName }) => {
                const sizes = sizesByProduct.get(p.id) ?? [];
                const photo = photoUrl(p.id, p.photo);
                return (
                  <tr key={p.id} className="border-b border-slate-100">
                    <td className="py-2">
                      {photo ? (
                        <img
                          src={photo}
                          alt=""
                          loading="lazy"
                          decoding="async"
                          className="h-10 w-10 rounded-lg border border-slate-200 object-cover"
                        />
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                    <td className="py-2 font-medium">{p.name}</td>
                    <td className="py-2 text-slate-600">{p.code ?? '—'}</td>
                    <td className="py-2 text-slate-600">{categoryName || '—'}</td>
                    <td className="py-2 text-slate-600">{brandName || '—'}</td>
                    <td className="py-2">{formatUsd(p.price)}</td>
                    <td className="py-2">
                      {rate ? formatBs(p.price, rate.bsPerUsd) : '—'}
                    </td>
                    <td
                      className={
                        p.stock <= p.lowStockThreshold
                          ? 'py-2 font-semibold text-red-600'
                          : 'py-2'
                      }
                    >
                      {p.stock}
                    </td>
                    <td className="py-2 text-slate-600">
                      {sizes.length === 0
                        ? '—'
                        : sizes
                            .map((s) => `${s.size}:${s.quantity}`)
                            .join(' · ')}
                    </td>
                    <td className="py-2 text-slate-600">{p.lowStockThreshold}</td>
                    <td className="py-2">
                      {p.isActive ? (
                        <span className="rounded bg-green-100 px-2 py-0.5 text-xs text-green-700">
                          activo
                        </span>
                      ) : (
                        <span className="rounded bg-slate-100 px-2 py-0.5 text-xs text-slate-500">
                          inactivo
                        </span>
                      )}
                    </td>
                    {isOwner && (
                      <td className="py-2">
                        <div className="flex justify-end gap-2">
                          <EditButton product={p} sizes={sizes} />
                          <StockButton product={p} sizes={sizes} />
                          <DeactivateButton product={p} />
                        </div>
                      </td>
                    )}
                  </tr>
                );
              })}
              {rows.length === 0 && (
                <tr>
                  <td
                    colSpan={isOwner ? 12 : 11}
                    className="py-8 text-center text-slate-500"
                  >
                    {q
                      ? `Sin resultados para «${q}».`
                      : isOwner
                        ? 'No hay productos. Crea el primero con «Nuevo producto».'
                        : 'No hay productos.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {pageCount > 1 && (
          <nav
            aria-label="Paginación del inventario"
            className="mt-3 flex flex-wrap items-center justify-between gap-2 text-sm"
          >
            <span className="text-slate-600">
              Mostrando {first}–{last} de {rows.length} productos
            </span>
            <div className="flex items-center gap-2">
              {page > 1 ? (
                <Link
                  href={pageHref(page - 1)}
                  prefetch={false}
                  className="btn-outline hover:bg-slate-50"
                >
                  Anterior
                </Link>
              ) : (
                <span className="btn-outline cursor-default opacity-40">
                  Anterior
                </span>
              )}
              <span className="px-1 text-slate-600">
                Página {page} de {pageCount}
              </span>
              {page < pageCount ? (
                <Link
                  href={pageHref(page + 1)}
                  prefetch={false}
                  className="btn-outline hover:bg-slate-50"
                >
                  Siguiente
                </Link>
              ) : (
                <span className="btn-outline cursor-default opacity-40">
                  Siguiente
                </span>
              )}
            </div>
          </nav>
        )}
      </TagsProvider>

      {rate?.isValid && (
        <p className="mt-4 text-xs text-slate-400">
          Tasa vigente: {formatRate(rate.bsPerUsd)} Bs/$ (vence a las{' '}
          {timeFmt.format(rate.expiresAt)})
        </p>
      )}
    </div>
  );
}
