import { http } from './client'
import { RespuestaConError } from './errores'

/**
 * EL COBRO CON LA MÁQUINA INTEGRADA, en un solo lugar.
 *
 * Todo lo que el punto de venta le pregunta al servidor sobre la máquina de
 * tarjetas vive acá: las rutas, la forma de lo que contesta y los códigos de las
 * reglas que puede chocar. Es el contrato de §13.3 del PRD del cobro integrado
 * (y la lista de máquinas de §13.2), y si un nombre cambia al construir el
 * backend, se cambia acá y en ningún otro lado.
 *
 * Quién decide qué (§13.1), que explica por qué acá no hay montos ni emisiones:
 *
 *   - EL MONTO LO PONE EL SERVIDOR, leyendo la venta en borrador. El front nunca
 *     manda un monto a la máquina.
 *   - LA VENTA SE COMPLETA EN EL SERVIDOR cuando el cobro sale aprobado: emite la
 *     boleta y registra el cobro en la caja. La pantalla solo muestra lo que pasó.
 *   - NADIE APRUEBA A MANO. Si la persona dice "salió aprobado", el servidor le
 *     vuelve a preguntar al proveedor (`revisar`).
 */

export const RUTAS_DEL_COBRO = {
  maquinas: '/pagos-pos/terminales',
  cobros: '/pagos-pos/cobros',
  cobro: (id: string) => `/pagos-pos/cobros/${encodeURIComponent(id)}`,
  cancelar: (id: string) => `/pagos-pos/cobros/${encodeURIComponent(id)}/cancelar`,
  revisar: (id: string) => `/pagos-pos/cobros/${encodeURIComponent(id)}/revisar`,
  abiertos: (terminalId: string) => `/pagos-pos/cobros/abiertos?terminalId=${encodeURIComponent(terminalId)}`,
  /** Cómo terminó un cobro con Getnet o Transbank, firmado por el agente del computador de la caja (29-10-2026). */
  constancia: (id: string) => `/pagos-pos/cobros/${encodeURIComponent(id)}/constancia`,
  /** La bandeja: la máquina cobró y la venta no quedó hecha. */
  sinVenta: '/pagos-pos/cobros/sin-venta',
} as const

/**
 * Cómo va un cobro en la máquina.
 *
 * `sin_respuesta` es "se cortó o tardó": el servidor sigue preguntando y NADIE
 * sabe todavía si el cliente pagó. Es el estado donde la pantalla pregunta y
 * nunca ofrece volver a cobrar.
 */
export type EstadoDelCobro =
  | 'pendiente'
  | 'en_terminal'
  | 'sin_respuesta'
  | 'aprobado'
  | 'rechazado'
  | 'cancelado'
  | 'expirado'

export const ESTADOS_DEL_COBRO: readonly EstadoDelCobro[] = [
  'pendiente',
  'en_terminal',
  'sin_respuesta',
  'aprobado',
  'rechazado',
  'cancelado',
  'expirado',
]

/** Dónde se puede cancelar: acá (todavía no llegó a la máquina), en la máquina, o en ningún lado. */
export type DondeCancelar = 'aqui' | 'en_la_maquina' | null

/**
 * CON QUÉ PAGÓ EL CLIENTE SEGÚN LA MÁQUINA, que es lo que vale.
 *
 * Se llama "tarjeta" porque es lo normal, pero una Point de Mercado Pago SIEMPRE
 * le ofrece al cliente elegir entre tarjeta y efectivo, y no hay forma de
 * impedirlo por API (probado con una Point real, 29 y 30-09-2026). Cuando elige
 * efectivo, el medio real es `efectivo` y no hay tarjeta que mostrar.
 */
export interface TarjetaDelCobro {
  marca: string | null
  ultimos4: string | null
  tipo: 'debito' | 'credito' | 'efectivo' | null
}

/** La venta que el cobro está pagando, como la ve el servidor en ese momento. */
export interface VentaDelCobro {
  id: string
  /** `borrador` mientras no se emite; `emitida` (o `congelada`) cuando ya salió. `null` si no vino. */
  estado: string | null
  tipoDocumento: string | null
  folio: number | null
}

export interface CobroEnMaquina {
  /** El uuid que puso el front: es la clave de idempotencia del cobro. */
  id: string
  estado: EstadoDelCobro
  /** Lo que el servidor leyó de la venta. */
  monto: number
  terminal: { id: string; nombre: string }
  /** El motivo del rechazo, ya traducido por el servidor. */
  motivo: string | null
  /**
   * El código del motivo, para los casos que la pantalla trata distinto (hoy:
   * la máquina que quedó con un cobro pendiente). `null` si el servidor no lo
   * manda: entonces la pantalla se guía por las palabras del motivo.
   */
  codigo: string | null
  dondeCancelar: DondeCancelar
  tarjeta: TarjetaDelCobro | null
  autorizacion: string | null
  venta: VentaDelCobro | null
}

