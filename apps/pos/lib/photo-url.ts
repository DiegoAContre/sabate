/** URL de la foto de un producto (con sesión, servida por la API); null si no
 *  tiene. El `?v=` es el nombre del archivo: cambia con cada foto, así que la
 *  respuesta se puede cachear como immutable sin riesgo de servir una vieja.
 *  Vive en lib/ porque lo usan tanto páginas de servidor como componentes
 *  cliente, y `lib/photo.ts` arrastra la base de datos. */
export function photoUrl(
  productId: string,
  photo: string | null | undefined,
): string | null {
  return photo ? `/api/products/${productId}/photo?v=${encodeURIComponent(photo)}` : null;
}
