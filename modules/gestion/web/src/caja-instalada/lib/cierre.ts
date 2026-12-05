import type { DeclaradoPorMedio, LineaDeCierre } from '../../api/caja'

/**
 * CERRAR LA CAJA EN TRES PASOS: el efectivo, lo que dicen las máquinas, y
 * cómo quedó.
 *
 * Nada se manda hasta el último botón: si el cajero se arrepiente en el paso
 * dos, el turno sigue abierto. El servidor vuelve a calcular todo al grabar;
 * lo que se muestra antes (solo a un administrador, ver `lib/caja-a-ciegas`)
 * es la misma cuenta hecha acá.
 */

export type TeclaDelTeclado = '0' | '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9' | '000' | 'borrar'

/** Hasta mil millones: más dígitos que eso es un dedo apoyado en el teclado. */
const DIGITOS_MAXIMOS = 10

/**
 * EL TECLADO NUMÉRICO DE LA PANTALLA, y el físico, que llama a lo mismo.
 * Solo dígitos, sin ceros adelante. "000" agrega tres ceros de una vez, que es
 * como se cuenta la plata ("doscientos doce mil": 212 y 000).
 */
export function teclear(texto: string, tecla: TeclaDelTeclado): string {
  if (tecla === 'borrar') return texto.slice(0, -1)
  const siguiente = (texto + tecla).replace(/^0+(?=\d)/, '')
  if (siguiente === '0' || siguiente === '000') return '0'
  return siguiente.length > DIGITOS_MAXIMOS ? texto : siguiente
}

/** La tecla física que corresponde, o `null` si no es una del teclado. */
export function teclaDelTecladoFisico(key: string): TeclaDelTeclado | null {
  if (/^[0-9]$/.test(key)) return key as TeclaDelTeclado
  if (key === 'Backspace' || key === 'Delete') return 'borrar'
  return null
}

/** El monto de lo tecleado: vacío es "todavía no lo escribió", que no es lo mismo que $0. */
export function montoTecleado(texto: string): number | null {
  return texto === '' ? null : Number(texto)
}

/**
 * LO QUE SE DECLARA FUERA DEL EFECTIVO. Débito y crédito salen juntos en el
 * cierre de cada máquina, así que se declara la suma de las máquinas como
 * `tarjeta`. Lo que no se escribió no se declara: queda "sin anotar", que no
 * es lo mismo que cero.
 */
export function declaradosDelCierre(input: { maquinas: ReadonlyArray<number | null>; transferencia: number | null }): DeclaradoPorMedio[] {
  const declarados: DeclaradoPorMedio[] = []
  const anotadas = input.maquinas.filter((m): m is number => m !== null)
  if (anotadas.length > 0) declarados.push({ medio: 'tarjeta', monto: anotadas.reduce((s, m) => s + m, 0) })
  if (input.transferencia !== null) declarados.push({ medio: 'transferencia', monto: input.transferencia })
  return declarados
}

/** Una fila del "cómo quedó": el medio y si cuadra o cuánto se aleja. */
export interface FilaDelCierre {
  medio: string
  nombre: string
  /** 0 cuadra, negativo falta, positivo sobra; `null` no se anotó. */
  diferencia: number | null
}

const NOMBRE_DEL_MEDIO: Record<string, string> = {
  efectivo: 'Efectivo',
  tarjeta: 'Máquinas de tarjetas',
  transferencia: 'Transferencias',
  cheque: 'Cheques',
}

/** "cuadra", "-$150", "+$150" o "sin anotar": lo que dice cada fila a la derecha. */
export function textoDeLaDiferencia(diferencia: number | null, clp: (n: number) => string): string {
  if (diferencia === null) return 'sin anotar'
  if (diferencia === 0) return 'cuadra'
  return diferencia < 0 ? `-${clp(-diferencia)}` : `+${clp(diferencia)}`
}

/**
 * LA FRASE GRANDE DEL FINAL, sobre el efectivo, que es la plata que se puede
 * perder del cajón: "Faltan $150 en el efectivo".
 */
