import { bajarComoUrl, http, subirArchivo } from './client'
import { RespuestaConError } from './errores'

export interface Cuenta {
  id: string
  nombre: string
  tipo: string
  /**
   * OJO: al que entra a la lista solo por Gastos el servidor se la manda SIN
   * `saldo`, `fondoFijo` ni `topeDeEfectivo`. Las pantallas de Caja no le
   * llegan a esa persona; los selectores que sí (Gastos, Compras) nombran la
   * cuenta con `rotuloDeCuenta`, que no supone que el saldo vino.
   *
   * Y desde el 19-10 a quien no es administrador el saldo de una CAJA le llega
   * en `null`: es lo que debería haber en el cajón, y el cajero cuenta a
   * ciegas (ver `lib/caja-a-ciegas`). El del banco le sigue llegando.
   */
  saldo: number | null
  activa: boolean
  /** La caja del uso diario: el punto de venta acredita ahí sin preguntar. */
  esPrincipal: boolean
  /** Para qué se usa. Null = sin categorizar. */
  categoria: { id: string; nombre: string } | null
  /** Con cuánto queda el cajón al cerrar. Null = el negocio no lo usa. */
  fondoFijo: number | null
  /** Desde cuánto avisar que hay mucho efectivo. Null = sin aviso. */
  topeDeEfectivo: number | null
  /**
   * El local dueño de la cuenta (las cajas de efectivo), o `null` si es del
   * negocio (banco, billeteras). Un backend anterior no lo manda.
   */
  sucursalId?: string | null
  /**
   * Si la caja está en $0, cuando el saldo viene escondido (cuenta a ciegas):
   * eliminarla exige $0 y sin esto el botón quedaba siempre apagado. Dice sí o
   * no, no cuánto hay. Un servidor anterior no lo manda.
   */
  enCero?: boolean
}

/** Cómo viene cuadrando cada persona en los últimos días. */
export interface DescuadreDePersona {
  persona: string
  cierres: number
  cuadraron: number
  /** Con signo: negativo faltó, positivo sobró. SOLO EFECTIVO. */
  descuadreTotal: number
  peorFaltante: number
  /** C2: la tarjeta y la transferencia por separado (un faltante de tarjeta no es plata que falta del cajón). */
  porMedio: {
    efectivo: { descuadreTotal: number; peorFaltante: number }
    tarjeta: { cierres: number; descuadreTotal: number; peorFaltante: number }
    transferencia: { cierres: number; descuadreTotal: number; peorFaltante: number }
  }
}

/** Los medios que se cuadran en un cierre. `tarjeta` = débito + crédito (un solo voucher). */
export type MedioDeCierre = 'efectivo' | 'tarjeta' | 'transferencia' | 'cheque'

/** Una línea del cuadre por medio (C2). `descuadre` null = ese medio no se declaró. */
export interface LineaDeCierre {
  medio: MedioDeCierre | string
  esperado: number
  declarado: number | null
  descuadre: number | null
  /** C3: operaciones del voucher (solo tarjeta), si se anotaron. */
  operaciones?: number | null
}

/** Lo que se declara para un medio que no es efectivo: el voucher, los comprobantes. */
export interface DeclaradoPorMedio {
  medio: 'tarjeta' | 'transferencia' | 'cheque'
  monto: number
  /** C3: el "NUMERO DE VENTAS" del voucher (solo tarjeta). Opcional. */
  operaciones?: number
}

/** C3: un cobro de tarjeta del turno, para mirarlo al lado del voucher. */
export interface CobroDeTarjetaDelTurno {
  cobroId: string
  fecha: string
  monto: number
  medio: 'debito' | 'credito'
  documento: string | null
  cobradoPor: string | null
  anulado: boolean
}

/** C3: una sugerencia ante un descuadre de tarjeta. Heurística: señala, no decide. */
export interface SugerenciaDeTarjeta {
  tipo: 'cobro_duplicado' | 'anulacion_en_maquina' | 'venta_sin_registrar'
  titulo: string
  detalle: string
  cobros: Array<{ cobroId: string; fecha: string; monto: number }>
  explicaLaDiferencia: boolean
}

