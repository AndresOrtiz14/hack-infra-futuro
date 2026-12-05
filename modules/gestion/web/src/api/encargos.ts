import { http } from './client'
import type { SaldoDelRetiro } from '../lib/saldo-del-retiro'

export interface ItemEncargo {
  productoId: string | null
  descripcion: string
  cantidad: number
  precioUnitario: number
}

export interface Encargo {
  id: string
  clienteId: string
  /** El día que lo pasa a buscar. */
  fechaRetiro: string
  estado: 'pendiente' | 'listo' | 'retirado' | 'anulado'
  items: ItemEncargo[]
  /** Lo que vale el encargo completo. */
  total: number
  /** Lo que dejó adelantado. */
  senia: number
  /** Lo que le falta pagar al retirar. */
  saldo: number
  notas: string | null
  documentoId: string | null
  /**
   * La parte del abono que no se sabe con qué medio entró (los encargos de
   * antes del 23-10). Al devolverla, la pantalla pregunta con qué. Un backend
   * anterior no lo manda.
   */
  abonoSinMedio?: number
}

/** Qué se decidió con el abono al anular. */
export interface DecisionAlAnular {
  devolverAbono: boolean
  /** Con qué se devuelve la parte del abono que no se sabe con qué entró. */
  medioPago?: string
  /** La clave de un administrador: devolver el abono saca plata de la caja. */
  clave?: string
}

export const encargosApi = {
  /** Lo que hay que tener listo, del día más cercano al más lejano. */
  pendientes: () => http.get<Encargo[]>('/encargos'),
  /** `claveIdempotencia`: la del intento, para que el reintento no meta la seña dos veces. */
  tomar: (body: {
    clienteId: string
    fechaRetiro: string
    items: Array<{
      productoId?: string | null
      descripcion: string
      cantidad: number
      precioUnitario: number
    }>
    senia?: number
    notas?: string
    /** A qué caja entra la seña. Sin esto, la seña no entra a ninguna. */
    cuentaId?: string
    medioPago?: string
    /** Con la caja cerrada, confirma cobrar la seña igual (ver `lib/caja-cerrada-en-encargos`). */
    conCajaCerrada?: boolean
    /**
     * Un precio bajo la lista más allá del tope del descuento: la autorización
     * de `mostradorApi.autorizarDescuento`. Sin ella el servidor contesta 409
     * `DESCUENTO_SIN_AUTORIZAR` (salvo la sesión de un administrador).
     */
    autorizacionDescuentoId?: string
  }, claveIdempotencia: string) =>
    http.post<{ id: string; saldo: number }>('/encargos', { ...body, claveIdempotencia }),
  marcarListo: (id: string) => http.patch<void>(`/encargos/${id}/listo`),
  /**
   * "Eran dos tortas, no una" (29-11-2026): corrige lo encargado, el día o la
   * nota de un encargo abierto. El abono ya cobrado no se toca. Contesta lo que
   * vale ahora y lo que le falta pagar.
   */
  corregir: (
    id: string,
    body: {
      fechaRetiro?: string
      notas?: string | null
      items?: Array<{ productoId?: string | null; descripcion: string; cantidad: number; precioUnitario: number }>
      /** Como al tomarlo: el renglón nuevo o el que baja de precio más allá del tope la pide. */
      autorizacionDescuentoId?: string
    },
  ) => http.patch<{ total: number; saldo: number }>(`/encargos/${id}`, body),
  /** Se lo lleva: sale la venta por el total y entra a la caja solo el saldo. */
  /**
   * `sobrante` (24-10-2026): lo que el abono pasaba de lo que salió la venta
   * (una promoción la dejó más barata). Salió de la caja: hay que devolvérselo
   * al cliente. Un backend anterior no lo manda.
   */
  /**
   * Cuánto se cobra al entregar, con la promoción que lleve la boleta
   * (28-11-2026): el servidor arma la misma boleta sin guardarla. Un servidor
   * anterior no lo tiene (404).
   */
  saldoDelRetiro: (id: string, tipoDocumento: string) =>
    http.get<SaldoDelRetiro>(`/encargos/${id}/saldo-del-retiro?tipoDocumento=${encodeURIComponent(tipoDocumento)}`),
  /**
   * `autorizacionInternoId` (H8 del 03-12-2026): entregar sin boleta en un
   * negocio que emite, con la autorización que dio un administrador
   * (`POST /mostrador/autorizar-interno`). Se gasta en este encargo. Sin ella,
   * 409 `INTERNO_SIN_AUTORIZAR`, salvo que la sesión sea de un administrador.
   */
  retirar: (
    id: string,
    body: {
      tipoDocumento?: string
      cuentaId?: string
      medioPago?: string
      autorizacionInternoId?: string
      conCajaCerrada?: boolean
    },
  ) =>
    http.patch<{ ventaId: string; cobrado: number; sobrante?: number }>(`/encargos/${id}/retirar`, body),
  /**
   * "¿Le devolviste el abono?" (24-10-2026): con `devolverAbono` en true el
   * abono sale de la caja solo; en false el negocio se queda con él. Sin
   * decirlo, no se mueve nada. Contesta el abono que había dejado; un backend
   * anterior no contesta nada.
   */
  anular: (id: string, decision?: DecisionAlAnular) =>
    http.patch<{ senia: number; abonoDevuelto?: boolean | null; devuelto?: number } | undefined>(
      `/encargos/${id}/anular`,
      decision ?? {},
    ),
  /**
   * "Vuelvo el jueves con otros diez mil": suma un abono. `claveIdempotencia`,
   * la del intento: el reintento por señal cortada no lo suma dos veces.
   */
  abonar: (id: string, body: { monto: number; medioPago?: string; conCajaCerrada?: boolean }, claveIdempotencia: string) =>
    http.patch<{ senia: number; saldo: number }>(`/encargos/${id}/abonar`, { ...body, claveIdempotencia }),
}
