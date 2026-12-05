import { useState } from 'react'
import { ventasApi } from '../api/ventas'
import { useAuth } from '../lib/auth'
import { useFetch } from '../lib/useFetch'
import { toast } from '../lib/toast'
import { resultadoDeReenviarTodas } from '../lib/boleta-rechazada'
import { Button, Card, Field, Input } from './ui'

/**
 * "VOLVER A ENVIAR TODAS" (decisión del 18-10): cuando el SII rechaza un envío
 * entero, casi siempre es por algo que no depende de cada boleta, y abrirlas
 * de a una en Mis ventas no tiene sentido. Solo aparece con dos o más: con una
 * sola, su propio botón en Mis ventas alcanza.
 *
 * Cada una sale con su folio nuevo y su tope de dos envíos sin cambios. Si el
 * servidor no tiene la ruta (uno anterior), no aparece.
 */
export function BoletasNoAceptadasCard() {
  const cuantasQ = useFetch<number>(() =>
    ventasApi
      .pagina({ estado: ['rechazada'], limite: 1 })
      .then((p) => p.total)
      .catch(() => 0),
  )
  const [confirmando, setConfirmando] = useState(false)
  const [enviando, setEnviando] = useState(false)
  const [sinSalir, setSinSalir] = useState<string[]>([])
  // Gasta un folio por boleta: quien no es administrador pone la clave de uno.
  const esAdmin = useAuth().user?.esAdmin ?? false
  const [clave, setClave] = useState('')
  const cuantas = cuantasQ.data ?? 0
  if (cuantas < 2 && sinSalir.length === 0) return null

  async function mandarTodas() {
    setEnviando(true)
    try {
      const r = await ventasApi.reenviarRechazadas(esAdmin ? null : clave)
      const { aviso, detalle } = resultadoDeReenviarTodas(r)
      toast(aviso, r.sinReenviar.length > 0 && r.reenviadas === 0 ? 'error' : undefined)
      setSinSalir(detalle)
      setConfirmando(false)
      cuantasQ.reload()
    } catch (e) {
      toast(e instanceof Error ? e.message : 'No se pudieron mandar. Vuelve a intentarlo en un rato.', 'error')
    } finally {
      setEnviando(false)
    }
  }

  return (
    <Card className="mb-4 border-errorlinea p-5">
      <h2 className="mb-1 font-semibold">El SII no aceptó {cuantas} boletas</h2>
      <p className="text-sm text-gris">
        Cuando el SII rechaza un envío entero, casi siempre es por algo que no depende de cada boleta. Puedes
        mandarlas todas de nuevo: cada una sale con un folio nuevo y el anterior queda anulado. Si el motivo es el
        cliente de cada una, mejor ábrelas en Mis ventas con el filtro "No aceptadas por el SII" y corrígelas.
      </p>
      {sinSalir.length > 0 && (
        <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-tinta">
          {sinSalir.map((linea) => (
            <li key={linea}>{linea}</li>
          ))}
        </ul>
      )}
      {cuantas >= 2 &&
        (confirmando ? (
          <div role="alert" className="mt-3 rounded-lg border border-alertalinea bg-alertabg p-3" data-analitica-ocultar>
            <p className="text-sm text-tinta">
              Se mandan las {cuantas} igual que antes, cada una con un folio nuevo. ¿Sigues?
            </p>
            {!esAdmin && (
              <div className="mt-3">
                <Field label="Clave de un administrador">
                  <Input type="password" autoComplete="off" value={clave} onChange={(e) => setClave(e.target.value)} required />
                </Field>
              </div>
            )}
            <div className="mt-3 flex flex-wrap justify-end gap-2">
              <Button variant="ghost" onClick={() => setConfirmando(false)}>
                No, vuelvo
              </Button>
              <Button onClick={() => void mandarTodas()} disabled={enviando || (!esAdmin && clave === '')}>
                {enviando ? 'Mandando...' : `Sí, mandar las ${cuantas}`}
              </Button>
            </div>
          </div>
        ) : (
          <Button className="mt-3" onClick={() => setConfirmando(true)}>
            Volver a enviar todas
          </Button>
        ))}
    </Card>
  )
}