/**
 * UN COBRO SIN VENTA: la máquina cobró y la venta no quedó hecha. Es dinero
 * del cliente sin boleta; alguien tiene que emitir la venta o devolver el pago.
 * `estado` es `aprobado`, o `cancelado` si el cliente pagó un cobro que la caja
 * ya había cancelado cuando la venta se cobró con otro.
 */
export interface CobroSinVenta extends CobroEnMaquina {
  /** Por qué la venta no quedó hecha, en palabras del servidor. */
  motivoSinVenta: string | null
  /** ISO: desde cuándo está en la bandeja. */
  sinVentaDesde: string | null
}

/** Una máquina de tarjetas del negocio (§13.2). */
export interface MaquinaDeCobro {
  id: string
  nombre: string
  /** 'mercadopago', 'tuu', 'simulado', 'getnet' o 'transbank'. En las dos últimas, `serial` es su IP o su puerto. */
  proveedor: string
  serial: string
  conexionId: string | null
  /** El local donde está. Una máquina sin local es de la API anterior y no se ofrece. */
  sucursalId: string | null
  cuentaId: string | null
  activa: boolean
}

/** Los códigos de las reglas que la pantalla atiende distinto. Son contrato con el backend. */
export const CODIGOS_DEL_COBRO = {
  /** Esta venta ya tiene un cobro vivo: viene con el id de ese cobro. */
  yaHayUnCobroEnCurso: 'YA_HAY_UN_COBRO_EN_CURSO',
  /** El cobro ya llegó a la máquina y solo se puede cancelar ahí. */
  cancelarEnLaMaquina: 'CANCELAR_EN_LA_MAQUINA',
  /**
   * LA MÁQUINA QUEDÓ CON UN COBRO ANTERIOR SIN TERMINAR y no acepta otro.
   *
   * No es un rechazo: nadie pasó una tarjeta. Mercado Pago contesta 409
   * `already_queued_order_for_terminal` mientras la orden anterior siga
   * encolada, y el cobro nuevo no llega a existir hasta que se cancele en la
   * máquina (prueba con una Point real, 29 y 30-09-2026).
   */
  maquinaConCobroPendiente: 'MAQUINA_CON_COBRO_PENDIENTE',
} as const

function texto(valor: unknown): string | null {
  if (typeof valor === 'string' && valor.trim() !== '') return valor
  if (typeof valor === 'number' && Number.isFinite(valor)) return String(valor)
  return null
}

function objeto(valor: unknown): Record<string, unknown> | null {
  return valor !== null && typeof valor === 'object' && !Array.isArray(valor)
    ? (valor as Record<string, unknown>)
    : null
}

/**
 * LO QUE CONTESTÓ EL SERVIDOR, SIN CREERLE A CIEGAS.
 *
 * Devuelve `null` si no es un cobro que se entienda (sin id o con un estado que
 * no existe). La pantalla nunca decide sobre plata con una respuesta a medias:
 * con `null` vuelve a preguntar.
 *
 * Acepta los dos nombres que tuvo cada campo mientras el backend se construía en
 * paralelo (`motivoRechazo`, `ventaId`, `terminalId`), porque el contrato dice que
 * los nombres pueden ajustarse y la forma no. Por lo mismo el código del motivo
 * se busca en los tres nombres razonables (`codigo`, `codigoMotivo`,
 * `motivoCodigo`): el día que el backend lo mande, la pantalla ya lo lee.
 */
export function leerCobro(crudo: unknown): CobroEnMaquina | null {
  const c = objeto(crudo)
  if (c === null) return null
  const id = texto(c.id)
  const estado = ESTADOS_DEL_COBRO.find((e) => e === c.estado)
  if (id === null || estado === undefined) return null

  const terminal = objeto(c.terminal)
  const tarjeta = objeto(c.tarjeta)
  const venta = objeto(c.venta)
  const ventaId = texto(venta?.id) ?? texto(c.ventaId)
  const tipo = tarjeta?.tipo
  const folio = venta?.folio

  return {
    id,
    estado,
    monto: typeof c.monto === 'number' ? c.monto : typeof c.montoPesos === 'number' ? c.montoPesos : 0,
    terminal: {
      id: texto(terminal?.id) ?? texto(c.terminalId) ?? '',
      nombre: texto(terminal?.nombre) ?? '',
    },
    motivo: texto(c.motivo) ?? texto(c.motivoRechazo),
    codigo: texto(c.codigo) ?? texto(c.codigoMotivo) ?? texto(c.motivoCodigo),
    dondeCancelar: c.dondeCancelar === 'aqui' || c.dondeCancelar === 'en_la_maquina' ? c.dondeCancelar : null,
    tarjeta:
      tarjeta === null
        ? null
        : {
            marca: texto(tarjeta.marca),
            ultimos4: texto(tarjeta.ultimos4),
            tipo: tipo === 'debito' || tipo === 'credito' || tipo === 'efectivo' ? tipo : null,
          },
    autorizacion: texto(c.autorizacion),
    venta:
      ventaId === null
        ? null
        : {
            id: ventaId,
            estado: texto(venta?.estado),
            tipoDocumento: texto(venta?.tipoDocumento),
            folio: typeof folio === 'number' ? folio : null,
          },
  }
}

