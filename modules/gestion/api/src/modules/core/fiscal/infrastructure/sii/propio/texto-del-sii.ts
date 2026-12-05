/**
 * EL TEXTO COMO LO ACEPTA EL SII (29-11-2026).
 *
 * El documento viaja en ISO-8859-1: cada letra es un byte, y solo caben las de
 * esa tabla. Lo que escribe un celular muchas veces no está ahí. La comilla de
 * "Jack Daniel’s" es la U+2019, y al pasarla a un byte quedaba el 0x19, un
 * carácter de control que el SII no acepta: botaba el sobre entero, con las
 * otras boletas que iban adentro. Lo mismo con "Pack…" o con un emoji.
 *
 * Por eso cada texto se pasa a lo que el SII acepta antes de ir al documento:
 *
 *  - las comillas curvas pasan a rectas, "…" a "..." y los guiones largos a "-";
 *  - los saltos de línea y los espacios raros pasan a un espacio;
 *  - una letra con un acento que no está en la tabla queda sin el acento;
 *  - lo demás que no cabe (emojis, símbolos) y los caracteres de control se
 *    quitan.
 *
 * Las letras del castellano (á, é, ñ, ü, ¿, ¡) están en la tabla y no se tocan:
 * un texto que ya cabía en la tabla sale igual que antes.
 *
 * Lo usan el cuerpo del documento y el timbre, y tiene que ser el mismo en los
 * dos: el timbre repite el nombre del primer producto y el del cliente.
 */

const EQUIVALENCIAS: ReadonlyArray<[RegExp, string]> = [
  [/[\u2018\u2019\u201A\u201B\u2032\u2035]/g, "'"],
  [/[\u201C\u201D\u201E\u201F\u2033\u2036]/g, '"'],
  [/\u2026/g, '...'],
  [/[\u2010-\u2015\u2212]/g, '-'],
  [/[\t\n\r\u2000-\u200A\u2028\u2029\u202F\u205F\u3000]/g, ' '],
];

/** Lo imprimible de ISO-8859-1: sin los caracteres de control (0x00-0x1F, 0x7F-0x9F). */
const FUERA_DE_LA_TABLA = /[^\u0020-\u007E\u00A0-\u00FF]/gu;
const DENTRO_DE_LA_TABLA = /^[\u0020-\u007E\u00A0-\u00FF]+$/;

export function comoLoAceptaElSii(texto: string): string {
  let limpio = texto.normalize('NFC');
  for (const [patron, reemplazo] of EQUIVALENCIAS) {
    limpio = limpio.replace(patron, reemplazo);
  }
  return limpio.replace(FUERA_DE_LA_TABLA, (caracter) => {
    // "ō" o "ﬁ" tienen una forma de la tabla ("o", "fi"); un emoji no tiene ninguna.
    const parecido = caracter.normalize('NFKD').replace(/\p{M}/gu, '');
    return DENTRO_DE_LA_TABLA.test(parecido) ? parecido : '';
  });
}
