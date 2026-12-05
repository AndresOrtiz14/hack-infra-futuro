import { clp } from './format'

/**
 * LO QUE SE COBRA CALZA CON LA BOLETA.
 *
 * Las promociones las aplica el servidor al armar el documento; la pantalla
 * calcula lo mismo para mostrarlo. Si la pantalla tenía otras (la promo se
 * prendió o se apagó en otro equipo, o el cajero no las podía leer), cobraba un
 * monto y la boleta salía por otro: la plata no entraba a la caja y "Revisar"
 * fallaba siempre.
 *
 * Con el borrador armado se compara su total con el de la pantalla, antes de
 * emitir. Si no calza, se frena una vez y se dice el total verdadero (la
 * pantalla vuelve a pedir las promos y lo muestra). Si al cobrar de nuevo el
 * servidor sigue diciendo ESE mismo total, se cobra ese: es lo que va a decir la
 * boleta, y un cálculo que no calzara nunca no puede dejar el mostrador sin
 * poder vender.
 */
export type RevisionDelTotal =
  | { tipo: 'calza' }
  | { tipo: 'avisar'; mensaje: string }
  | { tipo: 'cobrar-el-del-servidor' }

export function revisarTotalDelServidor(
  pantalla: number,
  servidor: number,
  /** El total del servidor que ya se le avisó al cajero en este intento, si hubo. */
  yaAvisado: number | null,
): RevisionDelTotal {
  if (servidor === pantalla) return { tipo: 'calza' }
  if (yaAvisado === servidor) return { tipo: 'cobrar-el-del-servidor' }
  return {
    tipo: 'avisar',
    mensaje: `Las promociones cambiaron: esta venta queda en ${clp(servidor)} y no en ${clp(pantalla)}. Revisa el total y cobra de nuevo.`,
  }
}
