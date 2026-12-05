import { useState } from 'react'
import { Link } from 'react-router-dom'
import { boletasApi, type EstadoDeLasBoletas } from '../api/boletas'
import { avisoDeLasBoletas } from '../lib/boleta-ante-el-sii'
import { toast } from '../lib/toast'
import { Button } from './ui'
import { RevisarConElSiiModal, useEnviosEnDuda } from './RevisarConElSii'
import { cuandoSalio } from '../lib/envio-en-duda'
import type { EnvioEnDuda } from '../api/boletas'

/**
 * EL AVISO DEL RESUMEN CUANDO HAY BOLETAS QUE NO LLEGARON AL SII.
 *
 * Antes eso vivía solo en el log del servidor y el Resumen decía "al día". Es
 * para el administrador, que es quien puede hacer algo: emitir las ventas que
 * quedaron sin boleta (con el reintento que ya existía) o escribirnos por las
 * que se trabaron. Desaparece solo cuando ya no queda nada.
 */
export function AvisoDeBoletas({
  estado,
  alEmitir,
}: {
  estado: EstadoDeLasBoletas | null
  /** Después de emitir: volver a preguntar, para que el aviso diga lo que queda. */
  alEmitir: () => void
}) {
  const [emitiendo, setEmitiendo] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [revisando, setRevisando] = useState<EnvioEnDuda | null>(null)
  // Los envíos que el SII no contestó: esos los destraba el administrador
  // mirando en el SII. Solo se pregunta si hay algo trabado.
  const enDudaQ = useEnviosEnDuda((estado?.trabadas ?? 0) > 0)
  const enDuda = enDudaQ.data ?? []
  const aviso = avisoDeLasBoletas(estado)
  if (aviso === null) return null

  async function emitir() {
    setEmitiendo(true)
    setError(null)
    try {
      const { emitidas, sinFolios } = await boletasApi.emitirSinBoleta()
      toast(
        emitidas === 1
          ? 'Listo: la venta sale con su boleta en el próximo minuto.'
          : `Listo: las ${emitidas} ventas salen con su boleta en el próximo minuto.` +
              (sinFolios > 0 ? ` ${sinFolios} siguen esperando folios.` : ''),
      )
      alEmitir()
    } catch (e) {
      // El error del servidor ya dice qué hacer ("Todavía no tienes folios de
      // boleta. Cárgalos en Configuración..."): va escrito acá, a la vista.
      setError(e instanceof Error ? e.message : 'No se pudieron emitir. Vuelve a intentarlo en un rato.')
    } finally {
      setEmitiendo(false)
    }
  }

  return (
    <div role="status" className="mb-4 rounded-lg border border-alertalinea bg-alertabg p-4">
      <p className="text-sm font-medium text-tinta">{aviso.titulo}</p>
      {aviso.parrafos.map((p) => (
        <p key={p} className="mt-1 text-sm text-tinta">
          {p}
        </p>
      ))}
      {enDuda.map((e) => (
        <div key={e.sobreId} className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white/60 px-3 py-2">
          <p className="text-sm text-tinta">
            El envío del {cuandoSalio(e.enviadoEn)} salió y el SII no contestó si lo recibió. Lo puedes revisar tú mismo.
          </p>
          <Button variant="ghost" onClick={() => setRevisando(e)}>
            Revisar con el SII
          </Button>
        </div>
      ))}
      {revisando && (
        <RevisarConElSiiModal
          envio={revisando}
          onClose={() => setRevisando(null)}
          onResuelto={() => {
            setRevisando(null)
            enDudaQ.reload()
            alEmitir()
          }}
        />
      )}
      {error && (
        <p className="mt-2 text-sm font-medium text-error">
          {error}{' '}
          <Link to="/configuracion#sii" className="text-acento hover:underline">
            Ir a cargar folios
          </Link>
        </p>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-3">
        {aviso.emitibles > 0 && (
          <Button onClick={() => void emitir()} disabled={emitiendo}>
            {emitiendo ? 'Emitiendo...' : aviso.textoDelBoton}
          </Button>
        )}
        <Link to="/ventas" className="text-sm font-medium text-acento hover:underline">
          Verlas en Mis ventas
        </Link>
      </div>
    </div>
  )
}
