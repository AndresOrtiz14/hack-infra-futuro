import { api, CONSOLIDADO, http } from './client'

export interface TotalesDelPeriodo {
  documentos: number
  neto: number
  iva: number
  total: number
  /** Plata devuelta con notas de crédito en el mismo período. */
  devuelto: number
  /** El IVA de esas notas (28-11-2026). Un servidor de antes no lo manda. */
  ivaDevuelto?: number
  /**
   * La garantía de los cascos cobrada en el período (29-11-2026, #30). Va
   * DENTRO de `total`: no es venta, es dinero del cliente. Un servidor de antes no la manda.
   */
  garantiaEnvases?: number
  /** La garantía devuelta con notas de crédito. Va dentro de `devuelto`. */
  garantiaDevuelta?: number
}

export interface VentasPorDia {
  dia: string
  total: number
  documentos: number
}

export interface VentasPorLocal {
  sucursalId: string
  nombre: string
  total: number
  documentos: number
}

export interface VentasPorProducto {
  productoId: string | null
  descripcion: string
  cantidad: number
  vendido: number
  /** `null` si el producto no tiene costo cargado: sin costo no hay margen que mostrar. */
  costo: number | null
  /**
   * Lo vendido SIN IVA, con la tasa que llevaba cada línea el día de la venta
   * (`sum(NETO_DE_LINEA)` en `reportes-ventas.query`).
   *
   * Llega `undefined` hasta que despliegue ese cambio del backend, y mientras
   * tanto la pantalla lo deriva de la tasa que el producto tiene HOY en el
   * catálogo, que no es lo mismo: si un producto pasó de exento a 19%, sus
   * ventas viejas se recalcularían con la tasa nueva. Por eso el campo es
   * opcional y no se inventa un número acá.
   */
  neto?: number | null
}

export interface RotacionPorMarca {
  marca: string
  /** Cuántas unidades de esa marca se vendieron en el período. */
  unidadesVendidas: number
  /** Cuánta plata dejó, al precio de venta. */
  vendido: number
  /** Cuántas unidades hay hoy en góndola. */
  unidadesEnGondola: number
  /** Cuánta plata está parada ahí, al costo. */
  plataParada: number
  /** Días desde la última venta. `null` = no se vendió nada en el período. */
  diasSinVender: number | null
}

export interface ReporteVentas {
  totales: TotalesDelPeriodo | null
  porDia: VentasPorDia[]
  porLocal: VentasPorLocal[]
  /**
   * Los que MÁS vendieron, cortados en 20. No son todos: cuántos hay está en
   * `productosDistintos`, y todos se piden con `productosDelPeriodo()`.
   */
  porProducto: VentasPorProducto[]
  /**
   * Cuántos productos distintos se vendieron en el período, no cuántos vinieron
   * en `porProducto`.
   *
   * ESTÁ PARA PODER DECIR QUE SE CORTÓ. La tabla mostraba 20 sin avisar, así que
   * el almacén que vende 300 cosas veía 20 y se quedaba con que esas eran todas.
   *
   * Llega `undefined` desde un servidor anterior a este cambio: ahí no se
   * inventa un número, simplemente no se dice nada.
   */
  productosDistintos?: number
  porMarca: RotacionPorMarca[]
}

/** Lo que le toca a cada vendedor, sobre lo COBRADO en el período. */
export interface ComisionDeVendedor {
  usuarioId: string | null
  nombre: string
  /** Lo que se cobró de las ventas que hizo. */
  cobrado: number
  /** Su porcentaje, o null si no gana comisión. */
  porcentaje: number | null
  comision: number
}

export const reportesApi = {
  /** Comisión de cada uno sobre lo cobrado. Lo fiado todavía no cuenta. */
  comisiones: (desde: string, hasta: string) =>
    http.get<ComisionDeVendedor[]>(
      `/reportes/comisiones?desde=${encodeURIComponent(desde)}&hasta=${encodeURIComponent(hasta)}`,
    ),
  ventas: (desde: string, hasta: string) =>
    http.get<ReporteVentas>(
      `/reportes/ventas?desde=${encodeURIComponent(desde)}&hasta=${encodeURIComponent(hasta)}`,
    ),
  /**
   * TODO lo vendido producto por producto, sin el tope de la pantalla.
   *
   * Es para el archivo que se baja: la tabla muestra los 20 que más vendieron
   * porque 300 filas no se leen, pero el Excel bajaba esos MISMOS 20, así que
   * el que lo abría para revisar un producto que no era de los más vendidos no
   * lo encontraba nunca y nada le avisaba que faltaba el resto.
   *
   * Se pide recién al apretar Bajar a Excel y no junto con el reporte: son
   * todas las filas y casi siempre nadie las mira.
   */
  productosDelPeriodo: (desde: string, hasta: string) =>
    http.get<{ porProducto: VentasPorProducto[] }>(
      `/reportes/ventas/productos?desde=${encodeURIComponent(desde)}&hasta=${encodeURIComponent(hasta)}`,
    ),
}

