import { describe, it, expect } from 'vitest'
import { busquedaPorElPapel, idDeBoleta } from './enlace-de-boleta'

const ID = '83251d7d-aca4-4e7f-a945-3044b4b810ab'

describe('el enlace que pega el comprador', () => {
  it('ACEPTA EL ENLACE ENTERO, que es lo que la persona copia del papel', () => {
    expect(idDeBoleta(`https://higestio.com/boleta/${ID}`)).toBe(ID)
  })

  it('acepta el código solo, para el que sabe lo que está haciendo', () => {
    expect(idDeBoleta(ID)).toBe(ID)
  })

  it('perdona los espacios de un copiado torpe', () => {
    expect(idDeBoleta(`  https://higestio.com/boleta/${ID}  `)).toBe(ID)
  })

  it('no distingue mayúsculas: dos copiados distintos llegan al mismo lugar', () => {
    expect(idDeBoleta(ID.toUpperCase())).toBe(ID)
  })

  it('devuelve null cuando no hay nada que buscar, para poder avisar bien', () => {
    expect(idDeBoleta('no tengo el papel')).toBeNull()
    expect(idDeBoleta('')).toBeNull()
    expect(idDeBoleta('https://higestio.com/boleta/')).toBeNull()
  })
})

describe('busquedaPorElPapel: la boleta con lo que trae impreso', () => {
  it('acepta los datos escritos como se leen en el papel', () => {
    expect(busquedaPorElPapel({ rut: '76.123.456-7', folio: 'N° 801', fecha: '2026-10-18', total: '$12.990' })).toEqual({
      ruta: '/publico/boletas/buscar?rut=761234567&folio=801&fecha=2026-10-18&total=12990',
    })
  })

  it('dice qué falta, en vez de buscar a medias', () => {
    expect(busquedaPorElPapel({ rut: '', folio: '801', fecha: '2026-10-18', total: '100' })).toEqual({
      error: 'Escribe el RUT del negocio, como viene arriba en tu boleta.',
    })
    expect(busquedaPorElPapel({ rut: '761234567', folio: '801', fecha: '', total: '100' })).toEqual({
      error: 'Elige el día de la compra.',
    })
    expect(busquedaPorElPapel({ rut: '761234567', folio: '801', fecha: '2026-10-18', total: '' })).toEqual({
      error: 'Escribe el total que pagaste, como viene en la boleta.',
    })
  })
})
