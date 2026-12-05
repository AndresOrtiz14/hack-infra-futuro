import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { tokens } from '../api/client'
import { empresaDelSubdominio } from '../api/config'
import { alBloquearse, MENSAJE_DE_BLOQUEO } from '../api/bloqueo-del-plan'
import { useAuth } from '../lib/auth'
import { accionDelBloqueo, avisoDeCuenta, cerradoHoy, marcaDeCierre } from '../lib/aviso-de-cuenta'
import { miPlanLeidoEl, olvidarMiPlan, recargarMiPlan, useMiPlan } from '../lib/mi-plan'
import { hoyLocal } from '../lib/format'
import { toast } from '../lib/toast'

const LLAVE_CERRADO = 'gestio.aviso-de-cuenta.cerrado'

/** Cada cuánto se vuelve a mirar el plan con la pantalla abierta: el día que vence, el aviso cambia solo. */
const CADA_CUANTO_MS = 15 * 60 * 1000
/** Al volver a la pestaña, se mira de nuevo si pasó al menos esto desde la última vez. */
const AL_VOLVER_MS = 5 * 60 * 1000

function leerCerrado(): string | null {
  try {
    return localStorage.getItem(LLAVE_CERRADO)
  } catch {
    return null
  }
}

/**
 * EL AVISO DE LA CUENTA, ARRIBA DE TODAS LAS PANTALLAS (PRD del onboarding, O2-RF9).
 *
 * Antes la prueba vencía sin que nadie se enterara, ni el negocio ni nosotros.
 * Ahora, desde siete días antes, el negocio lo ve arriba de todo: en ámbar y
 * con una × para esconderlo por el día mientras hay tiempo, y en rojo y sin ×
 * cuando ya está en los días de gracia o en modo consulta.
 *
 * Qué dice y con qué botón lo decide `lib/aviso-de-cuenta.ts`, con un test por
 * caso. Este componente además es el dueño del plan de la sesión: lo vuelve a
 * leer cada tanto y lo olvida al desmontarse (cerrar la sesión).
 */
export function AvisoDeCuenta() {
  const { user } = useAuth()
  const { plan, bloqueo } = useMiPlan()
  const esAdmin = !!user?.esAdmin
  const [guardado, setGuardado] = useState<string | null>(() => leerCerrado())

  // El plan es de esta sesión: al cerrarla, el negocio que entre después no
  // tiene que ver ni un instante el plan de este.
  useEffect(() => () => olvidarMiPlan(), [])

  // EL RECHAZO QUE LLEVA A ACTIVAR EL PLAN (O2-RF11). Cuando el backend
  // rechaza algo por el plan, además del error de la pantalla sale un aviso con
  // el botón para ir a la pestaña Plan. La pantalla suele mostrar el mismo
  // texto con su propio aviso: el Toaster no los apila, y queda el del botón.
  useEffect(
    () => alBloquearse((codigo) => toast(MENSAJE_DE_BLOQUEO[codigo], 'error', accionDelBloqueo(codigo, esAdmin))),
    [esAdmin],
  )

  // EL AVISO NO SE QUEDA VIEJO CON LA PANTALLA ABIERTA TODO EL DÍA. El
  // mostrador abre a la mañana y cierra a la noche: si la prueba vence en la
  // tarde, el aviso tiene que cambiar sin que nadie recargue.
  useEffect(() => {
    const cadaTanto = window.setInterval(() => void recargarMiPlan(), CADA_CUANTO_MS)
    const alVolver = () => {
      if (document.visibilityState === 'visible' && Date.now() - miPlanLeidoEl() > AL_VOLVER_MS) {
        void recargarMiPlan()
      }
    }
    document.addEventListener('visibilitychange', alVolver)
    return () => {
      window.clearInterval(cadaTanto)
      document.removeEventListener('visibilitychange', alVolver)
    }
  }, [])

  const aviso = avisoDeCuenta(plan, {
    esAdmin,
    bloqueo,
    negocio: tokens.tenant ?? undefined,
    subdominio: empresaDelSubdominio() ?? undefined,
  })
  const hoy = hoyLocal()
  const prefijo = `${user?.tenantId ?? ''}:`
  if (aviso === null || cerradoHoy(aviso, guardado, hoy, prefijo)) return null

  function cerrarPorHoy() {
    if (aviso === null) return
    const marca = marcaDeCierre(`${prefijo}${aviso.clave}`, hoy)
    setGuardado(marca)
    try {
      localStorage.setItem(LLAVE_CERRADO, marca)
    } catch {
      /* sin almacenamiento, queda cerrado hasta recargar */
    }
  }

  const rojo = aviso.tono === 'rojo'
  const boton =
    'inline-flex min-h-11 shrink-0 items-center rounded-lg bg-white px-4 text-sm font-semibold text-tinta shadow-sm ring-1 ring-inset transition-colors hover:bg-bgsoft'
  return (
    <div
      role={rojo ? 'alert' : 'status'}
      className={`flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-l-4 px-4 py-2 text-sm lg:px-8 ${
        rojo ? 'border-b-errorlinea border-l-error bg-errorbg' : 'border-b-alertalinea border-l-alerta bg-alertabg'
      }`}
    >
      <p className="min-w-0 flex-1 leading-snug text-tinta">
        {aviso.texto}
        {aviso.paraElQueNoEsAdmin && <span className="font-medium"> {aviso.paraElQueNoEsAdmin}</span>}
      </p>
      {aviso.accion &&
        (aviso.accion.correo ? (
          <a href={aviso.accion.a} className={`${boton} ${rojo ? 'ring-errorlinea' : 'ring-alertalinea'}`}>
            {aviso.accion.texto}
          </a>
        ) : (
          <Link to={aviso.accion.a} className={`${boton} ${rojo ? 'ring-errorlinea' : 'ring-alertalinea'}`}>
            {aviso.accion.texto}
          </Link>
        ))}
      {aviso.cerrable && (
        <button
          type="button"
          onClick={cerrarPorHoy}
          aria-label="Esconder este aviso hasta mañana"
          title="Esconder hasta mañana"
          className="-mr-2 grid h-11 w-11 shrink-0 place-items-center rounded-lg text-2xl leading-none text-gris transition-colors hover:bg-white/60 hover:text-tinta"
        >
          ×
        </button>
      )}
    </div>
  )
}
