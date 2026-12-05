import { clp } from './format'

/**
 * LA DIFERENCIA AL ABRIR, A LA VISTA.
 *
 * Al abrir se cuenta el cajón, y si lo contado no es lo que el sistema tenía
 * anotado se graba un ajuste justo antes de abrir (así la apertura es la plata
 * de verdad). Ese ajuste no cae en ningún turno, y el aviso decía solo "Caja
 * abierta con $X": un retiro que nadie anotó en la noche quedaba sin rastro. En
 * el primer negocio real fueron $34.280, $59.240 y $30.100 en tres aperturas.
 */

/**
 * ¿Es la primera vez que se abre esta caja? Sí cuando ya se sabe que no tiene
 * ningún cierre (ni cerrado, ni reemplazado, ni abierto). Mientras la lista no
 * llega (o no se pudo traer) no se sabe, y se compara como siempre.
 */
export function esLaPrimeraApertura(cierres: readonly unknown[] | null | undefined): boolean {
  return Array.isArray(cierres) && cierres.length === 0
}

/**
 * Lo mismo, preguntándole al servidor, para la ventana que abre la caja desde
 * Vender: no tiene la lista de cierres a mano (revisión del 30-11, junto al
 * hallazgo B). Se pregunta ANTES de abrir: después ya existe el turno recién
 * abierto. Si no se puede saber, se compara como siempre.
 */
export async function preguntarSiEsLaPrimeraApertura(
  historial: (cuentaId: string, limite: number) => Promise<readonly unknown[]>,
  cuentaId: string,
): Promise<boolean> {
  try {
    return esLaPrimeraApertura(await historial(cuentaId, 1))
  } catch {
    return false
  }
}

/** "había $1.140 menos que lo anotado", o null si se abrió con lo anotado. */
export function diferenciaAlAbrirEnPalabras(ajuste: number | null | undefined): string | null {
  if (!ajuste) return null
  return ajuste < 0 ? `había ${clp(-ajuste)} menos que lo anotado` : `había ${clp(ajuste)} más que lo anotado`
}

function mayuscula(texto: string): string {
  return texto.charAt(0).toUpperCase() + texto.slice(1)
}

/**
 * QUÉ SIGNIFICA LA DIFERENCIA, en media línea, para el turno abierto.
 *
 * "Al abrir había $115.400 más que lo anotado" salía solo, y el que abre no
 * sabía si se había equivocado él ni qué tenía que hacer. No hace nada: la
 * plata que contó ya es la de la caja, y la diferencia sale en el papel del
 * cierre para que el dueño vea que entró o salió plata sin anotarse.
 */
export const QUE_SIGNIFICA_LA_DIFERENCIA_AL_ABRIR =
  'No calza con lo que quedó al cerrar la vez anterior: entró o salió plata sin anotarse. Sale en el papel del cierre de este turno para revisarlo.'

/**
 * Lo que se le dice al abrir. Con diferencia va en rojo: no es un error del
 * que abre, pero es plata que se movió sin anotarse y alguien tiene que mirarla.
 */
