import { RespuestaConError } from '../api/errores'
import { clp } from './format'

/**
 * SACAR PLATA DEL CAJÓN, UN SOLO BOTÓN QUE PREGUNTA A DÓNDE VA.
 *
 * Antes había "Sacar plata" (un retiro con motivo) y, aparte, había que anotar
 * el gasto en Gastos: la luz pagada con la plata del cajón se descontaba dos
 * veces, o no salía en ningún informe. Y para mandar plata al banco había otro
 * botón. Ahora se elige a dónde va y cada destino queda donde corresponde:
 *
 *  - un gasto del negocio: queda en Gastos con su categoría, y es ese gasto el
 *    que descuenta el cajón (una sola vez);
 *  - otra cuenta del negocio (el banco, la caja fuerte): la plata sigue a la
 *    vista en esa cuenta;
 *  - otro retiro (lo que se lleva el dueño, una propina): queda con el motivo.
 */
export type DestinoDeLaPlata = 'gasto' | 'cuenta' | 'retiro'

export const DESTINOS_DE_LA_PLATA: ReadonlyArray<{ id: DestinoDeLaPlata; titulo: string; detalle: string }> = [
  // Sin "la mercadería" de ejemplo (28-11-2026): ya se resta como costo de lo
  // vendido, y anotarla como gasto la restaba dos veces en Lo que quedó.
  { id: 'gasto', titulo: 'Pagar un gasto del negocio', detalle: 'La luz, el aseo, el gas. Queda en Gastos.' },
  { id: 'cuenta', titulo: 'Pasarla a otra cuenta', detalle: 'Al banco o a la caja fuerte. Sigue a la vista ahí.' },
  { id: 'retiro', titulo: 'Otro retiro', detalle: 'Lo que se lleva el dueño, una propina. Queda con el motivo.' },
]

/** Lo justo de `cajaApi` para sacar plata (así la regla se prueba sin red). */
export interface ApiParaSacar {
  gastoDelCajon: (
    cuentaId: string,
    input: { monto: number; categoriaId: string; descripcion: string; claveDeGasto?: string },
  ) => Promise<unknown>
  levantarPlata: (
    origenId: string,
    input: { destinoId: string; monto: number; motivo?: string; claveDeLevantada?: string },
  ) => Promise<unknown>
  retirarDelCajon: (cuentaId: string, input: { monto: number; motivo: string; claveDeRetiro?: string }) => Promise<unknown>
}

export type LoQueSeSaca =
  | { destino: 'gasto'; monto: number; categoriaId: string; categoria: string; descripcion: string }
  | { destino: 'cuenta'; monto: number; destinoId: string; nombreDestino: string; motivo: string }
  | { destino: 'retiro'; monto: number; motivo: string }

/**
 * Anota lo que se sacó por la ruta que corresponde y devuelve lo que se le dice
 * al cajero. Con un servidor anterior (sin la ruta del gasto), el gasto queda
 * como un retiro con la categoría en el motivo: el cajón cuadra igual, y se le
 * dice que lo anote también en Gastos.
 */
export async function sacarPlata(api: ApiParaSacar, cajaId: string, que: LoQueSeSaca, clave: string): Promise<string> {
  if (que.destino === 'gasto') {
    try {
      await api.gastoDelCajon(cajaId, {
        monto: que.monto,
        categoriaId: que.categoriaId,
        descripcion: que.descripcion,
        claveDeGasto: clave,
      })
      return `Pagaste ${clp(que.monto)} del cajón: ${que.descripcion}. Quedó en Gastos (${que.categoria}).`
    } catch (e) {
      if (!(e instanceof RespuestaConError && e.status === 404)) throw e
      await api.retirarDelCajon(cajaId, { monto: que.monto, motivo: `${que.categoria}: ${que.descripcion}`, claveDeRetiro: clave })
      return `Sacaste ${clp(que.monto)} del cajón (${que.descripcion}). Anótalo también en Gastos.`
    }
  }
  if (que.destino === 'cuenta') {
    await api.levantarPlata(cajaId, {
      destinoId: que.destinoId,
      monto: que.monto,
      motivo: que.motivo || undefined,
      claveDeLevantada: clave,
    })
    return `${clp(que.monto)} a ${que.nombreDestino}`
  }
  await api.retirarDelCajon(cajaId, { monto: que.monto, motivo: que.motivo, claveDeRetiro: clave })
  return `Sacaste ${clp(que.monto)} del cajón: ${que.motivo}`
}
