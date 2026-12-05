/**
 * LA SERIE DE LA MÁQUINA, COMO SE LEE EN LA PANTALLA.
 *
 * Mercado Pago nombra cada Point con un código armado de fabricante, modelo y
 * serie ("NEWLAND_N950__N950NCBA01862342"), y la pestaña Máquinas lo mostraba
 * tal cual: una tira de treinta letras que nadie puede comparar con nada. Para
 * distinguir una máquina de otra en el mesón alcanza el modelo y los últimos
 * cuatro números, que son los que se buscan en la etiqueta de atrás. El código
 * entero no se pierde: va en el `title`, para el día que lo pida soporte.
 */
export interface SerieLegible {
  /** "N950", o null si el código no trae modelo. */
  modelo: string | null
  /** "terminada en 2342", o la serie entera si es corta. */
  serie: string
}

/** Desde cuántos caracteres la serie se acorta a sus últimos cuatro. */
const LARGO_PARA_ACORTAR = 8

export function serieLegible(crudo: string): SerieLegible {
  const limpio = crudo.trim()
  const [fabricanteYModelo, numero] = limpio.includes('__') ? limpio.split('__', 2) : [null, limpio]
  // "NEWLAND_N950" → "N950": el fabricante no le dice nada al comerciante.
  const modelo =
    fabricanteYModelo !== null ? (fabricanteYModelo.split('_').filter(Boolean).pop() ?? null) : null
  const serie = numero.length > LARGO_PARA_ACORTAR ? `terminada en ${numero.slice(-4)}` : `serie ${numero}`
  return { modelo: modelo || null, serie }
}
