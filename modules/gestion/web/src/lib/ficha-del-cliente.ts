import type { Cliente } from '../api/clientes'
import type { Venta } from '../api/ventas'
import { formatearRut } from './rut'

/**
 * EL EXCEL DE CLIENTES, CON LO QUE SIRVE.
 *
 * Bajaba solo el nombre, el RUT, el tipo y el estado: para llamar a la cartera
 * o para pasarle los datos de factura al contador había que abrir ficha por
 * ficha. Ahora baja el contacto, los datos de factura, el tope de fiado y las
 * notas.
 */
export const COLUMNAS_DEL_EXCEL_DE_CLIENTES: Array<{ encabezado: string; valor: (c: Cliente) => string | number }> = [
  { encabezado: 'Cliente', valor: (c) => c.nombre },
  { encabezado: 'RUT', valor: (c) => (c.rut ? formatearRut(c.rut) : '') },
  { encabezado: 'Teléfono', valor: (c) => c.telefono ?? '' },
  { encabezado: 'Correo', valor: (c) => c.email ?? '' },
  { encabezado: 'Dirección de entrega', valor: (c) => c.direccion ?? '' },
  { encabezado: 'Razón social', valor: (c) => (c.esConsumidorFinal ? '' : (c.razonSocial ?? '')) },
  { encabezado: 'Giro', valor: (c) => c.giro ?? '' },
  { encabezado: 'Dirección de factura', valor: (c) => c.direccionFiscal ?? '' },
  { encabezado: 'Comuna', valor: (c) => c.comuna ?? '' },
  { encabezado: 'Ciudad', valor: (c) => c.ciudad ?? '' },
  {
    encabezado: 'Tope de fiado',
    valor: (c) => (c.topeFiado === null || c.topeFiado === undefined ? 'sin tope' : c.topeFiado),
  },
  { encabezado: 'Notas', valor: (c) => c.notas ?? '' },
  { encabezado: 'Tipo', valor: (c) => (c.esConsumidorFinal ? 'Consumidor final' : 'Identificado') },
  { encabezado: 'Estado', valor: (c) => (c.activo ? 'activo' : 'inactivo') },
]

/**
 * Las últimas compras DE ESTE cliente, de lo que devolvió el buscador de
 * ventas (que busca por nombre o RUT y puede traer a otro con un nombre
 * parecido). Se quedan solo las suyas, de la más nueva a la más vieja, sin
 * borradores ni anuladas.
 */
export function ultimasComprasDe(ventas: Venta[], clienteId: string, cuantas = 5): Venta[] {
  return ventas
    .filter((v) => v.clienteId === clienteId && v.estado !== 'borrador' && v.estado !== 'anulada')
    .sort((a, b) => b.fecha.localeCompare(a.fecha))
    .slice(0, cuantas)
}

/**
 * CÓMO SE PIDEN LAS VENTAS DEL CLIENTE: por su id, en el servidor (29-11-2026).
 * Antes se buscaba su nombre (o su RUT) entre las últimas 50 ventas de todos,
 * y a una "María" le podían faltar compras o colarse las de otra. Un servidor
 * de antes no conoce el filtro y devuelve las últimas de todos: por eso
 * `ultimasComprasDe` sigue quedándose solo con las suyas.
 */
export function filtroDeLasUltimasCompras(cliente: Pick<Cliente, 'id'>): { clienteId: string; limite: number } {
  return { clienteId: cliente.id, limite: 50 }
}

/**
 * EL PRECIO ESPECIAL LO PONE UN ADMINISTRADOR (auditoría del 12-11-2026). El
 * tope de descuento compara la venta contra el precio pactado: con poder
 * ponerlo, el cajero se saltaba la clave del dueño. El servidor ya lo exige;
 * la ficha no le ofrece a los demás lo que el servidor les va a rechazar.
 * `null` si puede ponerlos; si no, lo que se le dice en su lugar.
 */
export function quienPonePreciosEspeciales(usuario: { esAdmin?: boolean } | null | undefined): string | null {
  return usuario?.esAdmin === true ? null : 'Los precios especiales los pone un administrador.'
}
