import { PaginaDeVenta } from '../components/PaginaDeContenido'
import { PAGINAS_DE_RUBRO } from '../lib/vitrina/rubros'

/**
 * LAS PÁGINAS DE CADA RUBRO (/software-para-minimarket, /sistema-para-botilleria...).
 *
 * Un trozo aparte de la aplicación: el texto de los rubros se baja solo cuando
 * alguien abre uno, no con la portada ni con el mostrador.
 */
export function PaginaDeRubro({ ruta }: { ruta: string }) {
  const pagina = PAGINAS_DE_RUBRO.find((p) => p.ruta === ruta)
  if (pagina === undefined) throw new Error(`No hay página de rubro para ${ruta}`)
  return <PaginaDeVenta pagina={pagina} indice={{ nombre: 'Rubros', a: '/rubros' }} />
}
