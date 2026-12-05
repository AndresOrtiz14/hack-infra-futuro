import { describe, expect, it } from 'vitest'
import { altaDelCliente, sePuedeGuardarElCliente } from './cliente-nuevo'

/**
 * FIARLE A UN VECINO NUEVO DESDE VENDER (#9 de la lista del 29-11-2026). Antes
 * eran 12 toques: ir a Clientes, crearlo, volver y buscarlo. Ahora el alta se
 * hace ahí mismo con el nombre y el teléfono, con el mismo armado que la
 * pantalla de Clientes.
 */
describe('el alta de un cliente', () => {
  it('desde Vender, con nombre y teléfono, viaja solo eso', () => {
    expect(altaDelCliente({ nombre: ' Rosa del pasaje ', telefono: ' +56 9 1234 5678 ' })).toEqual({
      nombre: 'Rosa del pasaje',
      rut: undefined,
      contacto: { telefono: '+56 9 1234 5678', email: null },
    })
  })

  it('sin teléfono no se inventa un contacto', () => {
    expect(altaDelCliente({ nombre: 'Don Lucho' })).toEqual({ nombre: 'Don Lucho', rut: undefined, contacto: undefined })
  })

  it('desde Clientes, con RUT, notas y factura, como siempre', () => {
    expect(
      altaDelCliente({
        nombre: 'Comercial Los Andes',
        rut: '12.345.678-5',
        notas: ' paga a 30 días ',
        factura: { razonSocial: 'Comercial Los Andes SpA', giro: 'Comercio', direccion: '', comuna: 'Concepción', ciudad: '' },
      }),
    ).toEqual({
      nombre: 'Comercial Los Andes',
      rut: '12345678-5',
      contacto: undefined,
      notas: 'paga a 30 días',
      razonSocial: 'Comercial Los Andes SpA',
      giro: 'Comercio',
      comuna: 'Concepción',
    })
  })

  it('se guarda con un nombre de dos letras o más', () => {
    expect(sePuedeGuardarElCliente({ nombre: ' R ' })).toBe(false)
    expect(sePuedeGuardarElCliente({ nombre: 'Ro' })).toBe(true)
  })
})
