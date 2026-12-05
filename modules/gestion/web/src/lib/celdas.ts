import { leerCantidad, leerPesos } from './numero-escrito'

/**
 * ESCRIBIR EN UNA CELDA COMO EN EXCEL (03-12-2026).
 *
 * En las tablas de Productos, Stock y Cambiar precios se escribe en la misma
 * celda. Además del número, se entiende lo que la gente ya hace en su planilla:
 * "+10%" para subir el precio y "=12*6" para no sacar la calculadora. Los
 * números se leen a la chilena con las reglas de siempre (`lib/numero-escrito`).
 */

/** Los números de una cuenta van como se escriben acá: "1.290" son mil doscientos noventa y "1,19" lleva decimales. */
const PEDAZOS = /\d[\d.,]*|[-+*/()]/g

/**
 * EL RESULTADO DE UNA CUENTA: sumas, restas, multiplicaciones, divisiones y
 * paréntesis. `null` si no se entiende. Se lee a mano y no con el evaluador del
 * navegador: lo pegado desde otra parte no puede correr código.
 */
export function calcular(cuenta: string): number | null {
  const limpia = cuenta.replace(/[\s$]/g, '')
  const pedazos = limpia.match(PEDAZOS) ?? []
  if (pedazos.join('') !== limpia) return null
  let i = 0

  function valor(): number | null {
    const p = pedazos[i++]
    if (p === undefined) return null
    if (p === '-') {
      const n = valor()
      return n === null ? null : -n
    }
    if (p === '(') {
      const n = suma()
      return pedazos[i++] === ')' ? n : null
    }
    return /^\d/.test(p) ? leerCantidad(p, { porUnidad: true }) : null
  }
  function seguida(operadores: string, lado: () => number | null): number | null {
    let total = lado()
    while (total !== null && i < pedazos.length && operadores.includes(pedazos[i])) {
      const operador = pedazos[i++]
      const otro = lado()
      if (otro === null) return null
      if (operador === '+') total += otro
      else if (operador === '-') total -= otro
      else if (operador === '*') total *= otro
      else total /= otro
    }
    return total
  }
  const producto = (): number | null => seguida('*/', valor)
  function suma(): number | null {
    return seguida('+-', producto)
  }

  const total = suma()
  return total !== null && i === pedazos.length && Number.isFinite(total) ? total : null
}

const PORCENTAJE = /^([+-])(\d+(?:[.,]\d+)?)%$/

/**
 * PLATA EN UNA CELDA: "1.290", "=1290*2" o "+10%" sobre lo que hay. El
 * porcentaje se redondea a $10, como se marcan los precios. `null` si no se
 * entiende: un "10%" sin signo no dice si sube o baja.
 */
export function pesosDeLaCelda(texto: string, actual: number | null): number | null {
  const t = texto.replace(/\s/g, '')
  const pct = PORCENTAJE.exec(t)
  if (pct !== null) {
    if (actual === null || actual <= 0) return null
    const cuanto = Number(pct[2].replace(',', '.')) * (pct[1] === '-' ? -1 : 1)
    const queda = Math.round((actual * (1 + cuanto / 100)) / 10) * 10
    return queda > 0 ? queda : null
  }
  if (!t.startsWith('=')) return leerPesos(t)
  const total = calcular(t.slice(1))
  return total === null || total < 0 ? null : Math.round(total)
}

/** UNA CANTIDAD EN UNA CELDA: "12", "0,5", "+12" o "=6*4". `null` si no se entiende. */
export function cantidadDeLaCelda(texto: string, opciones: { porUnidad: boolean }): number | null {
  const t = texto.replace(/\s/g, '')
  if (!t.startsWith('=')) return leerCantidad(t.replace(/^\+/, ''), opciones)
  const total = calcular(t.slice(1))
  return total === null || total < 0 ? null : Math.round(total * 1000) / 1000
}

/** LO COPIADO DE UNA PLANILLA: una fila por línea y una celda por tabulación. */
export function leerPegado(texto: string): string[][] {
  return texto
    .replace(/\r/g, '')
    .replace(/\n$/, '')
    .split('\n')
    .map((linea) => linea.split('\t'))
}

export interface Celda {
  fila: number
  columna: number
}

export interface Bloque {
  desde: Celda
  hasta: Celda
}

/** El bloque entre dos celdas, se haya arrastrado hacia donde se haya arrastrado. */
export function bloqueEntre(a: Celda, b: Celda): Bloque {
  return {
    desde: { fila: Math.min(a.fila, b.fila), columna: Math.min(a.columna, b.columna) },
    hasta: { fila: Math.max(a.fila, b.fila), columna: Math.max(a.columna, b.columna) },
  }
}

export function estaEnElBloque({ desde, hasta }: Bloque, fila: number, columna: number): boolean {
  return fila >= desde.fila && fila <= hasta.fila && columna >= desde.columna && columna <= hasta.columna
}

/**
 * CUÁNTAS FILAS CABEN EN LA PANTALLA, sin tener que bajar: lo demás va en la
 * pantalla siguiente, con los botones de abajo. Nunca menos de 8, porque en un
 * notebook chico se pasaría de pantalla a cada rato, ni más de 25.
 */
export function filasQueCaben({ alto, ocupado, fila }: { alto: number; ocupado: number; fila: number }): number {
  return Math.min(25, Math.max(8, Math.floor((alto - ocupado) / fila)))
}

/** Lo que se entendió de lo escrito en una celda: el valor (`null`, queda como estaba) o qué corregir. */
export type Leido = { valor: number | string | null } | { aviso: string }

/** UN PRECIO O UN COSTO ESCRITO EN SU CELDA. `actual` es lo que se ve, `guardado` lo que tiene el producto. */
export function precioEscrito(
  texto: string,
  { actual, guardado, puedeSerCero = false }: { actual: number | null; guardado: number | null; puedeSerCero?: boolean },
): Leido {
  const pesos = pesosDeLaCelda(texto, actual)
  if (pesos === null) return { aviso: `No se entiende «${texto}». Escribe un número, +10% o =1290*2.` }
  if (pesos === 0 && !puedeSerCero) return { aviso: 'El precio no puede quedar en $0. Si ya no lo vendes, desactívalo en Productos.' }
  return { valor: pesos === guardado ? null : pesos }
}

/** UNA CANTIDAD ESCRITA EN SU CELDA. */
export function cantidadEscrita(texto: string, { porUnidad, guardado }: { porUnidad: boolean; guardado: number }): Leido {
  const n = cantidadDeLaCelda(texto, { porUnidad })
  if (n === null) return { aviso: `No se entiende «${texto}». Escribe la cantidad con números, por ejemplo 3 o 0,5.` }
  return { valor: n === guardado ? null : n }
}
