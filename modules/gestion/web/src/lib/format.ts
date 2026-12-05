/**
 * Formatea un monto CLP como "$1.234" (separador de miles chileno).
 *
 * SIN CENTAVOS: el peso chileno no tiene. Lo que se vende por kilo deja montos
 * con decimales (43,25 kg al costo son $61.371,75) y salían así en Stock, con
 * una coma que se lee como error.
 *
 * Y lo negativo con el signo adelante: el Resumen decía "$-426.947".
 */
export function clp(n: number | null | undefined): string {
  if (n === null || n === undefined) return '$0'
  // `|| 0` para que un -0,4 redondeado no salga como "$-0".
  const pesos = Math.round(n) || 0
  // El signo va antes del peso: "-$426.947" y no "$-426.947".
  return (pesos < 0 ? '-$' : '$') + Math.abs(pesos).toLocaleString('es-CL')
}

/**
 * LO QUE ESCRIBE LA GENTE EN UN CAMPO DE PLATA, REDUCIDO A DÍGITOS.
 *
 * "1.500", "$ 1.500", "1500" y "1.500,00" son mil quinientos pesos. Un
 * `type="number"` leía "1.500" como uno coma cinco y el backend contestaba en
 * inglés. Como el peso chileno no tiene centavos, lo que venga después de una
 * coma se descarta.
 */
export function soloDigitos(texto: string): string {
  const sinDecimales = texto.split(',')[0] ?? ''
  return sinDecimales.replace(/[^\d]/g, '')
}

/** "1500" → "1.500", para mostrar mientras se escribe. Vacío queda vacío. */
export function conMiles(digitos: string): string {
  const limpio = digitos.replace(/[^\d]/g, '')
  if (limpio === '') return ''
  return limpio.replace(/\B(?=(\d{3})+(?!\d))/g, '.')
}

/**
 * Las fechas date-only ("2026-07-25") las parsea `new Date()` como UTC y en
 * Chile **retroceden un día**. Esto las construye en hora local; las que traen
 * hora (ISO completo) pasan derecho.
 *
 * Vivía duplicado en Gastos y Dashboard: es la trampa documentada en
 * `docs/HANDOFF.md` §6, así que ahora hay un solo lugar donde arreglarla.
 */
/**
 * El día de HOY tal como lo ve el usuario, en formato `YYYY-MM-DD`.
 *
 * `new Date().toISOString()` da la fecha en UTC: en Chile, todo lo que se carga
 * después de las 21:00 sale con el día siguiente. En una botillería que cierra a
 * las 23:00 eso son la mayoría de los gastos de la tarde, y encima quedan fuera
 * de la tarjeta "gastado este mes" el último día del mes.
 *
 * Hoy en una Mac configurada en Chile no se nota, porque el proceso corre en
 * hora local; aparece apenas esto corre en un servidor, que va en UTC.
 */
export function hoyLocal(): string {
  const d = new Date()
  const mm = String(d.getMonth() + 1).padStart(2, '0')
  const dd = String(d.getDate()).padStart(2, '0')
  return `${d.getFullYear()}-${mm}-${dd}`
}

export function fechaLocal(iso: string): Date {
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (m) return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
  return new Date(iso)
}

/**
 * Un solo criterio de fecha para toda la app, en vez de los cuatro formatos
 * que convivían (`25/7`, `24-07-2026`, `12:00 p. m.`, `25-07-2026 · 04:54 a. m.`).
 *
 * - `fecha`     → `25-07-2026`  (día completo, sin ambigüedad de orden)
 * - `fechaHora` → `25-07-2026 14:30`  (24h: en un mostrador "04:54 a. m." se lee mal)
 * - `fechaCorta`→ `25-07`  (para tablas densas donde el año es obvio)
 * - `hora`      → `14:30`
 */
function dosDigitos(n: number): string {
  return String(n).padStart(2, '0')
}

export function fecha(iso: string): string {
  const f = fechaLocal(iso)
  return `${dosDigitos(f.getDate())}-${dosDigitos(f.getMonth() + 1)}-${f.getFullYear()}`
}

