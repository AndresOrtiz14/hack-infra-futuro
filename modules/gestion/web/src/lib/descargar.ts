/**
 * LO QUE DICE LA PÁGINA PARA DESCARGAR LA CAJA (`/descargar`), en un solo lugar.
 *
 * Nació el 31-10-2026, junto con imprimir directo: el programa de la caja
 * (`escritorio/`) ya se puede bajar, y hacía falta una dirección fácil de
 * dictar por teléfono. Danilo eligió en el lienzo de mockups la D2 ("un solo
 * botón"): el botón del computador en que se abrió la página, y el otro
 * sistema en una línea chica debajo.
 *
 * Los instaladores viven en los Releases del repo público
 * HiGestioSaaS/higestio-caja, siempre con el mismo nombre, así que estos
 * enlaces bajan la última versión sin tocar el front. Al subir una versión
 * nueva solo cambian VERSION_DE_LA_CAJA y los tamaños (ver escritorio/README.md).
 */

const RELEASES = 'https://github.com/HiGestioSaaS/higestio-caja/releases/latest/download'

export const VERSION_DE_LA_CAJA = '0.2.0'

export type Sistema = 'windows' | 'mac'

export const INSTALADORES: Record<Sistema, { nombre: string; enlace: string; tamano: string; requisito: string }> = {
  windows: { nombre: 'Windows', enlace: `${RELEASES}/HiGestio-Caja.exe`, tamano: '115 MB', requisito: 'Windows 10 u 11' },
  mac: { nombre: 'Mac', enlace: `${RELEASES}/HiGestio-Caja.dmg`, tamano: '220 MB', requisito: 'macOS 12 o más nuevo' },
}

export const TITULAR_DE_DESCARGAR = 'La caja, instalada en tu computador.'

export const BAJADA_DE_DESCARGAR =
  'Un programa solo para vender: escaneas, cobras y la boleta sale directo en la impresora. Si se corta internet, sigue vendiendo.'

/** Lo que ve quien abre la página en el celular: el programa no corre ahí. */
export const AVISO_DEL_CELULAR = 'Es para el computador de la caja. Abre esta página en ese computador, o mándate el enlace.'

export const PASOS_PARA_INSTALAR = [
  { titulo: 'Descárgalo y ábrelo', texto: 'Se instala solo y deja el ícono HiGestio Caja en el escritorio.' },
  {
    titulo: 'Si el computador pregunta',
    texto: 'En Windows: Más información y Ejecutar de todas formas. En el Mac: Ajustes del Sistema, Privacidad y seguridad, Abrir igualmente.',
  },
  { titulo: 'Entra con tu negocio', texto: 'Con el mismo negocio, usuario y clave del sistema. La caja queda lista para vender.' },
]

/**
 * El sistema del computador que abrió la página, o `null` en un celular o una
 * tablet (donde el programa no corre). Sin saberlo, Windows: es lo que tienen
 * casi todas las cajas.
 */
export function sistemaDelVisitante(agente: string, toques = 0): Sistema | null {
  if (/Android|iPhone|iPad|iPod|Mobile/i.test(agente)) return null
  // El iPad nuevo se presenta como un Mac; lo delata que tiene pantalla táctil.
  if (/Macintosh|Mac OS X/.test(agente)) return toques > 1 ? null : 'mac'
  return 'windows'
}

/**
 * Los dos instaladores, primero el del computador que está mirando. Sin saberlo
 * (un celular, una tablet), Windows primero: es lo que tienen casi todas las cajas.
 */
export function instaladoresEnOrden(propio: Sistema | null): Sistema[] {
  return propio === 'mac' ? ['mac', 'windows'] : ['windows', 'mac']
}

export function textosDeDescargar(): string[] {
  return [
    TITULAR_DE_DESCARGAR,
    BAJADA_DE_DESCARGAR,
    AVISO_DEL_CELULAR,
    ...PASOS_PARA_INSTALAR.flatMap((p) => [p.titulo, p.texto]),
    ...Object.values(INSTALADORES).map((i) => i.requisito),
  ]
}
