import type { RespuestaDelMovimiento } from '../api/inventario'
import type { Borrador } from './borrador'
import { esRecuentoSinCambio } from './cantidad-de-la-accion'

/** Lo que se usa del inventario: `inventarioApi` lo cumple. */
export interface InventarioParaGuardar {
  ajuste: (productoId: string, cantidad: number, motivo: string, clave: string) => Promise<RespuestaDelMovimiento | undefined>
  entrada: (
    productoId: string,
    cantidad: number,
    motivo: string,
    enBultos: boolean,
    clave: string,
  ) => Promise<RespuestaDelMovimiento | undefined>
  fijarMinimo: (productoId: string, minimo: number) => Promise<unknown>
}

/** Primero lo contado y después lo que se suma: al revés, el conteo borraría lo que llegó. */
const ORDEN = ['stock', 'sumar', 'minimo']

/**
 * GUARDAR LO ESCRITO EN LA TABLA DE STOCK.
 *
 * Son los mismos movimientos de las ventanas de cada fila: lo que se contó es un
 * recuento, lo que se suma es una entrada sin factura y el mínimo, el aviso. Si
 * uno falla, los demás siguen, y los de ese mismo producto esperan (sumar sin
 * que haya quedado el conteo daría otro número).
 *
 * `claveDe` da la identidad de cada movimiento, la misma en cada intento: si la
 * respuesta se perdió pero el stock ya había sumado, volver a guardar no suma
 * otra vez.
 */
export async function guardarStock<F>(
  inventario: InventarioParaGuardar,
  celdas: Borrador<F>,
  claveDe: (celda: Borrador<F>[number]) => string,
): Promise<{ guardadas: Borrador<F>; fallidos: Array<{ id: string; motivo: string }> }> {
  const guardadas: Array<Borrador<F>[number]> = []
  const fallidos: Array<{ id: string; motivo: string }> = []
  for (const celda of [...celdas].sort((a, b) => ORDEN.indexOf(a.campo) - ORDEN.indexOf(b.campo))) {
    const { id, campo } = celda
    const cantidad = Number(celda.valor)
    if (campo !== 'minimo' && fallidos.some((f) => f.id === id)) continue
    try {
      if (campo === 'stock') await inventario.ajuste(id, cantidad, 'ajuste_manual', claveDe(celda))
      else if (campo === 'sumar') await inventario.entrada(id, cantidad, 'compra', false, claveDe(celda))
      else await inventario.fijarMinimo(id, cantidad)
      guardadas.push(celda)
    } catch (e) {
      // Contar y que calce no es un error: un servidor de antes lo contestaba así.
      if (campo === 'stock' && esRecuentoSinCambio(e)) guardadas.push(celda)
      else fallidos.push({ id, motivo: e instanceof Error ? e.message : 'No se pudo guardar' })
    }
  }
  return { guardadas, fallidos }
}