/**
 * Cuántos días faltan para esa fecha. Nunca negativo.
 *
 * Redondea HACIA ARRIBA a propósito: al que le quedan unas horas de prueba hay
 * que decirle que le queda un día, no cero. Cero se lee como "ya se terminó".
 */
export function diasHasta(iso: string): number {
  const faltan = fechaLocal(iso).getTime() - Date.now()
  return Math.max(0, Math.ceil(faltan / (24 * 60 * 60 * 1000)))
}

export function fechaCorta(iso: string): string {
  const f = fechaLocal(iso)
  return `${dosDigitos(f.getDate())}-${dosDigitos(f.getMonth() + 1)}`
}

/**
 * `25-07` si es de este año y `25-07-2025` si no.
 *
 * `fechaCorta` sirve cuando el año es obvio ("este mes"), pero en una lista que
 * junta todo el historial, el arriendo de julio del año pasado y el de este
 * salían iguales.
 */
export function fechaCompacta(iso: string, hoy: Date = new Date()): string {
  return fechaLocal(iso).getFullYear() === hoy.getFullYear() ? fechaCorta(iso) : fecha(iso)
}

export function hora(iso: string): string {
  const f = fechaLocal(iso)
  return `${dosDigitos(f.getHours())}:${dosDigitos(f.getMinutes())}`
}

export function fechaHora(iso: string): string {
  return `${fecha(iso)} ${hora(iso)}`
}

/** ¿La fecha cae en el mes calendario actual? */
export function mismoMes(iso: string): boolean {
  const f = fechaLocal(iso)
  const n = new Date()
  return f.getFullYear() === n.getFullYear() && f.getMonth() === n.getMonth()
}

/** ¿La fecha cae hoy? */
export function esHoy(iso: string): boolean {
  const f = fechaLocal(iso)
  const n = new Date()
  return f.toDateString() === n.toDateString()
}

/** Cómo se llama cada forma de pago cuando se le habla a una persona (nada de "debito" en minúscula). */
export const NOMBRE_MEDIO: Record<string, string> = {
  efectivo: 'Efectivo',
  debito: 'Débito',
  credito: 'Crédito',
  transferencia: 'Transferencia',
  cheque: 'Cheque',
  fiado: 'Fiado',
  otro: 'Otro',
}
export function nombreMedio(medio: string): string {
  return NOMBRE_MEDIO[medio] ?? medio
}

/** Las unidades que cuentan de a una: no se escriben al lado de la cantidad. */
const POR_UNIDAD = new Set(['', 'un', 'u', 'unidad', 'unidades'])

/**
 * UNA CANTIDAD COMO SE DICE EN EL MOSTRADOR: "1,5 kg", "3", "0,75 lt".
 *
 * Con coma, que es como se escribe en Chile ("1.5" se lee como mil quinientos),
 * y con la unidad cuando no es por unidad.
 */
export function cantidad(n: number, unidad?: string | null): string {
  const numero = n.toLocaleString('es-CL', { maximumFractionDigits: 3 })
  const u = (unidad ?? '').trim()
  return POR_UNIDAD.has(u.toLowerCase()) ? numero : `${numero} ${u}`
}


/**
 * UN MONTO CORTO PARA EL EJE DE UN GRÁFICO: "$108 mil", "$1,2 MM".
 *
 * Decía "$108k": la "k" no es como se dice la plata en Chile. Bajo diez mil
 * va el monto completo, que todavía entra.
 */
export function montoCorto(v: number): string {
  if (Math.abs(v) >= 1_000_000) {
    return `$${(v / 1_000_000).toLocaleString('es-CL', { maximumFractionDigits: 1 })} MM`
  }
  return Math.abs(v) >= 10000 ? `$${Math.round(v / 1000).toLocaleString('es-CL')} mil` : clp(v)
}

/**
 * UN PORCENTAJE COMO SE ESCRIBE EN CHILE: "2,9%", con coma y a lo más un
 * decimal. Salía "2.9%", con el punto que acá separa los miles.
 */
export function porcentaje(n: number): string {
  return `${n.toLocaleString('es-CL', { maximumFractionDigits: 1 })}%`
}
