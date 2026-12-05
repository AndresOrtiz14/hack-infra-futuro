import { http } from './client'
import type { Producto } from './productos'
import type { CausaDeLaMerma } from '../lib/acciones-de-la-fila'
import { MOVIMIENTOS_POR_TRAMO } from '../lib/historial-de-stock'
import { parametrosDeLaTabla, type Orden, type Rangos } from '../lib/orden-y-filtros'

export interface Stock {
  productoId: string
  cantidad: number
  stockMinimo: number
  bajoMinimo: boolean
}

export interface MovimientoStock {
  id: string
  tipo: string
  motivo: string
  cantidad: number
  cantidadResultante: number
  occurredOn: string
  referenciaId: string | null
}

/** Un lote con fecha de vencimiento, visto desde la pantalla. */
export interface LotePorVencer {
  id: string
  productoId: string
  nombre: string
  /** Lo que se anotó cuando llegó. */
  cantidad: number
  /** Lo que de verdad podría perderse: nunca más de lo que queda en góndola. */
  enRiesgo: number
  fecha: string
  /** Negativo = ya se pasó. 0 = vence hoy. */
  diasRestantes: number
  unidad: string
  /** Lo que costó lo que está en riesgo, o null si el producto no tiene costo. */
  costo: number | null
}

/**
 * Lo que contesta el servidor al mover stock a mano (entrada, salida, merma y
 * ajuste).
 *
 * `ya-estaba` es la respuesta a la misma clave repetida: la llegada ya había
 * quedado anotada y no se volvió a sumar. No es un error. El servidor viejo
 * contestaba `registrado` como texto suelto o nada, así que puede faltar.
 */
export interface RespuestaDelMovimiento {
  /** `sin-cambio`: el recuento calzaba con lo que había (servidor del 19-10 en adelante). */
  resultado?: 'registrado' | 'ya-estaba' | 'sin-cambio'
}

/** Lo que pasó con cada producto de una toma de inventario. */
export interface LineaContada {
  productoId: string
  contado: number
  estado: 'corregido' | 'coincide' | 'ya-estaba' | 'sin-ficha' | 'no-se-pudo'
  /** Lo que el sistema tenía a la hora en que se contó. */
  saldoAlMomento: number | null
  diferencia: number
  quedo: number | null
  mensaje?: string
}

/**
 * La diferencia de lo corregido en plata, a costo y sin IVA, como la mide el
 * servidor desde el 19-10 (y si es grande, le avisa al dueño).
 */
export interface DiferenciaDelConteo {
  /** Con signo: negativo = faltó mercadería. */
  plata: number
  /** Sin importar el signo: lo que sobra no tapa lo que falta. */
  plataMovida: number
  porcentaje: number
  grande: boolean
  /** Del que más plata movió al que menos. `plata` en null = sin costo cargado. */
  productos: Array<{ productoId: string; descripcion: string; diferencia: number; plata: number | null }>
}

export interface ResultadoDelConteo {
  lineas: LineaContada[]
  corregidos: number
  coinciden: number
  /** Ausente si no hubo nada corregido, o con un servidor de antes. */
  diferencia?: DiferenciaDelConteo
}

/** Un local abierto y si el producto se vende ahí (24-10-2026). */
export interface ProductoEnUnLocal {
  sucursalId: string
  nombre: string
  seVende: boolean
  /** Lo que hay ahí, o `null` si todavía no tiene ficha en ese local. */
  cantidad: number | null
}

/** Qué fichas mira la lista de Stock: todas, para reponer o con faltante. */
export type VistaDeStock = 'todas' | 'bajo' | 'negativo'

/** Las cuatro tarjetas de arriba de Stock: de todas las fichas, no de la página. */
export interface ResumenDelStock {
  fichas: number
  /** Lo que vale lo que está en góndola, al costo cargado. */
  plata: number
  bajo: number
  sinStock: number
  negativos: number
}

/** Una página de Stock (`GET /inventario/stock/pagina`): cada ficha con su producto. */
export interface PaginaDeStock {
  filas: Array<{ producto: Producto; stock: Stock }>
  /** La que vino: si se pidió una después de la última, es la última. */
  pagina: number
  porPagina: number
  /** Al menos 1. */
  paginas: number
  /** Cuántas fichas calzan con la vista y la búsqueda. */
  total: number
  resumen: ResumenDelStock
  /** Lo que valen todas las que calzan, no solo las de la página. Un servidor de antes no lo manda. */
  plata?: number
}

export interface FiltroDeStock {
  /** Desde 1. */
  pagina: number
  vista: VistaDeStock
  /** Lo escrito en el buscador, tal cual: el servidor le saca las tildes. */
  buscar?: string
  porPagina?: number
  /** Por nombre, stock, mínimo o plata. Sin esto: primero el faltante y lo que hay que reponer. */
  orden?: Orden | null
  /** De stock, mínimo o plata. */
  rangos?: Rangos
}

