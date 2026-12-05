import { textoDelPago } from './cobro-en-maquina'

/**
 * CON QUÉ TARJETA SE PAGÓ UNA VENTA YA HECHA, para el papel reimpreso.
 *
 * El papel original decía "Débito · Visa terminada en 4242 · Autorización
 * 123456" porque lo armaba el mostrador con lo que contestó la máquina. La
 * reimpresión solo tenía el medio suelto y decía "Débito": la copia no
 * coincidía con el original, y el cliente que reclamaba un cobro no podía
 * mostrar con qué tarjeta pagó. El detalle de la venta trae ahora la tarjeta, y
 * se escribe igual que en el original (`textoDelPago`).
 *
 * `null` cuando el cobro no pasó por la máquina: ahí el papel dice el medio.
 */
export function detalleDelPagoDeLaVenta(venta: {
  medioPago?: string | null
  tarjeta?: { marca: string | null; ultimos4: string | null; autorizacion: string | null } | null
}): string | null {
  const tarjeta = venta.tarjeta
  if (tarjeta == null) return null
  const tipo = venta.medioPago === 'debito' || venta.medioPago === 'credito' || venta.medioPago === 'efectivo' ? venta.medioPago : null
  return textoDelPago({
    tarjeta: { marca: tarjeta.marca, ultimos4: tarjeta.ultimos4, tipo },
    autorizacion: tarjeta.autorizacion,
  })
}

/**
 * LO QUE DICE EL PAPEL DEL ENCARGO QUE SE RETIRA, debajo de la fecha.
 *
 * La boleta sale por el total, que es lo que vale la torta, pero el cliente
 * paga hoy solo lo que faltaba. Sin esta línea el papel decía $35.000 y el
 * cliente, que dejó $10.000 el lunes, creía que le estaban cobrando todo de
 * nuevo.
 */
export function referenciaDelEncargo(encargo: { senia: number; saldo: number }): string | null {
  if (encargo.senia <= 0) return null
  return `Encargo: abonó ${pesosEnTexto(encargo.senia)} · paga ahora ${pesosEnTexto(encargo.saldo)}`
}

function pesosEnTexto(n: number): string {
  return `$${Math.round(n).toLocaleString('es-CL')}`
}
