import { useEffect, useState } from 'react'
import { plataformaApi } from '../api/plataforma'

/**
 * ¿LA PERSONA ES DE LA PLATAFORMA? (PRD del onboarding, O4-RF2 y O4-RF9)
 *
 * Se le pregunta al backend, que es el único que sabe (`PLATAFORMA_USUARIOS`).
 * Arranca en `false` y cambia recién cuando el backend dice que sí: la entrada
 * del menú nunca aparece "por las dudas" a un comerciante.
 *
 * Esconder la entrada NO es la seguridad: cada pedido de la consola lo vuelve
 * a revisar el backend.
 */
export function useEsPlataforma(): boolean | null {
  const [es, setEs] = useState<boolean | null>(null)
  useEffect(() => {
    let vigente = true
    void plataformaApi.soyPlataforma().then((si) => {
      if (vigente) setEs(si)
    })
    return () => {
      vigente = false
    }
  }, [])
  return es
}
