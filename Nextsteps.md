# Next steps

> **El POS es el único track activo.** El e-commerce (apps/web, apps/api,
> packages/db) se eliminó del repo; su historial queda en git. Acá viven el
> estado del POS y lo que falta.

## POS local — estado

Sistema standalone para la tienda, **modelo de dos PCs**: un servidor Debian 12
headless (poca RAM) corre la app; el personal usa Firefox desde las cajas en
`http://<ip-del-server>`. Todo vive en `apps/pos`, UI en español, catálogo y stock
propios en SQLite. Roles: `owner` (todo) y `seller` (POS, stock-bajo y el
inventario completo en solo lectura). Métodos de pago: efectivo, tarjeta,
transferencia, pago móvil, cashea y otro (`transferencia`/`pago_movil` guardan una
referencia opcional). Vender más que la existencia bloquea con «Stock
insuficiente» (el dueño ajusta con `Ajuste`).

### Phase 1 — Scaffold + DB + auth — DONE (2026-09-20)

- Next.js 15 + Tailwind 4, API route handlers, Drizzle. La DB arrancó sobre
  better-sqlite3 y luego se pasó a `node-sqlite3-wasm` (ver Phase 5).
- Schema: users, products (CHECK stock >= 0), sales, sale_items (name/price
  snapshot), stock_movements (auditoría de venta/recepción/ajuste).
- Auth: login/logout route handlers, jose JWT en cookie httpOnly (30d),
  `middleware.ts` — `/login` + `/api/auth/*` públicos, el resto autenticado,
  `/inventario`, `/ventas`, `/usuarios` solo dueño (stock-bajo para vendedores).
- Seed: dueño desde `SEED_OWNER_USERNAME`/`SEED_OWNER_PASSWORD` (fail-fast, min 8).
- Verificado: login mal/bien, redirects con/sin sesión, vendedor bloqueado de
  rutas de dueño, logout limpia la sesión, typecheck OK.

### Phase 2 — Inventario + tasa del día — DONE (2026-09-20)

- **Schema**: `exchange_rates` (append-only, `bs_per_usd` en céntimos de Bs, quién
  la fijó) + `sales.exchange_rate` (snapshot). SQLite no permite ALTER ADD NOT
  NULL, así que las tablas de ventas vacías se recrearon; drizzle-kit se trabó
  contra el server dev → **parar el dev server antes de `db:push -w apps/pos`**.
- **Modelo de tasa**: precios en USD; los Bs se derivan de la tasa del día; una
  tasa vale **12 horas** (`lib/rate.ts`) — el POS se niega a vender con tasa
  vencida o inexistente. `/tasa` (dueño): actual + vigencia + historial;
  `POST /api/exchange-rate` agrega.
- **Inventario** (`/inventario`, dueño): tabla con $ y Bs, stock en rojo al llegar
  al umbral; modales — Nuevo producto (stock inicial deja movimiento
  `recepcion`), Editar, **Stock** (Recepción = +N / Ajuste = total contado, delta
  automático), Desactivar/Activar. Los productos se desactivan, nunca se borran.
  `app/modal.tsx` compartido (native `<dialog>`, ESC-safe).
- **Stock bajo** (`/inventario/stock-bajo`, también vendedores): productos activos
  en o bajo el umbral, solo lectura.
- **Gotcha**: las transacciones de drizzle con better-sqlite3 son sincrónicas —
  los callbacks `async` lanzan y pueden dejar filas commiteadas. Todos los
  handlers usan `.all()`/`.get()`/`.run()`.
- **Verificado**: typecheck; curl — alta (201 + movimiento), recepción +3, ajuste
  set-7 (delta −6), PATCH precio/desactivar, vendedor 403 en mutaciones y GET
  permitido; páginas renderizan; vendedor redirigido de /inventario y /tasa.

### Phase 3 — Pantalla de venta — DONE (2026-09-21)

