import type { EstadoSii } from '../lib/boleta-ante-el-sii'
import { abrirArchivo, http } from './client'

export interface LineaVenta {
  productoId?: string | null
  descripcion: string
  cantidad: number
  /** Precio unitario NETO sin IVA (CLP entero). Opcional si viene el bruto. */
  precioUnitario?: number
  /** Precio unitario FINAL (IVA incluido): el total reproduce exacto la góndola. */
  precioUnitarioBruto?: number
  tasaIva: '19' | '0'
  unidadMedida?: string
  /** Rebaja en pesos sobre la línea completa, con IVA incluido (el redondeo va adentro). */
  descuento?: number
  /**
   * El renglón del casco: la garantía de un envase retornable. Va sin IVA y el
   * documento la declara como garantía. Un servidor anterior lo ignora.
   */
  garantiaEnvase?: boolean
  /**
   * La parte de `descuento` que es redondeo del precio (el six-pack de $5.990
   * son 6 a $999 y sobran $4). No es rebaja: el servidor no la cuenta para el
   * tope ni le saca la promo. Un servidor de antes la ignora y cobra lo mismo.
   */
  redondeo?: number
}

export interface CrearVentaInput {
  /**
   * `ticket` es el COMPROBANTE INTERNO: registra la venta (descuenta stock,
   * mueve la caja) pero no genera ningún DTE ni consume folios. Es para el
   * comercio que emite sus documentos tributarios en otro sistema.
   */
  tipoDocumento: 'boleta' | 'factura' | 'ticket'
  clienteId: string
  /** ISO 8601. */
  fecha: string
  formaPago: 'contado' | 'credito' | 'sin_costo'
  lineas?: LineaVenta[]
  /**
   * Identifica UN intento de cobro. Dos llamadas con la misma clave son el
   * mismo cobro: la segunda recupera la venta de la primera.
   *
   * POR QUÉ: si la respuesta se pierde (el wifi del local, el cajero que
   * aprieta Cobrar de nuevo porque "no pasó nada"), sin esto se creaba una
   * SEGUNDA venta con los mismos productos: el cliente se iba con un ticket y
   * el negocio quedaba con dos ventas, doble descuento de stock y el doble de
   * plata declarada.
   */
  claveIdempotencia?: string
  /**
   * La caja del local está cerrada y quien vende dijo que cobra igual
   * (03-11-2026): la venta queda fuera del cuadre. Sin esto, el servidor
   * contesta 409 `CAJA_CERRADA_AL_VENDER` (ver `lib/turno-al-cobrar`).
   */
  conCajaCerrada?: boolean
  /**
   * La guía de despacho que esta venta factura.
   *
   * Si viene, inventario NO descuenta stock al emitirla: la mercadería salió
   * cuando se despachó la guía. Sin esto, facturar una guía descontaba el stock
   * por segunda vez y el sistema decía que había la mitad de lo que había.
   */
  remitoOrigenId?: string
  /**
   * La autorización de un administrador para un descuento a mano sobre el tope
   * (la devuelve `mostradorApi.autorizarDescuento`). Sin ella el servidor
   * rechaza la venta con 409 `DESCUENTO_SIN_AUTORIZAR`.
   */
  autorizacionDescuentoId?: string
  /** La autorización de un administrador para vender sin boleta (ver `lib/vender-sin-boleta`). */
  autorizacionInternoId?: string
}

export interface LineaVentaResumen {
  id: string
  productoId: string | null
  descripcion: string
  cantidad: number
  /** 'un', 'kg', 'lt'... Opcional porque un backend anterior no la manda. */
  unidadMedida?: string
  precioUnitario: number
  precioUnitarioBruto: number | null
  tasaIva: number
  /** Rebaja de la línea en pesos con IVA (la promoción va acá). Un backend anterior no la manda. */
  descuento?: number
  subtotal: number
  /** Solo en el casco (la garantía de un envase retornable). Un backend anterior no la manda. */
  garantiaEnvase?: boolean
}

/**
 * Lo que la venta dejó de verdad, después de las devoluciones.
 *
 * Sumar `totales.total` a secas es lo que hacía que una venta devuelta entera
 * siguiera contando en el Resumen: el gráfico igual de alto y una ganancia que
 * no existía.
 */
export function totalNeto(v: { totales: { total: number }; acreditado?: number }): number {
  return v.totales.total - (v.acreditado ?? 0)
}

