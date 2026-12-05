import { http } from './client'

export interface ParadaRuta {
  pedidoId: string
  orden: number
  estado: 'por_entregar' | 'entregada' | 'no_estaba' | 'rechazo'
  notas: string | null
  /** Lo que cobró en la puerta. `null` = quedó fiado o no entregó. */
  cobrado: number | null
  medioPago: string | null
  /** Los cajones que dejó ahí y los vacíos que trajo de vuelta. */
  envasesDejados: number
  envasesRecuperados: number
}

/** Cuántos envases tiene cada cliente en su poder. */
export interface EnvasesDeCliente {
  clienteId: string
  nombre: string
  dejados: number
  recuperados: number
  /** Los que todavía tiene. Negativo = devolvió más de los que recibió. */
  enSuPoder: number
}

export interface Ruta {
  id: string
  nombre: string
  fecha: string
  estado: 'armada' | 'en_calle' | 'cerrada'
  repartidorId: string | null
  /** Cuántas paradas quedan por hacer. */
  pendientes: number
  paradas: ParadaRuta[]
  /** Lo que trae el camión, separado por medio de pago. */
  cobradoPorMedio: Array<{ medioPago: string; monto: number }>
  /** Todo lo cobrado en la calle, sin separar. */
  totalCobrado: number
  /** Cuántos envases quedaron afuera en esta vuelta. */
  envasesEnLaCalle: number
}

/** Lo que el camión rinde al volver. */
export interface RendicionDeRuta {
  entregadas: number
  rechazos: number
  noEstaba: number
  cobradoPorMedio: Array<{ medioPago: string; monto: number }>
  total: number
}

export const rutasApi = {
  delDia: (fecha: string) => http.get<Ruta[]>(`/rutas?fecha=${encodeURIComponent(fecha)}`),
  /** Los pedidos van EN EL ORDEN en que se entregan: lo decide quien conoce el barrio. */
  armar: (body: { nombre: string; fecha: string; pedidoIds: string[] }) =>
    http.post<{ id: string }>('/rutas', body),
  /**
   * Marca cómo terminó la parada, y con cuánto cobró si cobró.
   *
   * La plata NO entra a la caja acá: queda anotada hasta que el camión vuelve y
   * rinde, porque hasta entonces está en el bolsillo del repartidor.
   */
  marcar: (
    rutaId: string,
    pedidoId: string,
    estado: ParadaRuta['estado'],
    extra?: {
      notas?: string
      cobrado?: number
      medioPago?: string
      envasesDejados?: number
      envasesRecuperados?: number
      /** Lo que el cliente NO se quedó: se descuenta de lo que se le factura. */
      devoluciones?: Array<{ productoId: string; cantidad: number }>
    },
  ) => http.patch<void>(`/rutas/${rutaId}/paradas/${pedidoId}`, { estado, ...extra }),
  /**
   * El camión carga y sale.
   *
   * En el circuito con guía es acá donde la mercadería deja el depósito de
   * verdad: sale una guía por pedido y el stock baja.
   */
  salir: (id: string) => http.patch<void>(`/rutas/${id}/salir`),
  /** Cuántos cajones hay en la calle y en poder de quién. */
  envases: () => http.get<EnvasesDeCliente[]>('/rutas/envases'),
  /**
   * Cierra el día y rinde. Con `cuentaId`, la plata entra a esa caja.
   *
   * `devolucionAMerma`: lo que los clientes devolvieron en la puerta se pierde
   * en vez de volver al estante (el pan de ayer). El servidor lo aplica en el
   * circuito con guía, que es donde esa mercadería salió del depósito.
   */
  cerrar: (id: string, cuentaId?: string, devolucionAMerma?: boolean) =>
    http.patch<RendicionDeRuta>(`/rutas/${id}/cerrar`, {
      cuentaId,
      ...(devolucionAMerma === true ? { devolucionAMerma: true } : {}),
    }),
}
