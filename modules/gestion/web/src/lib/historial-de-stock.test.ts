import { describe, expect, it } from 'vitest'
import { lecturaDelMovimiento, MOVIMIENTOS_POR_TRAMO, hayMasAtras, juntarTramos } from './historial-de-stock'

const mov = (tipo: string, motivo: string, cantidad: number, cantidadResultante: number) => ({
  tipo,
  motivo,
  cantidad,
  cantidadResultante,
})

describe('El historial de stock', () => {
  it('recontar de 123 a 20 es una baja, no una entrada de 103', () => {
    const antes = mov('entrada', 'compra', 123, 123)
    const reconteo = mov('ajuste', 'ajuste_manual', 103, 20)
    expect(lecturaDelMovimiento(reconteo, antes)).toEqual({ titulo: 'Recontado', signo: '−', tono: 'error' })
  })

  it('recontar de 35 a 3,5 baja aunque no se vea lo de antes: no puede haber tenido -28', () => {
    expect(lecturaDelMovimiento(mov('ajuste', 'ajuste_manual', 31.5, 3.5)).signo).toBe('−')
  })

  it('recontar hacia arriba sí es una subida', () => {
    const antes = mov('salida', 'venta', 1, 8)
    expect(lecturaDelMovimiento(mov('ajuste', 'ajuste_manual', 4, 12), antes)).toEqual({
      titulo: 'Recontado',
      signo: '+',
      tono: 'ok',
    })
  })

  it('recontar después de quedar en negativo por ventas es una subida', () => {
    // La venta sí puede dejar el stock bajo cero: de -5 a 3 se guarda "8, quedó 3".
    const antes = mov('salida', 'venta', 7, -5)
    expect(lecturaDelMovimiento(mov('ajuste', 'ajuste_manual', 8, 3), antes)).toEqual({
      titulo: 'Recontado',
      signo: '+',
      tono: 'ok',
    })
  })

  it('en "Todos los locales" lo anterior puede ser de otro local: sin signo si no calza', () => {
    const deOtroLocal = mov('salida', 'venta', 1, -2)
    expect(lecturaDelMovimiento(mov('ajuste', 'ajuste_manual', 8, 3), deOtroLocal).signo).toBe('')
  })

  it('si no se sabe hacia dónde fue, va sin signo antes que con uno falso', () => {
    expect(lecturaDelMovimiento(mov('ajuste', 'ajuste_manual', 4, 12)).signo).toBe('')
  })

  it('la merma no se llama igual que un reconteo', () => {
    const merma = lecturaDelMovimiento(mov('salida', 'merma', 2, 10))
    const reconto = lecturaDelMovimiento(mov('ajuste', 'ajuste_manual', 2, 10), mov('entrada', 'compra', 12, 12))
    expect(merma.titulo).not.toBe(reconto.titulo)
    expect(merma).toEqual({ titulo: 'Merma', signo: '−', tono: 'error' })
  })

  it('la salida a mano (las viejas de "Salió" y la merma sin módulo) se lee "Merma", como el botón', () => {
    expect(lecturaDelMovimiento(mov('salida', 'ajuste_manual', 2, 10))).toEqual({
      titulo: 'Merma',
      signo: '−',
      tono: 'error',
    })
  })

  it('lo de la receta y la producción no sale con el código del servidor', () => {
    expect(lecturaDelMovimiento(mov('entrada', 'produccion', 40, 40)).titulo).toBe('Producción')
    expect(lecturaDelMovimiento(mov('salida', 'receta', 0.2, 3)).titulo).toBe('Insumos de receta')
  })

  it('la venta y la compra se leen como siempre', () => {
    expect(lecturaDelMovimiento(mov('salida', 'venta', 1, 9))).toEqual({ titulo: 'Venta', signo: '−', tono: 'error' })
    expect(lecturaDelMovimiento(mov('entrada', 'compra', 6, 15))).toEqual({
      titulo: 'Llegó mercadería',
      signo: '+',
      tono: 'ok',
    })
  })

  it('anular una compra se lee como la salida de esa compra, no con el código', () => {
    expect(lecturaDelMovimiento(mov('salida', 'anulacion_compra', 120, 5))).toEqual({
      titulo: 'Compra anulada',
      signo: '−',
      tono: 'error',
    })
  })
})

/** El historial de a tramos (revisión del 28-11-2026, #118). */
describe('el historial de a tramos', () => {
  it('junta los tramos sin repetir el que quedó en el borde', () => {
    const tramo1 = [{ id: 'a' }, { id: 'b' }]
    const tramo2 = [{ id: 'b' }, { id: 'c' }]
    expect(juntarTramos(tramo1, tramo2).map((m) => m.id)).toEqual(['a', 'b', 'c'])
  })

  it('ofrece ver más atrás solo si el tramo vino lleno', () => {
    expect(hayMasAtras(MOVIMIENTOS_POR_TRAMO)).toBe(true)
    expect(hayMasAtras(37)).toBe(false)
    // Un servidor de antes manda todo de una: no hay nada más que pedir.
    expect(hayMasAtras(1500)).toBe(false)
  })
})
