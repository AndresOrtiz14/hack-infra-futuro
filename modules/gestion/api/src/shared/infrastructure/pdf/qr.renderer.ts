import bwipjs = require('bwip-js/node');

/**
 * UN QR PARA EL PAPEL TÉRMICO.
 *
 * Mismo motor que el timbre PDF417 (`timbre-pdf417.renderer.ts`), así que no
 * entra una dependencia nueva. Los parámetros sí son distintos, y no son
 * estéticos:
 *
 * - `eclevel M` corrige hasta un 15% del símbolo. En papel térmico, que se
 *   arruga y se desvanece en el bolsillo, `L` deja de leerse a los días. `Q` o
 *   `H` corrigen más pero engordan el símbolo, y en 80 mm de ancho eso se paga
 *   en módulos más chicos, que es peor.
 * - `scale 3` da módulos de 3 píxeles: la térmica de 203 dpi los imprime
 *   nítidos y el símbolo queda en torno a los 2 cm, que es lo que un teléfono
 *   enfoca sin acercarse.
 *
 * El texto que se codifica tiene que ser corto. Una URL con el identificador
 * del documento entra en una versión baja del símbolo; meterle datos de la
 * venta lo llenaría de módulos y lo volvería ilegible justo en el papel malo.
 */
export async function renderizarQr(texto: string): Promise<Buffer> {
  const opciones = {
    bcid: 'qrcode',
    text: texto,
    eclevel: 'M',
    scale: 3,
  } as unknown as bwipjs.RenderOptions;
  return bwipjs.toBuffer(opciones);
}