/** C3: el detalle de un cierre: cabecera + la ventana viva de la tarjeta. */
export interface DetalleDeCierre {
  cierre: CierreDelHistorial
  tarjeta: {
    esperado: number
    declarado: number | null
    descuadre: number | null
    operaciones: number | null
    tieneFoto: boolean
  } | null
  cobrosDeTarjeta: CobroDeTarjetaDelTurno[]
  comparacion: {
    cobrosDelSistema: number
    sumaDelSistema: number
    operacionesDelVoucher: number | null
    totalDelVoucher: number | null
  } | null
  sugerencias: SugerenciaDeTarjeta[]
}

export interface CategoriaDeCaja {
  id: string
  nombre: string
  /** Las que trae el sistema: no se pueden eliminar. */
  predefinida: boolean
}

/**
 * La caja a la que van los cobros del mostrador: la marcada como principal, y
 * si el negocio no marcó ninguna, la primera caja activa (como siempre fue).
 */
export function cajaPreferida(cuentas: Cuenta[]): Cuenta | null {
  const cajas = cuentas.filter((c) => c.activa && c.tipo === 'caja')
  return cajas.find((c) => c.esPrincipal) ?? cajas[0] ?? null
}

export type MedioPago = 'efectivo' | 'debito' | 'credito' | 'transferencia'

export interface RegistrarCobroInput {
  clienteId: string
  /**
   * Clave del INTENTO (opcional pero muy recomendada): el backend la reclama
   * contra un índice único, así que el doble toque o el reintento por wifi
   * cortado devuelven el mismo cobro en vez de duplicar la plata. Ver
   * `api/clave-de-intento`.
   */
  claveIdempotencia?: string
  fecha: string
  medioPago: MedioPago
  /**
   * Opcional desde C1: sin cuenta, el backend la resuelve desde el medio
   * (efectivo al cajón, débito a "Transbank por cobrar"). Solo la manda quien
   * de verdad quiere una cuenta puntual.
   */
  cuentaDestinoId?: string
  imputaciones: { ventaId: string; monto: number; saldoPendiente: number }[]
}

/** A qué cuenta entra cada medio de pago en el local activo (C1). */
export interface DestinoPorMedio {
  medio: MedioPago | 'cheque'
  cuentaId: string
  cuentaNombre: string
  cuentaTipo: string
}

export interface MovimientoCuenta {
  id: string
  /**
   * CLP con signo: positivo entra, negativo sale.
   *
   * `null` en el kardex de un cajón con el turno abierto, para quien no es
   * administrador, en lo que no se anotó a mano (ventas, fiado, devoluciones):
   * sumadas, más lo que se abrió, dan lo que debería haber, y el cajero cuenta
   * a ciegas. Sus retiros, ajustes y gastos del cajón sí traen el monto.
   */
  delta: number | null
  concepto: string
  /** `null` en el kardex de un cajón para quien no es administrador (cuenta a ciegas). */
  saldoResultante: number | null
  fecha: string
  referenciaId: string | null
  /** 'efectivo' | 'debito' | 'credito' | 'transferencia' | 'cheque', o null si no se declaró. */
  medioPago: string | null
}

export interface CajaAbierta {
  id: string
  cuentaId: string
  /** Cómo se llama la caja del turno. Puede no estar en la lista de cuentas si la desactivaron. */
  cuentaNombre: string
  fecha: string
  /** Con cuánto se abrió; null en cajas abiertas antes de que existiera la foto. */
  saldoAlAbrir: number | null
}

