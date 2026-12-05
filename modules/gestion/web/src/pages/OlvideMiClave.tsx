import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { empresaDelSubdominio } from '../api/config'
import { pedirEnlaceDeRecuperacion } from '../api/recuperar-clave'
import { AvisoDeError, BOTON, CAMPO, TarjetaDeEntrada } from '../components/TarjetaDeEntrada'
import { TextoConCorreo } from '../components/TextoConCorreo'
import {
  ayudaSiElEnlaceNoLlega,
  PEDIRSELA_AL_ADMINISTRADOR,
  SI_ERES_TU_EL_ADMINISTRADOR,
  useSiHayCorreo,
} from '../lib/hay-correo'

/** La última empresa con la que se entró en este equipo (la misma que usa el login). */
const LLAVE_EMPRESA = 'gestio.ultima.empresa'

/**
 * "OLVIDÉ MI CLAVE".
 *
 * Hasta hoy esto no existía y el login decía, con razón, que le pidieras al
 * administrador que te la reiniciara. Eso deja tirado justo al que más lo
 * necesita: el dueño, que ES el administrador y no tiene a quién pedirle.
 *
 * LA PANTALLA NO DICE SI EL CORREO EXISTE, y no es un descuido: el servidor
 * contesta lo mismo en los dos casos para que nadie averigüe quién es cliente
 * nuestro probando direcciones. Acá se respeta esa decisión y se muestra el
 * mismo mensaje siempre, aunque sea tentador ser más servicial.
 */
