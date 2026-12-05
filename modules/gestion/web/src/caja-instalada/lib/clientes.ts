import type { Cliente } from '../../api/clientes'
import { buscadorDe } from '../../lib/buscar'
import { avisoDeDatosDeFactura } from '../../lib/datos-de-factura'
import { clp } from '../../lib/format'
import type { DocumentoDeLaCaja, MedioDeLaCaja } from './cobro'

/**
 * Los clientes que calzan con lo escrito: el nombre sin tildes y en cualquier
 * orden ("jose perez" encuentra a "Pérez José"), el RUT con o sin puntos, o el
 * teléfono. Sin nada escrito, todos. Igual que el buscador del mostrador.
 */
export function buscarClientes(clientes: readonly Cliente[], texto: string): Cliente[] {
  const t = texto.trim().toLowerCase()
  const activos = clientes.filter((c) => c.activo && !c.esConsumidorFinal)
  if (t === '') return activos
  const calzaElNombre = buscadorDe(activos, (c) => ({ nombre: c.nombre })).filtro(texto)
  const sinPuntos = t.replace(/\./g, '')
  const sinEspacios = t.replace(/\s/g, '')
  return activos.filter(
    (c) =>
      calzaElNombre(c) ||
      (c.rut ?? '').toLowerCase().replace(/\./g, '').includes(sinPuntos) ||
      (c.telefono ?? '').replace(/\s/g, '').includes(sinEspacios),
  )
}

/**
 * LO QUE FALTA PARA PODER COBRAR, dicho para una persona, o `null` si nada.
 *
 * El fiado es prestar la plata del dueño: exige saber a quién, y respeta el
 * tope que el dueño le puso. La factura exige un cliente con sus datos
 * tributarios completos; sin mirarlo antes, el servidor la rechazaba con el
 * cliente adelante.
 */
export function loQueFaltaParaCobrar(input: {
  medio: MedioDeLaCaja
  tipoDocumento: DocumentoDeLaCaja
  cliente: Cliente | null
  /** Lo que ya debe el cliente. */
  deuda: number
  total: number
}): string | null {
  const cliente = input.cliente !== null && !input.cliente.esConsumidorFinal ? input.cliente : null
  if (input.tipoDocumento === 'factura') {
    if (cliente === null) return 'Para facturar, elige a quién va la factura.'
    const falta = avisoDeDatosDeFactura(cliente.nombre, cliente, 'Clientes, en el sistema')
    if (falta !== null) return falta
  }
  if (input.medio === 'fiado') {
    if (cliente === null) return 'Para fiar, elige a quién se le fía.'
    const tope = cliente.topeFiado ?? null
    if (tope !== null && input.deuda + input.total > tope) {
      return `A ${cliente.nombre} se le fía hasta ${clp(tope)} y ya debe ${clp(input.deuda)}: con esta venta pasaría el tope.`
    }
  }
  return null
}
