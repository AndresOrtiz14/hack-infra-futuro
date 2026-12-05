// El atajo del mapa de `exports` del paquete, que resolución `node16` entiende
// sola (tipos incluidos). La forma `import =` es la canónica para un módulo
// `export =` como este.
import bwipjs = require('bwip-js/node');

/**
 * EL TED COMO CÓDIGO DE BARRAS, listo para el papel.
 *
 * La representación impresa de un DTE lleva el timbre como PDF417. Los
 * parámetros no son estéticos:
 *
 * - `eclevel 5` es el nivel de corrección de errores con que se imprimen las
 *   representaciones chilenas: el papel térmico se arruga, se mancha y se
 *   desvanece, y el lector del SII tiene que poder leerlo igual.
 * - `columns 9` mantiene el ancho dentro de los 80 mm de la térmica sin achicar
 *   los módulos hasta lo ilegible.
 * - `scale 2` da módulos de 2 píxeles: suficiente para una térmica de 203 dpi
 *   sin producir una imagen gigante.
 *
 * `columnas` cambia solo la forma del símbolo, no lo que lleva adentro. En la
 * hoja carta hay ancho de sobra y se usan más columnas (25-10-2026): con 9 el
 * símbolo sale casi cuadrado y, para que entre bajo y ancho como se imprime el
 * timbre en una factura, habría que aplastarlo.
 */
export async function renderizarTimbrePdf417(ted: string, columnas = 9): Promise<Buffer> {
  // `columns` y `eclevel` son opciones del simbolizador pdf417 que el tipado
  // genérico de bwip-js no declara pero sí acepta: llegan tal cual a BWIPP.
  const opciones = {
    bcid: 'pdf417',
    text: ted,
    columns: columnas,
    eclevel: 5,
    scale: 2,
  } as unknown as bwipjs.RenderOptions;
  return bwipjs.toBuffer(opciones);
}