export function leerCobroSinVenta(crudo: unknown): CobroSinVenta | null {
  const cobro = leerCobro(crudo)
  const c = objeto(crudo)
  if (cobro === null || c === null) return null
  return { ...cobro, motivoSinVenta: texto(c.motivoSinVenta), sinVentaDesde: texto(c.sinVentaDesde) }
}

export function leerMaquina(crudo: unknown): MaquinaDeCobro | null {
  const m = objeto(crudo)
  if (m === null) return null
  const id = texto(m.id)
  if (id === null) return null
  return {
    id,
    nombre: texto(m.nombre) ?? 'Máquina',
    proveedor: texto(m.proveedor) ?? '',
    serial: texto(m.serial) ?? '',
    conexionId: texto(m.conexionId),
    sucursalId: texto(m.sucursalId),
    cuentaId: texto(m.cuentaId),
    activa: m.activa === true,
  }
}

function lista<T>(crudo: unknown, leer: (x: unknown) => T | null): T[] {
  if (!Array.isArray(crudo)) return []
  return crudo.map(leer).filter((x): x is T => x !== null)
}

/** El status HTTP de un error del servidor, o null si ni siquiera se pudo preguntar. */
export function statusDelError(e: unknown): number | null {
  if (e instanceof RespuestaConError) return e.status
  const status = (e as { status?: unknown } | null)?.status
  return typeof status === 'number' ? status : null
}

/** El `code` de la regla que chocó, o null. */
export function codigoDelError(e: unknown): string | null {
  return e instanceof RespuestaConError ? e.codigo : null
}

/**
 * El id del cobro vivo que acompaña a `YA_HAY_UN_COBRO_EN_CURSO`.
 *
 * El contrato dice "con el id del vivo" sin nombrar el campo: se busca en los
 * nombres razonables, y si no está, quien llama lo busca en los cobros abiertos.
 */
export function cobroVivoDelError(e: unknown): string | null {
  if (!(e instanceof RespuestaConError) || e.cuerpo === null) return null
  const cuerpo = e.cuerpo
  const datos = objeto(cuerpo.datos) ?? objeto(cuerpo.detalle)
  return (
    texto(cuerpo.intentoId) ??
    texto(cuerpo.cobroId) ??
    texto(cuerpo.id) ??
    texto(datos?.intentoId) ??
    texto(datos?.cobroId) ??
    texto(datos?.id)
  )
}

export const cobroIntegradoApi = {
  /** Las máquinas del negocio. Sin permiso, sin backend nuevo o sin conexión: ninguna. */
  maquinas: async (): Promise<MaquinaDeCobro[]> => lista(await http.get<unknown>(RUTAS_DEL_COBRO.maquinas), leerMaquina),

  /**
   * Manda la venta a la máquina. `id` lo genera el front y es la clave de
   * idempotencia: mandar dos veces el mismo `id` es el mismo cobro. Sin monto:
   * lo pone el servidor.
   */
  cobrar: async (pedido: { id: string; ventaId: string; terminalId: string }): Promise<CobroEnMaquina | null> =>
    leerCobro(await http.post<unknown>(RUTAS_DEL_COBRO.cobros, pedido)),

  consultar: async (id: string): Promise<CobroEnMaquina | null> => leerCobro(await http.get<unknown>(RUTAS_DEL_COBRO.cobro(id))),

  /** Si ya llegó a la máquina, falla con 409 `CANCELAR_EN_LA_MAQUINA`. */
  cancelar: async (id: string): Promise<CobroEnMaquina | null> =>
    leerCobro(await http.patch<unknown>(RUTAS_DEL_COBRO.cancelar(id))),

  /** "Miré la máquina": el servidor le vuelve a preguntar al proveedor y contesta el estado real. */
  revisar: async (id: string): Promise<CobroEnMaquina | null> =>
    leerCobro(await http.post<unknown>(RUTAS_DEL_COBRO.revisar(id))),

  /**
   * GETNET Y TRANSBANK (29-10-2026): la constancia que firmó el agente al
   * terminar el cobro, tal cual. El servidor la cree solo si la firma es del
   * agente de este local, y contesta el cobro al día.
   */
  constancia: async (id: string, constancia: { firmado: string; firma: string }): Promise<CobroEnMaquina | null> =>
    leerCobro(await http.post<unknown>(RUTAS_DEL_COBRO.constancia(id), constancia)),

  /** Los cobros vivos de una máquina, para retomar al recargar. */
  abiertos: async (terminalId: string): Promise<CobroEnMaquina[]> =>
    lista(await http.get<unknown>(RUTAS_DEL_COBRO.abiertos(terminalId)), leerCobro),

  /** La bandeja de cobros sin venta del negocio. */
  sinVenta: async (): Promise<CobroSinVenta[]> => lista(await http.get<unknown>(RUTAS_DEL_COBRO.sinVenta), leerCobroSinVenta),
}