/**
 * LO QUE SE COBRÓ POR ESE RENGLÓN, IVA incluido: el precio de góndola por la
 * cantidad, MENOS la rebaja de la línea.
 *
 * Sin restar la rebaja, el detalle de Mis ventas mostraba renglones que suman
 * más que el total: la venta de seis cervezas con la promo "6 por $6.000"
 * decía Subtotal $6.990 y Total $6.000, y el que la miraba creía que el
 * sistema le había perdido $990. Es la misma cuenta que hace el papel
 * (`lineaDelPapel`), el servidor (`LineaVenta.subtotalBruto()`) y la nota de
 * crédito, así que las cuatro dicen lo mismo.
 *
 * OJO: `subtotal` que devuelve el backend es NETO (sin IVA), así que usarlo
 * como total del renglón subfactura el ticket. Sirve de respaldo solo para
 * líneas viejas sin precio bruto, que además nunca llevan rebaja.
 */
export function totalLinea(l: LineaVentaResumen): number {
  return l.precioUnitarioBruto != null
    ? Math.max(0, Math.round(l.precioUnitarioBruto * l.cantidad) - (l.descuento ?? 0))
    : l.subtotal
}

export interface VentaTotales {
  netoGravado: number
  exento: number
  iva: number
  total: number
}

export interface Venta {
  id: string
  tipoDocumento: string
  clienteId: string
  fecha: string
  estado: string
  correlativo: number
  /** El que la venta guarda cuando el SII acepta el documento. */
  folio: number | null
  /**
   * El folio que fiscal asignó al emitir: el mismo que lleva la boleta impresa,
   * desde el primer segundo. `null` en el comprobante interno y en la venta que
   * quedó sin folio. Opcional porque un backend anterior no lo manda.
   */
  folioAsignado?: number | null
  /** Dato FISCAL del DTE: 'contado' | 'credito' | 'sin_costo'. */
  formaPago?: string
  /**
   * Con qué entró la plata ('efectivo', 'debito'...). Solo viene en el DETALLE
   * (`consultar`), nunca en el listado: ahí sería una consulta por fila.
   */
  medioPago?: string | null
  /**
   * Con qué tarjeta se pagó, cuando el cobro pasó por la máquina integrada.
   * Solo en el DETALLE. Un backend anterior no lo manda.
   */
  tarjeta?: { marca: string | null; ultimos4: string | null; autorizacion: string | null } | null
  /** Quién hizo la venta. Viene en el listado y en el detalle. */
  vendedor?: string | null
  /**
   * El local donde se hizo la venta. Solo viene en el DETALLE (`consultar`): la
   * nota de crédito hecha desde "Todos los locales" lo propone. Un backend
   * anterior no lo manda.
   */
  sucursalId?: string | null
  /** Plata ya devuelta con notas de crédito. 0 = no se devolvió nada. */
  acreditado?: number
  /**
   * En qué va su boleta ante el SII (ver `lib/boleta-ante-el-sii`). `null` en
   * el comprobante interno. Opcional porque un backend anterior no lo manda.
   */
  estadoSii?: EstadoSii | null
  /** Quedó sin boleta y el sistema dejó de intentarlo: el administrador la emite con un botón. */
  boletaSePuedeEmitir?: boolean
  /**
   * A quién se le emitió, congelado al emitir: lo que imprime el papel de la
   * factura. `null` en la boleta al consumidor final; un backend anterior no lo manda.
   */
  receptor?: ReceptorDeLaVenta | null
  /**
   * Lo que dijo el SII cuando la rechazó. Solo en la rechazada que lo tenga;
   * un backend anterior no lo manda.
   */
  motivoRechazoSii?: string | null
  /**
   * Cuántas veces se volvió a mandar al SII sin corregir nada (el tope es dos).
   * Un backend anterior no lo manda.
   */
  reenviosSinCambios?: number
  lineas: LineaVentaResumen[]
  totales: VentaTotales
}

/** Cómo se le devuelve la plata al anular una venta que el SII no aceptó. */
export type FormaDevolucion = 'efectivo' | 'tarjeta' | 'a_favor'

/** Lo que contesta "volver a enviar al SII". */
export interface ResultadoDelReenvio {
  folioNuevo: number
  folioAnulado: number
  conCambios: boolean
  reenviosSinCambiosQuedan: number
}

export interface ReceptorDeLaVenta {
  rut: string
  razonSocial: string | null
  giro: string | null
  direccion: string | null
  comuna: string | null
  ciudad: string | null
}

/**
 * Qué pedazo del historial se pide. NINGUNA pantalla pide todo: el backend
 * corta en 500 filas aunque se le pida más, así que pedir "todo" no trae todo,
 * trae las 500 últimas y hace creer que el negocio vendió eso.
 */
