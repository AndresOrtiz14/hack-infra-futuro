import { Link } from 'react-router-dom'
import { INSTALADORES } from '../lib/descargar'
import { Card } from './ui'

/**
 * EL PROGRAMA DE LA CAJA, para bajarlo desde adentro del sistema.
 *
 * Es lo mismo que ofrece `/descargar`, al lado del rollo de la impresora: el
 * que llega a esta pestaña buscando por qué el ticket sale con la ventana de
 * imprimir encuentra acá el programa que lo imprime directo.
 */
export function CajaParaElComputadorCard() {
  return (
    <Card className="p-5">
      <h2 className="mb-1 font-semibold">La caja en el computador</h2>
      <p className="mb-4 text-xs text-gris">
        Un programa solo para vender: la boleta sale directo en la impresora, sin la ventana de
        imprimir, y si se corta internet sigue vendiendo. Se instala en el computador de la caja y
        se entra con el mismo usuario y clave.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <a
          href={INSTALADORES.windows.enlace}
          className="inline-flex min-h-11 items-center rounded-lg bg-acento px-4 py-2 text-sm font-medium text-white shadow-sm transition-colors hover:brightness-110"
        >
          Descargar para Windows
        </a>
        <a
          href={INSTALADORES.mac.enlace}
          className="inline-flex min-h-11 items-center rounded-lg border border-linea bg-white px-4 py-2 text-sm font-medium text-tinta transition-colors hover:border-grisclaro hover:bg-bgsoft"
        >
          Para Mac
        </a>
      </div>
      <Link to="/descargar" className="mt-3 inline-block text-xs text-gris underline underline-offset-2 hover:text-tinta">
        Cómo se instala, y el enlace para mandarlo
      </Link>
    </Card>
  )
}
