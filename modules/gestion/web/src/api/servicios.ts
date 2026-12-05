import { http } from './client'

export type TipoComision = 'porcentaje' | 'fijo'

export interface ServicioDeTerceros {
  id: string
  nombre: string
  tipoComision: TipoComision
  /** El porcentaje, o los pesos fijos de comisión. */
  valor: number
  activo: boolean
}

export interface ResumenDeServicios {
  /** Todo lo que pasó por la caja por estos servicios. */
  recibido: number
  /** Lo único que ganó el negocio. */
  comision: number
  /** Lo que hay en el cajón y no es suyo. */
  aRendir: number
  detalle: Array<{
    id: string
    servicio: string
    recibido: number
    comision: number
    referencia: string | null
    fecha: string
    /** `true` si se anuló por estar mal anotada: se ve, pero no suma. */
    anulada?: boolean
    motivoAnulacion?: string | null
  }>
}

/** Lo que se le debe a una compañía, acumulado: lo cobrado para ella menos lo pagado. */
export interface SaldoConCompania {
  servicioId: string
  nombre: string
  aRendir: number
  rendido: number
  saldo: number
}

export const serviciosApi = {
  listar: () => http.get<ServicioDeTerceros[]>('/servicios-terceros'),
  crear: (input: { nombre: string; tipoComision: TipoComision; valor: number }) =>
    http.post<{ id: string }>('/servicios-terceros', input),
  cambiarEstado: (id: string, activo: boolean) =>
    http.patch(`/servicios-terceros/${id}/estado`, { activo }),
  /** Una recarga o un pago de cuenta. La plata entra entera a la caja. */
  registrar: (
    servicioId: string,
    input: {
      recibido: number
      comision?: number
      referencia?: string
      cuentaId: string
      medioPago: string
    },
    /** La del intento: el reintento por señal cortada es la misma recarga. */
    claveIdempotencia: string,
  ) =>
    http.post<{ id: string; comision: number; aRendir: number }>(
      `/servicios-terceros/${servicioId}/operaciones`,
      { ...input, claveIdempotencia },
    ),
  /** Corrige la comisión (o el nombre) sin dar de baja el servicio. */
  corregir: (id: string, cambios: { nombre?: string; tipoComision?: TipoComision; valor?: number }) =>
    http.patch<void>(`/servicios-terceros/${id}`, cambios),
  /** Anula una operación mal anotada, con la clave de un administrador: la plata sale del cajón. */
  anular: (operacionId: string, autorizacion: { motivo: string; clave: string }) =>
    http.post<void>(`/servicios-terceros/operaciones/${operacionId}/anulacion`, autorizacion),
  /** Cuánto se le debe hoy a cada compañía. */
  saldos: () => http.get<SaldoConCompania[]>('/servicios-terceros/saldos'),
  /**
   * "Le pagué a la compañía": la plata sale de la cuenta y baja lo que se le debe.
   * Por más de lo que se debe, el servidor pide la clave de un administrador
   * (409 `PAGO_A_COMPANIA_PIDE_CLAVE`), que va en `autorizacion` con su motivo.
   */
  pagar: (
    servicioId: string,
    pago: { monto: number; cuentaId: string; medioPago: string },
    claveIdempotencia: string,
    autorizacion?: { clave: string; motivo: string },
  ) => http.post<void>(`/servicios-terceros/${servicioId}/pagos`, { ...pago, ...autorizacion, claveIdempotencia }),
  resumen: (desde: string, hasta: string) =>
    http.get<ResumenDeServicios>(
      `/servicios-terceros/resumen?desde=${encodeURIComponent(desde)}&hasta=${encodeURIComponent(hasta)}`,
    ),
}
