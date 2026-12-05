import { describe, expect, it } from 'vitest'
import { RespuestaConError } from '../api/errores'
import {
  laPreguntaDelPrecio,
  motivoDelPrecioFueraDeRango,
  precioPorConfirmar,
  precioPorConfirmarDelServidor,
} from './precio-fuera-de-rango'

const gravado = { costo: null, tasaIva: '19' }

describe('Un precio fuera de rango (la misma regla del servidor)', () => {
  it('el monto pegado detrás del viejo se pregunta: $229.002.290 cuando era $22.900', () => {
    expect(motivoDelPrecioFueraDeRango({ ...gravado, precioNuevo: 229_002_290, precioAnterior: 22_900 })).toBe(
      'mucho-mas-que-antes',
    )
  })

  it('más de 3 veces el de antes se pregunta; 3 veces justas no', () => {
    expect(motivoDelPrecioFueraDeRango({ ...gravado, precioNuevo: 3001, precioAnterior: 1000 })).toBe(
      'mucho-mas-que-antes',
    )
    expect(motivoDelPrecioFueraDeRango({ ...gravado, precioNuevo: 3000, precioAnterior: 1000 })).toBeNull()
  })

  it('menos de un tercio del de antes se pregunta: el cero que faltó', () => {
    expect(motivoDelPrecioFueraDeRango({ ...gravado, precioNuevo: 229, precioAnterior: 2290 })).toBe(
      'mucho-menos-que-antes',
    )
    // 334 × 3 = 1002, que no es menos que 1000.
    expect(motivoDelPrecioFueraDeRango({ ...gravado, precioNuevo: 334, precioAnterior: 1000 })).toBeNull()
  })

  it('el pan nuevo a $22.900 con costo $1.500 deja 1183%: se pregunta', () => {
    expect(
      motivoDelPrecioFueraDeRango({ precioNuevo: 22_900, precioAnterior: null, costo: 1500, tasaIva: '19' }),
    ).toBe('margen-muy-alto')
  })

  it('el margen se mide sin IVA, igual que en el resto del sistema', () => {
    // $4.760 son $4.000 netos: con costo $1.000 deja 300% justo, que no pasa de 300.
    expect(
      motivoDelPrecioFueraDeRango({ precioNuevo: 4760, precioAnterior: null, costo: 1000, tasaIva: '19' }),
    ).toBeNull()
    // El mismo precio exento no descuenta nada: deja 376%.
    expect(
      motivoDelPrecioFueraDeRango({ precioNuevo: 4760, precioAnterior: null, costo: 1000, tasaIva: '0' }),
    ).toBe('margen-muy-alto')
  })

  it('el salto contra el precio de antes gana sobre el margen', () => {
    expect(
      motivoDelPrecioFueraDeRango({ precioNuevo: 22_900, precioAnterior: 2290, costo: 1500, tasaIva: '19' }),
    ).toBe('mucho-mas-que-antes')
  })

  it('dentro del rango, se mira el margen igual', () => {
    expect(
      motivoDelPrecioFueraDeRango({ precioNuevo: 5000, precioAnterior: 4000, costo: 900, tasaIva: '19' }),
    ).toBe('margen-muy-alto')
  })

  it('sin costo cargado o con costo cero no hay margen que revisar', () => {
    expect(motivoDelPrecioFueraDeRango({ precioNuevo: 99_000, precioAnterior: null, costo: null, tasaIva: '19' })).toBeNull()
    expect(motivoDelPrecioFueraDeRango({ precioNuevo: 99_000, precioAnterior: null, costo: 0, tasaIva: '19' })).toBeNull()
  })

  it('un precio en cero o igual al de antes nunca se pregunta', () => {
    expect(motivoDelPrecioFueraDeRango({ precioNuevo: 0, precioAnterior: 22_900, costo: 1500, tasaIva: '19' })).toBeNull()
    expect(
      motivoDelPrecioFueraDeRango({ precioNuevo: 22_900, precioAnterior: 22_900, costo: 1500, tasaIva: '19' }),
    ).toBeNull()
  })

  it('un precio anterior en cero no cuenta como precio de antes', () => {
    expect(motivoDelPrecioFueraDeRango({ ...gravado, precioNuevo: 5000, precioAnterior: 0 })).toBeNull()
  })

  it('lo que se puede guardar sin preguntar devuelve null', () => {
    expect(precioPorConfirmar({ ...gravado, precioNuevo: 2490, precioAnterior: 2290 })).toBeNull()
    expect(precioPorConfirmar({ ...gravado, precioNuevo: 229_002_290, precioAnterior: 22_900 })).toMatchObject({
      motivo: 'mucho-mas-que-antes',
      precioNuevo: 229_002_290,
    })
  })
})

describe('La pregunta, con los números a la vista', () => {
  it('contra el precio de antes', () => {
    expect(
      laPreguntaDelPrecio({ ...gravado, precioNuevo: 229_002_290, precioAnterior: 22_900, motivo: 'mucho-mas-que-antes' }),
    ).toBe('¿$229.002.290? Antes era $22.900.')
    expect(
      laPreguntaDelPrecio({ ...gravado, precioNuevo: 229, precioAnterior: 2290, motivo: 'mucho-menos-que-antes' }),
    ).toBe('¿$229? Antes era $2.290.')
  })

  it('con el margen, cuando es un producto nuevo', () => {
    expect(
      laPreguntaDelPrecio({ precioNuevo: 22_900, precioAnterior: null, costo: 1500, tasaIva: '19', motivo: 'margen-muy-alto' }),
    ).toBe('¿$22.900? Con un costo de $1.500, el margen queda en 1183%.')
  })
})

describe('Cuando el que pregunta es el servidor (409 PRECIO_FUERA_DE_RANGO)', () => {
  const conflicto = (cuerpo: Record<string, unknown>) => new RespuestaConError('El precio está fuera de rango', 409, cuerpo)

  it('se pregunta con los números que mandó el servidor', () => {
    const e = conflicto({
      code: 'PRECIO_FUERA_DE_RANGO',
      precioNuevo: 229_002_290,
      precioAnterior: 22_900,
      costo: null,
      motivo: 'mucho-mas-que-antes',
    })
    expect(precioPorConfirmarDelServidor(e, '19')).toEqual({
      precioNuevo: 229_002_290,
      precioAnterior: 22_900,
      costo: null,
      tasaIva: '19',
      motivo: 'mucho-mas-que-antes',
    })
  })

  it('otro 409, otro status o un cuerpo sin números no es esta pregunta', () => {
    expect(precioPorConfirmarDelServidor(conflicto({ code: 'CODIGO_DUPLICADO' }), '19')).toBeNull()
    expect(
      precioPorConfirmarDelServidor(
        new RespuestaConError('no', 400, { code: 'PRECIO_FUERA_DE_RANGO', precioNuevo: 1, motivo: 'margen-muy-alto' }),
        '19',
      ),
    ).toBeNull()
    expect(precioPorConfirmarDelServidor(conflicto({ code: 'PRECIO_FUERA_DE_RANGO', motivo: 'otro' }), '19')).toBeNull()
    expect(precioPorConfirmarDelServidor(new Error('se cortó'), '19')).toBeNull()
  })
})
