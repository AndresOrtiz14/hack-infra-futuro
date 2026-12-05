import { conPalabrasNuevas } from './palabras-viejas-guardadas'
import { clp, fechaCorta, fechaLocal, hora } from './format'

/**
 * LA CAJA SIMPLE: las reglas de lo que se muestra, fuera del dibujo.
 *
 * Es la caja de todos los negocios que no encendieron "Caja completa": una
 * sola caja, el día abierto o cerrado, sacar o poner plata, y cerrar contando
 * el efectivo y el cierre de la máquina de tarjetas.
 */

const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado']

function mismoDia(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate()
}

/**
 * Cuántas horas abierta ya no son un turno largo sino un cierre que se olvidó.
 * Un bar abre a las 18:00 y cierra a las 03:00: nueve horas cruzando la
 * medianoche es un día normal, no un olvido.
 */
export const HORAS_DE_UN_TURNO_OLVIDADO = 16

/**
 * DESDE CUÁNDO ESTÁ ABIERTA, dicho como se dice: "hoy a las 09:15", "ayer a
 * las 17:10", "el sábado 12-09 a las 17:10".
 *
 * `seOlvidoDeCerrar` es el aviso: una caja abierta hace más de un turno es un
 * cierre que no se hizo, y el cierre de ahora va a cuadrar la plata de todo
 * ese tiempo junto. Se mide en horas y no por el cambio de fecha: con la fecha,
 * el bar que abrió a las 18:00 recibía el aviso a las 00:05, en plena atención.
 */
export function desdeCuando(fechaIso: string, ahora: Date = new Date()): { texto: string; seOlvidoDeCerrar: boolean } {
  const f = fechaLocal(fechaIso)
  const seOlvidoDeCerrar = ahora.getTime() - f.getTime() >= HORAS_DE_UN_TURNO_OLVIDADO * 3_600_000
  const ayer = new Date(ahora.getFullYear(), ahora.getMonth(), ahora.getDate() - 1)
  if (mismoDia(f, ahora)) return { texto: `hoy a las ${hora(fechaIso)}`, seOlvidoDeCerrar }
  if (mismoDia(f, ayer)) return { texto: `ayer a las ${hora(fechaIso)}`, seOlvidoDeCerrar }
  return { texto: `el ${DIAS[f.getDay()]} ${fechaCorta(fechaIso)} a las ${hora(fechaIso)}`, seOlvidoDeCerrar }
}

/**
 * LO VENDIDO EN EL TURNO, agrupado como lo mira el que atiende: la plata del
 * cajón, la máquina de tarjetas (débito y crédito salen juntos en su cierre) y
 * las transferencias.
 *
 * El efectivo sale de los COBROS del kardex y no del arqueo: lo que el arqueo
 * llama "esperado en efectivo" es lo que debería haber en el cajón, con la
 * plata con que se abrió y lo que se sacó o se puso, y rotulado "ventas" decía
 * que se vendieron $20.000 recién abierta la caja con $20.000.
 */
export function ventasDelTurno(input: {
  /** `esperado` en null cuando el servidor lo esconde (cuenta a ciegas): no suma. */
  porMedio: readonly { medio: string; esperado: number | null }[]
  /** `delta` en null cuando el servidor lo esconde (cuenta a ciegas): no suma. */
  movimientos: readonly { concepto: string; medioPago: string | null; delta: number | null; fecha: string }[]
  desde: string
}): { efectivo: number; maquina: number; transferencia: number } {
  const de = (...medios: string[]) =>
    input.porMedio.filter((m) => medios.includes(m.medio)).reduce((suma, m) => suma + (m.esperado ?? 0), 0)
  const desde = new Date(input.desde).getTime()
  const delTurno = input.movimientos.filter((m) => new Date(m.fecha).getTime() >= desde)
  // Una venta anulada deja "Anulación cobro <id>" sin medio de pago: se resta
  // solo si ese cobro había entrado en efectivo.
  const cobrosEnEfectivo = new Set(
    delTurno.filter((m) => /^Cobro /.test(m.concepto) && m.medioPago === 'efectivo').map((m) => m.concepto.slice('Cobro '.length)),
  )
  const efectivo = delTurno
    .filter(
      (m) =>
        (/^Cobro /.test(m.concepto) && m.medioPago === 'efectivo') ||
        (/^Anulación cobro /.test(m.concepto) && cobrosEnEfectivo.has(m.concepto.slice('Anulación cobro '.length))),
    )
    .reduce((suma, m) => suma + (m.delta ?? 0), 0)
  return { efectivo, maquina: de('debito', 'credito'), transferencia: de('transferencia', 'cheque') }
}