- **Pantalla** (`/`, dueño y vendedor): búsqueda por nombre/código/marca/categoría,
  grilla (click agrega; deshabilitado en «Sin stock»), ticket con cantidad −/+ y
  quitar, total en **$ y Bs**, método de pago y `Cobrar`. Al cobrar muestra el
  recibo (impresión del navegador vía `window.print()`) + «Nueva venta»;
  `router.refresh()` recarga existencias.
- **API de venta** `POST /api/sales` (cualquier rol logueado): zod; precios y
  total se calculan **dentro** de la transacción desde el catálogo; la tasa se
  revalida en el servidor; decremento condicional por talla y un
  `stock_movements` por línea (`venta`).
- **Reglas**: sin tasa válida no hay venta → 409 (el POS avisa «Actualizar tasa»
  al dueño y «Avisa al propietario» al vendedor); una línea sin stock rechaza todo
  el ticket (409, sin escrituras parciales); producto inactivo → 409.
- **Tests**: `apps/pos/tests/sale.test.ts` contra `data/pos-test.db`.
- Decisiones (cliente): solo método de pago (sin vuelto); sin escáner; recibo
  mínimo (nombre, fecha, vendedor, líneas, $ + Bs, tasa, método, id corto, talla).

### Phase 4 — Historial de ventas + usuarios — DONE (2026-09-21)

- **/ventas (dueño)**: filtro por rango de fechas (form GET, «Hoy» resetea),
  resumen del período en $ y Bs, cantidad de ventas y anuladas, desglose **por
  día** y **por método**, y la lista (fecha, vendedor, método, $ + Bs, estado,
  tope 500 filas).
- **Números**: `lib/day.ts` corta el día en **America/Caracas** (UTC−4, sin DST);
  `lib/report.ts::summarize()` convierte cada venta a **su propia tasa
  snapshoteada** (cuadra con los tickets) y **deja fuera las anuladas**.
- **/ventas/[id]**: líneas (producto, cantidad, precio, subtotal), tasa usada, el
  recibo imprimible (reusa `app/receipt.tsx`) y **«Anular venta»** (repone stock +
  movimiento `anulacion` + marca la venta; la fila nunca se borra).
- **/usuarios (dueño)**: crear vendedores, resetear contraseña, activar/desactivar.
  Los usuarios nunca se borran; no podés desactivarte a vos mismo y se conserva el
  último dueño activo.
- **Guards**: `/ventas/*` en la regla owner-only del middleware; anular y usuarios
  revalidan el rol en el handler.
- **Schema**: `sales.voided_at`/`voided_by` + `anulacion` en
  `stock_movements.reason`, aplicado con `ALTER TABLE` a mano (ver gotcha de
  drizzle-kit en AGENTS.md).

### Phase 4b — Categorías y marcas — DONE (2026-09-23)

- **Tablas** `categories` y `brands` (+ `products.category_id`/`brand_id`,
  nullable). `lib/tags.ts` concentra las reglas y un mapa
  `kind → (tabla, columna FK)`.
- **Guards**: nombre único ignorando mayúsculas/espacios (409); **no se puede
  borrar un valor en uso** (409) — se renombra; ids inexistentes o del tipo
  equivocado dan 404/400, nunca un 500 del FK.
- **`/inventario/clasificacion`**: dos secciones con lista, agregar, renombrar y
  eliminar con confirmación.
- **Producto**: los modales cambian el input SKU por dos `<select>`; el inventario
  muestra ambas columnas; el POS busca por nombre/marca/categoría.
- **Tests**: `tests/tags.test.ts` (alta, duplicado case-insensitive, renombrar +
  choque, 404 al borrar inexistente, borrar en uso vs libre).

### Phase 5 — Deploy en Debian (dos PCs) — DONE (2026-09-25)

Server Debian 12 headless, **poca RAM** (Atom N270 de 32 bits, 988 MB + 1 GB swap),
sin git/build en la caja → se sube un bundle standalone precompilado.

