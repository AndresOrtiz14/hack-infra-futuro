import type { DocumentoDeLaBandeja, FacturaLeida } from '../api/proveedores'

/**
 * LA CASILLA DE FACTURAS, LO QUE DECIDE LA PANTALLA.
 *
 * Los proveedores mandan sus facturas al correo de la casilla y llegan a la
 * bandeja. El servidor ya manda solo lo que falta revisar: lo cargado (desde la
 * bandeja o subiendo el XML a mano, da lo mismo) y lo sacado no vuelven.
 */

const NOMBRES: Readonly<Record<number, string>> = {
  33: 'Factura',
  34: 'Factura exenta',
  52: 'Guía de despacho',
  56: 'Nota de débito',
  61: 'Nota de crédito',
}

/**
 * La marca del timbre al lado de cada documento: lo verificado se ve tranquilo;
 * lo que no se pudo verificar, en rojo, porque puede ser una factura falsa
 * mandada a la casilla, que es una dirección pública.
 */
export function marcaDelTimbre(documento: Pick<DocumentoDeLaBandeja, 'timbre'>): {
  texto: string
  tono: 'green' | 'amber' | 'red'
} {
  switch (documento.timbre) {
    case 'verificado':
      return { texto: 'timbre verificado', tono: 'green' }
    case 'de_prueba':
      return { texto: 'documento de prueba', tono: 'amber' }
    case 'sin_timbre':
      return { texto: 'sin timbre, puede ser falsa', tono: 'red' }
    default:
      return { texto: 'timbre no válido, puede ser falsa', tono: 'red' }
  }
}

/** Dos versiones distintas del mismo folio: una de las dos no es la verdadera. */
export function avisoDeVersiones(documento: Pick<DocumentoDeLaBandeja, 'versiones'>): string | null {
  return documento.versiones > 1
    ? `Llegaron ${documento.versiones} versiones distintas de este folio: carga la que tenga el timbre verificado.`
    : null
}

/** "Factura N° 4521". */
export function nombreDelDocumento(documento: { tipoDte: number; folio: number }): string {
  return `${NOMBRES[documento.tipoDte] ?? `Documento ${documento.tipoDte}`} N° ${documento.folio}`
}

/**
 * De todo lo que trae el archivo, la factura de ESE documento. Un envío puede
 * traer varias del mismo proveedor, y cada una tiene su propia fila en la
 * bandeja: sin esto, revisar una mostraba todas.
 */
export function laDelDocumento(
  facturas: readonly FacturaLeida[],
  documento: { tipoDte: number; folio: number },
): FacturaLeida[] {
  return facturas.filter((f) => f.tipoDte === documento.tipoDte && f.folio === documento.folio)
}

/** "hoy", "ayer", "hace 3 días": cuándo llegó, en palabras. */
export function cuandoLlego(recibidoEn: string, ahora: Date): string {
  const llego = new Date(recibidoEn)
  const dia = (f: Date) => new Date(f.getFullYear(), f.getMonth(), f.getDate()).getTime()
  const dias = Math.round((dia(ahora) - dia(llego)) / 86_400_000)
  if (dias <= 0) return 'llegó hoy'
  if (dias === 1) return 'llegó ayer'
  return `llegó hace ${dias} días`
}
