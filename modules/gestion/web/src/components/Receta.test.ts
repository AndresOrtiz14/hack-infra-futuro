import { describe, expect, it } from 'vitest'
import { porQueNoSePuedeCostear, queHacerConLaReceta } from './Receta'

/**
 * Las dos decisiones de la receta que le costaban plata a alguien: la que
 * borraba sola la receta del plato al abrirla y guardar rápido, y la que
 * mandaba a cargar un costo que ya estaba cargado.
 *
 * Se prueban sueltas de la pantalla porque son cuentas, no pintura.
 */
describe('guardar la receta de un plato', () => {
  const fila = { insumoId: 'i1', cantidad: '1,5', unidad: '' }

  it('espera a la receta del servidor antes de tocar nada', () => {
    // Sin esto, abrir la receta y guardar rápido borraba la que ya existía: la
    // pantalla arranca vacía y vacío significa "sacarle la receta al plato".
    expect(queHacerConLaReceta({ llegoDelServidor: false, filas: [] }).accion).toBe('esperar')
  })

  it('tampoco guarda lo que se alcanzó a escribir antes de que llegara', () => {
    expect(queHacerConLaReceta({ llegoDelServidor: false, filas: [fila] }).accion).toBe('esperar')
  })

  it('borra la receta si el cocinero la dejó sin insumos a propósito', () => {
    expect(queHacerConLaReceta({ llegoDelServidor: true, filas: [] }).accion).toBe('borrar')
  })

  it('no cuenta las filas a las que no se les eligió insumo', () => {
    const vacia = { insumoId: '', cantidad: '1', unidad: '' }
    expect(queHacerConLaReceta({ llegoDelServidor: true, filas: [vacia] }).accion).toBe('borrar')
  })

  it('guarda las cantidades como número, con coma o con punto', () => {
    const plan = queHacerConLaReceta({
      llegoDelServidor: true,
      filas: [fila, { insumoId: 'i2', cantidad: '200', unidad: 'g' }],
    })
    expect(plan).toEqual({
      accion: 'guardar',
      insumos: [
        { insumoId: 'i1', cantidad: 1.5 },
        { insumoId: 'i2', cantidad: 200, unidad: 'g' },
      ],
    })
  })
})

describe('por qué no se puede decir cuánto deja', () => {
  it('cuando está todo, no dice nada', () => {
    expect(porQueNoSePuedeCostear({ insumosSinCosto: 0, insumosSinConvertir: 0 })).toBeNull()
  })

  it('manda a cargar el costo cuando lo que falta es el costo', () => {
    const mensaje = porQueNoSePuedeCostear({ insumosSinCosto: 2, insumosSinConvertir: 0 })
    expect(mensaje).toContain('falta el costo')
    expect(mensaje).toContain('Productos')
  })

  it('manda a corregir la unidad, NO a cargar el costo, cuando el problema es la unidad', () => {
    // Es el mensaje que antes decía "a 0 insumos les falta el costo": la
    // persona iba a Productos, veía el costo cargado, y volvía convencida de
    // que el sistema estaba roto.
    const mensaje = porQueNoSePuedeCostear({ insumosSinCosto: 0, insumosSinConvertir: 1 })
    expect(mensaje).toContain('unidad')
    expect(mensaje).not.toContain('costo')
  })

  it('con los dos problemas juntos habla primero de la unidad', () => {
    // El costo se carga en otra pantalla; la unidad se corrige acá mismo, en la
    // línea que se está mirando.
    expect(porQueNoSePuedeCostear({ insumosSinCosto: 1, insumosSinConvertir: 1 })).toContain(
      'unidad',
    )
  })
})
