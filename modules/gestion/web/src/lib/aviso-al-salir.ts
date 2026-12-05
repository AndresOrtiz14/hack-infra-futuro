import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'

/**
 * NO PERDER LO TIPEADO AL SALIR DE LA PANTALLA.
 *
 * En Precio del día se tipean quince precios de corrido y se guarda una vez. Un
 * toque en el menú, o cerrar la pestaña, botaba todo sin decir nada: a las seis
 * de la mañana, con el mercado recién hecho, eso es volver a empezar.
 *
 * El enrutador de la app no es de los que bloquean la navegación, así que se
 * miran los clics en los enlaces de la propia app: con cambios sin guardar, en
 * vez de navegar se pregunta (con el diálogo del sistema, no con la ventanita
 * del navegador). Cerrar o recargar la pestaña sí usa el aviso del navegador,
 * que es el único que existe para eso.
 */
export function useAvisoAlSalir(hayCambios: boolean): {
  /** La dirección a la que se quería ir, mientras se pregunta. */
  pendiente: string | null
  quedarse: () => void
  salir: () => void
} {
  const [pendiente, setPendiente] = useState<string | null>(null)
  const navigate = useNavigate()

  useEffect(() => {
    if (!hayCambios) return
    function alCerrar(e: BeforeUnloadEvent) {
      e.preventDefault()
      // Los navegadores viejos lo piden así para mostrar el aviso.
      e.returnValue = ''
    }
    function alTocar(e: MouseEvent) {
      const destino = salidaInterna(e, window.location)
      if (destino === null) return
      e.preventDefault()
      e.stopPropagation()
      setPendiente(destino)
    }
    window.addEventListener('beforeunload', alCerrar)
    // En la fase de captura: antes de que el enlace del enrutador navegue.
    document.addEventListener('click', alTocar, true)
    return () => {
      window.removeEventListener('beforeunload', alCerrar)
      document.removeEventListener('click', alTocar, true)
    }
  }, [hayCambios])

  return {
    pendiente,
    quedarse: () => setPendiente(null),
    salir: () => {
      const destino = pendiente
      setPendiente(null)
      if (destino !== null) navigate(destino)
    },
  }
}

/**
 * Si el clic es en un enlace a OTRA pantalla de la app, su dirección; si no
 * (un botón, un enlace afuera, el mismo lugar, abrir en otra pestaña), `null`.
 */
export function salidaInterna(
  e: Pick<MouseEvent, 'target' | 'button' | 'metaKey' | 'ctrlKey' | 'shiftKey' | 'altKey' | 'defaultPrevented'>,
  aqui: { origin: string; pathname: string; search: string },
): string | null {
  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return null
  const objetivo = e.target as { closest?: (s: string) => unknown } | null
  const enlace = objetivo?.closest?.('a[href]') as
    | { getAttribute: (n: string) => string | null; href: string; target?: string }
    | null
    | undefined
  if (!enlace || (enlace.target && enlace.target !== '_self')) return null
  let url: URL
  try {
    url = new URL(enlace.href, aqui.origin)
  } catch {
    return null
  }
  if (url.origin !== aqui.origin) return null
  if (url.pathname === aqui.pathname && url.search === aqui.search) return null
  return `${url.pathname}${url.search}${url.hash}`
}
