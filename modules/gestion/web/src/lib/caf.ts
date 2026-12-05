/**
 * PARA QUÉ DOCUMENTO ES ESTE CAF: LO DICE EL PROPIO ARCHIVO.
 *
 * El archivo de folios que entrega el SII trae adentro el tipo de documento, en
 * la etiqueta `TD`. Antes igual se le preguntaba al comerciante, con un menú de
 * siete opciones, y elegir la equivocada terminaba en un error que hablaba de
 * códigos que él nunca vio.
 *
 * Leerlo acá le saca un paso y le saca la posibilidad de equivocarse. El
 * servidor lo vuelve a comprobar de todas formas contra el archivo: esto es
 * comodidad, no es la validación.
 *
 * Se resuelve con una expresión regular y no armando el XML entero a propósito:
 * es un solo dato, en una etiqueta que el SII no anida ni repite, y el archivo
 * puede pesar bastante.
 */
export function tipoDeDocumentoDelCaf(xml: string): number | null {
  const encontrado = xml.match(/<TD>\s*(\d+)\s*<\/TD>/)
  if (!encontrado) return null
  const codigo = Number(encontrado[1])
  return Number.isFinite(codigo) && codigo > 0 ? codigo : null
}

/**
 * LOS FOLIOS SON DE OTRO RUT. El servidor de ahora los rechaza con su propio
 * mensaje; el de antes los guardaba igual y solo contestaba `rutNoCoincide`.
 * Para ese caso esto arma el mismo aviso, en vez de decir "ya tienes folios"
 * con unos folios que el SII va a rechazar en cada venta. `null` si no hay
 * nada que decir.
 */
export function avisoDeFoliosDeOtroRut(
  respuesta: { rutNoCoincide?: boolean; rutEmisor?: string | null },
  rutDelNegocio?: string | null,
): string | null {
  if (respuesta.rutNoCoincide !== true) return null
  const deQuien = respuesta.rutEmisor ? `del RUT ${respuesta.rutEmisor}` : 'de otro RUT'
  const tuyo = rutDelNegocio ? ` y tu negocio es el RUT ${rutDelNegocio}` : ', que no es el de tu negocio'
  return (
    `Estos folios son ${deQuien}${tuyo}. Con ellos el SII rechaza tus documentos. ` +
    'Descarga en el SII los folios de tu propio RUT y súbelos de nuevo.'
  )
}