export interface FiltroVentas {
  /** ISO 8601, inclusive. */
  desde?: string
  /** ISO 8601, inclusive. */
  hasta?: string
  estado?: string[]
  /**
   * Lo escrito en el buscador de Mis ventas: número del papel, nombre de un
   * producto, o nombre o RUT del cliente.
   *
   * VA AL SERVIDOR y no se filtra acá. Filtrándolo en el navegador solo se
   * miraban las 100 filas que alcanzaron a bajar: con 209 ventas en el mes,
   * buscar la boleta 17 contestaba "No hay ventas en este período" sobre una
   * boleta que estaba en la base.
   */
  busca?: string
  /**
   * Con qué se pagó: 'efectivo', 'debito', 'credito', 'transferencia', o
   * 'fiado' (la venta a crédito sin cobro). VA AL SERVIDOR, igual que el
   * buscador: el medio no viene en el listado. Un servidor anterior lo ignora.
   */
  medioPago?: string
  /** Quién atendió: el id de la persona. Un servidor anterior lo ignora. */
  vendedorId?: string
  /** De qué cliente: sus ventas, por su id y no por el nombre. Un servidor anterior lo ignora. */
  clienteId?: string
  limite?: number
  offset?: number
}

/**
 * CUÁNTAS Y CUÁNTO SUMAN, con el filtro entero y no con la página.
 *
 * `GET /ventas` devuelve una tanda, así que quien suma en pantalla suma lo que
 * alcanzó a cargar. Este es el hermano del listado: recibe los mismos filtros y
 * responde dos números sobre TODAS las filas, sin traer ninguna.
 */
export interface ResumenDeVentas {
  /** Cuántos documentos hay con ese filtro. */
  cantidad: number
  /** La suma de los totales de esos documentos, en pesos. */
  monto: number
  /**
   * El texto del buscador que el servidor APLICÓ, o `null` si no se buscó.
   *
   * ES LA CONFIRMACIÓN DE QUE LE ENTENDIERON, y por eso se mira antes de creerle
   * al número. Un servidor anterior a esto descarta `?busca=` en silencio y
   * contesta los números del período entero: sin este campo, la pantalla
   * mostraría $324.251 arriba de una búsqueda que encontró una boleta de
   * $6.000. Llega `undefined` desde ese servidor viejo, que es justo lo que se
   * necesita para darse cuenta.
   */
  busca?: string | null
  /** El medio de pago que el servidor aplicó. `undefined` si no se pidió o si el servidor es anterior. */
  medioPago?: string
  /** La persona que el servidor aplicó. `undefined` si no se pidió o si el servidor es anterior. */
  vendedorId?: string
}

export interface PaginaVentas {
  items: Venta[]
  /** Cuántas hay con ese filtro. Mayor que `items.length` = falta pedir más. */
  total: number
  limite: number
  offset: number
}

function query(filtro: FiltroVentas = {}): string {
  const p = new URLSearchParams()
  if (filtro.desde) p.set('desde', filtro.desde)
  if (filtro.hasta) p.set('hasta', filtro.hasta)
  for (const e of filtro.estado ?? []) p.append('estado', e)
  // Vacío o solo espacios es "sin buscador": mandarlo igual haría que el
  // servidor filtre por nada y la pantalla se vaciara sola.
  if (filtro.busca?.trim()) p.set('busca', filtro.busca.trim())
  if (filtro.medioPago) p.set('medioPago', filtro.medioPago)
  if (filtro.vendedorId) p.set('vendedorId', filtro.vendedorId)
  if (filtro.clienteId) p.set('clienteId', filtro.clienteId)
  if (filtro.limite != null) p.set('limite', String(filtro.limite))
  if (filtro.offset != null) p.set('offset', String(filtro.offset))
  const s = p.toString()
  return s ? `?${s}` : ''
}

/**
 * Cuánto se espera al servidor en el cobro. Sin tope, un pedido que nunca vuelve
 * dejaba "Cobrando" para siempre. Se reintenta con la misma clave del intento,
 * así que vencer la espera no duplica la venta si el servidor igual la hizo.
 */
export const ESPERA_MAXIMA_DEL_COBRO_MS = 30_000