/**
 * Lo contado contra lo que debería haber, con las palabras de todo el sistema:
 * "Cuadró", "Faltó $X", "Sobró $X". Sin contar todavía, no dice nada.
 */
export function lecturaDelConteo(
  /** `null` = no se sabe (cuenta a ciegas): no hay veredicto que dar. */
  esperado: number | null,
  contado: number | null,
): { texto: string; tono: 'neutro' | 'ok' | 'alerta' } {
  if (contado === null || esperado === null) return { texto: '', tono: 'neutro' }
  const diferencia = contado - esperado
  if (diferencia === 0) return { texto: 'Cuadró', tono: 'ok' }
  return diferencia < 0
    ? { texto: `Faltó ${clp(-diferencia)}`, tono: 'alerta' }
    : { texto: `Sobró ${clp(diferencia)}`, tono: 'alerta' }
}

/** Un monto escrito a mano: "$12.500", "12500" o "12 500". Vacío es "todavía no se escribió". */
export function montoEscrito(texto: string): number | null {
  const digitos = texto.replace(/[^\d]/g, '')
  return digitos === '' ? null : Number(digitos)
}

/**
 * LOS MOVIMIENTOS DESDE QUE SE ABRIÓ, del más nuevo al más viejo.
 *
 * Por el turno y no por el día: en un turno que cruza la medianoche, "lo de
 * hoy" quedaba vacío en plena atención, y en uno de tres días escondía justo
 * las salidas que explican lo que debería haber en el cajón.
 */
export function movimientosDelTurno<T extends { fecha: string }>(movimientos: readonly T[], desdeIso: string): T[] {
  const desde = new Date(desdeIso).getTime()
  return movimientos
    .filter((m) => new Date(m.fecha).getTime() >= desde)
    .sort((a, b) => (a.fecha < b.fecha ? 1 : -1))
}

const MEDIO_EN_PALABRAS: Record<string, string> = {
  efectivo: 'en efectivo',
  debito: 'con débito',
  credito: 'con crédito',
  transferencia: 'por transferencia',
  cheque: 'con cheque',
}

/**
 * "Cobro 331b1bc7…" no le dice nada a nadie: se dice qué fue y cómo entró. Lo
 * sacado del cajón se lee "Sacó plata", como en el papel del cierre; el
 * servidor lo graba como "Retiro: <motivo>" y eso no se toca.
 */
export function conceptoDelMovimiento(m: { concepto: string; medioPago: string | null }): string {
  if (/^Cobro /i.test(m.concepto)) {
    const como = m.medioPago ? MEDIO_EN_PALABRAS[m.medioPago] : undefined
    return como ? `Venta ${como}` : 'Venta'
  }
  if (/^Retiro: /i.test(m.concepto)) return `Sacó plata: ${m.concepto.slice('Retiro: '.length)}`
  // Lo puesto a mano se grababa "Puse plata: …" hasta el 17-10; se lee igual que lo nuevo.
  if (/^Puse plata: /.test(m.concepto)) return `Puso plata: ${m.concepto.slice('Puse plata: '.length)}`
  if (/^Retiro anulado: /.test(m.concepto)) return `"Sacó plata" anulado: ${m.concepto.slice('Retiro anulado: '.length)}`
  if (/^Anulado: /.test(m.concepto)) return `Anulado: ${m.concepto.slice('Anulado: '.length)}`
  if (/^Anulación cobro /.test(m.concepto)) return 'Venta anulada'
  if (/^Anulación gasto /.test(m.concepto)) return 'Gasto anulado'
  if (/^Gasto /.test(m.concepto)) return 'Gasto pagado con la caja'
  if (/^Pago compra /.test(m.concepto)) return 'Compra pagada con la caja'
  if (/^Devolución nota de crédito /.test(m.concepto)) return 'Devolución de una venta'
  return sinCodigoInterno(conPalabrasNuevas(m.concepto))
}

/**
 * CON CUÁNTO SE PROPONE ABRIR: lo que quedó en el cajón al cerrar la última
 * vez, o sea lo contado menos lo que se llevó al cerrar (`seLlevo`, ver
 * `lib/lo-que-dejas-para-manana`). Sin restarlo se proponían los $39.700
 * contados y no los $20.000 que quedaron.
 *
 * No el saldo de la cuenta: en un negocio que manda la tarjeta y las
 * transferencias a la misma caja, ese saldo tiene plata que nunca estuvo en el
 * cajón, y confirmar sin mirar abría el día con cientos de miles de más.
 * Sin cierre anterior no se propone nada: se cuenta.
 */
