import { useState, type FormEvent } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { ponerClaveNueva } from '../api/recuperar-clave'
import { trasPonerClaveNueva } from '../lib/aviso-al-entrar'
import { Icono } from '../components/Icono'
import { AvisoDeError, BOTON, CAMPO, TarjetaDeEntrada } from '../components/TarjetaDeEntrada'

/** El mínimo que exige el backend. Repetirlo acá es para avisar ANTES de mandar. */
const LARGO_MINIMO = 8

/**
 * LA CLAVE NUEVA, con el token que venía en el enlace del correo.
 *
 * El enlace llega como `/nueva-clave?t=...`. Ese parámetro es el que manda
 * `PedirRecuperacionDeClaveUseCase`, así que si algún día cambia allá, cambia
 * acá: es un contrato entre el correo y esta pantalla.
 *
 * Se piden DOS veces la clave porque acá no hay forma de recuperarse de un
 * error de tipeo: la persona no puede entrar, y el token que acaba de gastar
 * ya no sirve para reintentar. Un dedo mal puesto la dejaría pidiendo otro
 * correo sin entender por qué.
 *
 * El botón dice "Guardar" y no "Guardar y entrar": guardar la clave no abre la
 * sesión (el token del correo no sirve para eso), así que lo que sigue es la
 * pantalla de entrar, con el aviso de que ya puede usar la clave nueva.
 */
export function NuevaClave() {
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const token = params.get('t') ?? ''

  const [clave, setClave] = useState('')
  const [repetida, setRepetida] = useState('')
  const [verClave, setVerClave] = useState(false)
  const [mayusculas, setMayusculas] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [guardando, setGuardando] = useState(false)

  // Sin token no hay nada que hacer: el enlace se copió cortado o se abrió a mano.
  if (token === '') {
    return (
      <TarjetaDeEntrada
        titulo="Este enlace está incompleto"
        bajada="Le falta la parte que identifica tu pedido. Suele pasar cuando el correo corta el enlace en dos líneas y solo se copia la primera."
      >
        <Link to="/olvide-mi-clave" className={`${BOTON} block text-center`}>
          Pedir un enlace nuevo
        </Link>
        <Link to="/login" className="mt-4 block text-center text-xs font-medium text-acento">
          Volver a entrar
        </Link>
      </TarjetaDeEntrada>
    )
  }

  const corta = clave !== '' && clave.length < LARGO_MINIMO
  const noCoinciden = repetida !== '' && clave !== repetida
  const puedeGuardar = clave.length >= LARGO_MINIMO && clave === repetida

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    if (!puedeGuardar) return
    setError(null)
    setGuardando(true)
    try {
      await ponerClaveNueva(token, clave)
      // Reemplaza esta pantalla: volver atrás a un formulario con el token ya
      // gastado solo lleva a un error.
      navigate('/login', { replace: true, state: trasPonerClaveNueva() })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No pudimos cambiar la clave')
    } finally {
      setGuardando(false)
    }
  }

  return (
    <TarjetaDeEntrada
      titulo="Pon tu clave nueva"
      bajada={`Al menos ${LARGO_MINIMO} caracteres. Escríbela dos veces para que no se cuele un error de tipeo.`}
      ancha
    >
      {/* Esta pantalla no se graba (ver `lib/analitica`); por si acaso, el formulario tampoco. */}
      <form onSubmit={onSubmit} data-analitica-ocultar>
        <label htmlFor="clave" className="mb-1.5 block text-sm font-medium text-gris">
          Clave nueva
        </label>
        <div className="relative">
          <input
            id="clave"
            type={verClave ? 'text' : 'password'}
            value={clave}
            onChange={(e) => setClave(e.target.value)}
            onKeyUp={(e) => setMayusculas(e.getModifierState?.('CapsLock') ?? false)}
            className={`${CAMPO} pr-11`}
            placeholder="••••••••"
            autoComplete="new-password"
            autoFocus
            required
          />
          <button
            type="button"
            onClick={() => setVerClave((v) => !v)}
            aria-label={verClave ? 'Ocultar la clave' : 'Ver la clave'}
            className="absolute inset-y-0 right-0 grid w-11 place-items-center text-grisclaro transition-colors hover:text-tinta"
          >
            <Icono nombre={verClave ? 'ojoTachado' : 'ojo'} />
          </button>
        </div>
        <p className="mb-3 mt-1.5 min-h-[18px] text-xs">
          {corta && <span className="text-alerta">Le faltan {LARGO_MINIMO - clave.length} caracteres.</span>}
          {!corta && mayusculas && (
            <span className="text-alerta">Tienes el bloqueo de mayúsculas encendido.</span>
          )}
        </p>

        <label htmlFor="repetida" className="mb-1.5 block text-sm font-medium text-gris">
          Repítela
        </label>
        <input
          id="repetida"
          type={verClave ? 'text' : 'password'}
          value={repetida}
          onChange={(e) => setRepetida(e.target.value)}
          className={CAMPO}
          placeholder="••••••••"
          autoComplete="new-password"
          required
        />
        <p className="mb-4 mt-1.5 min-h-[18px] text-xs">
          {noCoinciden && <span className="text-error">Las dos no son iguales.</span>}
        </p>

        {error && (
          <AvisoDeError>
            {error}
            {/* El motivo más común de rechazo es un token vencido o ya usado, y
                la salida siempre es la misma: pedir otro. */}
            <Link to="/olvide-mi-clave" className="ml-1 font-medium underline">
              Pedir un enlace nuevo
            </Link>
          </AvisoDeError>
        )}

        <button disabled={guardando || !puedeGuardar} className={BOTON}>
          {guardando ? 'Guardando' : 'Guardar'}
        </button>
      </form>
    </TarjetaDeEntrada>
  )
}