export const inventarioApi = {
  /**
   * LA PANTALLA STOCK DE A UNA PÁGINA (26-11-2026): la base cruza cada ficha
   * con su producto, busca, filtra, ordena (el faltante primero, después lo que
   * hay que reponer, el resto por nombre) y suma las tarjetas de arriba.
   */
  paginaDeStock: ({ pagina, vista, buscar, porPagina, ...tabla }: FiltroDeStock) => {
    const params = new URLSearchParams({ pagina: String(pagina), vista, ...parametrosDeLaTabla(tabla) })
    if (porPagina !== undefined) params.set('porPagina', String(porPagina))
    if ((buscar ?? '').trim() !== '') params.set('buscar', (buscar ?? '').trim())
    return http.get<PaginaDeStock>(`/inventario/stock/pagina?${params.toString()}`)
  },
  /**
   * Los productos apagados en el local de la sesión: no aparecen en el
   * mostrador ni en el conteo (24-10-2026). Un servidor de antes no tiene la
   * ruta: eso es "ninguno", no un error que mostrar.
   */
  apagadosAqui: () =>
    http
      .get<{ productoIds: string[] }>('/inventario/donde-se-vende/apagados-aqui')
      .then((r) => r.productoIds)
      .catch(() => [] as string[]),
  /** Los locales abiertos y si el producto se vende en cada uno. */
  dondeSeVende: (productoId: string) => http.get<ProductoEnUnLocal[]>(`/inventario/donde-se-vende/${productoId}`),
  /** Lo prende o lo apaga en un local; su stock ahí se conserva. */
  cambiarDondeSeVende: (productoId: string, sucursalId: string, seVende: boolean) =>
    http.put(`/inventario/donde-se-vende/${productoId}`, { sucursalId, seVende }),
  /** Lo que vence dentro de N días, y lo ya vencido primero. */
  porVencer: (dias?: number) =>
    http.get<LotePorVencer[]>(`/inventario/vencimientos${dias !== undefined ? `?dias=${dias}` : ''}`),
  /** Anota hasta cuándo dura lo que acaba de llegar. */
  anotarVencimiento: (productoId: string, cantidad: number, fecha: string) =>
    http.post<{ id: string }>(`/inventario/vencimientos/${productoId}`, { cantidad, fecha }),
  /** Se pasó: baja del stock como merma. Sin cantidad, se tira todo el lote. */
  darDeBajaVencido: (id: string, cantidad?: number) =>
    http.post(`/inventario/vencimientos/${id}/dar-de-baja`, { cantidad }),
  /** Se vendió antes de vencer: apaga el aviso sin tocar el stock. */
  vencimientoVendido: (id: string) => http.post(`/inventario/vencimientos/${id}/vendido`),
  /** Abre la ficha de stock de un producto recién creado (stock inicial + mínimo). */
  abrir: (productoId: string, cantidadInicial?: number, stockMinimo?: number) =>
    http.post('/inventario/stock', { productoId, cantidadInicial, stockMinimo }),
  /** Todas las fichas del tenant en una sola llamada (adiós N+1). */
  listarStocks: () => http.get<Stock[]>('/inventario/stock'),
  stock: (productoId: string) => http.get<Stock>(`/inventario/stock/${productoId}`),
  bajoMinimo: () => http.get<Stock[]>('/inventario/bajo-minimo'),
  /**
   * El historial de un producto, de a tramos, del más reciente hacia atrás
   * (#118 de la lista del 29-11): `desde` es el lugar (0 es el más reciente).
   * Un servidor de antes ignora el tramo y lo manda entero.
   */
  movimientos: (productoId: string, tramo: { desde: number; cuantos: number } = { desde: 0, cuantos: MOVIMIENTOS_POR_TRAMO }) =>
    http.get<MovimientoStock[]>(`/inventario/movimientos/${productoId}?desde=${tramo.desde}&cuantos=${tramo.cuantos}`),
  /**
   * `enBultos` convierte con la presentación del producto (2 sacos → 50 kg).
   *
   * `claveIdempotencia` es la identidad de ESTA llegada (ver
   * `clave-de-intento`): la misma en cada reintento, así la mercadería no se
   * suma dos veces. Lo mismo vale para la salida, la merma y el ajuste.
   */
  entrada: (
    productoId: string,
    cantidad: number,
    motivo: string,
    enBultos = false,
    claveIdempotencia?: string,
    /** En qué presentación viene (la caja de 24): el servidor convierte con esa. */
    presentacionId?: string,
  ) =>
    http.post<RespuestaDelMovimiento | undefined>(`/inventario/stock/${productoId}/entrada`, {
      cantidad,
      motivo,
      enBultos,
      claveIdempotencia,
      ...(presentacionId ? { presentacionId } : {}),
    }),
  /** `causa`: por qué salió (se venció, se rompió...). Un servidor de antes la descarta. */
  salida: (productoId: string, cantidad: number, motivo: string, claveIdempotencia?: string, causa?: CausaDeLaMerma) =>
    http.post<RespuestaDelMovimiento | undefined>(`/inventario/stock/${productoId}/salida`, {
      cantidad,
      motivo,
      claveIdempotencia,
      ...(causa !== undefined ? { causa } : {}),
    }),
  ajuste: (productoId: string, cantidadNueva: number, motivo?: string, claveIdempotencia?: string) =>
    http.post<RespuestaDelMovimiento | undefined>(`/inventario/stock/${productoId}/ajuste`, {
      cantidadNueva,
      motivo,
      claveIdempotencia,
    }),
  /**
   * LA TOMA DE INVENTARIO: lo contado, producto por producto, con la hora en
   * que se contó cada uno. La misma `claveIdempotencia` en cada tanda de la
   * misma toma: reenviar no corrige dos veces.
   *
   * `relojDelAparato` es la hora que marca este aparato al mandar (revisión del
   * 28-11-2026, #112): con ella el servidor pasa las horas del conteo a su
   * propio reloj. Con el PC del mostrador atrasado, lo vendido justo antes de
   * contar se descontaba dos veces. Un servidor de antes no lo lee.
   */
  contar: (
    momento: string,
    claveIdempotencia: string,
    lineas: Array<{ productoId: string; contado: number; momento?: string }>,
    ahora: () => Date = () => new Date(),
  ) =>
    http.post<ResultadoDelConteo>('/inventario/conteo', {
      momento,
      claveIdempotencia,
      lineas,
      relojDelAparato: ahora().toISOString(),
    }),
  fijarMinimo: (productoId: string, stockMinimo: number) =>
    http.patch(`/inventario/stock/${productoId}/minimo`, { stockMinimo }),
  /**
   * Lo que se perdió: se venció, se rompió, no se vendió.
   *
   * Es una salida de stock con motivo `merma`, y no un ajuste, porque son dos
   * preguntas distintas: el ajuste corrige un error de conteo, la merma
   * registra plata que el negocio perdió de verdad.
   */
  merma: (productoId: string, cantidad: number, claveIdempotencia?: string, causa?: CausaDeLaMerma) =>
    http.post<RespuestaDelMovimiento | undefined>(`/inventario/stock/${productoId}/salida`, {
      cantidad,
      motivo: 'merma',
      claveIdempotencia,
      ...(causa !== undefined ? { causa } : {}),
    }),
  resumenMerma: (desde: string, hasta: string) =>
    http.get<ResumenMerma>(
      `/inventario/merma?desde=${encodeURIComponent(desde)}&hasta=${encodeURIComponent(hasta)}`,
    ),
}

