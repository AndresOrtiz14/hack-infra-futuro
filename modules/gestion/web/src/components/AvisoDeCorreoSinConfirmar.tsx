import { useState } from 'react'
import { cuentaApi } from '../api/cuenta'
import { useAuth } from '../lib/auth'
import { leerRespuestaDelReenvio, mostrarAvisoDeCorreo, trasReenviar } from '../lib/correo-sin-confirmar'
import { anotarQueNoHayCorreo, useSiHayCorreo } from '../lib/hay-correo'
import { toast } from '../lib/toast'
import { TextoConCorreo } from './TextoConCorreo'
import { Button } from './ui'

type Estado = 'quieto' | 'mandando' | 'mandado' | 'escondido'

/**
 * CONFIRMA TU CORREO, arriba del Resumen (PRD del onboarding, O1-RF6).
 *
 * Existe por un caso concreto: el dueño que se registra un domingo, no abre el
 * correo de bienvenida, y a la semana se olvida de la clave. Con el correo sin
 * confirmar, "Olvidé mi contraseña" no le manda nada y queda afuera de su
 * propio negocio. Por eso el aviso dice para qué sirve confirmarlo, y no
 * felicita por un trámite.
 *
 * NO PROMETE CORREOS QUE NO SALEN (la regla de `lib/hay-correo`): si esta
 * instalación no manda correos, el aviso no aparece; y si el servidor contesta
 * al reenviar que todavía no los manda, lo dice y se esconde.
 *
 * Es una franja y no una tarjeta: el recién registrado ya tiene arriba "Anota
 * estos datos" y los primeros pasos, y un tercer bloque grande empuja el
 * Resumen fuera de la pantalla.
 */
export function AvisoDeCorreoSinConfirmar() {
  const { user } = useAuth()
  const hayCorreo = useSiHayCorreo()
  const [estado, setEstado] = useState<Estado>('quieto')
  const [error, setError] = useState<string | null>(null)

  if (!mostrarAvisoDeCorreo(user, hayCorreo) || estado === 'escondido') return null

  async function mandarDeNuevo() {
    setEstado('mandando')
    setError(null)
    try {
      const { status, cuerpo } = await cuentaApi.reenviarConfirmacion()
      const resultado = leerRespuestaDelReenvio(status, cuerpo)
      // Que el resto de la visita tampoco ofrezca correos que no salen.
      if (resultado.tipo === 'el-sistema-no-manda-correos') anotarQueNoHayCorreo()
      const despues = trasReenviar(resultado)
      if (despues.aviso !== null) toast(despues.aviso)
      setError(despues.error)
      setEstado(despues.estado)
    } catch (e) {
      // Solo llega acá lo que no alcanzó a preguntar: sin conexión, o la
      // sesión que no se pudo renovar.
      setError(e instanceof Error ? e.message : 'No pudimos mandarlo. Prueba de nuevo en un rato.')
      setEstado('quieto')
    }
  }

  return (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-xl border border-alertalinea bg-alertabg px-4 py-3">
      <div className="min-w-0 text-sm leading-snug">
        <p className="font-medium text-tinta">Confirma tu correo para poder recuperar tu clave si la olvidas</p>
        <p aria-live="polite" className="mt-0.5 break-words text-gris">
          {estado === 'mandado'
            ? `Listo, te mandamos un enlace nuevo a ${user?.correo}. Ábrelo desde tu correo; si no lo ves, revisa la carpeta de correo no deseado.`
            : `El enlace para confirmarlo llega a ${user?.correo}. Si no lo tienes, te mandamos otro.`}
        </p>
        {error !== null && (
          <p role="alert" className="mt-1 text-error">
            <TextoConCorreo texto={error} />
          </p>
        )}
      </div>
      {estado !== 'mandado' && (
        <Button
          type="button"
          variant="ghost"
          onClick={() => void mandarDeNuevo()}
          disabled={estado === 'mandando'}
          className="shrink-0"
        >
          {estado === 'mandando' ? 'Mandando' : 'Mandar de nuevo'}
        </Button>
      )}
    </div>
  )
}
