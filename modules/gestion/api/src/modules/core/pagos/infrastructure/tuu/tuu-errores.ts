/**
 * LOS CÓDIGOS DE ERROR DE TUU, EN PALABRAS DEL DUEÑO (developers.tuu.cl/docs/pago-remoto).
 *
 * TUU contesta con un código (`KEY-003`, `MR-100`) y un texto en inglés. Ese
 * texto no llega a la pantalla (NF-5): se busca el código y se cuenta qué
 * revisar. Es más preciso que el código HTTP, que TUU no documenta por caso: un
 * `MR-100` (la máquina no es de esa API key) y un `KEY-003` (API key mala)
 * piden revisar cosas distintas. La forma exacta del cuerpo tampoco está
 * documentada, así que el código se busca en el texto entero.
 */
const POR_CODIGO: ReadonlyArray<{ codigos: readonly string[]; motivo: string }> = [
  {
    codigos: ['KEY-002', 'KEY-003'],
    motivo:
      'TUU no reconoce la llave de la máquina. Cópiala de nuevo desde tu Espacio de trabajo (allá se llama API key) ' +
      'y vuelve a conectar TUU.',
  },
  {
    codigos: ['MR-100'],
    motivo:
      'Esa máquina no está asociada a la llave de la máquina que conectaste en TUU. ' +
      'Revisa la serie: está en la etiqueta de atrás de la máquina.',
  },
  { codigos: ['MR-110', 'RP-028'], motivo: 'TUU no acepta un cobro por un monto tan chico.' },
  {
    codigos: ['INT-MIDDLEWARE-429'],
    motivo: 'La máquina recibió otro cobro hace poco. Espera un minuto y vuelve a intentar.',
  },
];

/** El motivo que corresponde al código de TUU que venga en la respuesta, o `null` si no trae uno conocido. */
export function motivoPorCodigoDeTuu(cuerpo: string): string | null {
  return POR_CODIGO.find(({ codigos }) => codigos.some((codigo) => cuerpo.includes(codigo)))?.motivo ?? null;
}
