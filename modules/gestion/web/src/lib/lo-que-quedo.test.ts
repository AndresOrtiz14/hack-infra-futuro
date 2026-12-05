import { describe, expect, it } from 'vitest'
import { loQueQuedoEnPalabras, primerDiaDelMes } from './lo-que-quedo'

const base = {
  desde: '2026-10-01',
  hasta: '2026-10-19',
  ventasNetas: 1_000_000,
  costoDeLoVendido: 700_000,
  gastos: 150_000,
  gastosGenerales: 0,
  loQueQuedo: 150_000,
  productosSinCosto: 0,
  vendidoSinCosto: 0,
}

describe('loQueQuedoEnPalabras', () => {
  it('dice cuánto quedó y la cuenta completa, con la mercadería restada', () => {
    const p = loQueQuedoEnPalabras(base)
    expect(p.titulo).toBe('Te quedaron')
    expect(p.monto).toBe(150_000)
    expect(p.cuenta.map((c) => c.monto)).toEqual([1_000_000, -700_000, -150_000])
    expect(p.avisoSinCosto).toBeNull()
  })

  /**
   * UNA SOLA CIFRA DE GASTO (28-11-2026). El servidor resta los gastos sin el
   * IVA de su factura desde el 24-10, pero el rótulo seguía diciendo "con IVA
   * si tenían factura": el dueño leía un número y le decían que era otro.
   */
  it('dice que los gastos se restan sin el IVA de sus facturas, que es lo que hace el servidor', () => {
    const p = loQueQuedoEnPalabras(base)
    expect(p.cuenta[2].texto).toBe('Menos los gastos, sin el IVA de sus facturas')
    expect(p.cuenta[2].texto).not.toContain('con IVA')
  })

  /**
   * LO QUE SE PERDIÓ Y LAS RECARGAS (28-11-2026). En la prueba del 28-11 el
   * conteo encontró $2.197 de faltantes y la cuenta no los nombraba: el número
   * de abajo no salía de las líneas de arriba.
   */
  it('nombra la merma, lo que faltó al contar y la comisión de las recargas, y la cuenta suma lo que dice', () => {
    const r = {
      ...base,
      ventasNetas: 31_286,
      costoDeLoVendido: 23_617,
      gastos: 2_500,
      merma: 0,
      faltoAlContar: 2_197,
      comisionDeServicios: 300,
      loQueQuedo: 31_286 + 300 - 23_617 - 2_197 - 2_500,
    }
    const p = loQueQuedoEnPalabras(r)
    expect(p.cuenta).toEqual([
      { texto: 'Ventas sin IVA', monto: 31_286 },
      { texto: 'Más la comisión de las recargas y pagos de cuentas', monto: 300 },
      { texto: 'Menos lo que te costó la mercadería', monto: -23_617 },
      { texto: 'Menos lo que faltó al contar el stock, al costo', monto: -2_197 },
      { texto: 'Menos los gastos, sin el IVA de sus facturas', monto: -2_500 },
    ])
    // Las líneas suman el resultado: nada queda escondido.
    expect(p.cuenta.reduce((s, c) => s + c.monto, 0)).toBe(r.loQueQuedo)
    expect(p.monto).toBe(3_272)
  })

  it('con un servidor de antes, sin las partes nuevas, la cuenta es la de siempre', () => {
    expect(loQueQuedoEnPalabras(base).cuenta).toHaveLength(3)
  })

  /**
   * LA MERCADERÍA ANOTADA EN GASTOS (28-11-2026). Ya no se resta dos veces; se
   * dice por qué y dónde se anota, para que el dueño no la busque en la cuenta.
   */
  it('si se anotó mercadería en Gastos, dice que no se resta y manda a Compras', () => {
    expect(loQueQuedoEnPalabras(base).avisoMercaderia).toBeNull()
    const aviso = loQueQuedoEnPalabras({ ...base, gastosDeMercaderia: 40_000 }).avisoMercaderia
    expect(aviso).toContain('$40.000')
    expect(aviso).toContain('no se resta')
    expect(aviso).toContain('Compras')
  })

  it('si se perdió plata lo dice con esas palabras y el monto en positivo', () => {
    const p = loQueQuedoEnPalabras({ ...base, loQueQuedo: -50_000 })
    expect(p.titulo).toBe('Perdiste')
    expect(p.monto).toBe(50_000)
    expect(p.gano).toBe(false)
  })

  it('avisa cuántos productos vendidos no tienen costo y qué hacer', () => {
    expect(loQueQuedoEnPalabras({ ...base, productosSinCosto: 1 }).avisoSinCosto).toBe(
      '1 producto vendido no tiene costo, así que en verdad te quedó menos. Ponle el costo en Productos.',
    )
    expect(loQueQuedoEnPalabras({ ...base, productosSinCosto: 12 }).avisoSinCosto).toContain('12 productos vendidos no tienen costo')
  })
})

describe('primerDiaDelMes', () => {
  it('el día 1 del mes de hoy, en la hora de acá', () => {
    expect(primerDiaDelMes(new Date(2026, 9, 19, 23, 30))).toBe('2026-10-01')
  })
})