export const ventasApi = {
  crearBorrador: (input: CrearVentaInput) =>
    http.post<{ id: string }>('/ventas', input, { tiempoMaximoMs: ESPERA_MAXIMA_DEL_COBRO_MS }),
  /** El backend NO devuelve la venta completa: solo el correlativo asignado. */
  emitir: (id: string) =>
    http.post<{ correlativo: number }>(`/ventas/${id}/emitir`, undefined, { tiempoMaximoMs: ESPERA_MAXIMA_DEL_COBRO_MS }),
  anular: (id: string) => http.post(`/ventas/${id}/anular`),
  /**
   * ANULAR UNA VENTA QUE EL SII NO ACEPTÓ: devuelve la plata como se elija y
   * repone el stock. Si quien anula no es administrador, va la clave de uno.
   */
  anularRechazada: (id: string, datos: { formaDevolucion: FormaDevolucion; clave?: string }) =>
    http.post(`/ventas/${id}/anular`, datos),
  /**
   * VOLVER A MANDAR AL SII una venta que no aceptó, con folio nuevo. Sin
   * `receptor` va igual que antes (hasta dos veces); con él, con los datos del
   * cliente corregidos. Gasta un folio: si quien lo manda no es administrador,
   * va la `clave` de uno (como al anular).
   */
  reenviar: (id: string, receptor?: ReceptorDeLaVenta | null, clave?: string | null) =>
    http.post<ResultadoDelReenvio>(`/ventas/${id}/reenviar`, {
      ...(receptor ? { receptor } : {}),
      ...(clave ? { clave } : {}),
    }),
  /** Cuando el SII rechazó un envío entero: todas las no aceptadas, sin cambios. Con la clave de un administrador si quien lo pide no es uno. */
  reenviarRechazadas: (clave?: string | null) =>
    http.post<{ reenviadas: number; sinReenviar: Array<{ ventaId: string; numero: number | null; motivo: string }> }>(
      '/ventas/reenviar-rechazadas',
      clave ? { clave } : {},
    ),
  /** La página completa, con el total, para quien pagina de verdad. */
  pagina: (filtro?: FiltroVentas) => http.get<PaginaVentas>(`/ventas${query(filtro)}`),
  /**
   * Los dos números del filtro completo. `limite` y `offset` no se mandan: son
   * de la página y acá la pregunta es por todo lo que cae en el filtro.
   */
  resumen: (filtro?: FiltroVentas) =>
    http.get<ResumenDeVentas>(
      `/ventas/resumen${query({
        desde: filtro?.desde,
        hasta: filtro?.hasta,
        estado: filtro?.estado,
        // El buscador SÍ va: es el mismo criterio que el listado, para que los
        // números de arriba hablen de las ventas que muestra la tabla de abajo.
        busca: filtro?.busca,
        // Los otros dos filtros también: el número de arriba es el de lo filtrado.
        medioPago: filtro?.medioPago,
        vendedorId: filtro?.vendedorId,
      })}`,
    ),
  /**
   * Solo las filas, para quien calcula algo sobre una ventana acotada (el
   * cierre de caja, los favoritos del POS). Pasar SIEMPRE un filtro: sin él se
   * reciben las 100 últimas y el cálculo sale mal sin avisar.
   */
  listar: async (filtro?: FiltroVentas) => (await http.get<PaginaVentas>(`/ventas${query(filtro)}`)).items,
  /**
   * TODAS las que caen en el filtro, pidiendo página tras página hasta agotar.
   *
   * Es para lo que tiene que dar exacto y no admite un corte: el cierre de caja
   * suma las ventas del turno, y con 501 ventas un límite fijo le dejaba plata
   * afuera y le mostraba al cajero un descuadre que no existía. El filtro tiene
   * que venir acotado igual (un turno, un mes), porque acá el tope lo pone el
   * rango, no el límite.
   */
  todas: async (filtro: FiltroVentas): Promise<Venta[]> => {
    const items: Venta[] = []
    let offset = 0
    // Freno duro: 40 páginas de 500 son 20.000 ventas. Si un rango da más que
    // eso, el problema es el rango, y seguir pidiendo solo cuelga el navegador.
    for (let pagina = 0; pagina < 40; pagina++) {
      const r = await http.get<PaginaVentas>(`/ventas${query({ ...filtro, limite: 500, offset })}`)
      items.push(...r.items)
      offset += r.items.length
      if (r.items.length === 0 || items.length >= r.total) break
    }
    return items
  },
  consultar: (id: string) => http.get<Venta>(`/ventas/${id}`),
  /**
   * El comprobante en papel de 80 mm que genera Gestio. NO es el PDF del DTE:
   * ese lo produce el proveedor y exige un DTE ya enviado, así que no existe ni
   * para el comprobante interno ni en modo simulado.
   */
  abrirComprobantePdf: (id: string) => abrirArchivo(`/ventas/${id}/comprobante.pdf`),
}
