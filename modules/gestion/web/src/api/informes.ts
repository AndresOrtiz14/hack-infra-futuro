import { bajarArchivo, http } from './client'

/**
 * LO QUE QUEDÓ DEL PERÍODO (19-10-2026): ventas netas menos lo que costó la
 * mercadería vendida menos los gastos. Lo calcula el servidor, así el Resumen,
 * Reportes y el Excel dicen lo mismo.
 */
export interface LoQueQuedo {
  desde: string
  hasta: string
  /** Sin IVA y menos lo devuelto con notas de crédito. */
  ventasNetas: number
  costoDeLoVendido: number
  /** Los que se restan: los del local, o todos mirando el negocio entero. */
  gastos: number
  /** Parado en un local: los generales del negocio, que se dicen aparte y no se restan. */
  gastosGenerales: number
  loQueQuedo: number
  /** Productos vendidos sin costo cargado: su costo no se pudo restar. */
  productosSinCosto: number
  vendidoSinCosto: number
  /**
   * Lo que se perdió, al costo (28-11-2026): la merma anotada y lo que faltó al
   * contar el stock. Ya restados en `loQueQuedo`. Un servidor de antes no los manda.
   */
  merma?: number
  faltoAlContar?: number
  /** La comisión de las recargas y pagos de cuentas: ya sumada en `loQueQuedo`. */
  comisionDeServicios?: number
  /** La mercadería anotada en Gastos: se dice aparte y NO se resta (ya está en el costo de lo vendido). */
  gastosDeMercaderia?: number
}

/**
 * LAS VENTAS EN EXCEL, CON GRÁFICOS (19-10-2026). Un .xlsx de verdad que arma
 * el servidor, con una hoja por tema y su gráfico al lado. Los días van como
 * 'AAAA-MM-DD' (el día de acá, los dos incluidos): el servidor los convierte a
 * su hora, sin correrlos.
 */
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

export const informesApi = {
  /** Días 'AAAA-MM-DD', los dos incluidos. */
  loQueQuedo: (desde: string, hasta: string) => http.get<LoQueQuedo>(`/informes/lo-que-quedo?desde=${desde}&hasta=${hasta}`),
  /** Desde Ventas: el resumen contra el período anterior, por día, los medios de pago y cada venta. */
  ventasEnExcel: (desde: string, hasta: string) => bajarArchivo(`/informes/ventas.xlsx?desde=${desde}&hasta=${hasta}`, `ventas-${desde}-al-${hasta}.xlsx`, XLSX),
  /** Desde Reportes: todo eso y además productos con lo que dejan, vendedores, horas, días, locales y marcas. */
  reportesEnExcel: (desde: string, hasta: string) => bajarArchivo(`/informes/reportes.xlsx?desde=${desde}&hasta=${hasta}`, `reportes-${desde}-al-${hasta}.xlsx`, XLSX),
}