- `output: 'standalone'` + `serverExternalPackages: ['node-sqlite3-wasm']` +
  `outputFileTracingIncludes` para el `.wasm`. **Motor `node-sqlite3-wasm`, no
  better-sqlite3**: la caja es i686 y no hay prebuilds; el WASM es neutral de
  arquitectura — verificado en Node 18.20.4. El tar se hace de la **raíz de
  `.next/standalone/`** (`apps/` + `node_modules/` juntos) y el `WorkingDirectory`
  es `/opt/sabate-pos/apps/pos`.
- **deploy.sh**: build → copia `.next/static` al standalone → tar → `sudo tar
  --no-same-owner -xzf - -C /opt/sabate-pos` → `sudo systemctl restart
  sabate-pos` → smoke. **Nunca toca la DB salvo `INIT_DB=1`**; con `BACKUP_TOKEN`
  respalda **antes** de subir.
- **setup-server.sh** (idempotente, una vez, root): nodejs/sudo/rsync/curl/ufw,
  swap de 1 GB, usuario `pos`, `/etc/sudoers.d/pos-deploy` (solo tar/install/
  systemctl), unidad systemd, cron de backup y ufw. Secretos
  (`AUTH_SECRET`, `BACKUP_TOKEN`) via `openssl rand` en `/var/lib/sabate-pos/.env`
  (solo root) — **nunca en el repo**.
- **Layout verificado tras reboot**: `sabate-pos.service` `enabled`, `User=pos`,
  `PORT=80` + `HOSTNAME=0.0.0.0` + `CAP_NET_BIND_SERVICE`, `ExecStartPre` borra un
  `pos.db.lock` viejo. DB en `/var/lib/sabate-pos/pos.db`; backups en
  `/var/lib/sabate-pos/backups/`; ufw permite 22/80 solo desde
  `192.168.100.0/24`.
- **Backups**: el VFS bloquea la DB con `<db>.lock`, así que ningún proceso
  externo puede abrirla — la única vía es `POST /api/admin/backup` (sesión de
  dueño o `x-backup-token`), que usa una **segunda conexión in-process** para
  `VACUUM INTO` y poda a 30 días.
- **Riesgo aceptado**: HTTP plano en la LAN (sin dominio no hay TLS) — la cookie
  de sesión es olfateable en la LAN. Aceptable para una tienda pequeña.
- **Incidente 2026-09-26 (error propio, ya imposible)**: el deploy decidía si
  existía la DB con `test -f /var/lib/sabate-pos/pos.db` por SSH como `mirlaac`,
  que no puede atravesar ese directorio (700 `pos:pos`) — siempre decía «no hay
  DB» y resembraba, borrando el catálogo. Regla: **nunca decidir nada sobre
  `/var/lib/sabate-pos` desde un shell de `mirlaac`**; el deploy ahora no toca la
  DB por defecto (`INIT_DB=1`).

### Phase 6 — UI responsive (móvil) — DONE (2026-09-26)

El personal lo usa tanto desde el teléfono como desde la PC de la caja, así que el
shell y las tablas anchas tenían que aguantar 375 px.

- **`app/nav.tsx` + `app/nav-drawer.tsx`**: `linksFor()` es la única fuente del
  menú por rol (espeja `OWNER_ONLY` del middleware) y se renderiza dos veces —
  fila `hidden md:flex` y hamburguesa + `<dialog>` debajo de `md`.
- **Tablas anchas**: cada `<table>` (salvo `receipt.tsx` y el ticket del POS) vive
  en un `overflow-x-auto` con `min-w-*` por tabla; scroll horizontal nativo en vez
  de reescribir ocho tablas como tarjetas.
- **`app/pos-screen.tsx`**: el bloque Total/Método/Cobrar es `fixed` abajo en
  móvil y `lg:static` dentro del ticket en desktop (mismo markup/estado); buscador
  `sticky`, ticket `lg:sticky`, `pb-52 lg:pb-0` para que la barra no tape el
  catálogo.