export function OlvideMiClave() {
  const delSubdominio = empresaDelSubdominio()
  const [empresa, setEmpresa] = useState(
    () => delSubdominio ?? localStorage.getItem(LLAVE_EMPRESA) ?? '',
  )
  const [email, setEmail] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [enviando, setEnviando] = useState(false)
  const [enviado, setEnviado] = useState(false)
  /** Si esta instalación manda correos de verdad. Ver `lib/hay-correo`. */
  const hayCorreo = useSiHayCorreo()
  /** Qué hacer si el enlace no llega. Sin correo no hay: la tarjeta ya lo dice. */
  const ayudaSiNoLlega = ayudaSiElEnlaceNoLlega(hayCorreo)

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    setEnviando(true)
    try {
      await pedirEnlaceDeRecuperacion(empresa.trim(), email.trim())
      setEnviado(true)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No pudimos mandar el correo')
    } finally {
      setEnviando(false)
    }
  }

  /**
   * NO SE PIDE UN CORREO QUE NO SE VA A MANDAR.
   *
   * Acá se llega por el enlace del login, que ya no aparece cuando no hay
   * correo, pero también a mano o desde un favorito. Pedirle la dirección a
   * alguien para después no mandarle nada lo deja esperando y revisando la
   * carpeta de correo no deseado. Mejor decirle de una la salida que sí
   * existe.
   *
   * Mientras no sabemos, la pantalla espera en vez de prometer: el formulario
   * entero es una promesa de correo, y ponerlo para sacarlo medio segundo
   * después es peor que el segundo de espera.
   *
   * Esa espera tiene tope (ver `ESPERA_MAXIMA_MS`) y además esta tarjeta lleva
   * la salida a mano, igual que las otras dos: si algo sale mal justo acá, la
   * persona que no puede entrar no se queda mirando una pantalla sin puertas.
   */
  if (hayCorreo === 'preguntando') {
    return (
      <TarjetaDeEntrada titulo="¿Olvidaste tu clave?" bajada="Un segundo.">
        <span className="sr-only">Cargando</span>
        <Link to="/login" className="mt-6 block text-center text-xs font-medium text-acento">
          Volver a entrar
        </Link>
      </TarjetaDeEntrada>
    )
  }

  if (hayCorreo === 'no') {
    return (
      <TarjetaDeEntrada titulo="¿Olvidaste tu clave?" bajada={PEDIRSELA_AL_ADMINISTRADOR}>
        <p className="text-xs leading-relaxed text-grisclaro">
          Este sistema no está mandando correos, así que no hay ningún enlace que esperar. El
          administrador te pone la clave nueva en el momento y entras con esa.{' '}
          <TextoConCorreo
            texto={SI_ERES_TU_EL_ADMINISTRADOR}
            contexto={{ asunto: 'No puedo entrar a HiGestio', subdominio: empresa.trim() || undefined }}
          />
        </p>
        <Link to="/login" className="mt-6 block text-center text-xs font-medium text-acento">
          Volver a entrar
        </Link>
      </TarjetaDeEntrada>
    )
  }

  if (enviado) {
    return (
      <TarjetaDeEntrada
        titulo="Revisa tu correo"
        bajada={
          <>
            Si <b className="font-medium text-tinta">{email.trim()}</b> está registrado y
            confirmado, te llega un enlace en unos minutos para poner una clave nueva.
          </>
        }
      >
        <p className="text-xs leading-relaxed text-grisclaro">
          El enlace dura dos horas y sirve una sola vez. Si no te llega, fíjate en la carpeta de
          correo no deseado antes de pedir otro.
        </p>
        {/* LA ÚLTIMA SALIDA. El enlace solo llega a un correo confirmado, y el
            que nunca confirmó el suyo se queda esperando algo que no va a
            llegar. La pantalla no puede decirle eso (diría si el correo
            existe), pero sí qué hacer: lo mismo, con las mismas palabras, que
            la tarjeta de cuando no hay correo. Ver `lib/hay-correo`. */}
        {ayudaSiNoLlega !== null && (
          <p className="mt-3 text-xs leading-relaxed text-grisclaro">
            <TextoConCorreo
              texto={ayudaSiNoLlega}
              contexto={{
                asunto: 'No puedo entrar a HiGestio',
                subdominio: empresa.trim() || undefined,
                usuario: email.trim(),
              }}
            />
          </p>
        )}
        <Link to="/login" className="mt-6 block text-center text-xs font-medium text-acento">
          Volver a entrar
        </Link>
      </TarjetaDeEntrada>
    )
  }

  return (
    <TarjetaDeEntrada
      titulo="¿Olvidaste tu clave?"
      bajada="Dinos con qué correo entras y te mandamos un enlace para ponerte una nueva."
    >
      {/* Esta pantalla no se graba (ver `lib/analitica`); por si acaso, el formulario tampoco. */}
      <form onSubmit={onSubmit} data-analitica-ocultar>
        <label htmlFor="email" className="mb-1.5 block text-sm font-medium text-gris">
          Tu correo
        </label>
        <input
          id="email"
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className={`${CAMPO} mb-4`}
          placeholder="rosa@minegocio.cl"
          autoComplete="email"
          required
          autoFocus
        />

        {/* La empresa es OPCIONAL: quien olvidó la clave muchas veces tampoco se
            acuerda del nombre corto del negocio. Sin ella, el sistema busca el
            correo en todos los negocios y manda un enlace por cada uno. */}
        <label htmlFor="empresa" className="mb-1.5 block text-sm font-medium text-gris">
          Negocio <span className="font-normal text-grisclaro">(opcional, si te acuerdas)</span>
        </label>
        <input
          id="empresa"
          value={empresa}
          onChange={(e) => setEmpresa(e.target.value)}
          className={`${CAMPO} mb-4`}
          placeholder="minegocio"
          autoComplete="organization"
          // Igual que en el login: si entró por la dirección de su negocio, el
          // dato ya está bien y cambiarlo solo puede empeorarlo.
          readOnly={delSubdominio !== null}
        />

        {error && <AvisoDeError>{error}</AvisoDeError>}

        {/* La empresa NO entra en la condición: la etiqueta de arriba promete que
            es opcional, y un botón muerto al lado de esa promesa deja sin salida
            justo a quien menos se acuerda del nombre del negocio. El backend
            acepta el pedido sin empresa y manda un enlace por cada negocio donde
            trabaje ese correo. */}
        <button disabled={enviando || email.trim() === ''} className={BOTON}>
          {enviando ? 'Mandando' : 'Mandarme el enlace'}
        </button>

        <Link to="/login" className="mt-4 block text-center text-xs font-medium text-acento">
          Volver a entrar
        </Link>
      </form>
    </TarjetaDeEntrada>
  )
}
