/**
 * "¿QUÉ ES ESTO?" PARA LAS PALABRAS DEL SII (19-10-2026).
 *
 * Folio, CAF, nota de crédito y certificado son palabras que el comerciante
 * lee por primera vez en la pantalla que se las pide. Cada una en dos o tres
 * frases, en sus palabras, con lo que pasa si falta: no un glosario aparte que
 * nadie abre, sino al lado de donde aparece.
 */
export type TerminoDelSii = 'folio' | 'caf' | 'nota_credito' | 'certificado'

export const QUE_ES: Record<TerminoDelSii, { titulo: string; texto: string }> = {
  folio: {
    titulo: 'Qué es un folio',
    texto:
      'Es el número que el SII te autoriza para cada boleta o factura: cada documento usa uno y no se repite. ' +
      'Se piden al SII por paquetes. Sin folios, la venta se cobra igual, pero la boleta no puede salir.',
  },
  caf: {
    titulo: 'Qué es el CAF',
    texto:
      'Es el archivo que te entrega el SII con un paquete de folios, firmado por el SII. Lo descargas del sitio del SII y lo subes acá. ' +
      'Tiene fecha de vencimiento: los folios que no alcances a usar a tiempo hay que pedirlos de nuevo.',
  },
  nota_credito: {
    titulo: 'Qué es una nota de crédito',
    texto:
      'Es el documento que anula o corrige una boleta o factura que ya salió al SII. Una venta emitida no se borra: ' +
      'se hace una nota de crédito por lo que se devuelve, y el SII la descuenta del IVA del mes.',
  },
  certificado: {
    titulo: 'Qué es el certificado digital',
    texto:
      'Es tu firma electrónica ante el SII: un archivo .pfx o .p12 con su clave, a nombre del dueño o del representante legal. ' +
      'Con él se firman tus boletas y facturas. Lo vende una certificadora, dura de uno a tres años y hay que renovarlo antes de que venza.',
  },
}
