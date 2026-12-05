import { describe, expect, it } from 'vitest'
import {
  conCascoSiHayEnvases,
  envaseAlCambiar,
  moverElEnvase,
  renglonDelEnvase,
  sinSuEnvase,
  type RenglonConEnvase,
} from './envase-retornable'

const cerveza = { nombre: 'Cerveza retornable 1 L', tasaIva: '19' as const, depositoEnvase: 300 }
const bebida = (cantidad: number): RenglonConEnvase => ({
  id: 'b1',
  productoId: 'cerveza',
  descripcion: cerveza.nombre,
  precio: 1500,
  tasaIva: '19',
  cantidad,
  descuento: 0,
  unidad: 'un',
})

describe('el casco en su propio renglón', () => {
  it('una caja de 24 botellas son 24 cascos, aparte, sin producto (no tiene stock) y sin IVA (es garantía)', () => {
    expect(renglonDelEnvase(cerveza, 'b1', 24)).toEqual({
      id: 'b1-envase',
      productoId: null,
      descripcion: 'Envase en garantía (Cerveza retornable 1 L)',
      precio: 300,
      // La cerveza va al 19%, el casco no: la garantía del envase no es una venta.
      tasaIva: '0',
      cantidad: 24,
      descuento: 0,
      unidad: 'un',
      envaseDe: 'b1',
    })
  })

  it('sin valor de casco no hay renglón', () => {
    expect(renglonDelEnvase({ ...cerveza, depositoEnvase: null }, 'b1', 2)).toBeNull()
    expect(renglonDelEnvase({ ...cerveza, depositoEnvase: undefined }, 'b1', 2)).toBeNull()
  })

  it('la bebida sube o baja y el casco la sigue; si el cliente trajo algunos, se respeta', () => {
    const cuenta = [bebida(3), { ...(renglonDelEnvase(cerveza, 'b1', 3) as RenglonConEnvase), cantidad: 1 }]
    // Trajo dos vacíos: el casco quedó en 1. Lleva una más: el casco sube a 2.
    expect(moverElEnvase(cuenta, 'b1', 1)[1].cantidad).toBe(2)
    // Devuelve una: el casco baja a 0 y desaparece.
    expect(moverElEnvase(cuenta, 'b1', -1)).toHaveLength(1)
  })

  it('si el casco se quitó y lleva más, se cobran solo los de las que se suman', () => {
    const cuenta = envaseAlCambiar([bebida(4)], 'b1', cerveza, 2)
    expect(cuenta.map((r) => [r.id, r.cantidad])).toEqual([
      ['b1', 4],
      ['b1-envase', 2],
    ])
    // Bajar la cantidad sin casco no inventa nada.
    expect(envaseAlCambiar([bebida(4)], 'b1', cerveza, -1)).toHaveLength(1)
  })

  it('al quitar la bebida se va su casco', () => {
    const cuenta = [bebida(2), renglonDelEnvase(cerveza, 'b1', 2) as RenglonConEnvase]
    expect(sinSuEnvase(cuenta.filter((r) => r.id !== 'b1'), 'b1')).toEqual([])
  })
})

describe('el casco solo con Envases encendido (24-10-2026)', () => {
  it('con Envases apagado (o fuera del plan) la bebida no trae su casco', () => {
    expect(renglonDelEnvase(conCascoSiHayEnvases(cerveza, ['ventas']), 'b1', 2)).toBeNull()
  })

  it('con Envases encendido, el casco entra como siempre', () => {
    expect(renglonDelEnvase(conCascoSiHayEnvases(cerveza, ['ventas', 'envases_retornables']), 'b1', 2)?.precio).toBe(300)
  })

  it('subir la cantidad tampoco agrega el casco con Envases apagado', () => {
    expect(envaseAlCambiar([bebida(1)], 'b1', conCascoSiHayEnvases(cerveza, ['ventas']), 1)).toHaveLength(1)
  })
})
