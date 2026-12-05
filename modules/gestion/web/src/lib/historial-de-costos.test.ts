import { describe, expect, it } from 'vitest'
import { lecturaDelCambioDeCosto, type CambioDeCosto } from './historial-de-costos'

/** De dónde salió el costo, en la ficha del producto (revisión del 28-11-2026, #115). */
describe('cómo se lee un cambio de costo', () => {
  const compra = (otro: Partial<CambioDeCosto> = {}): CambioDeCosto => ({
    fecha: '2026-11-24T15:30:00.000Z',
    antes: 800,
    despues: 850,
    origen: 'compra',
    compra: { id: 'f1', numero: '7788', tipoDocumento: 'factura', fecha: '2026-11-24', proveedor: 'Distribuidora Martes' },
    ...otro,
  })

  it('el que movió una compra dice de cuánto a cuánto y qué factura fue', () => {
    expect(lecturaDelCambioDeCosto(compra())).toMatchObject({
      deCuanto: 'De $800 a $850',
      porQue: 'Por la factura N° 7788 de Distribuidora Martes, del 24-11-2026',
    })
  })

  it('la primera vez no tiene un antes', () => {
    expect(lecturaDelCambioDeCosto(compra({ antes: null })).deCuanto).toBe('Quedó en $850')
  })

  it('la boleta, la compra sin papel y la nota de crédito se nombran como son', () => {
    const conPapel = (tipoDocumento: string, origen = 'compra') =>
      lecturaDelCambioDeCosto(compra({ origen, compra: { id: 'f', numero: '12', tipoDocumento, fecha: '', proveedor: null } })).porQue
    expect(conPapel('boleta')).toBe('Por la boleta N° 12')
    expect(conPapel('sin_documento')).toBe('Por la compra sin documento')
    expect(conPapel('nota_credito', 'nota_credito')).toBe('Por la nota de crédito N° 12')
  })

  it('lo que no fue una compra dice de dónde vino', () => {
    const sinCompra = (origen: string) => lecturaDelCambioDeCosto(compra({ origen, compra: null })).porQue
    expect(sinCompra('manual')).toBe('Lo cambiaron a mano')
    expect(sinCompra('importacion')).toBe('Por la planilla de productos')
    expect(sinCompra('receta')).toBe('Lo calculó la receta')
    expect(sinCompra('anulacion')).toBe('Se anuló la compra que lo había cambiado')
  })
})
