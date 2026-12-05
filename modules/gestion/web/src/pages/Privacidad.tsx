import { PaginaLegal } from '../components/PaginaLegal'
import { POLITICA_DE_PRIVACIDAD } from '../lib/textos-legales'

/**
 * LA POLÍTICA DE PRIVACIDAD, pública en `/privacidad` (PRD del onboarding, O9).
 *
 * Se acepta junto con los términos, con la misma casilla y la misma versión.
 */
export function Privacidad() {
  return <PaginaLegal texto={POLITICA_DE_PRIVACIDAD} ruta="/privacidad" />
}
