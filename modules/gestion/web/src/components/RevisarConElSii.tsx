import { useState, type FormEvent } from 'react'
import { boletasApi, type EnvioEnDuda } from '../api/boletas'
import { useFetch } from '../lib/useFetch'
import { cuandoSalio, envioDeLaVenta, numeroDeSeguimiento, queLleva } from '../lib/envio-en-duda'
import { CORREO_DE_SOPORTE } from '../lib/soporte'
import { toast } from '../lib/toast'
import { Button, ErrorBox, Field, Input, Modal } from './ui'

/**
 * "REVISAR CON EL SII": EL ENVÍO QUE QUEDÓ SIN RESPUESTA.
 *
 * Cuando un envío sale y el SII no contesta, el sistema no puede saber si lo
 * recibió: sus folios se quedan quietos (mandarlos de nuevo los haría llegar
 * dos veces). Esto lo destraba el administrador mirando en el sitio del SII:
 * si el envío aparece, anota su número de seguimiento y sigue su camino; si no
 * aparece, sus folios salen en un envío nuevo, sin gastar otros.
 *
 * No habla con el SII: anota lo que la persona vio allá. Por eso explica qué
 * buscar (cuándo salió, cuántos documentos, qué folios), y deja el correo para
 * el que prefiera que lo revisemos nosotros.
 */
export function RevisarConElSiiModal({
  envio,
  onClose,
  onResuelto,
}: {
  envio: EnvioEnDuda
  onClose: () => void
  onResuelto: () => void
}) {
  const [eleccion, setEleccion] = useState<'llego' | 'no-llego' | null>(null)
  const [seguimiento, setSeguimiento] = useState('')
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const numero = numeroDeSeguimiento(seguimiento)

  async function anotar(e: FormEvent) {
    e.preventDefault()
    if (guardando || eleccion === null || (eleccion === 'llego' && numero === null)) return
    setGuardando(true)
    setError(null)
    try {
      await boletasApi.revisarEnvio(envio.sobreId, eleccion === 'llego' ? { llego: true, trackId: numero as string } : { llego: false })
      toast(
        eleccion === 'llego'
          ? 'Listo: el envío queda como recibido y el sistema le pregunta al SII cómo le fue.'
          : 'Listo: esos folios salen en un envío nuevo en el próximo minuto.',
      )
      onResuelto()
    } catch (err) {
      // Otro administrador ya lo resolvió (o el servidor anterior no tiene la
      // ruta): se dice en palabras y se vuelve a mirar la lista.
      const mensaje = err instanceof Error ? err.message : ''
      setError(
        /transici[oó]n inv[aá]lida del sobre/i.test(mensaje)
          ? 'Este envío ya se revisó. Cierra esta ventana para ver cómo quedó.'
          : mensaje || 'No se pudo anotar. Vuelve a intentarlo en un rato.',
      )
    } finally {
      setGuardando(false)
    }
  }

  return (
    <Modal open onClose={onClose} title="Revisar con el SII">
      <form onSubmit={anotar} className="space-y-4">
        <div className="rounded-lg bg-bgsoft p-3 text-sm">
          <p>
            Salió el <strong>{cuandoSalio(envio.enviadoEn)}</strong> con {queLleva(envio)}, y el SII no contestó si
            lo recibió. Hasta que lo revises, esos folios se quedan esperando.
          </p>
        </div>
        <ol className="list-decimal space-y-1 pl-5 text-sm text-tinta">
          <li>Entra a sii.cl con el RUT y la clave de tu negocio.</li>
          <li>Busca los envíos de documentos de ese día, en boleta o factura electrónica, y mira si aparece uno a esa hora.</li>
          <li>Si aparece, copia su número de seguimiento. Si no aparece, es que no llegó.</li>
        </ol>

        <div className="flex flex-wrap gap-2 text-sm font-medium" role="group" aria-label="Qué viste en el SII">
          {(
            [
              ['llego', 'Sí aparece en el SII'],
              ['no-llego', 'No aparece en el SII'],
            ] as const
          ).map(([valor, texto]) => (
            <button
              key={valor}
              type="button"
              onClick={() => {
                setEleccion(valor)
                setError(null)
              }}
              aria-pressed={eleccion === valor}
              className={`min-h-11 rounded-lg border px-4 transition-colors ${
                eleccion === valor ? 'border-acento bg-acento/10 text-acento' : 'border-linea text-gris hover:bg-bgsoft hover:text-tinta'
              }`}
            >
              {texto}
            </button>
          ))}
        </div>

        {eleccion === 'llego' && (
          <Field label="Número de seguimiento del envío">
            <Input
              autoFocus
              inputMode="numeric"
              value={seguimiento}
              onChange={(e) => setSeguimiento(e.target.value)}
              placeholder="Por ejemplo, 0123456789"
            />
            {seguimiento.trim() !== '' && numero === null && (
              <span className="mt-1 block text-sm text-error">El número de seguimiento son solo dígitos. Revisa lo que copiaste.</span>
            )}
          </Field>
        )}
        {eleccion === 'no-llego' && (
          <p className="rounded-lg border border-alertalinea bg-alertabg p-3 text-sm text-tinta">
            Esos folios van a salir en un envío nuevo. Hazlo solo si de verdad no aparece en el SII: si llegó, el SII
            los recibiría dos veces.
          </p>
        )}

        {error !== null && <ErrorBox message={error} />}

        <p className="text-xs text-grisclaro">
          ¿Prefieres que lo revisemos nosotros? Escríbenos a {CORREO_DE_SOPORTE}.
        </p>

        <div className="flex justify-end gap-2 pt-1">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" disabled={guardando || eleccion === null || (eleccion === 'llego' && numero === null)}>
            {guardando ? 'Anotando' : eleccion === 'no-llego' ? 'Mandarlos de nuevo' : 'Anotar que llegó'}
          </Button>
        </div>
      </form>
    </Modal>
  )
}

/**
 * Los envíos en duda del negocio, para el administrador. Sin la ruta (un
 * servidor anterior) o sin permiso, no hay ninguno: el aviso de siempre sigue.
 */
export function useEnviosEnDuda(preguntar: boolean) {
  return useFetch<EnvioEnDuda[]>(
    () => (preguntar ? boletasApi.enviosEnDuda().catch(() => []) : Promise.resolve([])),
    [preguntar],
  )
}

/**
 * En el detalle de una venta trabada: si su boleta salió en un envío que el
 * SII no contestó, el administrador lo revisa desde acá.
 */
export function RevisarEnvioDeLaVenta({ ventaId, onResuelto }: { ventaId: string; onResuelto: () => void }) {
  const q = useEnviosEnDuda(true)
  const [abierto, setAbierto] = useState(false)
  const envio = envioDeLaVenta(q.data ?? [], ventaId)
  if (envio === null) return null
  return (
    <>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-alertalinea pt-3">
        <p className="text-sm text-tinta">Salió en un envío que el SII no contestó. Puedes revisarlo tú mismo en el SII.</p>
        <Button onClick={() => setAbierto(true)}>Revisar con el SII</Button>
      </div>
      {abierto && (
        <RevisarConElSiiModal
          envio={envio}
          onClose={() => setAbierto(false)}
          onResuelto={() => {
            setAbierto(false)
            q.reload()
            onResuelto()
          }}
        />
      )}
    </>
  )
}