export function montoSugeridoAlAbrir(
  ultimoCierre: { resumen: { saldoFinal: number } | null } | null,
  seLlevo = 0,
): number | null {
  return ultimoCierre?.resumen ? ultimoCierre.resumen.saldoFinal - seLlevo : null
}

/**
 * LO QUE SE LE DICE AL CERRAR, con lo que grabó el servidor: el cajón y, si se
 * anotó, la máquina. Decir "cuadró" mirando solo el cajón escondía un
 * faltante de tarjeta.
 */
export function mensajeDelCierre(
  lineas: readonly { medio: string; declarado: number | null; descuadre: number | null }[],
  descuadreCajon: number,
  /** El servidor lo marca cuando hubo ventas con tarjeta y la máquina no se anotó (o en $0). */
  sinVoucher = false,
): { texto: string; todoCuadra: boolean } {
  const enPalabras = (d: number) => (d === 0 ? 'cuadró' : d < 0 ? `faltó ${clp(-d)}` : `sobró ${clp(d)}`)
  const tarjeta = lineas.find((l) => l.medio === 'tarjeta' && l.declarado !== null && l.descuadre !== null)
  const partes = [`en el cajón ${enPalabras(descuadreCajon)}`]
  // Con la máquina anotada (aunque sea en $0) se dice cuánto le faltó; "sin anotar"
  // solo cuando de verdad quedó en blanco.
  if (tarjeta) partes.push(`en la máquina ${enPalabras(tarjeta.descuadre as number)}`)
  else if (sinVoucher) partes.push('la máquina de tarjetas quedó sin anotar')
  return {
    texto: `Caja cerrada: ${partes.join(', ')}.`,
    // Sin la máquina anotada no se sabe si cuadró: no se dice en verde.
    todoCuadra: !sinVoucher && descuadreCajon === 0 && (!tarjeta || tarjeta.descuadre === 0),
  }
}

/**
 * Lo que se pregunta ANTES de cerrar, si algo no está bien: el cajón que no
 * cuadra, la máquina que no cuadra, o la máquina en blanco habiendo ventas con
 * tarjeta (antes se cerraba sin preguntar y el cierre quedaba "sin voucher").
 */
export function avisosAntesDeCerrar(input: {
  enCajon: number
  contado: number
  ventasConTarjeta: number
  maquina: number | null
}): string[] {
  const avisos: string[] = []
  const cajon = lecturaDelConteo(input.enCajon, input.contado)
  if (input.contado !== input.enCajon) avisos.push(`En el cajón: ${cajon.texto.toLowerCase()}.`)
  if (input.ventasConTarjeta > 0) {
    if (input.maquina === null) {
      avisos.push('No anotaste el total de la máquina de tarjetas: el cierre queda sin voucher.')
    } else if (input.maquina !== input.ventasConTarjeta) {
      avisos.push(`En la máquina: ${lecturaDelConteo(input.ventasConTarjeta, input.maquina).texto.toLowerCase()}.`)
    }
  }
  return avisos
}

/**
 * LO QUE SE DECLARA AL CERRAR, además del efectivo: el total del cierre de la
 * máquina de tarjetas, si se anotó. Sin máquina se deja en blanco y no se
 * declara nada; el servidor marca "sin voucher" solo si hubo ventas con tarjeta.
 */
export function declaradosDelCierre(totalMaquina: number | null): Array<{ medio: 'tarjeta'; monto: number }> {
  return totalMaquina === null ? [] : [{ medio: 'tarjeta', monto: totalMaquina }]
}

/**
 * UN "SACAR PLATA" MAL ANOTADO SE ANULA, NO SE BORRA. El servidor deja al lado
 * una entrada con la referencia del retiro y `anula-` delante; mirando las dos
 * se sabe si a una fila se le ofrece "Anular", si ya está anulada o si no es un
 * retiro. Solo se ofrece con lo del turno abierto a la vista: un retiro de un
 * turno cerrado quedó en su cierre.
 */
export function estadoDelRetiro(
  m: { delta: number | null; referenciaId: string | null },
  delTurno: readonly { referenciaId: string | null }[],
): 'no-es-retiro' | 'anulable' | 'anulado' {
  if (comoSeAnula(m) === null) return 'no-es-retiro'
  const reversa = `anula-${m.referenciaId}`
  return delTurno.some((x) => x.referenciaId === reversa) ? 'anulado' : 'anulable'
}

