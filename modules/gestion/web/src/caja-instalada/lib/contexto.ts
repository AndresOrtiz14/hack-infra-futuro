import { useOutletContext } from 'react-router-dom'

/** Lo que el marco de la caja sabe y le pasa a cada pantalla. */
export interface ContextoDeLaCaja {
  /** "Caja 1": la caja del local donde entra el efectivo. */
  nombreDeLaCaja: string
  /** El nombre de quien atiende, o `null` si el servidor no lo dice. */
  persona: string | null
  enLinea: boolean
}

export function useContextoDeLaCaja(): ContextoDeLaCaja {
  return useOutletContext<ContextoDeLaCaja>()
}