export interface FilaLibroVentas {
  fecha: string
  /**
   * 'boleta', 'factura', 'nota_credito' o 'nota_debito'. Las notas vienen desde
   * el 19-10: la de crédito con los montos en negativo (resta), la de débito en
   * positivo.
   */
  tipoDocumento: string
  folio: number | null
  numero: number | null
  rutReceptor: string | null
  razonSocial: string | null
  neto: number
  exento: number
  iva: number
  total: number
  anulada: boolean
  /**
   * 'emitida', 'congelada', 'anulada' o 'rechazada' (servidor del 19-10 en
   * adelante). Lo rechazado por el SII tomó folio pero no es una venta.
   */
  estado?: string
  /** La nota que tomó número pero nunca llegó al SII (sin folio): no resta IVA. */
  sinDocumentoSii?: boolean
  /** El código ante el SII (39, 41, 33, 34, 61, 56), o `null` si no tiene documento. */
  tipoDte?: number | null
}

export interface FilaLibroCompras {
  fecha: string
  numeroDocumento: string
  rutProveedor: string | null
  proveedor: string
  neto: number
  iva: number
  /** Lo que la factura cobra aparte del IVA: el impuesto a las bebidas y otros. */
  otrosImpuestos?: number
  /**
   * El impuesto a las bebidas separado por código, con su tasa. Vacío en las
   * facturas sin ILA y en las cargadas antes del 18-10-2026, que solo tienen
   * el total en `otrosImpuestos`.
   */
  ilaPorCodigo?: Array<{ codigo: string; tasa: number; monto: number }>
  total: number
  anulada: boolean
  /**
   * 'factura', 'factura_exenta' o 'nota_credito' (servidor del 19-10 en
   * adelante). La nota de crédito llega con los montos en negativo.
   */
  tipoDocumento?: string
}

export interface Libros {
  ventas: FilaLibroVentas[]
  compras: FilaLibroCompras[]
}

export const librosApi = {
  /**
   * Lo que el contador pide cada mes. Incluye los anulados, marcados. Las
   * ventas son del local que se está mirando; con `todoElNegocio`, de todos
   * (para el IVA, que se declara por RUT). Al que está atado a un local el
   * servidor le ignora el pedido y le da el suyo.
   */
  del: (desde: string, hasta: string, { todoElNegocio = false }: { todoElNegocio?: boolean } = {}) =>
    api<Libros>(
      `/reportes/libros?desde=${encodeURIComponent(desde)}&hasta=${encodeURIComponent(hasta)}`,
      todoElNegocio ? { headers: { 'X-Sucursal': CONSOLIDADO } } : {},
    ),
}

export interface ComparacionPeriodo {
  actual: number
  anterior: number
  documentosActual: number
  documentosAnterior: number
  /** `null` cuando el período anterior fue cero: no hay porcentaje contra nada. */
  variacion: number | null
}

export interface VentaPorHora {
  hora: number
  total: number
  documentos: number
}

export interface VentaPorDiaSemana {
  /** 0 = domingo … 6 = sábado. */
  dia: number
  total: number
  documentos: number
}

export interface VentaPorVendedor {
  usuarioId: string | null
  nombre: string
  total: number
  documentos: number
}

export interface ClienteDormido {
  clienteId: string
  nombre: string
  ultimaCompra: string
  diasSinComprar: number
  totalHistorico: number
}

export interface DashboardAvanzado {
  comparacion: ComparacionPeriodo | null
  porHora: VentaPorHora[]
  porDiaSemana: VentaPorDiaSemana[]
  porVendedor: VentaPorVendedor[]
  clientesDormidos: ClienteDormido[]
}

export const dashboardAvanzadoApi = {
  /** El detalle que se mira para decidir, no para controlar el día. */
  del: (desde: string, hasta: string, diasSinComprar = 30) =>
    http.get<DashboardAvanzado>(
      `/reportes/avanzado?desde=${encodeURIComponent(desde)}&hasta=${encodeURIComponent(hasta)}` +
        `&diasSinComprar=${diasSinComprar}`,
    ),
}
