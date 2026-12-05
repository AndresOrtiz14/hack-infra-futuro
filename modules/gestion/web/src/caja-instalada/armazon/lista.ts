/**
 * LO QUE LA CAJA INSTALADA NECESITA PARA ABRIR SIN INTERNET (30-10-2026).
 *
 * Lo arma `vite.config.ts` al construir, y se le escribe adentro al service
 * worker (`sw.ts`), que lo guarda en el computador apenas se instala. Vive
 * aparte de `trabajador.ts` y sin nada del navegador porque lo importa también
 * la configuración de Vite, que corre en Node.
 *
 * NO ES TODO EL ARMADO, a diferencia del restaurant: el sistema entero son
 * decenas de pantallas que la caja no abre nunca, y guardarlas todas en cada
 * computador del local, en cada despliegue, es bajar megas para nada. Se
 * guarda la entrada (lo que corre en cualquier ruta: el ruteo, la sesión, los
 * estilos) y el trozo de la caja, cada uno con lo que importa de entrada y su
 * CSS. Lo que se carga recién al usarse (el Excel del historial, la medición
 * de uso) se guarda solo la primera vez que se pide con internet: sin
 * internet tampoco sirve, porque necesita el servidor.
 */

/** La pantalla de la caja: el `index.html` que entrega el servidor en esta ruta se guarda con este nombre. */
export const PAGINA_DE_LA_CAJA = '/caja-instalada'
/** Donde vive el service worker: en la raíz, sin hash, porque el navegador lo busca siempre en la misma dirección. */
export const ARCHIVO_DEL_TRABAJADOR = 'sw-caja.js'

/** Lo que interesa de cada pieza que dejó el armado (un trozo de JS o un archivo suelto). */
export interface PiezaDelArmado {
  tipo: 'chunk' | 'asset'
  /** El trozo que se carga primero, el que pide el `index.html`. */
  esEntrada?: boolean
  /** El archivo fuente que da origen al trozo, si lo hay. */
  modulo?: string | null
  /** Lo que el trozo importa de entrada (no los `import()` que se hacen al usarse). */
  importa?: readonly string[]
  /** Sus hojas de estilo y los archivos que usa (imágenes, letras). */
  css?: readonly string[]
  recursos?: readonly string[]
}

/** ¿Es el trozo de la caja instalada? Su archivo de entrada es `caja-instalada/CajaInstalada.tsx`. */
export function esElTrozoDeLaCaja(modulo: string | null | undefined): boolean {
  return modulo != null && /[\\/]caja-instalada[\\/]CajaInstalada\.tsx$/.test(modulo)
}

/** De `public`, solo los íconos de la pestaña: los videos y las fotos de la vitrina no los usa la caja. */
export function esPublicoDeLaCaja(archivo: string): boolean {
  return /^\/?favicon[^/]*\.(png|svg|ico)$/.test(archivo)
}

/**
 * LA LISTA, ordenada y sin repetidos: la pantalla de la caja, la entrada y el
 * trozo de la caja con todo lo que importan de entrada, sus estilos y sus
 * archivos, y los íconos. Sin el trabajador mismo ni los mapas de depuración.
 */
export function armazonDeLaCaja(piezas: Readonly<Record<string, PiezaDelArmado>>, publicos: readonly string[]): string[] {
  const lista = new Set<string>([PAGINA_DE_LA_CAJA])
  const vistos = new Set<string>()
  const recorrer = (archivo: string) => {
    if (vistos.has(archivo)) return
    vistos.add(archivo)
    const pieza = piezas[archivo]
    if (pieza === undefined) return
    lista.add(`/${archivo}`)
    for (const otro of [...(pieza.css ?? []), ...(pieza.recursos ?? [])]) lista.add(`/${otro}`)
    for (const importado of pieza.importa ?? []) recorrer(importado)
  }
  for (const [archivo, pieza] of Object.entries(piezas)) {
    if (pieza.tipo !== 'chunk' || archivo === ARCHIVO_DEL_TRABAJADOR) continue
    if (pieza.esEntrada || esElTrozoDeLaCaja(pieza.modulo)) recorrer(archivo)
  }
  for (const p of publicos) if (esPublicoDeLaCaja(p)) lista.add(p.startsWith('/') ? p : `/${p}`)
  lista.delete(`/${ARCHIVO_DEL_TRABAJADOR}`)
  return [...lista].filter((f) => !f.endsWith('.map')).sort()
}

/** Las hojas de Google Fonts que pide el `index.html`: el trabajador las guarda con sus letras. */
export function hojasDeLetrasDel(html: string): string[] {
  return [...html.matchAll(/href="(https:\/\/fonts\.googleapis\.com\/[^"]+)"/g)].map((m) => m[1].replace(/&amp;/g, '&'))
}
