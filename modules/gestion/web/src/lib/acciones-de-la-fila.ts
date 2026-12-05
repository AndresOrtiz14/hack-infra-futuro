import type { TamanoDeLetra } from './letra'

/**
 * CON LETRA GRANDE, LAS ACCIONES DE LA FILA VAN EN UN MENÚ.
 *
 * En Stock cada producto lleva cuatro acciones ("Sumar stock sin factura",
 * "Recontar", "Merma", "Historial"). Con letra normal queda una a la vista y
 * las demás en "Más"; con letra grande hasta esas dos se parten en dos líneas
 * y la fila pasa de 65 a 139 px, así que en la pantalla caben cuatro productos
 * y hay que arrastrar la lista para ver los demás. Es justo al revés de lo que
 * la letra grande viene a resolver.
 *
 * Con letra grande queda UN botón que abre las mismas acciones en un cuadro,
 * cada una en su renglón y grande: la lista vuelve a ser una fila por producto
 * y las acciones se aciertan mejor con el dedo.
 */
export function lasAccionesVanEnUnMenu(tamano: TamanoDeLetra): boolean {
  return tamano !== 'normal'
}

/** Lo que se puede hacer con un producto desde la lista de Stock. */
export type TipoDeAccionDeStock = 'entrada' | 'ajuste' | 'merma' | 'historial'

export interface AccionDeStock {
  tipo: TipoDeAccionDeStock
  texto: string
  tono: 'normal' | 'acento'
}

/**
 * SUMAR STOCK SIN FACTURA (revisión del 28-11-2026, #103). Se llamaba "Llegó
 * mercadería", igual que la ventana de Compras que sí crea la compra. Si el
 * bodeguero anotaba el camión acá y en la noche se cargaba la factura, el stock
 * entraba dos veces. Este suma stock sin costo, sin deuda y sin compra: el
 * nombre lo dice, y la ventana avisa que lo que trae factura va en Compras.
 */
export const SUMAR_STOCK_SIN_FACTURA = 'Sumar stock sin factura'

/** Lo que dice la ventana de sumar stock, antes de la cantidad. */
export const LO_QUE_TRAE_FACTURA_VA_EN_COMPRAS =
  'Si trae factura o boleta, cárgala en Compras: ahí suma el stock, guarda el costo y lo que le debes al proveedor. ' +
  'Si la sumas aquí y después cargas la factura, el stock entra dos veces.'

/**
 * Las acciones, en el mismo orden que en la fila: primero la de todos los días
 * (sumar stock), al final la de mirar.
 *
 * UNA SOLA "MERMA", SIEMPRE A LA VISTA. Eran dos botones para lo mismo:
 * "Salió" (rotura, consumo) y "Se perdió" (solo con el módulo de merma), y el
 * comerciante no sabía cuál tocar cuando se le rompía una botella. Todo lo que
 * sale del estante sin venderse es merma; cómo se anota por dentro depende del
 * módulo (ver `comoSeAnotaLaMerma`), pero la palabra es una sola.
 */
export function accionesDeUnProducto(): AccionDeStock[] {
  return [
    { tipo: 'entrada', texto: SUMAR_STOCK_SIN_FACTURA, tono: 'acento' },
    { tipo: 'ajuste', texto: 'Recontar', tono: 'normal' },
    { tipo: 'merma', texto: 'Merma', tono: 'normal' },
    { tipo: 'historial', texto: 'Historial', tono: 'normal' },
  ]
}

/** Por qué salió del estante sin venderse: la lista que acepta el servidor. */
export type CausaDeLaMerma = 'vencido' | 'roto' | 'robo' | 'consumo' | 'otro'

/**
 * LA MERMA DICE POR QUÉ (revisión del 28-11-2026, #113). Antes se anotaba
 * solo la cantidad, y a fin de mes el dueño no sabía si lo perdido se venció,
 * se rompió o se lo llevaron. Queda en la bitácora con quién la anotó.
 */
export const CAUSAS_DE_LA_MERMA: ReadonlyArray<{ valor: CausaDeLaMerma; texto: string }> = [
  { valor: 'vencido', texto: 'Se venció' },
  { valor: 'roto', texto: 'Se rompió o llegó malo' },
  { valor: 'robo', texto: 'Robo o se perdió' },
  { valor: 'consumo', texto: 'Consumo del local' },
  { valor: 'otro', texto: 'Otro motivo' },
]

/** Lo que hay que decir si no se eligió por qué; `null` si está bien. */
export function avisoDeLaCausa(causa: string): string | null {
  return CAUSAS_DE_LA_MERMA.some((c) => c.valor === causa) ? null : 'Elige por qué salió: queda anotado para el dueño.'
}

/**
 * CON QUÉ SE ANOTA LA MERMA POR DENTRO.
 *
 * Desde el 24-10-2026 la merma es parte de Stock y Stock la pide siempre con
 * su motivo propio (`conModuloDeMerma` llega en `true`): lo perdido queda
 * siempre como merma. La otra rama queda para quien la llame sin el módulo.
 *
 * Con el módulo de merma encendido va con su motivo propio (`merma`): así se
 * valoriza al costo y aparece en "Lo que se perdió". Con el módulo apagado va
 * como la salida a mano de siempre (`ajuste_manual`), que es lo que hacía
 * "Salió": el negocio no pidió llevar la cuenta de lo perdido, y meterle
 * movimientos de merma que no ve en ninguna parte le cambiaría el número el día
 * que encienda el módulo con cosas que nunca anotó como pérdida.
 */
export function comoSeAnotaLaMerma(conModuloDeMerma: boolean): 'merma' | 'ajuste_manual' {
  return conModuloDeMerma ? 'merma' : 'ajuste_manual'
}