/** El arqueo en vivo, calculado por el SERVIDOR desde el kardex. */
export interface Arqueo {
  cierreId: string
  cuentaId: string
  desde: string
  saldoInicial: number
  /*
   * LO QUE EL CAJERO NO VE. Desde el 19-10 el servidor le manda a quien no es
   * administrador el arqueo A CIEGAS (`aCiegas: true`): en `null` todo lo que
   * es o deja deducir lo que debería haber, y lo esperado de efectivo y
   * tarjeta en cada línea. Un servidor anterior los manda siempre.
   */
  entradas: number | null
  salidas: number | null
  entradasEfectivo: number | null
  salidasEfectivo: number | null
  /** Lo que debería haber en el cajón si nadie se equivocó. */
  enCajon: number | null
  /** Lo que entró por tarjeta o transferencia (no se cuenta). */
  otrosMedios: number | null
  ventasDelDia: number | null
  fondoFijo: number | null
  topeDeEfectivo: number | null
  /** `true` cuando el cajón ya pasó el tope y conviene levantar plata. */
  hayDemasiadoEfectivo: boolean
  /** Cuánto sobra del fondo fijo. 0 si no hay fondo fijo configurado. */
  sugerenciaDeLevantada: number | null
  /**
   * C2: lo esperado por medio de PAGO (efectivo, débito, crédito,
   * transferencia, cheque), desde los cobros del turno.
   */
  porMedio: Array<{
    medio: 'efectivo' | 'debito' | 'credito' | 'transferencia' | 'cheque'
    esperado: number | null
    cantidadDeCobros: number
  }>
  /** C2: lo mismo agrupado como se cierra (débito + crédito = tarjeta). Es lo que muestra el paso a paso. */
  lineas: Array<{ medio: MedioDeCierre; esperado: number | null; cantidadDeCobros: number }>
  /** C2: los cobros del turno que no fueron efectivo, uno por uno, para cotejar contra los comprobantes. */
  detalle: Array<{ cobroId: string; medio: 'debito' | 'credito' | 'transferencia' | 'cheque'; fecha: string; monto: number }>
  /** El servidor lo mandó a ciegas (quien mira no es administrador). */
  aCiegas?: boolean
}

export interface CierreDelHistorial {
  id: string
  cuentaId: string
  /** El local del turno (24-10-2026). Opcional: un servidor de antes no lo manda. */
  sucursalId?: string | null
  /** El nombre de ese local, para «Todos los locales». */
  local?: string | null
  fecha: string
  cerradoEn: string | null
  estado: 'abierto' | 'cerrado' | 'reemplazado'
  /** C5: si fue reabierto, el cierre que lo reemplaza y el motivo. */
  reemplazadoPor: string | null
  motivoReapertura: string | null
  saldoAlAbrir: number | null
  resumen: {
    cobros: number
    egresos: number
    ventasDelDia: number
    saldoInicial: number
    saldoFinal: number
    /** 0 cuadró, negativo faltó, positivo sobró. */
    descuadre: number
  } | null
  billetaje: Record<string, number> | null
  /** C2: el cuadre por medio. Vacío en los cierres anteriores a C2 y en los abiertos. */
  lineas: LineaDeCierre[]
  /** C2: hubo tarjeta y se cerró sin voucher (o con $0). */
  sinVoucher: boolean
  /** C5: los retiros del cajón del turno, con motivo, y su suma. */
  retiros: Array<{ fecha: string; monto: number; motivo: string; anulado?: boolean }>
  retirosTotal: number
  abrioPor: string | null
  cerroPor: string | null
  /**
   * Lo que se ajustó al abrir porque lo contado no era lo anotado: negativo si
   * había menos plata. 0 si no hubo. Opcional: un servidor anterior no lo manda.
   */
  ajusteAlAbrir?: number
  /**
   * Si se puede reabrir: solo el último cierre de su local. Opcional: un
   * servidor anterior no lo manda (ver `sePuedeReabrir`).
   */
  reabrible?: boolean
}

/** Lo que contesta el servidor al abrir la caja. */
export interface CajaRecienAbierta {
  id: string
  saldoAlAbrir: number
  /**
   * Con lo contado: cuánto se ajustó porque el cajón no era lo anotado
   * (negativo = había menos). `undefined` si el servidor es anterior y no
   * recibe lo contado; `null` si se abrió sin decirlo.
   */
  ajusteAlAbrir?: number | null
  /** El descuadre del cierre anterior que el servidor asentó recién al abrir. */
  descuadreAnteriorAsentado?: number
}

/** C5: los filtros del historial de cierres. */
export interface FiltrosDelHistorial {
  desde?: string
  hasta?: string
  usuarioCierreId?: string
  soloConDescuadre?: boolean
}

/** C4: un abono de Transbank registrado. */
/** De qué es el depósito de la máquina: solo débito, solo crédito o los dos juntos. */
export type MedioDelDeposito = 'debito' | 'credito' | 'ambos'

export interface AbonoDeTarjeta {
  id: string
  clave: string
  fecha: string
  montoAbonado: number
  montoConciliado: number | null
  comision: number | null
  desde: string | null
  hasta: string | null
  /** Un servidor anterior no lo manda: eran siempre los dos juntos. */
  medio?: MedioDelDeposito
  origenId: string
  destinoId: string
  gastoId: string | null
  estado: 'registrado' | 'revertido'
  sinComisionDeclarada?: boolean
}

