// PLANTILLA: pendiente de validación de Danilo.
// Montos como en el sistema de diseño: "$7,9 M", "$790 mil".

const dec = (n: number, d = 1) => n.toLocaleString('es-CL', { minimumFractionDigits: d, maximumFractionDigits: d })

export function millones(clp: number, d = 1): string {
  // Los negativos con el signo antes del peso: −$1,7 M (y no $-1,7 M).
  if (clp < 0) return '−' + millones(-clp, d)
  if (Math.abs(clp) < 1_000_000) return `$${Math.round(clp / 1000).toLocaleString('es-CL')} mil`
  return `$${dec(clp / 1_000_000, d)} M`
}

export function pct(fraccion: number, d = 0): string {
  return `${dec(fraccion * 100, d)}%`
}

/** La nota del modelo con un decimal y coma, como la da el servidor: 62,9 (plan-front-back, cambio 3). */
export function nota(n: number): string {
  return (Math.round(n * 10) / 10).toFixed(1).replace('.', ',')
}

export function veces(n: number): string {
  return `${dec(n, 2)} veces`
}

export function entero(n: number): string {
  return Math.round(n).toLocaleString('es-CL')
}

export function fechaCorta(iso: string): string {
  const [a, m, d] = iso.split('-')
  return `${d}-${m}-${a}`
}

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']

/** "2026-03 a 2026-06" → "marzo a junio de 2026". Si no calza el formato, devuelve el texto tal cual. */
export function rangoMeses(texto: string): string {
  const m = texto.match(/(\d{4})-(\d{2})\s*a\s*(\d{4})-(\d{2})/)
  if (!m) return texto
  const [, a1, m1, a2, m2] = m
  const de = MESES[Number(m1) - 1]
  const a = MESES[Number(m2) - 1]
  return a1 === a2 ? `${de} a ${a} de ${a2}` : `${de} de ${a1} a ${a} de ${a2}`
}
