/**
 * CUÁNTO CONTRASTA UN COLOR CONTRA OTRO.
 *
 * Existe por el whitelabel: el acento lo elige el cliente, y un cliente que
 * pone amarillo canario deja el botón de cobrar con texto blanco ilegible. El
 * sistema no puede impedírselo (es su marca), pero sí tiene que avisarle antes
 * de que lo descubra un cajero a las ocho de la mañana.
 *
 * La fórmula es la de WCAG 2.1: luminancia relativa de los dos colores y su
 * razón. El umbral para texto normal es 4,5; para texto grande o para un icono,
 * 3.
 */

/** Luminancia relativa de un `#rrggbb`, según WCAG 2.1. */
function luminancia(hex: string): number {
  const limpio = hex.replace('#', '')
  const canales = [0, 2, 4].map((i) => parseInt(limpio.slice(i, i + 2), 16) / 255)
  const lineal = canales.map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
  return 0.2126 * lineal[0] + 0.7152 * lineal[1] + 0.0722 * lineal[2]
}

/** Razón de contraste entre dos colores, de 1 (igual) a 21 (negro sobre blanco). */
export function contraste(a: string, b: string): number {
  const la = luminancia(a)
  const lb = luminancia(b)
  const alto = Math.max(la, lb)
  const bajo = Math.min(la, lb)
  return (alto + 0.05) / (bajo + 0.05)
}

export interface VeredictoDeAcento {
  /** Contra blanco, que es el texto del botón principal. */
  sobreBlanco: number
  /** `true` si el texto blanco encima se lee (4,5 o más). */
  sirveParaBoton: boolean
  /** Qué decirle al que está eligiendo el color. Vacío si está todo bien. */
  aviso: string
}

/**
 * Si el acento elegido sirve como color de marca.
 *
 * NO lo prohíbe: es la marca del cliente y la decisión es suya. Lo que hace es
 * decirle qué va a pasar, en el momento en que puede cambiarlo.
 */
export function revisarAcento(hex: string): VeredictoDeAcento {
  const sobreBlanco = contraste(hex, '#ffffff')
  const sirveParaBoton = sobreBlanco >= 4.5
  if (sirveParaBoton) {
    return { sobreBlanco, sirveParaBoton, aviso: '' }
  }
  return {
    sobreBlanco,
    sirveParaBoton,
    aviso:
      sobreBlanco >= 3
        ? 'Este color es un poco claro: el texto blanco del botón de cobrar se va a leer justo. En una tablet con sol puede costar.'
        : 'Este color es muy claro para llevar texto blanco encima. El botón de cobrar va a quedar difícil de leer. Elige uno más oscuro.',
  }
}
