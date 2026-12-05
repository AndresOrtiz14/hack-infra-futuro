import { useEffect } from 'react'
import { PAGINAS, TITULO_DEL_CASCARON } from '../../../servidor/metadatos.js'
import { esLaPaginaDelServidor } from '../prerender'

/*
 * LO QUE COMPARTEN LAS PÁGINAS DE LA VITRINA y no es una pieza que se dibuja:
 * el gancho de la cabeza, el nombre corto de cada página y el id de una
 * sección. Va aparte de `components/PaginaDeContenido.tsx` para que ese
 * archivo exporte solo piezas y la recarga en caliente siga andando.
 */

/**
 * Lo que hace cada página de la vitrina al montarse: su título en la
 * pestaña (el mismo que puso el servidor), la clase que deja scrollear la
 * página, y arriba de todo si se llegó navegando desde otra.
 */
export function useCabezaDeLaVitrina(ruta: string) {
  useEffect(() => {
    document.title = PAGINAS[ruta]?.titulo ?? TITULO_DEL_CASCARON
    document.documentElement.classList.add('vitrina')
    if (!esLaPaginaDelServidor(ruta, document.getElementById('root')?.dataset.prerender, window.history.state?.idx)) {
      window.scrollTo(0, 0)
    }
    return () => {
      document.title = TITULO_DEL_CASCARON
      document.documentElement.classList.remove('vitrina')
    }
  }, [ruta])
}

/** El nombre corto de una página de la tabla, para migas y enlaces. */
export function nombreDeLaPagina(ruta: string): string {
  const pagina = PAGINAS[ruta]
  return pagina?.nombre ?? pagina?.ogTitulo ?? ruta
}

/** El id de una sección de guía, para el índice: el título sin tildes ni signos. */
export function idDeLaSeccion(titulo: string): string {
  return titulo
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
}
