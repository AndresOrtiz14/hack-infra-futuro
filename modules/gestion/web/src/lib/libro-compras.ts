import type { FilaLibroCompras } from '../api/reportes'
import type { Columna } from './exportar'
import { CODIGOS_ILA, esCodigoIla, rotuloIla, type CodigoIla } from './impuesto-a-las-bebidas'

/**
 * LAS COLUMNAS DEL LIBRO DE COMPRAS QUE SE LE MANDA AL CONTADOR.
 *
 * El servidor ya entregaba los "otros impuestos" de cada factura y esta
 * pantalla los descartaba: el contador veía neto más IVA y un total que no
 * calzaba, en la botillería en casi todas las filas. Ahora van, y el impuesto
 * a las bebidas además separado por código, que es como lo pide el libro
 * (código, tasa y monto) y lo que va a necesitar para el F29.
 *
 * Una columna por código, solo de los códigos que aparecen en el período: la
 * verdulería no tiene por qué ver cinco columnas vacías. Las facturas cargadas
 * antes del 18-10-2026 no tienen el detalle por código; su impuesto queda en
 * "Otros impuestos" y en blanco en las de cada código.
 */
export function columnasLibroCompras(filas: FilaLibroCompras[]): Columna<FilaLibroCompras>[] {
  const presentes = new Set<CodigoIla>()
  for (const f of filas) {
    for (const i of f.ilaPorCodigo ?? []) if (esCodigoIla(i.codigo)) presentes.add(i.codigo)
  }
  const porCodigo: Columna<FilaLibroCompras>[] = CODIGOS_ILA.filter((c) => presentes.has(c)).map((codigo) => ({
    encabezado: `ILA ${codigo} · ${rotuloIla(codigo)}`,
    valor: (f: FilaLibroCompras) =>
      (f.ilaPorCodigo ?? []).filter((i) => i.codigo === codigo).reduce((suma, i) => suma + i.monto, 0) || '',
  }))
  return [
    { encabezado: 'Fecha', valor: (f) => f.fecha },
    // La nota de crédito va con los montos en negativo: resta del IVA crédito.
    {
      encabezado: 'Tipo',
      valor: (f) =>
        f.tipoDocumento === 'nota_credito' ? 'Nota de crédito' : f.tipoDocumento === 'factura_exenta' ? 'Factura exenta' : 'Factura',
    },
    { encabezado: 'Documento', valor: (f) => f.numeroDocumento },
    { encabezado: 'RUT', valor: (f) => f.rutProveedor ?? '' },
    { encabezado: 'Proveedor', valor: (f) => f.proveedor },
    { encabezado: 'Neto', valor: (f) => f.neto },
    { encabezado: 'IVA', valor: (f) => f.iva },
    { encabezado: 'Otros impuestos', valor: (f) => f.otrosImpuestos ?? 0 },
    ...porCodigo,
    { encabezado: 'Total', valor: (f) => f.total },
    { encabezado: 'Estado', valor: (f) => (f.anulada ? 'anulada' : 'vigente') },
  ]
}
