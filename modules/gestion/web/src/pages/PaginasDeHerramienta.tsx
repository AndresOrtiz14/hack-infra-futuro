import { PaginaDeHerramienta as Herramienta } from '../components/PaginaDeContenido'
import { HERRAMIENTAS } from '../lib/vitrina/herramientas'

/**
 * LAS PLANILLAS GRATIS (/herramientas/...): un trozo aparte, como los rubros,
 * las funciones y las guías.
 */
export function PaginaDeHerramienta({ ruta }: { ruta: string }) {
  const pagina = HERRAMIENTAS.find((p) => p.ruta === ruta)
  if (pagina === undefined) throw new Error(`No hay herramienta para ${ruta}`)
  return <Herramienta pagina={pagina} />
}
