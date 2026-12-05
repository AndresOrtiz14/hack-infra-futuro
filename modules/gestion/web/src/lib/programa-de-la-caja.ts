/**
 * EL PROGRAMA DE LA CAJA (escritorio/) le pasa a la página lo que un navegador
 * no puede hacer: imprimir directo, sin el cuadro de impresión (Danilo,
 * 31-10-2026: "tiene que imprimir directo sin el dialogo de impresion").
 *
 * Lo pone `escritorio/puente.js` en `window.higestioCaja`. En Chrome no existe y
 * todo sigue como siempre, con `window.print()`.
 */

export interface Impresora {
  nombre: string
  /** El nombre que se ve en Windows o en el Mac. */
  texto: string
  /** La que el computador tiene por defecto. */
  porDefecto: boolean
}

export interface ResultadoDeImprimir {
  ok: boolean
  /** Por qué no salió, en palabras del sistema operativo. */
  motivo?: string
}

/**
 * La pantalla completa de la ventana del programa, la misma de F11 (04-11-2026).
 * Opcional: un programa bajado antes no la trae, y ahí la caja usa la del
 * navegador (ver `caja-instalada/lib/pantalla-completa`).
 */
export interface PantallaCompletaDelPrograma {
  poner: (si: boolean) => Promise<void>
  esta: () => Promise<boolean>
  /** Avisa cada vez que entra o sale, también con F11. Devuelve cómo dejar de escuchar. */
  alCambiar: (alCambiar: (si: boolean) => void) => () => void
}

interface ProgramaDeLaCaja {
  imprimir: () => Promise<ResultadoDeImprimir>
  impresoras: () => Promise<Impresora[]>
  impresoraElegida: () => Promise<string | null>
  elegirImpresora: (nombre: string | null) => Promise<void>
  pantallaCompleta?: PantallaCompletaDelPrograma
}

declare global {
  interface Window {
    higestioCaja?: ProgramaDeLaCaja
  }
}

/** El programa de la caja, o `null` si la página está en un navegador. */
export function programaDeLaCaja(): ProgramaDeLaCaja | null {
  return typeof window !== 'undefined' && window.higestioCaja ? window.higestioCaja : null
}

/**
 * Imprime lo que está en pantalla para imprimir. En el programa sale directo a la
 * impresora elegida; si no sale (no hay impresora, está apagada), se abre el
 * cuadro de siempre para que el papel no se pierda.
 */
export async function imprimirLaPagina(): Promise<void> {
  const programa = programaDeLaCaja()
  if (!programa) {
    window.print()
    return
  }
  const r = await programa.imprimir().catch((): ResultadoDeImprimir => ({ ok: false }))
  if (!r.ok) window.print()
}
