import { useEffect, useState } from 'react'
import { auditoriaApi } from '../api/auditoria'
import { useAuth } from '../lib/auth'
import { fechaHora } from '../lib/format'
import { puedeVer } from '../lib/permisos'
import {
  ESPERA_MAXIMA_DEL_HISTORIAL_MS,
  historialDesdeError,
  historialDesdeRespuesta,
  loQuePaso,
  quienYDonde,
  type Entidad,
  type HistorialEnPantalla,
} from '../lib/historial-de-cambios'
import { Button } from './ui'

/**
 * QUIÉN TOCÓ ESTO Y CUÁNDO.
 *
 * Va PEGADA AL OBJETO porque es como se usa de verdad: se la mira cuando algo
 * no cuadra en un documento puntual. La bitácora entera, día por día, es la
 * pantalla Bitácora, que es del administrador.
 *
 * Arranca cerrada: es información de excepción, no del día a día, y abierta le
 * robaría espacio al detalle que sí se mira siempre.
 *
 * SOLO CON EL MÓDULO. El negocio que no tiene auditoría no tiene bitácora que
 * leer, y a la persona que no se lo dieron le respondería 403: el botón no se
 * dibuja. Lo decide acá y no cada pantalla, para que una ficha nueva no tenga
 * que acordarse.
 */
export function Historial({
  entidad,
  objetoId,
  abierto: abiertoAlInicio = false,
}: {
  entidad: Entidad
  objetoId: string
  /** Para cuando el historial ES lo que se vino a mirar (el botón de una fila). */
  abierto?: boolean
}) {
  const { user, config } = useAuth()
  const [abierto, setAbierto] = useState(abiertoAlInicio)
  if (!puedeVer(user, 'auditoria', config?.modulosActivos)) return null

  if (abiertoAlInicio) return <Registros entidad={entidad} objetoId={objetoId} />

  return (
    <div className="mt-4 border-t border-linea pt-3">
      {/* Un botón de verdad, de 44 px: era un texto gris chico que costaba
          encontrar y acertar con el dedo. */}
      <Button variant="ghost" onClick={() => setAbierto((a) => !a)} aria-expanded={abierto}>
        {abierto ? 'Ocultar el historial' : 'Ver quién lo tocó'}
      </Button>
      {abierto && <Registros entidad={entidad} objetoId={objetoId} />}
    </div>
  )
}

/**
 * Aparte para que la consulta salga recién cuando alguien abre el historial.
 *
 * No usa `useFetch` porque necesita el error ENTERO y no solo su frase: un 403
 * (no se lo dieron a esta persona) no se dice igual que un servidor que no
 * contestó, y solo al segundo se le ofrece reintentar.
 */
function Registros({ entidad, objetoId }: { entidad: string; objetoId: string }) {
  const [vuelta, setVuelta] = useState(0)
  /**
   * La respuesta va con la consulta a la que contesta: si cambia la venta o se
   * reintenta, la vieja deja de valer sola y se vuelve a "Buscando", sin tener
   * que limpiar nada a mano.
   */
  const clave = `${entidad}/${objetoId}/${vuelta}`
  const [respuesta, setRespuesta] = useState<{ clave: string; estado: HistorialEnPantalla } | null>(null)
  const estado = respuesta?.clave === clave ? respuesta.estado : null

  useEffect(() => {
    let vigente = true
    auditoriaApi
      .deObjeto(entidad, objetoId, ESPERA_MAXIMA_DEL_HISTORIAL_MS)
      .then((datos) => {
        if (vigente) setRespuesta({ clave, estado: historialDesdeRespuesta(datos) })
      })
      .catch((e: unknown) => {
        if (vigente) setRespuesta({ clave, estado: historialDesdeError(e) })
      })
    return () => {
      vigente = false
    }
  }, [clave, entidad, objetoId])

  if (estado === null) {
    return (
      <p className="mt-2 text-sm text-gris" role="status">
        Buscando el historial
      </p>
    )
  }
  if (estado.tipo === 'aviso') {
    return (
      <div className="mt-2 flex flex-wrap items-center gap-3" role="status">
        <p className="text-sm text-gris">{estado.texto}</p>
        {estado.reintentar && (
          <Button variant="ghost" onClick={() => setVuelta((v) => v + 1)}>
            Reintentar
          </Button>
        )}
      </div>
    )
  }

  // "Anuló la venta N° 123", y debajo quién y dónde: "María P. · Local Centro".
  // La hora a la derecha, que es lo segundo que se busca.
  return (
    <ul className="mt-2 space-y-2.5">
      {estado.registros.map((r) => (
        <li key={r.id} className="flex items-baseline justify-between gap-3 text-sm">
          <span className="min-w-0">
            <span className="block font-medium">{loQuePaso(r)}</span>
            <span className="block text-xs text-gris">{quienYDonde(r)}</span>
          </span>
          <span className="shrink-0 tabular-nums text-xs text-grisclaro">{fechaHora(r.occurredOn)}</span>
        </li>
      ))}
    </ul>
  )
}
