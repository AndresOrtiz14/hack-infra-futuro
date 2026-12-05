/**
 * EL TAMAÑO DE LA LETRA, elegido por la persona y guardado en este equipo.
 *
 * Tres tamaños: normal, grande (+12,5 %) y muy grande (+25 %). Se aplica como
 * clase en <html> y, como todo el sistema mide en rem, crece parejo. Se guarda
 * por equipo y no por usuario a propósito: es la vista de quien está sentado
 * frente a esa pantalla, y el mostrador lo comparte todo el turno.
 */
export type TamanoDeLetra = 'normal' | 'grande' | 'muy-grande'

const CLAVE = 'gestio.letra'
const CLASES: Record<TamanoDeLetra, string | null> = { normal: null, grande: 'letra-grande', 'muy-grande': 'letra-muy-grande' }

export function tamanoDeLetraGuardado(): TamanoDeLetra {
  try {
    const v = localStorage.getItem(CLAVE)
    return v === 'grande' || v === 'muy-grande' ? v : 'normal'
  } catch {
    return 'normal'
  }
}

export function aplicarTamanoDeLetra(t: TamanoDeLetra): void {
  const html = document.documentElement
  html.classList.remove('letra-grande', 'letra-muy-grande')
  const clase = CLASES[t]
  if (clase) html.classList.add(clase)
  try {
    if (t === 'normal') localStorage.removeItem(CLAVE)
    else localStorage.setItem(CLAVE, t)
  } catch {
    /* sin almacenamiento, vale para esta sesión */
  }
}

/** El que sigue en la rueda: normal → grande → muy grande → normal. */
export function siguienteTamano(t: TamanoDeLetra): TamanoDeLetra {
  return t === 'normal' ? 'grande' : t === 'grande' ? 'muy-grande' : 'normal'
}

export const NOMBRE_TAMANO: Record<TamanoDeLetra, string> = {
  normal: 'Letra normal',
  grande: 'Letra grande',
  'muy-grande': 'Letra muy grande',
}
