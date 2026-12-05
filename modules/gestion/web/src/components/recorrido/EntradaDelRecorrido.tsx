import { ICONO_DEL_MENU } from '../../lib/menu'
import { normalizar, pasoActual } from '../../lib/recorrido'
import { Icono } from '../Icono'
import { useRecorrido } from './contexto'

/**
 * "APRENDE A USARLO", EN EL PIE DEL MENÚ, justo arriba de la Ayuda: es donde
 * mira el que se perdió. Abre los dos caminos (en su pantalla o en videos), y
 * el de la pantalla retoma donde quedó el que lo dejó a medias. Como la Ayuda,
 * lleva una segunda línea que dice qué va a pasar al tocarlo.
 */
export function EntradaDelRecorrido({ colapsado }: { colapsado: boolean }) {
  const recorrido = useRecorrido()
  if (recorrido === null || recorrido.partes.length === 0) return null
  const { estado, partes, minutos } = recorrido
  const donde = estado.estado === 'en_curso' ? pasoActual(normalizar(estado, partes), partes) : null
  const detalle =
    donde !== null
      ? `Vas en la parte ${donde.parte.numero} de ${partes.length}`
      : recorrido.lecciones.length > 0
        ? 'Tutorial y videos'
        : `${minutos} ${minutos === 1 ? 'minuto' : 'minutos'}, a tu ritmo`
  return (
    <button
      type="button"
      data-recorrido="menu-recorrido"
      data-ph-capture-attribute-elemento="menu-recorrido"
      onClick={recorrido.elegir}
      title={colapsado ? 'Aprende a usarlo' : undefined}
      className={`flex min-h-11 w-full items-center gap-2.5 rounded-lg py-1.5 text-left text-sm text-gris transition-colors duration-150 hover:bg-bgsoft hover:text-tinta ${
        colapsado ? 'justify-center px-2' : 'px-3'
      }`}
    >
      <Icono nombre="carta" className={ICONO_DEL_MENU} />
      {colapsado ? (
        <span className="sr-only">Aprende a usarlo. {detalle}</span>
      ) : (
        <span className="min-w-0 leading-tight">
          <span className="block truncate">Aprende a usarlo</span>
          <span className="block truncate text-xs text-grisclaro">{detalle}</span>
        </span>
      )}
    </button>
  )
}
