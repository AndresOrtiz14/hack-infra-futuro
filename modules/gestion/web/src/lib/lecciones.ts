/**
 * LAS LECCIONES EN VIDEO: el otro camino para aprender a usar el sistema.
 *
 * La bienvenida ofrece dos: "En tu propia pantalla" (el recorrido con linterna,
 * `lib/recorrido`) y "Mirando videos cortos" (esto). Son las mismas diez
 * partes, en el mismo orden, y cada persona ve las de las pantallas donde
 * puede entrar: la cajera no ve "Tu equipo" ni "Tu negocio y el SII".
 *
 * Los videos son grabaciones del sistema de verdad, sin sonido y con la
 * leyenda de cada paso adentro. Viven en `public/aprende/`, uno para el
 * computador y otro para el teléfono (grabado en la forma de teléfono: en una
 * pantalla chica, el video del computador se ve como una estampilla).
 *
 * Cuando cambia una pantalla que sale en un video, ese video queda viejo: se
 * vuelve a grabar con el mismo guion: `node scripts/aprende/grabar.mjs <parte>`.
 */

import type { ParteVisible } from './recorrido'

export interface LeccionEnVideo {
  /** El mismo id de la parte del recorrido: así se filtra igual que ella. */
  parte: string
  titulo: string
  /** Una frase: lo que se aprende mirándola. */
  texto: string
}

export const LECCIONES_EN_VIDEO: readonly LeccionEnVideo[] = [
  {
    parte: 'mapa',
    titulo: 'Dónde está cada cosa',
    texto: 'El Resumen te dice cómo va el día. Vender y Caja van arriba; lo demás, en Dinero, Catálogo y Papeles.',
  },
  {
    parte: 'productos',
    titulo: 'Tus productos',
    texto: 'Agrega uno con su nombre y su precio, o sube tu lista de Excel entera de una vez.',
  },
  {
    parte: 'vender',
    titulo: 'Vender y cobrar',
    texto: 'Busca o toca el producto, elige cómo paga y cobra: la boleta se emite sola.',
  },
  {
    parte: 'caja',
    titulo: 'La caja',
    texto: 'Anota la plata que sacas y cierra el día contando el cajón: te dice si cuadró.',
  },
  {
    parte: 'ventas',
    titulo: 'Mis ventas',
    texto: 'Todas tus ventas con su boleta. Toca una para reimprimirla o anularla con nota de crédito.',
  },
  {
    parte: 'stock-y-compras',
    titulo: 'Stock y compras',
    texto: 'Mira lo que hay que reponer y anota la mercadería que llega: el stock sube solo.',
  },
  {
    parte: 'fiado',
    titulo: 'Fiado',
    texto: 'Quién te debe y cuánto. Anota lo que te pagan, y fía desde Vender eligiendo a quién.',
  },
  {
    parte: 'gastos-y-reportes',
    titulo: 'Gastos y reportes',
    texto: 'Anota lo que sale del local y mira en Reportes cuánto vendiste y lo más vendido.',
  },
  {
    parte: 'equipo',
    titulo: 'Tu equipo',
    texto: 'Agrega a cada persona que atiende, con su propia clave y lo que puede hacer.',
  },
  {
    parte: 'negocio',
    titulo: 'Tu negocio y el SII',
    texto: 'Tus datos, la boleta electrónica paso a paso y la letra más grande si te cuesta leer.',
  },
]

/** Las lecciones de ESTA persona: las de las partes del recorrido que puede ver, en su orden. */
export function leccionesPara(partes: readonly Pick<ParteVisible, 'id'>[]): LeccionEnVideo[] {
  const visibles = new Set(partes.map((p) => p.id))
  return LECCIONES_EN_VIDEO.filter((l) => visibles.has(l.parte))
}

export type FormatoDelVideo = 'computador' | 'celular'

/** Dónde está el video de una lección, y su foto de portada. */
export function archivosDeLaLeccion(parte: string, formato: FormatoDelVideo): { video: string; portada: string } {
  return { video: `/aprende/${parte}-${formato}.mp4`, portada: `/aprende/${parte}-${formato}.webp` }
}

/** "0:35": lo que dura, como en un reproductor. */
export function duracionLegible(segundos: number): string {
  if (!Number.isFinite(segundos) || segundos < 0) return ''
  const total = Math.round(segundos)
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`
}

/* --- Cuáles ya vio -------------------------------------------------------- */

type Almacen = Pick<Storage, 'getItem' | 'setItem'>

/** Por negocio y por persona, como el recorrido: dos personas comparten el computador del local. */
export function claveDeLasLecciones(tenantId: string, usuarioId: string): string {
  return `gestio.lecciones.${tenantId}.${usuarioId}`
}

/** Las que ya vio. Cualquier problema con el almacenamiento cuenta como "ninguna". */
export function leccionesVistas(almacen: Almacen | null | undefined, tenantId: string, usuarioId: string): string[] {
  try {
    const crudo = almacen?.getItem(claveDeLasLecciones(tenantId, usuarioId))
    if (!crudo) return []
    const valor: unknown = JSON.parse(crudo)
    return Array.isArray(valor) ? valor.filter((v): v is string => typeof v === 'string') : []
  } catch {
    return []
  }
}

/** Anota una como vista. Devuelve la lista nueva, se haya podido guardar o no. */
export function marcarVista(
  almacen: Almacen | null | undefined,
  tenantId: string,
  usuarioId: string,
  parte: string,
): string[] {
  const nuevas = [...new Set([...leccionesVistas(almacen, tenantId, usuarioId), parte])]
  try {
    almacen?.setItem(claveDeLasLecciones(tenantId, usuarioId), JSON.stringify(nuevas))
  } catch {
    // Sin almacenamiento se pierde el "ya la vi": en el peor caso empieza de nuevo por la primera.
  }
  return nuevas
}

/**
 * LAS DEL SERVIDOR Y LAS DE ESTE NAVEGADOR, JUNTAS (19-10-2026). Desde que se
 * guardan también en el servidor, lo visto en otro equipo cuenta acá; y lo que
 * se vio acá con un servidor de antes no se pierde. Las que estaban solo acá se
 * devuelven aparte, para subirlas.
 */
export function juntarLecciones(
  locales: readonly string[],
  delServidor: readonly string[] | null,
): { todas: string[]; porSubir: string[] } {
  if (delServidor === null) return { todas: [...locales], porSubir: [] }
  return {
    todas: [...new Set([...delServidor, ...locales])],
    porSubir: locales.filter((p) => !delServidor.includes(p)),
  }
}

/**
 * POR CUÁL EMPEZAR: la primera que no vio. Si ya las vio todas, desde el
 * principio: el que vuelve después de terminarlas quiere repasar, no un final.
 */
export function leccionParaEmpezar(lecciones: readonly LeccionEnVideo[], vistas: readonly string[]): number {
  const i = lecciones.findIndex((l) => !vistas.includes(l.parte))
  return i === -1 ? 0 : i
}
