import { cantidad } from './format'

/** "6 Cerveza Cristal 1L · 0,5 kg Jamón pierna · más 2" */
export function resumenLineas(venta: {
  lineas: { cantidad: number; descripcion: string; unidadMedida?: string | null }[]
}): string {
  const partes = venta.lineas
    .slice(0, 2)
    .map((l) => `${cantidad(l.cantidad, l.unidadMedida)} ${l.descripcion}`)
  if (venta.lineas.length > 2) partes.push(`más ${venta.lineas.length - 2}`)
  return partes.join(' · ')
}
