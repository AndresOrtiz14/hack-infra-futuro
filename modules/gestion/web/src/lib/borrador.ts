import { useState } from 'react'
import { toast } from './toast'

/**
 * LO ESCRITO EN LA TABLA Y TODAVÍA NO GUARDADO (03-12-2026).
 *
 * Se lleva la fila entera y no solo su número: la tabla tiene una pantalla a la
 * vista, y el que cambió tres precios, pasó a la pantalla siguiente y cambió dos
 * más guarda los cinco de una vez.
 */
export type Valor = number | string

/** Un cambio en una celda. `null`: queda como estaba. */
export interface Cambio<F> {
  id: string
  fila: F
  campo: string
  valor: Valor | null
}

/** Una celda cambiada que falta guardar. */
export interface CeldaCambiada<F> extends Cambio<F> {
  valor: Valor
}

export type Borrador<F> = ReadonlyArray<CeldaCambiada<F>>

const esLaMisma = (a: { id: string; campo: string }, b: { id: string; campo: string }) => a.id === b.id && a.campo === b.campo

export function anotarCambios<F>(borrador: Borrador<F>, cambios: ReadonlyArray<Cambio<F>>): Borrador<F> {
  let nuevo = [...borrador]
  for (const cambio of cambios) {
    const { valor } = cambio
    const ya = nuevo.find((c) => esLaMisma(c, cambio))
    if ((ya?.valor ?? null) === valor) continue
    nuevo = nuevo.filter((c) => c !== ya)
    if (valor !== null) nuevo.push({ ...cambio, fila: ya?.fila ?? cambio.fila, valor })
  }
  return nuevo
}

/** Sin las ya guardadas. La que se volvió a cambiar mientras se guardaba, se queda. */
export function sinLoGuardado<F>(borrador: Borrador<F>, guardadas: Borrador<F>): Borrador<F> {
  return borrador.filter((c) => !guardadas.some((g) => esLaMisma(c, g) && c.valor === g.valor))
}

const sonIguales = (a: Borrador<unknown>, b: Borrador<unknown>) => a.length === b.length && a.every((c) => b.includes(c))

/** El borrador de una tabla, con su "Deshacer". */
export function useBorrador<F>() {
  const [pasos, setPasos] = useState<Array<Borrador<F>>>([[]])
  const celdas = pasos[pasos.length - 1]
  return {
    celdas,
    valor: (id: string, campo: string): Valor | undefined => celdas.find((c) => esLaMisma(c, { id, campo }))?.valor,
    anotar: (cambios: ReadonlyArray<Cambio<F>>) =>
      setPasos((p) => {
        const nuevo = anotarCambios(p[p.length - 1], cambios)
        // Entrar a una celda y dejarla igual no es un paso que deshacer.
        return sonIguales(nuevo, p[p.length - 1]) ? p : [...p, nuevo]
      }),
    /** `null` si no hay nada que deshacer. */
    deshacer: pasos.length > 1 ? () => setPasos((p) => p.slice(0, -1)) : null,
    /** Queda lo que no se pudo guardar, para probar de nuevo. Lo guardado ya no se deshace. */
    guardadas: (g: Borrador<F>) => setPasos((p) => [sinLoGuardado(p[p.length - 1], g)]),
  }
}

/** Lo que manda `preciosApi.repreciar`: el precio y el costo de cada producto, juntos. */
export function preciosDelBorrador<F>(celdas: Borrador<F>): Array<{ productoId: string; precio?: number; costo?: number }> {
  const porId = new Map<string, { productoId: string; precio?: number; costo?: number }>()
  for (const { id, campo, valor } of celdas) {
    if (campo !== 'precio' && campo !== 'costo') continue
    porId.set(id, { ...porId.get(id), productoId: id, [campo]: Number(valor) })
  }
  return [...porId.values()]
}

/**
 * NO ES TODO O NADA: se dice qué quedó guardado y por qué no lo demás, que sigue
 * escrito en la tabla.
 */
export function avisarLoGuardado(guardados: number, fallidos: ReadonlyArray<{ motivo: string }>) {
  if (fallidos.length > 0) toast(`${guardados} guardados, ${fallidos.length} con problema. ${fallidos[0].motivo}`, 'error')
  else toast(guardados === 1 ? 'Cambio guardado' : `${guardados} cambios guardados`)
}
