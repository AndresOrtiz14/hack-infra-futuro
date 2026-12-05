import { describe, expect, it } from 'vitest'
import { mensajeSinVentas } from './sin-ventas'

describe('el cartel de cuando no hay nada que mostrar', () => {
  it('sin buscador, habla del período', () => {
    expect(mensajeSinVentas('', 'ventas')).toBe('No hay ventas en este período.')
    expect(mensajeSinVentas('   ', 'boletas')).toBe('No hay boletas en este período.')
  })

  // El cartel viejo culpaba al período de algo que era del buscador, y encima
  // sobre una boleta que existía: la búsqueda solo miraba las 100 cargadas.
  it('con algo escrito, dice que no encontró ESO y no que el período esté vacío', () => {
    const m = mensajeSinVentas('17', 'ventas')

    expect(m).toContain('"17"')
    expect(m).not.toBe('No hay ventas en este período.')
    // Y ofrece la salida, que es lo que falta cuando alguien se queda mirando
    // una pantalla vacía.
    expect(m).toContain('rango de fechas')
  })

  it('el texto se muestra recortado, como se buscó', () => {
    expect(mensajeSinVentas('  Jamón  ', 'ventas')).toContain('"Jamón"')
  })

  // Si el negocio les cambió el nombre a sus ventas, un cartel que hable de
  // otra cosa justo cuando la persona no está encontrando lo que
  // busca se lee como si fuera de otro sistema.
  it('habla en el vocabulario del negocio, como el resto de la pantalla', () => {
    expect(mensajeSinVentas('17', 'boletas', 'boleta')).toContain('ninguna boleta')
    // Sin decirle nada, sigue siendo una venta: el que no pasa el vocabulario
    // no se lleva una frase rota.
    expect(mensajeSinVentas('17', 'ventas')).toContain('ninguna venta')
  })

  // La UI se le habla de tú a la chilena, no de vos. "Probá" es rioplatense y
  // se había colado justo en la frase que más se va a leer, que es la del que
  // no encontró lo que buscaba.
  it('tutea a la chilena y no vosea', () => {
    const m = mensajeSinVentas('17', 'ventas')

    expect(m).toContain('Prueba con otro número')
    expect(m).not.toMatch(/Probá|Buscá|Cambiá|Mirá|Fijate/)
  })
})