/**
 * QUÉ SE PUEDE ANULAR, Y POR DÓNDE: el "Sacar plata" del cajón (`retiro:`) y,
 * desde el 19-10, el "Poner o sacar plata" con motivo (`ajuste-manual:`), que
 * antes no dejaba rastro ni se podía deshacer. Lo demás (ventas, gastos, la
 * plata del banco) se corrige en su propio lugar.
 */
export function comoSeAnula(m: { delta: number | null; referenciaId: string | null }): 'retiro' | 'ajuste' | null {
  // Sin el monto no se puede preguntar qué se anula: el servidor lo manda siempre en lo anotado a mano.
  if (m.delta === null) return null
  if (m.referenciaId?.startsWith('retiro:') && m.delta < 0) return 'retiro'
  if (m.referenciaId?.startsWith('ajuste-manual:')) return 'ajuste'
  return null
}

/**
 * EL MONTO DE UN MOVIMIENTO COMO SE MUESTRA: "−$5.000" o "$12.000", o nada
 * cuando el servidor no lo manda (la venta del turno abierto, a ciegas). La
 * fila sigue diciendo qué fue; el monto aparece al cerrar.
 */
export function montoDelMovimiento(delta: number | null, conSigno = false): string {
  if (delta === null) return ''
  if (delta < 0) return `−${clp(-delta)}`
  return conSigno ? `+${clp(delta)}` : clp(delta)
}

/**
 * Lo que se pregunta antes de anular, con el monto escrito como plata: el que
 * anotó $50.000 por $5.000 tiene que reconocer la fila que está anulando.
 */
export function preguntaAntesDeAnular(m: { delta: number | null; concepto: string; medioPago: string | null }): string {
  const delta = m.delta ?? 0
  const efecto =
    delta < 0
      ? 'Esa plata vuelve a contarse en lo que debería haber en el cajón'
      : 'Esa plata deja de contarse en lo que debería haber en el cajón'
  return `¿Anular "${conceptoDelMovimiento(m)}" por ${clp(Math.abs(delta))}? ${efecto}, y queda anotado que lo anulaste.`
}

/**
 * EL BOTÓN DE ANOTAR REPITE EL MONTO, con formato de plata: un cero de más
 * ($50000 por $5000) se ve antes de apretar y no después, en el papel del
 * cierre.
 */
export function textoDelBotonDeAnotar(monto: number | null, guardando: boolean): string {
  if (guardando) return 'Anotando'
  return monto !== null && monto > 0 ? `Anotar ${clp(monto)}` : 'Anotar'
}

/**
 * LO QUE SE PREGUNTA ANTES DE CERRAR, CON EL CUADRO DEL SISTEMA (#165 de la
 * lista del 29-11). Antes salía en la ventanita del navegador, que no crece
 * con la letra del sistema justo en el aviso que más importa. Devuelve la
 * pregunta para `useConfirmar`, o `null` si no hay nada que preguntar.
 *
 * - A ciegas se repite lo escrito (avisar que no cuadra sería soplar la cifra).
 * - Si no, lo que no cuadra; si todo cuadra, no se pregunta.
 */
export function preguntaAntesDeCerrar(input: {
  aCiegas: boolean
  textoACiegas: string
  avisos: readonly string[]
}): { titulo: string; texto: string; boton: string; cancelar: string; volverEsLoSeguro: boolean } | null {
  if (input.aCiegas) {
    return { titulo: 'Cerrar la caja', texto: input.textoACiegas, boton: 'Sí, cerrar', cancelar: 'Vuelvo a contar', volverEsLoSeguro: true }
  }
  if (input.avisos.length === 0) return null
  return {
    titulo: 'La caja no cuadra',
    texto: `${input.avisos.join(' ')} ¿Cerrar la caja igual? Si quieres, vuelve a contar antes.`,
    boton: 'Cerrar igual',
    cancelar: 'Vuelvo a contar',
    volverEsLoSeguro: true,
  }
}

/**
 * LOS CÓDIGOS INTERNOS NO SE MUESTRAN (#164 de la lista del 29-11). Algunos
 * movimientos llegan con un pedazo del id entre paréntesis, como "Abono de
 * encargo (fa4d7c1f)": al comerciante no le dice nada. Se saca para mostrarlo.
 */
export function sinCodigoInterno(texto: string): string {
  return texto.replace(/\s*\([0-9a-f]{8}\)/gi, '').trim()
}
