import { describe, expect, it } from 'vitest'
import { esCategoriaDeMercaderia, LA_MERCADERIA_VA_EN_COMPRAS, QUE_SE_ANOTA_EN_GASTOS } from './gasto-de-mercaderia'
import { DESTINOS_DE_LA_PLATA } from './sacar-plata'

describe('La mercadería no se anota como gasto (28-11-2026)', () => {
  it('reconoce la categoría con la que nace el negocio, con o sin tilde', () => {
    expect(esCategoriaDeMercaderia('Mercadería')).toBe(true)
    expect(esCategoriaDeMercaderia(' mercaderias ')).toBe(true)
    expect(esCategoriaDeMercaderia('MERCADERIA')).toBe(true)
  })

  it('el flete y lo demás siguen siendo gastos', () => {
    expect(esCategoriaDeMercaderia('Transporte de mercadería')).toBe(false)
    expect(esCategoriaDeMercaderia('Luz y agua')).toBe(false)
    expect(esCategoriaDeMercaderia(null)).toBe(false)
  })

  /**
   * La pantalla decía "La luz, el arriendo, la mercadería que pagaste: anótalo
   * acá", y la mercadería se restaba dos veces en Lo que quedó.
   */
  it('Gastos ya no invita a anotar la mercadería, y la manda a Compras', () => {
    expect(QUE_SE_ANOTA_EN_GASTOS).not.toContain('la mercadería que pagaste')
    expect(QUE_SE_ANOTA_EN_GASTOS).toContain('Compras')
    expect(LA_MERCADERIA_VA_EN_COMPRAS).toContain('Compras')
  })

  it('sacar del cajón para un gasto no pone la mercadería de ejemplo', () => {
    const gasto = DESTINOS_DE_LA_PLATA.find((d) => d.id === 'gasto')
    expect(gasto?.detalle).not.toMatch(/mercader/i)
  })
})
