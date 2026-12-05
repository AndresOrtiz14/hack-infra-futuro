import { api, enElLocal, http } from './client'

export interface LineaNC {
  descripcion: string
  cantidad: number
  precioUnitario?: number
  precioUnitarioBruto?: number
  tasaIva: '19' | '0'
  productoId?: string | null
  /** La parte de la rebaja de la venta (la promoción) que le toca a lo devuelto. */
  descuento?: number
  /** 'kg', 'lt'... la misma de la venta, para que medio kilo no sea media unidad. */
  unidadMedida?: string
  /** Devolver el casco: la garantía del envase vuelve sin IVA, como se cobró. */
  garantiaEnvase?: boolean
}

export interface CrearNCInput {
  comprobanteId: string
  CodigoReferenciaSii: 'anula' | 'corrige_texto' | 'corrige_montos'
  motivo: string
  /**
   * Cómo se le devuelve la plata. 'efectivo' registra el egreso en la caja;
   * 'tarjeta' lo registra en la cuenta donde entró el cobro con tarjeta (se
   * anuló en la máquina); 'a_favor' le deja saldo en su cuenta corriente.
   * Nunca dos cosas.
   */
  formaDevolucion?: 'efectivo' | 'tarjeta' | 'a_favor'
  fecha: string
  lineas?: LineaNC[]
}

export interface NotaCredito {
  id: string
  correlativo: number
  estado: string
  fecha: string
  motivo?: string
  /** La venta que esta nota anula o corrige. */
  comprobanteId?: string
  /** Cómo se devuelve. Un backend anterior no lo manda. */
  formaDevolucion?: string
  /** Lo que le dice al SII: 1 anula, 2 corrige texto, 3 corrige montos. Un backend anterior no lo manda. */
  codRef?: number
  lineas?: {
    productoId?: string | null
    descripcion: string
    cantidad: number
    /** 'kg', 'lt'... la misma de la venta, para imprimir "0,5 kg". */
    unidadMedida?: string
    precioUnitario?: number
    precioUnitarioBruto?: number | null
    tasaIva: number
    descuento?: number
    /** Lo que suma esa línea, ya con su descuento. */
    subtotal?: number
  }[]
  /** El folio del SII, cuando la nota ya se emitió. */
  folio?: number | null
  /**
   * El local donde se hizo la devolución. Se fija al crear la nota y no cambia.
   * Un backend anterior no lo manda.
   */
  sucursalId?: string | null
  totales?: { total: number; netoGravado?: number; exento?: number; iva?: number }
  [k: string]: unknown
}

export const notasCreditoApi = {
  listar: () => http.get<NotaCredito[]>('/notas-credito'),
  /**
   * UNA NOTA CON TODO: sus líneas, sus totales y su folio. El listado no trae
   * las líneas, así que sin esto la fila no se podía abrir ni imprimir.
   */
  consultar: (id: string) => http.get<NotaCredito>(`/notas-credito/${id}`),
  /**
   * `local`: desde "Todos los locales", el local donde se hace la devolución
   * (ahí vuelve el stock y de ahí sale la plata). Parado en un local va sin él:
   * la nota queda en ese local.
   */
  crear: (input: CrearNCInput, local?: string | null) =>
    api<{ id: string }>('/notas-credito', { method: 'POST', body: JSON.stringify(input), ...enElLocal(local) }),
  /**
   * Se emite parado en el local de la nota: el servidor no la emite desde otro.
   *
   * `vuelveAlEstante` en false (29-11-2026): lo devuelto vino roto o vencido y
   * va a merma en vez de volver al stock. Sin decirlo, vuelve al estante, como
   * siempre; por eso solo se manda cuando es false.
   */
  emitir: (id: string, local?: string | null, opciones?: { vuelveAlEstante?: boolean }) =>
    api(`/notas-credito/${id}/emitir`, {
      method: 'POST',
      ...(opciones?.vuelveAlEstante === false ? { body: JSON.stringify({ vuelveAlEstante: false }) } : {}),
      ...enElLocal(local),
    }),
  /**
   * Descarta un borrador que nunca llegó a emitirse. Existía en el backend y
   * solo la pantalla de notas de débito lo ofrecía: en la de crédito, el
   * intento fallido quedaba para siempre en la lista y solo se limpiaba
   * entrando a la base de datos.
   */
  anular: (id: string) => http.post(`/notas-credito/${id}/anular`),
  /**
   * ¿Hay folios de nota de crédito para emitirla ante el SII? `true` también si
   * el negocio no emite al SII. Un backend anterior no tiene la ruta.
   */
  folios: () => http.get<{ hayFolios: boolean }>('/notas-credito/folios'),
}