export interface MermaPorProducto {
  productoId: string
  nombre: string
  cantidad: number
  /** `null` si el producto no tiene costo cargado: sin costo no hay plata que mostrar. */
  costo: number | null
}

export interface ResumenMerma {
  costoTotal: number
  productos: number
  detalle: MermaPorProducto[]
}

export interface ProduccionDeProducto {
  productoId: string
  nombre: string
  unidad: string
  producido: number
  vendido: number
  perdido: number
  /** Lo que quedó al cerrar. */
  enStock: number
}

export interface ResultadoProduccion {
  registrados: number
  /**
   * Renglones que el servidor reconoció como repetidos y NO volvió a sumar.
   * Se informa aparte a propósito: decirle "registrado" al panadero cuando en
   * realidad se descartó es lo que le hacía creer que sus 10 marraquetas extra
   * habían entrado.
   */
  yaEstaban: number
  fallidos: Array<{ productoId: string; motivo: string }>
}

export const produccionApi = {
  delDia: (desde: string, hasta: string) =>
    http.get<ProduccionDeProducto[]>(
      `/inventario/produccion?desde=${encodeURIComponent(desde)}&hasta=${encodeURIComponent(hasta)}`,
    ),
  /**
   * La horneada completa de una vez.
   *
   * `claveIdempotencia` es la identidad de ESTA carga: la pantalla la genera y
   * la reenvía tal cual si reintenta, así el doble toque o el reintento por
   * wifi caído no anotan la horneada dos veces (y con ella los insumos que la
   * receta descuenta). Se regenera cuando el panadero corrige las cantidades,
   * porque esa ya es otra carga y tiene que entrar.
   *
   * Sin ella el servidor todavía protege el doble toque por contenido y minuto,
   * pero es el respaldo, no el camino: dos cargas legítimamente idénticas
   * dentro del mismo minuto se reconocerían como una.
   */
  registrar: (
    items: Array<{ productoId: string; cantidad: number }>,
    claveIdempotencia?: string,
  ) =>
    http.post<ResultadoProduccion>('/inventario/produccion', { items, claveIdempotencia }),
}