/** C4: la conciliación de tarjeta de un período: el mes cierra contra el banco. */
export interface ConciliacionDeTarjeta {
  desde: string
  hasta: string
  vendido: { debito: number; credito: number; total: number }
  abonado: number
  comision: number
  /** comisión / vendido, en %, un decimal. */
  comisionEfectiva: number
  pendienteDeAbono: number | null
  cuentaPorCobrar: { id: string; nombre: string } | null
  abonos: Array<AbonoDeTarjeta & { sinComisionDeclarada: boolean }>
}

/** En qué va lo vendido con un medio un día: llegó al banco, se espera o se atrasó. */
export interface MedioDelDiaDeTarjeta {
  vendido: number
  /**
   * `incompleto`: hay un depósito que cubre el día pero trajo menos que lo
   * vendido (más allá de la comisión). Un servidor anterior no lo manda: ahí
   * cualquier depósito que cubriera el día lo daba por llegado.
   */
  estado: 'llego' | 'incompleto' | 'esperando' | 'atrasado'
  /** `faltante`: lo que le falta a ESE depósito para cubrir lo vendido en todos sus días. */
  deposito: { id: string; fecha: string; faltante?: number } | null
}

/** La tarjeta día por día: cada día con ventas de débito o crédito y si ya llegó. */
export interface TarjetaPorDia {
  desde: string
  hasta: string
  diasHabilesDeEspera: number
  dias: Array<{ dia: string; debito: MedioDelDiaDeTarjeta | null; credito: MedioDelDiaDeTarjeta | null; diasHabiles: number }>
  atrasados: number
  /** Cuántos medios-día llegaron incompletos. Un servidor anterior no lo manda. */
  incompletos?: number
  porLlegar: number
  pendienteDeAbono: number | null
}

