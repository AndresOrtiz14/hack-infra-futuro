import { PaginaDeVenta } from '../components/PaginaDeContenido'
import { PAGINAS_DE_FUNCION } from '../lib/vitrina/funciones'

/**
 * LAS PÁGINAS DE CADA FUNCIÓN (/punto-de-venta, /control-de-stock, /fiado...).
 *
 * Un trozo aparte de la aplicación, como los rubros: su texto se baja solo
 * cuando alguien abre una.
 */
export function PaginaDeFuncion({ ruta }: { ruta: string }) {
  const pagina = PAGINAS_DE_FUNCION.find((p) => p.ruta === ruta)
  if (pagina === undefined) throw new Error(`No hay página de función para ${ruta}`)
  return <PaginaDeVenta pagina={pagina} indice={{ nombre: 'Producto', a: '/producto' }} />
}
