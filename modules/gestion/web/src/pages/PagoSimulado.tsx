import { useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { suscripcionApi } from '../api/suscripcion'
import { rutaDeVuelta } from '../lib/plan-y-cobro'
import { Button, Card, ErrorBox } from '../components/ui'

/**
 * LA PASARELA DE MENTIRA (PRD del onboarding, O3-RF12).
 *
 * Con `PASARELA_MODO=simulada`, pagar con tarjeta no va a Flow: viene acá.
 * Sirve para recorrer el camino entero (pagar, volver, quedar activo, cobro
 * rechazado) sin cuenta en Flow y sin tarjeta. Hace lo mismo que haría la
 * pasarela: la persona aprueba o rechaza, y vuelve a la pestaña Plan.
 *
 * Es pública como la de verdad, que tampoco sabe quién tiene la sesión: lo que
 * identifica el pago es el `token` de la dirección.
 */
export function PagoSimulado() {
  const token = new URLSearchParams(useLocation().search).get('token')
  const [enviando, setEnviando] = useState<'aprobar' | 'rechazar' | null>(null)
  const [error, setError] = useState<string | null>(null)

  async function responder(decision: 'aprobar' | 'rechazar') {
    if (!token) return
    setEnviando(decision)
    setError(null)
    try {
      const respuesta =
        decision === 'aprobar'
          ? await suscripcionApi.aprobarSimulada(token)
          : await suscripcionApi.rechazarSimulada(token)
      // Si el backend dice a dónde volver (como haría la pasarela), manda eso.
      window.location.assign(respuesta?.url ?? rutaDeVuelta(decision === 'aprobar' ? 'ok' : 'error'))
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo responder el pago')
      setEnviando(null)
    }
  }

  return (
    <div className="grid min-h-full place-items-center bg-bgsoft px-4 py-10">
      <Card className="w-full max-w-sm p-6">
        <div className="text-xs font-semibold uppercase tracking-[0.08em] text-grisclaro">Pasarela simulada</div>
        <h1 className="mt-1 text-xl font-semibold tracking-[-0.01em]">Inscribir la tarjeta</h1>
        <p className="mt-2 text-sm leading-relaxed text-gris">
          Esta página hace de Flow mientras se prueba. No se pide ninguna tarjeta y no se cobra nada: elige qué
          contestaría la pasarela.
        </p>

        {!token && (
          <div className="mt-4">
            <ErrorBox message="Falta el código del pago en la dirección. Vuelve a la pestaña Plan y prueba de nuevo." />
          </div>
        )}
        {error !== null && (
          <div className="mt-4">
            <ErrorBox message={error} />
          </div>
        )}

        <div className="mt-5 grid grid-cols-2 gap-2">
          <Button onClick={() => void responder('aprobar')} disabled={!token || enviando !== null}>
            {enviando === 'aprobar' ? 'Aprobando' : 'Aprobar'}
          </Button>
          <Button variant="danger" onClick={() => void responder('rechazar')} disabled={!token || enviando !== null}>
            {enviando === 'rechazar' ? 'Rechazando' : 'Rechazar'}
          </Button>
        </div>
        <Link
          to="/configuracion?pestana=plan"
          className="mt-4 inline-flex min-h-11 items-center text-sm font-medium text-acento hover:underline"
        >
          Volver sin contestar
        </Link>
      </Card>
    </div>
  )
}
