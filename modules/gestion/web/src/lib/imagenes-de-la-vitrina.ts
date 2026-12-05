/**
 * LAS FOTOS DE LA VITRINA EN VARIOS TAMAÑOS (03-11-2026).
 *
 * Los recortes de pantalla de `public/vitrina/` miden 1600 a 2560 px de ancho,
 * y en un celular se dibujan a unos 350. Lighthouse medía casi 200 KB de foto
 * que el teléfono bajaba para achicarla. Al lado de cada una vive su versión de
 * 800 y de 1280 px (`mostrador-800.webp`, `mostrador-1280.webp`), y el
 * navegador elige la que le sirve según el ancho y la densidad de la pantalla.
 *
 * Para agregar una foto acá hay que dejar sus dos versiones en `public/vitrina/`
 * (con `cwebp -q 80 -resize 800 0`); el test revisa que existan y que midan lo
 * que dicen.
 */

/** Los anchos de las versiones chicas, de menor a mayor. */
export const ANCHOS_CHICOS = [800, 1280] as const

/** Las fotos que tienen sus versiones chicas al lado. */
export const FOTOS_CON_VERSIONES = [
  '/vitrina/mostrador.webp',
  '/vitrina/caja-instalada.webp',
  '/vitrina/modulo-ventas.webp',
  '/vitrina/modulo-stock.webp',
  '/vitrina/modulo-caja.webp',
] as const

/** `/vitrina/mostrador.webp` y 800 → `/vitrina/mostrador-800.webp`. */
export function versionChica(src: string, ancho: number): string {
  return src.replace(/\.webp$/, `-${ancho}.webp`)
}

/**
 * El `srcset` de una foto: sus versiones chicas y la original con su ancho. Una
 * foto sin versiones devuelve `undefined`, y el `<img>` queda como estaba.
 */
export function versionesDeLaFoto(src: string, anchoOriginal: number): string | undefined {
  if (!(FOTOS_CON_VERSIONES as readonly string[]).includes(src)) return undefined
  const chicas = ANCHOS_CHICOS.filter((ancho) => ancho < anchoOriginal).map((ancho) => `${versionChica(src, ancho)} ${ancho}w`)
  return [...chicas, `${src} ${anchoOriginal}w`].join(', ')
}

/**
 * Cuánto ocupa la foto en la pantalla: la pantalla entera hasta que la sección
 * se parte en dos columnas (desde 1024 px), y la mitad desde ahí.
 */
export const ANCHO_EN_PANTALLA_MEDIA_COLUMNA = '(min-width: 1024px) 50vw, 100vw'
