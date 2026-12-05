import { useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { confirmarCorreo } from '../api/recuperar-clave'
import { BOTON, TarjetaDeEntrada } from '../components/TarjetaDeEntrada'
import { useAuth } from '../lib/auth'
import { textoDeCorreoNoConfirmado, useSiHayCorreo } from '../lib/hay-correo'
import { capturar, detalleDelFallo } from '../lib/analitica'

/**
 * CONFIRMAR EL CORREO desde el enlace que llegó a la bandeja.
 *
 * No pide nada: la persona ya hizo lo único que había que hacer, que fue abrir
 * el enlace desde su propio correo. Poner un botón de "confirmar" acá sería un
 * clic de trámite que no aporta ninguna certeza.
 *
 * Confirmar el correo no habilita el sistema (se puede trabajar sin esto): lo
 * que habilita es RECUPERAR LA CLAVE sin depender de nadie. Por eso el texto
 * lo dice, en vez de felicitar por un trámite cumplido.
 */
export function VerificarCorreo() {
  const { user } = useAuth()
  const [params] = useSearchParams()
  const token = params.get('t') ?? ''
  const [estado, setEstado] = useState<'confirmando' | 'listo' | 'falló'>(
    token === '' ? 'falló' : 'confirmando',
  )
  const [correo, setCorreo] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(
    token === '' ? 'A este enlace le falta la parte que identifica tu pedido.' : null,
  )
  /** Si esta instalación manda correos de verdad. Ver `lib/hay-correo`. */
  const hayCorreo = useSiHayCorreo()
  // En desarrollo React monta dos veces; sin esto el token se gastaría en el
  // primer montaje y el segundo mostraría "ya se usó" sobre un éxito.
  const yaPedido = useRef(false)

  useEffect(() => {
    if (token === '' || yaPedido.current) return
    yaPedido.current = true
    confirmarCorreo(token)
      .then((r) => {
        capturar('correo_confirmado')
        setCorreo(r.email)
        setEstado('listo')
      })
      .catch((e: unknown) => {
        capturar('correo_no_confirmado', detalleDelFallo(e))
        setError(e instanceof Error ? e.message : 'No pudimos confirmar el correo')
        setEstado('falló')
      })
  }, [token])

  if (estado === 'confirmando') {
    return (
      <TarjetaDeEntrada titulo="Confirmando tu correo" bajada="Un segundo.">
        <span className="sr-only">Confirmando</span>
      </TarjetaDeEntrada>
    )
  }

  if (estado === 'listo') {
    return (
      <TarjetaDeEntrada
        titulo="Correo confirmado"
        bajada={
          correo
            ? `Listo. ${correo} quedó confirmado, así que si alguna vez olvidas tu clave puedes recuperarla tú mismo.`
            : 'Listo. Tu correo quedó confirmado, así que si alguna vez olvidas tu clave puedes recuperarla tú mismo.'
        }
      >
        <Link to="/login" className="block text-center text-xs font-medium text-acento">
          Ir a entrar
        </Link>
      </TarjetaDeEntrada>
    )
  }

  /**
   * EL ENLACE NUEVO LO PIDE LA PROPIA PERSONA. Antes esta pantalla le decía
   * "pídele a tu administrador", y el que más llega acá es el dueño, que ES el
   * administrador y no tiene a quién pedirle. Adentro del sistema, arriba del
   * Resumen, está el aviso con "Mandar de nuevo".
   *
   * Con la sesión abierta en este navegador se va directo al Resumen; sin
   * sesión, a entrar, que después lleva al mismo lugar. Y solo si esta
   * instalación manda correos: si no, no hay enlace que pedir.
   */
  return (
    <TarjetaDeEntrada
      titulo="No pudimos confirmar el correo"
      bajada={error ?? 'El enlace pudo haber vencido o haberse usado ya.'}
    >
      {/* Sin servicio de correo, pedir un enlace nuevo es prometer dos veces lo
          mismo que no va a llegar: ahí solo se vuelve a entrar. Ver `lib/hay-correo`. */}
      <p className="text-xs leading-relaxed text-grisclaro">{textoDeCorreoNoConfirmado(hayCorreo)}</p>
      {hayCorreo === 'si' ? (
        <Link to={user !== null ? '/' : '/login'} className={`${BOTON} mt-6 block text-center`}>
          Entra y pide un enlace nuevo
        </Link>
      ) : (
        <Link to="/login" className="mt-6 block text-center text-xs font-medium text-acento">
          Volver a entrar
        </Link>
      )}
    </TarjetaDeEntrada>
  )
}