- Verificado en producción (`http://192.168.100.7`).

### Phase 7 — Código de producto + tallas — DONE (2026-10-14)

- **DB**: `products.code` (texto libre, opcional, buscable, no único) y tabla
  `product_sizes` (talla como texto normalizado a mayúsculas, `CHECK quantity >=
  0`, única por producto); `sale_items.size` y `stock_movements.size`. Un producto
  sin tallas reales usa una fila «ÚNICA». `products.stock` queda como **caché de
  `SUM(product_sizes.quantity)`**, recomputado en la misma transacción en cada
  alta/edición/recepción/ajuste/venta/anulación.
- **Migración**: `db/client.ts` agrega las columnas y crea `product_sizes` al
  arrancar (idempotente, se salta durante `next build`) y hace backfill de cada
  producto existente a «ÚNICA» con su stock.
- **Lógica**: `lib/product.ts` (alta/edición/reconcile/recepción/ajuste por talla)
  y `lib/sale.ts` (descuento atómico por talla, anulación repone la talla).
- **UI**: selector de talla en el POS (con existencias por talla), búsqueda por
  código, talla en ticket y detalle; inventario con columnas Código/Tallas,
  editor de tallas en alta/edición y modal de stock por talla; stock-bajo muestra
  código y desglose.
- **Tests**: 31 en verde (venta por talla, tope por talla, rollback, anulación
  repone, `total === suma de tallas`, helpers de producto).
- **Deploy verificado**: respaldo `pos-2026-10-14.db`; migración aplicada sobre la
  DB real (3 productos backfilled a «ÚNICA», `integrity_check: ok`), servicio
  activo, `/login` 200 y bundle nuevo confirmado.

### Phase 8 — Factura: categoría y limpieza — DONE (2026-11-01)

- **Snapshot de categoría**: `sale_items.category` se guarda en cada línea de la
  venta (null si el producto no tiene categoría); migración de arranque + backfill
  de las ventas viejas con la categoría actual del producto.
- **Líneas «Categoría - Nombre»** en el detalle de `/ventas/[id]`, en la factura
  (preview e impresión) y en el carrito del POS; sin categoría, solo el nombre.
- **Factura orientada al cliente**: fuera «Vendedor» y «tasa … Bs/$» (quedan en
  pantalla en el detalle como tarjetas `no-print`); se mantienen fecha, líneas
  con talla, $ + Bs, base imponible/IVA, método, referencia y `Ticket id`.
- **Gotcha**: un join `products × categories` devuelve dos columnas `name` y la
  sesión de node-sqlite3-wasm (filas por nombre de columna) las colapsa — la
  categoría se resuelve con una segunda query dentro de la transacción.
- **Tests**: 32 en verde (snapshot con y sin categoría); E2E local verificado
  (respuesta con categoría, detalle y factura renderizando «Categoría - Nombre»,
  sin «Vendedor:» ni «tasa», fallback a solo nombre).

### Phase 9 — Búsqueda y orden en inventario — DONE (2026-11-01)

- **Búsqueda** en `/inventario` con form GET (`?q=`) estilo `/ventas`: nombre,
  código, marca o categoría (mismo criterio que el POS), case-insensitive, con
  «Buscar», «Limpiar» y contador de resultados; el form conserva el orden activo.
- **Orden por columnas** Nombre, Categoría, Marca y Estado: headers como links
  `?sort=…&dir=…` (primer click asc, siguiente invierte), indicador ▲/▼,
  whitelist server-side, default nombre asc y links que preservan `q`.
- **Implementado en la página** (fetch completo + filtro/orden en memoria): evita
  el gotcha del join `products × categories` con dos columnas `name`. Sirve igual
  al vendedor (solo lectura). E2E local verificado (default, orden asc/desc por
  categoría y nombre, búsqueda por nombre/código/marca, sin resultados, params
  inválidos → default).

### Phase 10 — Rediseño visual «Sabaté POS» — DONE (2026-11-01)

