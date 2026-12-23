'use client';

import { createContext, useContext, type ReactNode } from 'react';
import type { Brand, Category } from '@/db/schema';

interface Tags {
  categories: Category[];
  brands: Brand[];
}

const TagsContext = createContext<Tags | null>(null);

/** Envuelve la tabla del inventario: las listas de categorías y marcas viajan
 *  una sola vez en el payload, en vez de repetirse en las props de cada fila. */
export function TagsProvider({
  categories,
  brands,
  children,
}: Tags & { children: ReactNode }) {
  return (
    <TagsContext.Provider value={{ categories, brands }}>
      {children}
    </TagsContext.Provider>
  );
}

export function useTags(): Tags {
  const tags = useContext(TagsContext);
  if (!tags) throw new Error('useTags() requiere un <TagsProvider> arriba');
  return tags;
}