export function mensajeAlAbrir(input: {
  /** Lo que contó el que abre. */
  contado: number
  /** Lo que el sistema tenía anotado antes de abrir. */
  anotado: number
  /** Con cuánto abrió el servidor. */
  saldoAlAbrir: number
  /**
   * La caja nunca se cerró antes (revisión del 28-11, hallazgo 8). No hay
   * conteo anterior con qué comparar: el negocio nuevo que abría con $20.000
   * leía en rojo "había $20.000 más que lo anotado", una alarma de plata que
   * no existía.
   */
  primeraVez?: boolean
  /**
   * Quien abre cuenta a ciegas (hallazgo B de la revisión del 30-11, decisión
   * 4). "Había $X menos que lo anotado" le sopla lo que había: con eso sabe
   * cuánto tendría que haber contado. El panel del turno ya no se lo muestra;
   * el aviso de recién abierto tampoco. La diferencia queda igual en el cierre
   * para el administrador.
   */
  aCiegas?: boolean
}): { texto: string; tono: 'ok' | 'error' } {
  if (input.saldoAlAbrir !== input.contado) {
    return {
      texto: input.aCiegas
        ? `La caja no abrió con los ${clp(input.contado)} que contaste. Avísale a un administrador antes de vender.`
        : `La caja abrió con ${clp(input.saldoAlAbrir)} y contaste ${clp(input.contado)}. Revísalo antes de vender.`,
      tono: 'error',
    }
  }
  const diferencia = input.primeraVez || input.aCiegas ? null : diferenciaAlAbrirEnPalabras(input.contado - input.anotado)
  if (diferencia === null) return { texto: `Caja abierta con ${clp(input.saldoAlAbrir)} en el cajón.`, tono: 'ok' }
  return {
    texto: `Caja abierta con ${clp(input.saldoAlAbrir)}. ${mayuscula(diferencia)} al cerrar la vez anterior: queda en el cierre de hoy para revisarlo.`,
    tono: 'error',
  }
}

/** La línea del papel del cierre: "Faltó al abrir" o "Sobró al abrir", con el monto. */
export function lineaDelPapelAlAbrir(ajuste: number | null | undefined): { izq: string; der: string } | null {
  if (!ajuste) return null
  return ajuste < 0 ? { izq: 'Faltó al abrir', der: clp(-ajuste) } : { izq: 'Sobró al abrir', der: clp(ajuste) }
}

/**
 * LA FICHA DE CAJA DEL RESUMEN. Mostraba el saldo de la cuenta como "en caja"
 * aunque la caja estuviera cerrada, con lo que entró de noche sin que nadie lo
 * contara, y decía "3 cuentas" contando el banco con un solo cajón.
 *
 * - Abierta: lo que debería haber en el cajón (el mismo número de Caja).
 * - Cerrada: lo que se contó al cerrar, y lo dice.
 * - Sin saber del turno (todos los locales, o no se pudo preguntar): la suma de
 *   las cajas, llamada saldo y no "en el cajón".
 */
export function fichaDeCaja(input: {
  /** Solo las cuentas de tipo caja. */
  cajas: readonly { saldo: number | null }[]
  /**
   * null si no se sabe; 'consultando' mientras se pregunta (para no mostrar un
   * instante el saldo sin contar); si se sabe, lo que debería haber o lo
   * contado al cerrar.
   */
  turno: { abierta: true; enCajon: number | null } | { abierta: false; contadoAlCerrar: number | null } | 'consultando' | null
}): { titulo: string; monto: string; detalle: string } {
  const cuantas = `${input.cajas.length} ${input.cajas.length === 1 ? 'caja' : 'cajas'}`
  const t = input.turno
  if (t === 'consultando') return { titulo: 'Caja', monto: '', detalle: 'consultando' }
  // Sin el saldo de alguna caja (quien mira no es administrador: cuenta a
  // ciegas) no se suma a medias: la cifra la ve el administrador.
  const algunaSinSaldo = input.cajas.some((c) => typeof c.saldo !== 'number')
  if (t === null) {
    if (algunaSinSaldo) return { titulo: 'Caja', monto: '', detalle: 'el saldo lo ve un administrador' }
    return { titulo: 'Saldo en caja', monto: clp(input.cajas.reduce((s, c) => s + (c.saldo ?? 0), 0)), detalle: cuantas }
  }
  if (t.abierta) {
    if (t.enCajon === null) return { titulo: 'Caja abierta', monto: '', detalle: 'lo que hay lo ve un administrador' }
    return { titulo: 'En el cajón debería haber', monto: clp(t.enCajon), detalle: 'caja abierta' }
  }
  if (t.contadoAlCerrar === null) return { titulo: 'Caja cerrada', monto: 'Sin contar', detalle: 'ábrela contando el cajón' }
  return { titulo: 'Caja cerrada', monto: clp(t.contadoAlCerrar), detalle: 'lo contado al cerrar' }
}
