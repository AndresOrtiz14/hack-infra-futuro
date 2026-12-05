/**
 * Cómo se escriben los montos y las cantidades en el detalle de la bitácora,
 * igual que en el resto de las pantallas: "$12.500", "2,5".
 */
export function pesos(valor: unknown): string {
  const n = Number(valor);
  return Number.isFinite(n) ? `$${Math.round(n).toLocaleString('es-CL')}` : '';
}

export function cantidad(valor: unknown): string {
  const n = Number(valor);
  return Number.isFinite(n) ? n.toLocaleString('es-CL', { maximumFractionDigits: 3 }) : '';
}

/** Un texto del cuerpo, recortado, o vacío si no vino. */
export function texto(valor: unknown): string {
  return typeof valor === 'string' ? valor.trim().slice(0, 200) : '';
}

/** Lee un campo de la respuesta del caso de uso sin suponer su forma. */
export function campo(respuesta: unknown, nombre: string): unknown {
  return respuesta && typeof respuesta === 'object' ? (respuesta as Record<string, unknown>)[nombre] : undefined;
}
