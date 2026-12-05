import { http } from './client'

/**
 * La cuenta corriente del cliente: lo que se le fía y lo que abona.
 *
 * Toda venta emitida ya cargaba la deuda y todo cobro la abonaba: lo que
 * faltaba era poder VERLO. El comerciante que fía llevaba la cuenta en un
 * cuaderno justamente porque el sistema no se la mostraba.
 */
export interface MovimientoCuentaCorriente {
  /** 'cargo' suma deuda, 'abono' la baja. */
  tipo: string
  monto: number
  /**
   * 'venta' | 'cobro' | 'nc' | 'nd' | 'ajuste' | 'anulacion'. La anulación de
   * un pago de Fiado es un 'cargo' con la referencia del pago y `:anulacion`.
   */
  origen: string
  referenciaId: string
  fecha: string
}

export interface CuentaCorriente {
  id: string
  clienteId: string
  /** Positivo = te debe. Negativo = tiene saldo a favor. */
  saldoDeudor: number
  movimientos: MovimientoCuentaCorriente[]
  /** Cuántos días lleva sin pagar (24-10-2026). `null` si no debe; ausente en un servidor de antes. */
  diasSinPagar?: number | null
  sinPagarDesde?: string | null
}

export interface Deudor {
  clienteId: string
  saldoDeudor: number
  /** Desde cuándo debe (el fiado más viejo sin pagar). Opcional: un servidor anterior no lo manda. */
  debeDesde?: string | null
  /** El último pago de verdad (no una rebaja). Opcional, igual que `debeDesde`. */
  ultimoPago?: { fecha: string; monto: number } | null
  /** Los locales donde se le fió (24-10-2026). Opcional: un servidor anterior no lo manda. */
  fiadoEn?: string[]
  /**
   * Cuántos días lleva sin pagar (24-10-2026): desde su pago más reciente, o
   * desde que se le fió si nunca pagó. `null` si no debe. Opcional.
   */
  diasSinPagar?: number | null
  sinPagarDesde?: string | null
}

export interface Deudores {
  deudores: Deudor[]
  /** Lo que suman las deudas. No se le restan los saldos a favor. */
  totalPorCobrar: number
}

export const fiadoApi = {
  /** Quién debe y cuánto. */
  deudores: () => http.get<Deudores>('/cuentas-corrientes/deudores'),
  cuentaDe: (clienteId: string) => http.get<CuentaCorriente>(`/cuentas-corrientes/${clienteId}`),
  /**
   * Registra un pago del cliente contra su deuda.
   *
   * `referenciaId` identifica ESTE abono: repetirlo no lo aplica dos veces, así
   * que un doble clic o un reintento no le descuentan la deuda dos veces.
   */
  abonar: (clienteId: string, monto: number, referenciaId: string) =>
    http.post<CuentaCorriente>(`/cuentas-corrientes/${clienteId}/abonos`, { monto, referenciaId }),
  /**
   * COBRAR LA LIBRETA: baja la deuda Y la plata entra a la caja, de una.
   *
   * Sin `cuentaId` solo baja la deuda, para los abonos que NO son plata: un
   * ajuste, una mercadería devuelta a cuenta, un perdón de deuda.
   */
  cobrar: (
    clienteId: string,
    /**
     * `clave`: la de un administrador. Solo hace falta cuando la plata NO entra
     * a la caja (sin medio ni cuenta): bajar una deuda sin plata es perdonarla.
     */
    /**
     * `aceptaSaldoAFavor`: la persona ya confirmó que paga más de lo que debe.
     * Sin él, el servidor contesta 409 `PAGO_MAYOR_QUE_LA_DEUDA` con `monto`,
     * `deuda` y `aFavor` (ver `lib/pago-de-fiado`).
     */
    body: {
      monto: number
      cuentaId?: string
      medioPago?: string
      claveIdempotencia?: string
      clave?: string
      aceptaSaldoAFavor?: boolean
    },
  ) => http.post<CuentaCorriente>(`/cuentas-corrientes/${clienteId}/pagos`, body),
  /**
   * ANULA UN PAGO ANOTADO EN FIADO (auditoría del 03-11, U04): vuelve a la
   * deuda y, si entró a la caja, sale de la caja, en un solo paso. Pide la
   * clave de un administrador. Responde la cuenta como queda. Errores: 409
   * `CLAVE_INCORRECTA`, 404 `PAGO_DE_FIADO_NO_ENCONTRADO`, 409
   * `PAGO_DE_FIADO_NO_SE_ANULA_AQUI`.
   */
  anularPago: (clienteId: string, referenciaId: string, clave: string) =>
    http.post<CuentaCorriente>(`/cuentas-corrientes/${clienteId}/pagos/anulacion`, { referenciaId, clave }),
  /**
   * La deuda que ya venía del cuaderno, al estrenar el sistema.
   *
   * `claveIdempotencia` viaja para que el doble toque no le cargue la deuda
   * dos veces al vecino: el backend la reclama contra su índice único.
   */
  /** Pide la clave de un administrador: anotar deuda sin venta es delicado. */
  cargarDeudaVieja: (clienteId: string, monto: number, claveIdempotencia?: string, clave?: string) =>
    http.post<CuentaCorriente>(`/cuentas-corrientes/${clienteId}/cargos`, {
      monto,
      claveIdempotencia,
      ...(clave ? { clave } : {}),
    }),
}
