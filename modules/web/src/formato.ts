// PLANTILLA: pendiente de validación de Danilo.
// Montos como en el sistema de diseño: "$7,9 M", "$790 mil".

const dec = (n: number, d = 1) => n.toLocaleString('es-CL', { minimumFractionDigits: d, maximumFractionDigits: d })

export function millones(clp: number, d = 1): string {
  if (Math.abs(clp) < 1_000_000) return `$${Math.round(clp / 1000).toLocaleString('es-CL')} mil`
  return `$${dec(clp / 1_000_000, d)} M`
}

export function pct(fraccion: number, d = 0): string {
  return `${dec(fraccion * 100, d)}%`
}

export function veces(n: number): string {
  return `${dec(n, 2)}×`
}

export function entero(n: number): string {
  return Math.round(n).toLocaleString('es-CL')
}

export function fechaCorta(iso: string): string {
  const [a, m, d] = iso.split('-')
  return `${d}-${m}-${a}`
}
