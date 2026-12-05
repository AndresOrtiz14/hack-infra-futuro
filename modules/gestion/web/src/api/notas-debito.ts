import { api, enElLocal, http } from './client'
import type { MedioPago, RegistrarCobroInput } from './caja'

/**
 * LA NOTA DE DÉBITO: cobrar de más sobre un documento ya emitido.
 *
 * Es el reverso de la nota de crédito. Se usa cuando la venta salió por menos
 * de lo que correspondía: un interés por mora, un flete que no se había
 * cargado, un precio mal puesto que el cliente aceptó corregir. NO tiene tope,
 * a diferencia de la de crédito: no se está devolviendo plata de una venta, se
 * está cobrando algo nuevo sobre ella.
 */
export interface LineaND {
  descripcion: string
  cantidad: number
  /** Precio final, con IVA incluido, que es como se cobra en el mostrador. */
  precioUnitarioBruto: number
  tasaIva: '19' | '0'
  productoId?: string | null
}

export interface CrearNDInput {
  comprobanteId: string
  /** Qué corrige. 'corrige_montos' es el caso normal de un recargo. */
  CodigoReferenciaSii: 'anula' | 'corrige_texto' | 'corrige_montos'
  motivo: string
  fecha: string
  lineas?: LineaND[]
}

export interface NotaDebito {
  id: string
  correlativo: number | null
  estado: string
  fecha: string
  motivo?: string
  comprobanteId?: string
  /** 1 anula, 2 corrige el texto, 3 corrige los montos. Un backend anterior no lo manda. */
  codRef?: number
  folio?: number | null
  totales?: { total: number; netoGravado?: number; exento?: number; iva?: number }
  lineas?: {
    descripcion: string
    cantidad: number
    unidadMedida?: string
    precioUnitario?: number
    precioUnitarioBruto?: number | null
    descuento?: number
    subtotal?: number
  }[]
  /**
   * El local donde se hizo la nota: ahí se emite. En "Todos los locales" la
   * lista lo nombra y el borrador se emite parado en él. Un backend anterior
   * no lo manda.
   */
  sucursalId?: string | null
  [k: string]: unknown
}

export const notasDebitoApi = {
  listar: () => http.get<NotaDebito[]>('/notas-debito'),
  consultar: (id: string) => http.get<NotaDebito>(`/notas-debito/${id}`),
  /**
   * `local`: desde "Todos los locales", el local donde se hace la nota. Parado
   * en un local va sin él: la nota queda en ese local. Igual que las de crédito.
   */
  crear: (input: CrearNDInput, local?: string | null) =>
    api<{ id: string }>('/notas-debito', { method: 'POST', body: JSON.stringify(input), ...enElLocal(local) }),
  /** Se emite parado en el local de la nota: el servidor no la emite desde otro. */
  emitir: (id: string, local?: string | null) => api(`/notas-debito/${id}/emitir`, { method: 'POST', ...enElLocal(local) }),
  /** Descarta un borrador que nunca llegó a emitirse. */
  anular: (id: string) => http.post(`/notas-debito/${id}/anular`),
  /**
   * Cobra la nota contra ella misma, en el local de la nota (ver `cobroDeLaNota`).
   * Sin local va al local activo, como cualquier cobro.
   */
  cobrar: (cobro: RegistrarCobroInput, local?: string | null) =>
    api<{ id: string; total: number }>('/cobros', {
      method: 'POST',
      body: JSON.stringify(cobro),
      tiempoMaximoMs: 30_000,
      ...enElLocal(local),
    }),
}

/**
 * LA NOTA DE DÉBITO SOBRE UNA VENTA AL CONTADO SE COBRA AL EMITIRLA (24-10-2026).
 *
 * Salía sin anotar nada: no sumaba deuda y tampoco se podía cobrar, así que el
 * SII recibía el IVA y la plata no entraba. El dueño decidió que al que pagó al
 * contado no se le suma deuda: se le cobra en ese momento, con el medio que
 * elija, y entra a la caja como cualquier cobro. La fiada sigue sumándose a lo
 * que debe. Si no se sabe cómo se pagó la venta (un servidor de antes), no se
 * cobra: la nota queda en su libreta, a la vista.
 */
export function seCobraAlEmitir(venta: { formaPago?: string } | null | undefined): boolean {
  return venta?.formaPago !== undefined && venta.formaPago !== 'credito'
}

/** El cobro de la nota: contra la nota misma, con una clave por nota para que el reintento no cobre dos veces. */
export function cobroDeLaNota(datos: {
  notaId: string
  clienteId: string
  total: number
  medioPago: MedioPago
  ahora?: Date
}): RegistrarCobroInput {
  return {
    claveIdempotencia: `nd:${datos.notaId}:cobro`,
    clienteId: datos.clienteId,
    fecha: (datos.ahora ?? new Date()).toISOString(),
    medioPago: datos.medioPago,
    imputaciones: [{ ventaId: datos.notaId, monto: datos.total, saldoPendiente: datos.total }],
  }
}
