/**
 * EL IMPUESTO A LAS BEBIDAS (ILA), UNA SOLA TABLA PARA TODO EL SISTEMA.
 *
 * Va encima del IVA en los licores, vinos, cervezas y bebidas. La botillería
 * que le vende al público lo paga en la factura del proveedor y no lo recupera:
 * para ella es costo. Sin sumarlo, el margen de cada botella sale inflado.
 *
 * SE GUARDA EL CÓDIGO, NO LA TASA. El código es lo que viaja en el XML del SII
 * (`CodImpAdic`, `TipoImp`) y no cambia nunca; la tasa la fija la ley y es la
 * misma para todos. Si la ley cambia, se corrige esta tabla y los dos mil
 * productos de una botillería no se tocan.
 *
 * Las tasas son las del Formato DTE del SII, sin cambios desde el 01-10-2014.
 * Ojo: las descripciones que trae el esquema XML del SII están viejas; manda la
 * tabla del Formato DTE. El front tiene una copia de esta tabla, y un test de
 * cada lado verifica los mismos números.
 *
 * La tasa va en décimas de por ciento (315 = 31,5 %) para que la cuenta sea con
 * enteros hasta la última división: 10.000 × 31,5 / 100 en coma flotante puede
 * dar 3149,9999 y redondear al peso equivocado.
 */

export const CODIGOS_ILA = ['24', '25', '26', '27', '271'] as const;

export type CodigoIla = (typeof CODIGOS_ILA)[number];

/** Tasa de cada código, en décimas de por ciento. */
export const DECIMAS_DE_TASA_ILA: Readonly<Record<CodigoIla, number>> = {
  '24': 315,
  '25': 205,
  '26': 205,
  '27': 100,
  '271': 180,
};

/** Cómo se le dice a cada código en la pantalla y en los avisos. */
export const NOMBRE_ILA: Readonly<Record<CodigoIla, string>> = {
  '24': 'Licores y destilados',
  '25': 'Vinos',
  '26': 'Cervezas y otras alcohólicas',
  '27': 'Bebidas',
  '271': 'Bebidas con mucha azúcar',
};

export function esCodigoIla(valor: unknown): valor is CodigoIla {
  return typeof valor === 'string' && (CODIGOS_ILA as readonly string[]).includes(valor);
}

/** La tasa en por ciento, como la escribe el SII en `TasaImp` (31.5, 20.5...). */
export function tasaIla(codigo: CodigoIla): number {
  return DECIMAS_DE_TASA_ILA[codigo] / 10;
}

/**
 * El ILA sobre un neto, redondeado al peso.
 *
 * EL IVA NUNCA SE CALCULA SOBRE EL ILA: los dos salen del mismo neto. Y cuando
 * hay varios renglones del mismo código, este neto es la SUMA de esos
 * renglones: el proveedor redondea una vez por código, no renglón por renglón.
 */
export function montoIla(codigo: CodigoIla, neto: number): number {
  return Math.round((neto * DECIMAS_DE_TASA_ILA[codigo]) / 1000);
}

/** "Licores y destilados · 31,5 %", para los avisos al comerciante. */
export function rotuloIla(codigo: CodigoIla): string {
  return `${NOMBRE_ILA[codigo]} · ${tasaIla(codigo).toLocaleString('es-CL')} %`;
}

/**
 * EL ILA COMO LO ESCRIBE LA GENTE EN UNA PLANILLA.
 *
 * Entiende el código del SII ("24"), las palabras de la ficha ("Licores y
 * destilados · 31,5 %", "vinos", "cerveza") y "no paga". Devuelve:
 * - `undefined` si la celda viene vacía: no se toca lo que había;
 * - `null` si dice que no paga: se le saca;
 * - el código si se entendió.
 *
 * Lo que no entiende es un error de esa fila, no una adivinanza: "20,5 %"
 * podría ser vino o cerveza, y un ILA mal puesto es plata. Entiende los
 * nombres de los tragos ESCRITOS EN ESTA COLUMNA ("pisco", "ron", "espumante"),
 * pero nunca mira el nombre del producto: ahí se equivocaría con los cócteles
 * en lata y los jarabes.
 */
export function leerCodigoIla(valor: string | number | null | undefined): CodigoIla | null | undefined {
  if (valor === undefined || valor === null) return undefined;
  const texto = String(valor).trim().toLowerCase();
  if (texto === '') return undefined;
  if (esCodigoIla(texto)) return texto;
  if (['no', 'no paga', 'n', '0', 'ninguno', 'sin ila', 'sin impuesto'].includes(texto)) return null;
  const sinTildes = texto.normalize('NFD').replace(/[̀-ͯ]/g, '');
  const palabras = new Set(sinTildes.split(/[^a-zñ]+/).filter((p) => p !== ''));
  const dice = (...cuales: string[]) => cuales.some((c) => palabras.has(c));
  // EL ORDEN IMPORTA, y cada regla está antes que la que la taparía:
  // - "Bebidas con mucha azúcar" también dice "bebida".
  // - "Analcohólica", "no alcohólica" y "sin alcohol" contienen "alcohol": van
  //   antes, y son de las de 10 % (también la cerveza o el vino sin alcohol).
  // - "Bebidas alcohólicas" también dice "bebida": la auditoría del 19-10 la
  //   encontró clasificada como analcohólica al 10 %, cuando es del 20,5 %.
  // - "Sin azúcar" (o "baja en azúcar") dice "azúcar" y es justo lo contrario
  //   de la de 18 %: la re-auditoría del 19-10 la encontró al 18 %.
  const pocaAzucar = /\b(sin|cero|poca|poco)\s+azucar|\bbaj[oa]s?\s+en\s+azucar/.test(sinTildes);
  if (sinTildes.includes('azucar') && !pocaAzucar) return '271';
  if (sinTildes.includes('analcoholic') || /\b(sin|no|cero)\s+alcohol|\b0\s*%?\s*(de\s+)?alcohol/.test(sinTildes)) {
    return '27';
  }
  // El nombre del trago en la columna del impuesto ("pisco", "ron") dice de
  // qué grupo es. Es la celda del ILA, no el nombre del producto: un cóctel en
  // lata se llama "Piscola" en su nombre, pero en esta columna nadie escribe eso.
  if (
    sinTildes.includes('licor') ||
    sinTildes.includes('destilado') ||
    dice('pisco', 'ron', 'whisky', 'whiskey', 'vodka', 'tequila', 'gin', 'aguardiente', 'brandy', 'cognac', 'conac', 'coñac')
  ) {
    return '24';
  }
  if (sinTildes.includes('vino') || dice('espumante', 'espumantes', 'champana', 'champagne', 'chicha', 'sidra')) return '25';
  if (sinTildes.includes('cerveza') || sinTildes.includes('alcoholic')) return '26';
  if (sinTildes.includes('bebida') || pocaAzucar) return '27';
  throw new Error(
    `"${String(valor)}" no se entiende en Impuesto a las bebidas: escribe licores, vinos, cervezas, bebidas, bebidas con mucha azúcar o no paga.`,
  );
}
