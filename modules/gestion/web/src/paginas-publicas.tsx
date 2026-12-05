import { Suspense, type ReactNode } from 'react'
import { Loading } from './components/ui'

/**
 * LA ENVOLTURA DE LAS PÁGINAS QUE SE PRERENDERIZAN: la vitrina, los términos y
 * la privacidad.
 *
 * La usan los dos lados, y por eso vive aparte: `App.tsx`, que las carga
 * diferidas, y `entrada-prerender.tsx`, que las dibuja en el build. El HTML del
 * servidor trae las marcas de este `Suspense` (`<!--$-->...<!--/$-->`) y al
 * hidratar React las busca en el mismo lugar del árbol: si un lado tuviera un
 * `Suspense` o un elemento de más, no calzarían y la página se volvería a
 * dibujar desde cero, con la animación del inicio otra vez.
 */
export function PaginaPublica({ children }: { children: ReactNode }) {
  return <Suspense fallback={<Loading />}>{children}</Suspense>
}
