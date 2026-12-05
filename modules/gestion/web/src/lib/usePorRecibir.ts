import { useEffect, useState } from 'react'
import { traspasosApi } from '../api/traspasos'
import { useAuth } from './auth'
import { seOfrecenTraspasos } from './traspasos'
import { useLocalesDelNegocio } from './useLocalesDelNegocio'

/** Cada cuánto se vuelve a preguntar: un traspaso no es una venta, alcanza con unos minutos. */
const CADA_MS = 3 * 60 * 1000

/** El aviso de que algo cambió (se envió, recibió o anuló uno): el número se pone al día al tiro. */
const CAMBIARON = 'higestio:traspasos-cambiaron'

/**
 * Lo llama la pantalla de Traspasos después de enviar, recibir o anular. Sin
 * esto el número de al lado de Stock seguía diciendo "1 por recibir" hasta
 * tres minutos después de haberlo recibido.
 */
export function avisarQueCambiaronLosTraspasos(): void {
  window.dispatchEvent(new Event(CAMBIARON))
}

/**
 * CUÁNTOS TRASPASOS ESPERAN QUE ALGUIEN DE ESTE LOCAL LOS RECIBA: el número
 * que va al lado de Stock en el menú y en el botón Traspasos.
 *
 * Con un solo local, o con el módulo apagado, no pregunta nada y da 0. Si el
 * servidor no contesta (o es uno de antes, sin traspasos), también 0: es un
 * aviso, no algo que pueda trabar la pantalla.
 */
export function usePorRecibir(): number {
  const { config } = useAuth()
  const locales = useLocalesDelNegocio()
  const ofrecido = seOfrecenTraspasos(locales?.length ?? 0, config?.modulosActivos)
  const [cantidad, setCantidad] = useState(0)

  useEffect(() => {
    if (!ofrecido) {
      setCantidad(0)
      return
    }
    let vivo = true
    const preguntar = () =>
      traspasosApi
        .cuantosPorRecibir()
        .then((r) => vivo && setCantidad(r.cantidad))
        .catch(() => vivo && setCantidad(0))
    void preguntar()
    const reloj = setInterval(() => void preguntar(), CADA_MS)
    const alCambiar = () => void preguntar()
    window.addEventListener(CAMBIARON, alCambiar)
    return () => {
      vivo = false
      clearInterval(reloj)
      window.removeEventListener(CAMBIARON, alCambiar)
    }
  }, [ofrecido])

  return cantidad
}