export function fraseDelCierre(diferenciaEfectivo: number, clp: (n: number) => string): string {
  if (diferenciaEfectivo === 0) return 'El efectivo cuadra'
  return diferenciaEfectivo < 0
    ? `Faltan ${clp(-diferenciaEfectivo)} en el efectivo`
    : `Sobran ${clp(diferenciaEfectivo)} en el efectivo`
}

/**
 * CÓMO QUEDÓ, ANTES DE CERRAR (solo quien ve lo que debería haber). Compara
 * lo contado contra lo esperado del arqueo, medio por medio. Un medio sin
 * nada esperado y nada anotado no se lista.
 */
export function vistaPreviaDelCierre(input: {
  enCajon: number
  contado: number
  lineas: ReadonlyArray<{ medio: string; esperado: number | null }>
  declarados: readonly DeclaradoPorMedio[]
}): { diferenciaEfectivo: number; filas: FilaDelCierre[] } {
  const diferenciaEfectivo = input.contado - input.enCajon
  const filas: FilaDelCierre[] = [{ medio: 'efectivo', nombre: NOMBRE_DEL_MEDIO.efectivo, diferencia: diferenciaEfectivo }]
  for (const medio of ['tarjeta', 'transferencia', 'cheque'] as const) {
    const esperado = input.lineas.find((l) => l.medio === medio)?.esperado ?? 0
    const declarado = input.declarados.find((d) => d.medio === medio)?.monto ?? null
    if (esperado === 0 && declarado === null) continue
    filas.push({ medio, nombre: NOMBRE_DEL_MEDIO[medio], diferencia: declarado === null ? null : declarado - esperado })
  }
  return { diferenciaEfectivo, filas }
}

/**
 * CÓMO QUEDÓ, CON LO QUE GRABÓ EL SERVIDOR. Es lo que ve el cajero que contó
 * a ciegas, recién después de cerrar, y lo que ve el administrador como
 * confirmación. La línea del efectivo del servidor, si viene, se ignora: el
 * descuadre del cajón es el que manda.
 */
export function resultadoDelCierre(r: {
  descuadre: number
  lineas: readonly Pick<LineaDeCierre, 'medio' | 'esperado' | 'declarado' | 'descuadre'>[]
}): { diferenciaEfectivo: number; filas: FilaDelCierre[] } {
  const filas: FilaDelCierre[] = [{ medio: 'efectivo', nombre: NOMBRE_DEL_MEDIO.efectivo, diferencia: r.descuadre }]
  for (const l of r.lineas) {
    if (l.medio === 'efectivo') continue
    if (l.esperado === 0 && l.declarado === null) continue
    filas.push({ medio: l.medio, nombre: NOMBRE_DEL_MEDIO[l.medio] ?? l.medio, diferencia: l.declarado === null ? null : l.descuadre })
  }
  return { diferenciaEfectivo: r.descuadre, filas }
}

/** ¿Se puede pasar del paso de las máquinas? Si hubo ventas con tarjeta, hay que anotar algo (aunque sea 0). */
export function puedeSeguirDeLasMaquinas(input: { huboTarjeta: boolean; maquinas: ReadonlyArray<number | null> }): boolean {
  return !input.huboTarjeta || input.maquinas.some((m) => m !== null)
}

/**
 * ¿SE PUEDE CERRAR EL TURNO? (hallazgo K de la revisión del 30-11). Con
 * internet y la cola vacía, como siempre, y además sin ventas de este turno
 * esperando cobro: la caja web ya no cerraba con ellas (si se cobraron, el
 * dinero está en el cajón y sobra; si alguien se lo llevó, el cierre cuadra y
 * nadie se entera) y la instalada sí. Cerrar ya exige internet, así que la
 * bandeja se le pregunta al servidor igual que en la web; si no contesta, no
 * frena (como en la web).
 */
export function puedeCerrarElTurno(input: {
  cerrando: boolean
  /** Lo que dice `loQueFaltaParaCerrar`: sin internet o con ventas por subir. */
  faltaParaCerrar: string | null
  /** `frenoDelCierre` de la bandeja de ventas sin cobro. */
  freno: { frena: boolean }
}): boolean {
  return !input.cerrando && input.faltaParaCerrar === null && !input.freno.frena
}
