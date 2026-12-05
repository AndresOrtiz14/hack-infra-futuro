/**
 * LA PISTA PARA ENCENDER LAS BOLETAS, EN LA PANTALLA Y NO EN EL MOUSE.
 *
 * En un negocio que todavía no emite, Vender decía "Sin boleta electrónica" y
 * cómo activarlas solo aparecía al pasar el mouse por encima (el atributo
 * `title`), que en tablet y en celular no existe: ahí nadie se enteraba nunca.
 * El texto vive acá para poder probarlo, porque las pantallas no se testean.
 */

/** Lo que se ve siempre: la venta igual queda registrada. */
export const QUEDA_ANOTADA_IGUAL = 'Queda en tu stock, tu caja y tus reportes como comprobante interno.'

/**
 * Cómo se encienden las boletas. Se manda a la pestaña SII, que es donde está
 * la puesta en marcha con el botón para encenderlas (en Módulos la casilla
 * sola no dice qué falta). A quien no puede entrar a Configuración se le dice
 * a quién avisarle, en vez de mandarlo a una pantalla que no abre.
 */
export function pistaParaEmitirBoletas(puedeEntrarAConfiguracion: boolean): string {
  return puedeEntrarAConfiguracion
    ? 'Para emitir boletas al SII, enciende Boletas y facturas electrónicas en Configuración, pestaña SII.'
    : 'Para emitir boletas al SII, pídele a un administrador que encienda Boletas y facturas electrónicas.'
}