- **Marca del cliente** aplicada al sistema: magenta `#9b1b59` (primario),
  azul `#6c74a3` (secundario), paleta slate; fuentes del sistema e íconos SVG
  inline (todo local, sin CDN — el POS trabaja sin internet).
- **Tokens en `app/globals.css`** (`@theme` + `card`/`btn-primary`/`btn-outline`
  + base de inputs con focus magenta) y logo `public/logo.jpg` + `app/icon.jpg`
  (favicon).
- **Navbar** con logo + «Sabaté POS», links con estado activo (magenta), usuario/
  avatar/cerrar sesión; drawer móvil re-estilizado. **Login** con tarjeta de marca.
- **Página de venta** según el mock del cliente: buscador con ícono, grid de
  tarjetas (nombre + «Marca · Categoría» + precio magenta + chip de stock),
  ticket lateral redondeado (badge «N ítems», estado vacío, base/IVA/Total,
  Total Bs, select de método, referencia, «Cobrar» magenta). Toda la lógica se
  conservó (modal de tallas, referencia, métodos, validaciones).
- **Resto del sistema** re-skin con los mismos tokens (tablas en tarjetas,
  botones, badges, alertas ámbar/rojas). El recibo imprimible quedó intacto.
- **Fix**: el middleware bloqueaba `public/*.jpg` (logo/favicon) — el matcher
  ahora excluye archivos estáticos. Verificado: typecheck, 32 tests, build,
  smoke de todas las páginas, assets 200, CSS compilado con los colores de marca.

### Phase 11 — Fotos de producto — DONE (2026-12-20)

Decisiones del cliente: archivos en disco + ruta en la DB; se ven en POS e
inventario (recibo sin foto); solo el dueño las carga; se guarda **solo la
miniatura** de 200 px; de a una, sin carga masiva.

- **DB**: `products.photo` (texto, nullable) + `addColumn` en la migración de
  arranque. Sin backfill: `null` = sin foto, así que el inventario actual se ve
  igual (placeholder en POS e inventario).
- **Disco**: `UPLOADS_DIR`; si no está definida, es la carpeta `uploads` al lado
  de la DB — en la caja eso es `/var/lib/sabate-pos/uploads`, que el usuario
  `pos` sí puede escribir, así que la unit vieja no necesita cambios para que
  funcione. `setup-server.sh` la crea igual (`pos:pos`, 750) y exporta la variable.
- **API** `app/api/products/[id]/photo`: `GET` (cualquier rol con sesión;
  `Cache-Control: immutable` + `?v=<archivo>` en el `src`), `POST` multipart y
  `DELETE` (owner). Valida tipo (JPEG/PNG/WebP) y tamaño (≤ 4 MB), el nombre lo
  genera el server, escritura atómica (temporal + rename) y borra el anterior. La
  URL no termina en extensión de imagen a propósito: el matcher del middleware
  deja pasar sin sesión todo `*.jpg|png|…`.
- **UI**: miniatura 56×56 en la tarjeta del POS y columna «Foto» en
  `/inventario`; en los modales de nuevo/editar, selector con preview y «Quitar
  foto». El recorte a 200 px lo hace el navegador con `<canvas>` (no hay sharp en
  la caja de 32 bits); sin `toBlob` se sube el archivo tal cual. Vendedor: solo
  lectura. En «Nuevo producto» la foto se sube después de crear y un fallo no
  duplica el producto (el reintento solo sube la foto).
- **Respaldo**: el `VACUUM INTO` copia solo la DB, así que el backup diario suma
  la carpeta `uploads-AAAA-MM-DD/` con la misma retención de 30 días (restore =
  DB + esa carpeta). `INIT_DB=1` vacía la carpeta de fotos.
- **Verificado**: typecheck, 47 tests (15 nuevos: sin foto, subir/reemplazar/
  quitar, 404/400/413, nombres no generados, default de la carpeta y la ruta con
  el guard de dueño), build, y E2E contra el standalone — 401 sin sesión, subida,
  servido con headers, miniaturas en `/` e `/inventario`, backup con la foto
  copiada y borrado.
