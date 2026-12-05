import { TECLAS } from '../lib/teclas'
import { Icono } from './iconos'

/**
 * EL BOTÓN DE PANTALLA COMPLETA (04-11-2026, ver `lib/pantalla-completa`). Desde
 * el 15-11-2026 es una fila del menú de la persona, no un botón suelto arriba.
 * Muestra a la derecha la tecla que hace lo mismo: F11 para entrar en el
 * programa, Esc para salir.
 */
export function BotonDePantallaCompleta({
  activa,
  delPrograma,
  alternar,
}: {
  activa: boolean
  delPrograma: boolean
  alternar: () => void
}) {
  const tecla = activa ? 'Esc' : delPrograma ? TECLAS.pantallaCompleta : null
  return (
    <button
      type="button"
      onClick={alternar}
      className="flex w-full items-center gap-2.5 px-4 py-2.5 text-left text-sm hover:bg-bgsoft"
    >
      <span className="text-gris">
        <Icono nombre={activa ? 'achicar' : 'agrandar'} tam={16} />
      </span>
      <span className="flex-1">{activa ? 'Salir de pantalla completa' : 'Pantalla completa'}</span>
      {tecla && <span className="font-mono text-xs font-medium text-gris">{tecla}</span>}
    </button>
  )
}
