import { PaginaDeGuia as Guia } from '../components/PaginaDeContenido'
import { GUIAS } from '../lib/vitrina/guias'

/**
 * LAS GUÍAS DEL SII (/guias/...): un trozo aparte, como los rubros y las
 * funciones.
 */
export function PaginaDeGuia({ ruta }: { ruta: string }) {
  const pagina = GUIAS.find((p) => p.ruta === ruta)
  if (pagina === undefined) throw new Error(`No hay guía para ${ruta}`)
  return <Guia pagina={pagina} />
}