- **Pendiente**: mirar el aspecto en la pantalla real (tarjeta del POS y modales)
  antes de deployar. En la caja la carpeta se crea sola en la primera subida; el
  `rm -rf` de `INIT_DB=1` sí necesita el sudoers nuevo (si no, `deploy.sh` avisa
  y hay que borrar las fotos a mano).

### Phase 12 — Inventario ligero — DONE (2026-12-23)

Cliente (2026-12-23): la laptop de la caja es un **Intel Atom N455 con Windows 7
y Chrome de 32 bits**, por cable; lo lento es la búsqueda en el inventario y la
factura; el catálogo real ronda los **200 productos**. Con ese catálogo la tabla
completa pesaba **2,39 MB de HTML y 29.589 nodos**.

- **Modales bajo demanda**: `app/modal.tsx` ya no monta nada mientras está
  cerrado. Antes cada fila del inventario dejaba en el HTML su `<dialog>` de
  editar y de stock (602 diálogos, 2.809 botones y 3.410 inputs con 200 filas).
- **Categorías y marcas una sola vez**: `app/inventario/tags-context.tsx` las
  pasa por contexto y `EditButton` dejó de recibirlas en sus props («Camisas»
  aparecía 238 veces en la respuesta; ahora 9).
- **Paginación server-side** de 50 filas (`?page=`, conserva `q`/`sort`/`dir`,
  con Anterior/Siguiente y `prefetch={false}` en los links de página y de orden).
  El filtro y el orden siguen resolviéndose en memoria; lo que se achica es lo
  que se manda.

Medido con el mismo catálogo sintético de 200 productos, antes → después:

| | antes | después |
|---|---|---|
| HTML de `/inventario` | 2,39 MB (80 KB gz) | **184 KB** (17 KB gz) |
| nodos DOM | 29.589 | **1.116** |
| SSR (mediana) | 115 ms | **28 ms** |
| `<dialog>` / `<button>` / `<input>` | 602 / 2.809 / 3.410 | 1 / 155 / 3 |

El `<dialog>` que queda es el drawer del navbar. `?q=camisa` pasó de 427 KB a
130 KB. Verificado: typecheck, 47 tests, build y la medición repetida.

- **Pendiente**: probar en la pantalla real que los modales abren y cierran bien.
  El cambio de `modal.tsx` es de una sola pieza y alcanza también al selector de
  tallas del POS.

### Phase 13 — Factura sin refresco del catálogo — DONE (2026-12-23)

Cliente: la factura era una de las dos pantallas lentas. `cobrar()` llamaba
`router.refresh()` apenas registraba la venta, así que el navegador volvía a
bajar y re-renderizar todo el catálogo de la pantalla de venta (313 KB con 200
productos) mientras se estaba viendo el recibo.

- `app/pos-screen.tsx`: `cobrar()` ya no refresca. «Nueva venta» pide el
  catálogo fresco con `router.refresh()` dentro de `useTransition` y recién
  cuando termina cierra el recibo; mientras tanto el botón queda en
  «Actualizando…» y deshabilitado. Así nunca se ve una grilla con existencias
  que ya se vendieron (si el refresco falla, se cierra igual y queda el stock
  viejo, que el server igual valida al vender).
- Verificado: typecheck, 47 tests, build. **Pendiente**: probar el flujo en el
  navegador (vender → factura → «Nueva venta» con el stock ya descontado).

## Próximos pasos — mejorar el sistema de backups (IDEA, sin ejecutar)

Hoy el respaldo es: cron 03:00 → `POST /api/admin/backup` → `VACUUM INTO` en
`/var/lib/sabate-pos/backups/pos-AAAA-MM-DD.db`, retención 30 días. El deploy
2026-09-26 dejó ver los huecos (no había copia del día porque la caja estaba
apagada a las 03:00, y el restore se improvisó a mano). Candidatos, de más barato
a más pesado:

