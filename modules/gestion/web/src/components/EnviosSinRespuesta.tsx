import { useEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { boletasApi, type EnvioSinRespuesta } from '../api/boletas'
import { cuandoSalio } from '../lib/envio-en-duda'
import {
  avisoAlResolver,
  cambioLaLista,
  cuantasLleva,
  errorAlReconsultar,
  errorAlResolver,
  LISTO_SE_VUELVE_A_CONSULTAR,
  loQueContestoElSii,
  sePuedeRevisarConElSii,
} from '../lib/envio-sin-respuesta'
import { toast } from '../lib/toast'
import { useFetch } from '../lib/useFetch'
import { Button } from './ui'

/**
 * "ENVÍOS QUE EL SII NO HA RESPONDIDO" (F4.4 del ciclo fiscal del 01-12).
 *
 * El SII los recibió, pero después de dos días preguntándole todavía no dice
 * si los acepta, y el sistema dejó de preguntar solo. Antes se quedaban así
 * para siempre. Va en el Resumen, al lado del aviso de las boletas trabadas, y
 * solo para el administrador: es quien recibe el aviso en la campana. Sin
 * envíos así (o con un servidor anterior, que no tiene la ruta), no se ve nada.
 */
export function EnviosSinRespuesta({
  preguntar,
  alReconsultar,
}: {
  /** Si el negocio emite con el SII: sin eso no hay envíos que mirar. */
  preguntar: boolean
  /** Después de volver a consultar: para que el aviso de las trabadas diga lo que queda. */
  alReconsultar: () => void
}) {
  const q = useFetch<EnvioSinRespuesta[]>(
    () => (preguntar ? boletasApi.enviosSinRespuesta().catch(() => []) : Promise.resolve([])),
    [preguntar],
  )
  const [consultando, setConsultando] = useState<string | null>(null)
  /** Los que contestaron 409 al revisarlos: ya no están en revisión, queda solo "Volver a consultar". */
  const [yaNoEnRevision, setYaNoEnRevision] = useState<ReadonlySet<string>>(new Set())
  const envios = q.data ?? []
  // Desde el aviso de la campana se llega con "#envios-sin-respuesta": la lista
  // queda a la vista apenas carga.
  const { hash } = useLocation()
  const cajaRef = useRef<HTMLElement>(null)
  const hayEnvios = envios.length > 0
  useEffect(() => {
    if (hash === '#envios-sin-respuesta' && hayEnvios) cajaRef.current?.scrollIntoView({ block: 'start' })
  }, [hash, hayEnvios])
  if (!hayEnvios) return null

  async function volverAConsultar(sobreId: string) {
    setConsultando(sobreId)
    try {
      await boletasApi.reconsultarEnvio(sobreId)
      toast(LISTO_SE_VUELVE_A_CONSULTAR)
      q.reload()
      alReconsultar()
    } catch (e) {
      if (cambioLaLista(e)) {
        toast(errorAlReconsultar(e))
        q.reload()
        alReconsultar()
      } else {
        toast(errorAlReconsultar(e), 'error')
      }
    } finally {
      setConsultando(null)
    }
  }

  async function resolver(envio: EnvioSinRespuesta, llego: boolean) {
    setConsultando(envio.sobreId)
    try {
      const r = await boletasApi.resolverEnvioEnRevision(envio.sobreId, { llego })
      const aviso = avisoAlResolver(llego, r, envio.tipoSobre)
      toast(aviso.texto, aviso.tono)
      q.reload()
      alReconsultar()
    } catch (e) {
      const error = errorAlResolver(e)
      if (error.yaNoEstaEnRevision) setYaNoEnRevision((antes) => new Set(antes).add(envio.sobreId))
      toast(error.texto, 'error')
    } finally {
      setConsultando(null)
    }
  }

  return (
    <section ref={cajaRef} id="envios-sin-respuesta" className="mb-4 rounded-lg border border-alertalinea bg-alertabg p-4">
      <h2 className="text-sm font-medium text-tinta">Envíos que el SII no ha respondido</h2>
      <p className="mt-1 text-sm text-tinta">
        El SII los recibió, pero después de dos días todavía no dice si los acepta, y dejamos de preguntar solos.
      </p>
      <ul className="mt-2 space-y-2">
        {envios.map((e) => (
          <FilaDeEnvioSinRespuesta
            key={e.sobreId}
            envio={e}
            consultando={consultando}
            alVolverAConsultar={() => void volverAConsultar(e.sobreId)}
            puedeRevisar={sePuedeRevisarConElSii(e, yaNoEnRevision.has(e.sobreId))}
            alResolver={(llego) => void resolver(e, llego)}
          />
        ))}
      </ul>
    </section>
  )
}

/**
 * Un envío de la lista: cuándo salió, qué lleva y lo que contestó el SII si
 * contestó algo.
 *
 * Si el SII contestó (el envío está en revisión), "Revisar con el SII" con sus
 * dos salidas (F5.5 del ciclo fiscal): "No llegó, volver a enviar" y "Sí llegó,
 * volver a consultar". Si no contestó, o el envío ya no está en revisión,
 * "Volver a consultar", como botón secundario (R2.7).
 */
export function FilaDeEnvioSinRespuesta({
  envio: e,
  consultando,
  alVolverAConsultar,
  puedeRevisar = false,
  alResolver = () => {},
  revisandoAlAbrir = false,
}: {
  envio: EnvioSinRespuesta
  /** El envío que se está consultando ahora, o null. */
  consultando: string | null
  alVolverAConsultar: () => void
  /** El SII contestó y el envío sigue en revisión: se ofrece "Revisar con el SII". */
  puedeRevisar?: boolean
  alResolver?: (llego: boolean) => void
  /** Para dibujarla en una prueba con las dos salidas a la vista. */
  revisandoAlAbrir?: boolean
}) {
  const [revisando, setRevisando] = useState(revisandoAlAbrir)
  const contesto = loQueContestoElSii(e)
  const ocupado = consultando !== null
  return (
    <li className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white/60 px-3 py-2">
      <div className="text-sm text-tinta">
        <p>
          Salió el {cuandoSalio(e.enviadoEn)} con {cuantasLleva(e)}.
        </p>
        {contesto && <p>{contesto}</p>}
        {e.trackId && <p className="text-xs text-gris">Número de seguimiento del SII: {e.trackId}</p>}
      </div>
      {!puedeRevisar ? (
        <Button variant="ghost" onClick={alVolverAConsultar} disabled={ocupado}>
          {consultando === e.sobreId ? 'Consultando...' : 'Volver a consultar'}
        </Button>
      ) : !revisando ? (
        <Button onClick={() => setRevisando(true)} disabled={ocupado}>
          Revisar con el SII
        </Button>
      ) : (
        <div className="flex w-full flex-col gap-2 sm:w-auto">
          <p className="text-xs text-gris">Busca el envío en el sitio del SII con su número de seguimiento. ¿Llegó?</p>
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => alResolver(false)} disabled={ocupado}>
              {consultando === e.sobreId ? 'Revisando...' : 'No llegó, volver a enviar'}
            </Button>
            <Button variant="ghost" onClick={() => alResolver(true)} disabled={ocupado}>
              Sí llegó, volver a consultar
            </Button>
          </div>
        </div>
      )}
    </li>
  )
}
