import { describe, expect, it } from 'vitest'
import type { Cliente } from '../api/clientes'
import type { Venta } from '../api/ventas'
import {
  COLUMNAS_DEL_EXCEL_DE_CLIENTES,
  filtroDeLasUltimasCompras,
  quienPonePreciosEspeciales,
  ultimasComprasDe,
} from './ficha-del-cliente'

const cliente: Cliente = {
  id: 'c1',
  nombre: 'Los Andes',
  rut: '76123456-0',
  esConsumidorFinal: false,
  activo: true,
  direccion: null,
  telefono: '+56 9 1234 5678',
  email: 'compras@losandes.cl',
  razonSocial: 'Comercial Los Andes SpA',
  giro: 'Oficina',
  direccionFiscal: 'Av. Providencia 1234',
  comuna: 'Providencia',
  ciudad: 'Santiago',
  notas: 'Paga a 30 días',
  topeFiado: 50000,
}

describe('el Excel de clientes', () => {
  it('baja el contacto, los datos de factura, el tope y las notas', () => {
    const encabezados = COLUMNAS_DEL_EXCEL_DE_CLIENTES.map((c) => c.encabezado)
    for (const columna of ['Teléfono', 'Correo', 'Razón social', 'Giro', 'Dirección de factura', 'Comuna', 'Notas', 'Tope de fiado']) {
      expect(encabezados).toContain(columna)
    }
    const fila = Object.fromEntries(COLUMNAS_DEL_EXCEL_DE_CLIENTES.map((c) => [c.encabezado, c.valor(cliente)]))
    expect(fila).toMatchObject({ Teléfono: '+56 9 1234 5678', Giro: 'Oficina', Notas: 'Paga a 30 días', 'Tope de fiado': 50000 })
  })
})

describe('las últimas compras de la ficha', () => {
  const venta = (id: string, clienteId: string, fecha: string, estado = 'emitida') =>
    ({ id, clienteId, fecha, estado }) as unknown as Venta

  it('solo las del cliente, de la más nueva a la más vieja, sin borradores ni anuladas', () => {
    const ventas = [
      venta('a', 'c1', '2026-10-01T10:00:00Z'),
      venta('b', 'otro', '2026-10-02T10:00:00Z'),
      venta('c', 'c1', '2026-10-03T10:00:00Z'),
      venta('d', 'c1', '2026-10-04T10:00:00Z', 'anulada'),
    ]
    expect(ultimasComprasDe(ventas, 'c1').map((v) => v.id)).toEqual(['c', 'a'])
  })

  it('se piden por el id del cliente y no por su nombre: a una "María" no le faltan compras', () => {
    expect(filtroDeLasUltimasCompras({ id: 'c1' })).toEqual({ clienteId: 'c1', limite: 50 })
  })
})

// Auditoría del 12-11-2026: el cajero le pactaba $1 a un conocido y el tope de
// descuento dejaba de mirar. El servidor ya lo rechaza; la ficha no lo ofrece.
describe('quién pone los precios especiales', () => {
  it('el administrador los pone y los quita', () => {
    expect(quienPonePreciosEspeciales({ esAdmin: true })).toBeNull()
  })

  it('a los demás se les dice quién los pone, en vez de ofrecerles lo que el servidor les rechaza', () => {
    expect(quienPonePreciosEspeciales({ esAdmin: false })).toBe('Los precios especiales los pone un administrador.')
    expect(quienPonePreciosEspeciales(null)).toBe('Los precios especiales los pone un administrador.')
  })
})
