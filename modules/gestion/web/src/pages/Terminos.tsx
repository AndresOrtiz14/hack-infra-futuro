import { PaginaLegal } from '../components/PaginaLegal'
import { TERMINOS_Y_CONDICIONES } from '../lib/textos-legales'

/**
 * LOS TÉRMINOS Y CONDICIONES, públicos en `/terminos` (PRD del onboarding, O9).
 *
 * Es lo que se acepta con la casilla del registro. El texto está en
 * `lib/textos-legales.ts`, con su versión.
 */
export function Terminos() {
  return <PaginaLegal texto={TERMINOS_Y_CONDICIONES} ruta="/terminos" />
}