export const cajaApi = {
  cuentas: () => http.get<Cuenta[]>('/cuentas'),
  /**
   * El kardex de la cuenta, del más nuevo al más viejo. Con `desde` (un instante
   * ISO, como la apertura del turno) el servidor manda solo lo de ahí en
   * adelante, en vez de meses de ventas.
   */
  movimientos: (id: string, desde?: string) =>
    http.get<MovimientoCuenta[]>(
      `/cuentas/${id}/movimientos${desde ? `?${new URLSearchParams({ desde }).toString()}` : ''}`,
    ),
  /**
   * EL TURNO ABIERTO DEL LOCAL, sea de la caja que sea. Null si no hay ninguno.
   *
   * No se pregunta por una cuenta a propósito: desde C2 el turno es del LOCAL.
   * Preguntando por "mi caja" un turno abierto sobre otra cuenta quedaba
   * invisible —y si esa cuenta además estaba desactivada, no aparecía en
   * ninguna lista—, así que la pantalla ofrecía abrir contra un local que el
   * servidor tenía bloqueado, sin ninguna forma de llegar a cerrar el turno.
   */
  turnoDelLocal: async (): Promise<CajaAbierta | null> =>
    (await http.get<CajaAbierta | null>('/cierre-caja/abierta')) ?? null,
  /**
   * SI HAY TURNO ABIERTO, PARA EL MOSTRADOR. Sí o no, sin los datos del turno.
   *
   * `turnoDelLocal` es del módulo Caja, y el cajero suele tener Ventas y no
   * Caja: el aviso del POS se comía un 403 y quedaba diciendo "la caja está
   * cerrada" todo el día, abierta o no. Esta contesta lo único que el aviso
   * necesita, y con cuánto se abrió la caja sigue siendo de Caja.
   */
  hayTurnoAbierto: async (): Promise<boolean> =>
    (await http.get<{ abierto: boolean }>('/cierre-caja/hay-turno')).abierto,
  /**
   * Lo mismo, y si el local abrió turno alguna vez (03-11-2026): Vender
   * pregunta antes de cobrar con la caja cerrada solo donde se usa el cuadre.
   * `usaCaja` es `null` con un servidor de antes, que no lo dice.
   */
  turnoParaVender: async (): Promise<{ abierto: boolean; usaCaja: boolean | null }> => {
    const r = await http.get<{ abierto: boolean; usaCaja?: boolean }>('/cierre-caja/hay-turno')
    return { abierto: r.abierto, usaCaja: typeof r.usaCaja === 'boolean' ? r.usaCaja : null }
  },
  /**
   * Abre el turno. Con `contado`, el servidor deja la caja en lo contado en
   * el mismo paso (asienta el descuadre del cierre anterior si faltaba y anota
   * la diferencia como ajuste al abrir), así la diferencia se compara contra
   * lo contado al cerrar y no contra lo que el sistema creía tener.
   */
  abrirCaja: (cuentaId: string, contado?: number) =>
    http.post<CajaRecienAbierta>('/cierre-caja', {
      cuentaId,
      fecha: new Date().toISOString(),
      ...(contado === undefined ? {} : { contado }),
    }),
  /**
   * El arqueo en vivo de una caja abierta. Único dueño del cálculo: el servidor.
   *
   * Null si ese turno ya se cerró. Pasa justo después de cerrar: la pantalla
   * vuelve a pedir el arqueo del turno que acaba de cerrar antes de enterarse
   * de que ya no hay turno, y si esa respuesta llegaba primero salía la caja
   * roja "No encontramos ese cierre de caja" encima del cierre recién hecho (a
   * don Claudio, en tres de sus ocho cierres del 12 al 17-10). También pasa si
   * se cerró en otro equipo. En los dos casos la pantalla se corrige sola al
   * traer el turno, así que no hay nada que avisar.
   */
  arqueo: async (cierreId: string): Promise<Arqueo | null> => {
    try {
      return await http.get<Arqueo>(`/cierre-caja/${cierreId}/arqueo`)
    } catch (e) {
      if (e instanceof RespuestaConError && e.codigo === 'CIERRE_CAJA_NO_ENCONTRADO') return null
      throw e
    }
  },
  /**
   * El cierre manda lo que el cajero DECLARA: lo contado (con su billetaje si
   * contó por cortes) y, desde C2, el voucher de tarjeta y las transferencias
   * verificadas. Lo esperado y el descuadre los calcula y graba el servidor.
   *
   * `dejaEnCajon` (03-11-2026): cuánto queda para mañana. El servidor anota lo
   * demás de lo contado como "Retiro al cerrar la caja" y la caja queda en lo
   * dejado; más que lo contado contesta 422 `RETIRO_INVALIDO`. Sin él no se
   * retira nada. Un servidor anterior lo ignora.
   *
   * `cerrarConVentasSinCobro` (02-12-2026): con ventas del turno sin cobro el
   * servidor contesta 409 `HAY_VENTAS_SIN_COBRO` (ver
   * `lib/cerrar-con-ventas-sin-cobro`). Un administrador repite el cierre con
   * esta marca y cierra igual; la respuesta trae `cerradaConVentasSinCobro`
   * con lo que quedó sin cobrar. A un cajero la marca no le sirve.
   */
  cerrarCaja: (
    cierreId: string,
    contado: number,
    billetaje?: Record<string, number>,
    declarados?: DeclaradoPorMedio[],
    opciones: { dejaEnCajon?: number; cerrarConVentasSinCobro?: boolean } = {},
  ) =>
    http.patch<{
      descuadre: number
      enCajon: number
      contado: number
      lineas: LineaDeCierre[]
      sinVoucher: boolean
      /** Lo que no quedó anotado al cerrar (29-11-2026, #76). Un servidor de antes no lo manda. */
      avisos?: string[]
      /** Solo si un administrador cerró igual con ventas del turno sin cobro. */
      cerradaConVentasSinCobro?: { cantidad: number; pendiente: number }
    }>(
      `/cierre-caja/${cierreId}/cerrar`,
      {
        contado,
        ...(billetaje && Object.keys(billetaje).length > 0 ? { billetaje } : {}),
        ...(declarados && declarados.length > 0 ? { declarados } : {}),
        ...(opciones.dejaEnCajon === undefined ? {} : { dejaEnCajon: opciones.dejaEnCajon }),
        ...(opciones.cerrarConVentasSinCobro === true ? { cerrarConVentasSinCobro: true } : {}),
      },
    ),
  historial: (cuentaId: string, limite = 30, filtros: FiltrosDelHistorial = {}) => {
    const q = new URLSearchParams({ cuentaId, limite: String(limite) })
    if (filtros.desde) q.set('desde', filtros.desde)
    if (filtros.hasta) q.set('hasta', filtros.hasta)
    if (filtros.usuarioCierreId) q.set('usuarioCierreId', filtros.usuarioCierreId)
    if (filtros.soloConDescuadre) q.set('soloConDescuadre', 'true')
    return http.get<CierreDelHistorial[]>(`/cierre-caja?${q.toString()}`)
  },
  /**
   * DEVOLVER CASCOS SIN COMPRA (#31): saca del cajón la garantía de los cascos
   * que trajo el cliente; el monto lo pone el servidor. Solo con Envases y el
   * turno abierto. Al cajero no le dice cuánto quedó en el cajón.
   */
  devolverGarantiaDeCascos: (cuentaId: string, input: { productoId: string; cantidad: number; claveDeDevolucion: string }) =>
    http.post<{ monto: number; concepto: string; saldo?: number }>(`/cuentas/${cuentaId}/devoluciones-de-garantia`, input),
  /** C5: saca plata del cajón con motivo. Solo con el turno abierto. */
  retirarDelCajon: (cuentaId: string, input: { monto: number; motivo: string; claveDeRetiro?: string }) =>
    http.post<{ saldo: number; concepto: string }>(`/cuentas/${cuentaId}/retiros`, input),
  /**
   * Anula un "Saqué plata" del turno abierto con un movimiento de reversa: el
   * retiro no se borra, queda al lado su anulación. Dos veces es una sola.
   */
  anularRetiro: (cuentaId: string, movimientoId: string) =>
    http.post<{ saldo: number; concepto: string }>(`/cuentas/${cuentaId}/retiros/${movimientoId}/anulacion`, {}),
  /** C5: reabre un cierre con la clave de un admin y un motivo. El original queda reemplazado. */
  reabrirCierre: (cierreId: string, clave: string, motivo: string) =>
    http.post<{ nuevoCierreId: string; reemplazadoId: string }>(`/cierre-caja/${cierreId}/reabrir`, { clave, motivo }),
  /** C3: el detalle de un cierre, ventana viva de la tarjeta al lado del voucher. */
  detalleDeCierre: (cierreId: string) => http.get<DetalleDeCierre>(`/cierre-caja/${cierreId}`),
  /** C3: sube (o reemplaza) la foto del voucher. JPEG de hasta 500 KB; opcional siempre. */
  subirFotoDeVoucher: (cierreId: string, foto: Blob) =>
    subirArchivo<{ bytes: number }>(`/cierre-caja/${cierreId}/voucher`, 'foto', foto, 'voucher.jpg'),
  /** C3: la foto del voucher como URL de objeto para un <img>; null si no hay. */
  fotoDeVoucher: (cierreId: string) => bajarComoUrl(`/cierre-caja/${cierreId}/voucher`),
  /**
   * Anula un cobro pagado (revierte la plata de su cuenta y la deuda del
   * cliente). Pide la clave de un administrador: anular baja lo que el cierre
   * espera en la caja.
   */
  anularCobro: (cobroId: string, clave: string) => http.patch<void>(`/cobros/${cobroId}/anular`, { clave }),
  /** Cómo viene cuadrando cada persona. Sin clave: es un informe, no una acción. */
  descuadrePorPersona: (dias = 30) =>
    http.get<DescuadreDePersona[]>(`/cierre-caja/descuadre-por-persona?dias=${dias}`),
  /**
   * Levanta plata del cajón a otra cuenta del negocio. La clave la genera la
   * pantalla y se conserva mientras el intento no termine bien: si la
   * respuesta se pierde y el cajero vuelve a apretar, se levanta UNA vez.
   */
  levantarPlata: (
    origenId: string,
    input: { destinoId: string; monto: number; motivo?: string; claveDeLevantada?: string },
  ) => http.post<{ saldoOrigen: number; saldoDestino: number }>(`/cuentas/${origenId}/levantadas`, input),
  /**
   * C4: registra el abono de Transbank: transfiere lo abonado de "por cobrar" al
   * banco y la comisión (si se concilia un período o un monto) como gasto. La
   * clave conserva la idempotencia del intento.
   */
  /**
   * Anula un depósito de la máquina mal anotado, con la clave de un
   * administrador y el motivo: la plata vuelve a "por cobrar", la comisión
   * sale de Gastos y sus días quedan libres para el depósito correcto.
   */
  anularAbonoTarjeta: (id: string, clave: string, motivo: string) =>
    http.post<{ descripcion?: string; montoAbonado?: number }>(`/cuentas/abonos-tarjeta/${id}/anulacion`, { clave, motivo }),
  registrarAbonoTarjeta: (input: {
    montoAbonado: number
    fecha: string
    desde?: string
    hasta?: string
    montoConciliado?: number
    /** Un servidor anterior lo ignora y concilia contra los dos juntos. */
    medio?: MedioDelDeposito
    destinoId: string
    origenId?: string
    clave?: string
  }) => http.post<{ abono: AbonoDeTarjeta; saldoOrigen: number; saldoDestino: number }>('/cuentas/abonos-tarjeta', input),
  /**
   * La tarjeta día por día, con lo que llegó al banco y lo atrasado (más de
   * `diasHabiles` días hábiles sin depósito). Un servidor anterior no tiene la
   * ruta: quien llama trata el error como "no hay vista".
   */
  tarjetaPorDia: (diasHabiles?: number) =>
    http.get<TarjetaPorDia>(`/cuentas/tarjeta-por-dia${diasHabiles ? `?diasHabiles=${diasHabiles}` : ''}`),
  /** C4: vendido, abonado, comisión, % y pendiente del período, con la lista de abonos. */
  conciliacionTarjeta: (desde: string, hasta: string) =>
    http.get<ConciliacionDeTarjeta>(`/cuentas/conciliacion-tarjeta?desde=${desde}&hasta=${hasta}`),
  /** `null` apaga cada tope; el campo ausente lo deja como estaba. */
  ajustarTopes: (id: string, topes: { fondoFijo?: number | null; topeDeEfectivo?: number | null }) =>
    http.patch(`/cuentas/${id}/topes`, topes),
  crearCuenta: (input: { nombre: string; tipo: string; saldoInicial?: number }) =>
    http.post<{ id: string }>('/cuentas', input),
  /** Con la clave de un ADMIN, tipeada de nuevo: redirige la plata del mostrador. */
  hacerPrincipal: (id: string, clave: string) => http.patch(`/cuentas/${id}/principal`, { clave }),
  /** Con la clave de un ADMIN. Exige saldo $0: la plata se retira antes, no se evapora. */
  eliminarCuenta: (id: string, clave: string) => http.post(`/cuentas/${id}/eliminacion`, { clave }),
  /** Etiquetar una cuenta con su uso. Sin clave: es ordenar, no mover plata. */
  cambiarCategoriaDeCuenta: (id: string, categoriaId: string | null) =>
    http.patch(`/cuentas/${id}/categoria`, { categoriaId }),
  categorias: () => http.get<CategoriaDeCaja[]>('/categorias-de-caja'),
  crearCategoria: (nombre: string) => http.post<{ id: string }>('/categorias-de-caja', { nombre }),
  eliminarCategoria: (id: string) => http.del(`/categorias-de-caja/${id}`),
  /**
   * PONER O SACAR PLATA de una cuenta, con motivo obligatorio: queda en la
   * bitácora y se puede anular. En una caja, solo con el turno abierto. Con un
   * servidor anterior (sin la ruta) cae al movimiento genérico de siempre.
   */
  ajustarSaldo: async (
    cuentaId: string,
    input: { delta: number; motivo: string; claveDeAjuste?: string; medioPago?: string },
  ): Promise<void> => {
    try {
      await http.post(`/cuentas/${cuentaId}/ajustes`, {
        delta: input.delta,
        motivo: input.motivo,
        ...(input.claveDeAjuste ? { claveDeAjuste: input.claveDeAjuste } : {}),
      })
    } catch (e) {
      if (!(e instanceof RespuestaConError && e.status === 404)) throw e
      const concepto = `${input.delta < 0 ? 'Sacó plata' : 'Puso plata'}: ${input.motivo}`
      await http.post(`/cuentas/${cuentaId}/movimientos`, {
        delta: input.delta,
        concepto,
        medioPago: input.medioPago,
        referenciaId: input.claveDeAjuste,
      })
    }
  },
  /** Anula un "Poner o sacar plata" con una reversa (no borra nada). */
  anularAjuste: (cuentaId: string, movimientoId: string) =>
    http.post<{ saldo: number; concepto: string }>(`/cuentas/${cuentaId}/ajustes/${movimientoId}/anulacion`, {}),
  /**
   * PASAR PLATA ENTRE DOS CUENTAS CUALESQUIERA (banco a caja, caja chica a
   * banco), con motivo. Con un servidor anterior cae a la levantada, que es la
   * misma transferencia desde la cuenta de origen.
   */
  transferir: async (input: {
    origenId: string
    destinoId: string
    monto: number
    motivo: string
    claveDeTransferencia?: string
  }): Promise<void> => {
    try {
      await http.post('/cuentas/transferencias', input)
    } catch (e) {
      if (!(e instanceof RespuestaConError && e.status === 404)) throw e
      await http.post(`/cuentas/${input.origenId}/levantadas`, {
        destinoId: input.destinoId,
        monto: input.monto,
        motivo: input.motivo,
        claveDeLevantada: input.claveDeTransferencia,
      })
    }
  },
  /**
   * Las cajas de los otros locales, sin saldo, para elegir adónde llevar la
   * plata (24-10-2026). Un servidor de antes no tiene la ruta: ninguna.
   */
  cajasDeOtrosLocales: () =>
    http
      .get<Array<{ id: string; nombre: string; sucursalId: string; local: string }>>('/cuentas/cajas-de-otros-locales')
      .catch(() => [] as Array<{ id: string; nombre: string; sucursalId: string; local: string }>),
  /**
   * LLEVAR PLATA DE UN LOCAL A OTRO (24-10-2026): sale de esta caja y entra en
   * la del otro local, como un solo movimiento, con la clave de un
   * administrador. Queda en la bitácora con los dos locales.
   */
  llevarAOtroLocal: (input: {
    origenId: string
    destinoId: string
    monto: number
    motivo: string
    claveAdmin: string
    claveDeTraslado?: string
  }) =>
    http.post<{ saldoOrigen: number | null; saldoDestino: number | null; localOrigen: string; localDestino: string }>(
      '/cuentas/entre-locales',
      input,
    ),
  /** Las categorías de gasto, para pagar un gasto con la plata del cajón sin tener el módulo de Gastos. */
  categoriasDeGasto: () => http.get<Array<{ id: string; nombre: string }>>('/cuentas/categorias-de-gasto'),
  /**
   * SACAR PLATA PARA UN GASTO DEL NEGOCIO: queda en Gastos con su categoría y
   * es ese gasto el que descuenta el cajón, una sola vez.
   */
  gastoDelCajon: (
    cuentaId: string,
    input: { monto: number; categoriaId: string; descripcion: string; claveDeGasto?: string },
  ) => http.post<{ gastoId: string }>(`/cuentas/${cuentaId}/gastos-del-cajon`, input),
  movimiento: (
    id: string,
    delta: number,
    concepto: string,
    /** Con qué entró o salió: sin esto el arqueo lo manda a "otros". */
    medioPago?: string,
    /** Dos llamadas con la misma referencia son un solo movimiento. */
    referenciaId?: string,
  ) => http.post(`/cuentas/${id}/movimientos`, { delta, concepto, medioPago, referenciaId }),
  /**
   * LAS MONEDAS DEL REDONDEO DEL EFECTIVO.
   *
   * Ruta propia y no `movimiento` porque la manda EL CAJERO: el movimiento
   * libre de la caja es del módulo Caja (y así se queda), pero anotar hasta
   * cinco pesos de diferencia lo tiene que poder hacer el que cobró. Antes
   * rebotaba con 403 y el POS se lo comía en silencio: la venta salía bien y el
   * cajón cerraba descuadrado.
   */
  redondeo: (
    cuentaId: string,
    delta: number,
    concepto: string,
    /** Dos llamadas con la misma referencia son un solo redondeo. */
    referenciaId?: string,
  ) => http.post(`/cuentas/${cuentaId}/redondeos`, { delta, concepto, referenciaId }),
  /** El cobro acredita la cuenta destino por evento (política de tesorería). */
  destinoPorMedio: () => http.get<DestinoPorMedio[]>('/cuentas/destino-por-medio'),
  guardarDestinoPorMedio: (destinos: { medio: string; cuentaId: string }[]) =>
    http.put<DestinoPorMedio[]>('/cuentas/destino-por-medio', { destinos }),
  /** Con tope de espera, como la venta: lleva clave de intento y se reintenta sin duplicar. */
  registrarCobro: (input: RegistrarCobroInput) =>
    http.post<{ id: string; total: number }>('/cobros', input, { tiempoMaximoMs: 30_000 }),
}