1. **Respaldo que no se pierda por apagón**: sustituir la línea de
   `/etc/cron.d/sabate-pos` por un *systemd timer* con `Persistent=true`
   (`OnCalendar=*-*-* 03:00` + `OnBootSec=5min`), así el respaldo del día corre en
   cuanto arranca la caja aunque se haya perdido la hora. Coste: ~10 líneas en
   `setup-server.sh`.
2. **`deploy.sh` con BACKUP_TOKEN obligatorio**: hoy avisa si falta; que falle en
   seco (`set -e` + mensaje) para que ningún deploy pase sin snapshot previo.
3. **Generaciones con hora y guarda anti-vacío**: snapshots `pos-<día>-<HHMM>`
   antes de cada deploy, y que el respaldo no sobrescriba al del mismo día si la
   DB a copiar está vacía (0 productos) cuando la anterior no lo estaba.
4. **Verificación al respaldar**: que la ruta devuelva conteos
   (productos/ventas/movimientos) y `PRAGMA integrity_check` de la copia.
5. **Copia fuera de la caja**: `rsync`/`scp` diario a otro equipo de la LAN (o un
   USB montado en el server) para sobrevivir a la falla del disco o del equipo.
6. **`scripts/restore.sh`**: `stop` → `sudo install -o pos -g pos -m 600 <copia>
   /var/lib/sabate-pos/pos.db` → `start` (con lista de copias disponibles), y
   probarlo de vez en cuando. Un respaldo que nunca se restauró es un respaldo que
   no existe.

> Recordatorio operativo: `mirlaac` no puede leer `/var/lib/sabate-pos`, así que
> cualquier copia de la DB se saca con `sudo install` (permitido en sudoers) y la
> lista de copias solo se obtiene probando nombres.

## Próximos pasos — rendimiento en la laptop de la caja (PLAN, sin ejecutar)

Cliente (2026-12-23): la laptop de la caja es un **Intel Atom N455 con Windows 7
y Chrome de 32 bits en su última versión**, **por cable**; lo lento es la
**búsqueda de productos en el inventario** y la **factura**; el catálogo real
ronda los **200 productos**. El cable descarta la red y el teléfono ya descartaba
el server: el costo está en el navegador (payload, DOM y JS). Decisión: **medir +
aligerar la web**; no app de escritorio (Electron/Tauri empaquetan la misma web y
no la aligeran; Electron pesa ~200 MB de RAM).
**Bun descartado** (2026-12-19): no publica binarios de 32 bits y la caja es
i686; para Next standalone con un request a la vez Node midió ~20 % más rápido
y con menos RSS (oven-sh/bun#30317); el binario AOT de Bun 1.5 pesa ~149 MiB.
No reabrir sin cambiar de hardware.

**Hecho**: Fase A — inventario ligero (Phase 12) y Fase B — factura sin refresco
del catálogo (Phase 13). **Pendiente**: Fase C (navegador: pedir
`chrome://version` y si el SO es de 32 o 64 bits; Firefox 115 ESR si es de 32; y
un `browserslist` para que Lightning CSS baje el CSS moderno —hoy el CSS
compilado usa `oklch()`, `color-mix()` y `@property`, que ningún navegador de
Windows 7 soporta del todo—).

**Medición hecha (2026-12-20)**: build standalone + `node server.js`, catálogos
sintéticos de 10 / 300 / 1000 productos × 4 tallas en DBs descartables, mediana de
20 requests por ruta. Esta máquina no es la caja (8 núcleos, Node 26): los
tiempos absolutos serán varias veces mayores en el Atom; lo que se transfiere son
los tamaños de payload y de DOM.

| Ruta | 10 prod. | 300 prod. | 1000 prod. |
|---|---|---|---|
| `/` SSR / HTML | 18 ms / 27 KB | 34 ms / 362 KB | 79 ms / 1,16 MB |
| `/` nodos DOM | 193 | 2.153 | 6.780 |
| `/inventario` SSR / HTML | 37 ms / 132 KB | 177 ms / 3,29 MB | 662 ms / 10,9 MB |
| `/inventario` nodos DOM | 1.528 | 40.678 | 135.178 |
| `/ventas` (31 días) | 31 ms / 101 KB | 44 ms / 325 KB | 48 ms / 325 KB |
| venta `POST` (3 líneas) | 24 ms | 10 ms | 11 ms |
| RSS del server | 271 MB | 350 MB | 466 MB |

Queries aisladas con el driver WASM (300 productos): productos 3,6 ms · tallas
3,9 ms · categorías + marcas 0,35 ms · tasa 0,14 ms → **~8 ms en total**.

- **SQLite/WASM no es el cuello**: ~8 ms de queries contra 34 ms (`/`) y 177 ms
  (`/inventario`) de SSR.
- **`/inventario` es el monstruo**: cada fila incrusta sus propios modales de
  editar y stock (14 `<button>` y ~135 etiquetas por fila) y vuelve a serializar
  las listas de categorías y marcas. 3,29 MB y 40.678 nodos con 300 productos.
- **En `/` el catálogo viaja dos veces**: el 42 % de la respuesta es el payload
  RSC que duplica el HTML ya renderizado.
- **El JS es un costo fijo por carga**: 8 chunks, 494 KB crudos / 153 KB gz.
- **El RSS del server crece con el catálogo** (271 → 466 MB): con 988 MB de RAM
  en la caja, un catálogo grande es un riesgo de swap.

Candidatos, reordenados con la medición:

1. **`/inventario`: no renderizar los modales por fila** (montarlos al abrirlos),
   pasar categorías y marcas una sola vez y paginar. Mayor ahorro medido: de
   3,29 MB / 40.678 nodos a ~300 KB / ~4.000 nodos con 300 productos, y el SSR
   del server baja ~5×.
2. **No mandar el catálogo entero en `/`**: búsqueda en servidor con debounce
   (`GET /api/products?q=…`, que hoy no filtra ni devuelve tallas) + primeras N
   tarjetas con «Cargar más».
3. Grilla del POS: `content-visibility: auto`, menos sombras/redondeos/animaciones
   (caros sin GPU) y que no se repinte al tocar +/− del ticket (el estado del
   carrito vive en `PosScreen`).
4. `prefetch={false}` en los links de tablas de `/inventario` y `/ventas`: Next
   prefetchea cada link visible y hay uno por fila.
5. Modo lite server-rendered (tabla simple, casi sin JS) si el navegador es muy
   viejo: evita los 494 KB de JS por carga.
6. PWA instalable (manifest + ícono) para el «sentir app»; no aligera.
7. Bajo impacto medido, para después: cache de statements en `db/client.ts`,
   índices (`EXPLAIN QUERY PLAN` sobre `products.is_active`, `sales.created_at`,
   `product_sizes.product_id`) y ajustes de proceso (`NEXT_TELEMETRY_DISABLED=1`,
   `--max-old-space-size`).
8. SQLite nativo en vez de WASM (`node:sqlite` con Node ≥ 22.5, o
   better-sqlite3): hoy aporta poco (~8 ms de queries) y **requiere un Node
   moderno → atado al punto 9.** Igual elimina el lock por directorio
   `<db>.lock` y la segunda conexión del backup.
9. Caja de 64 bits: el deploy actual (standalone + systemd) se porta tal cual.
   Desbloquea Node soportado — el 18 de la caja está EOL y nodejs.org ya no
   publica `linux-x86` para v22 ni v24 —, SQLite nativo y, si algún día se
   quiere, Bun. Sigue siendo el techo real: un Atom N270 de 2008 corriendo SSR.

> Recordatorio: mientras la caja siga siendo i686, cambiar de runtime no es una
> opción — ni Bun ni un Node oficial moderno entran ahí.
