import { useRef, useState, type ReactNode } from 'react'
import { cajaApi, type Cuenta, type DestinoPorMedio } from '../api/caja'
import { useAuth } from '../lib/auth'
import { cajaParaAbrir, conLaCajaCerrada, esLaCajaCerrada } from '../lib/caja-cerrada-en-encargos'
import { puedeVerLaRuta } from '../lib/permisos'
import { useFetch } from '../lib/useFetch'
import { CajaCerradaAlCobrar } from './CajaCerradaAlCobrar'

/**
 * LA CAJA ESTÁ CERRADA, EN ENCARGOS (H6 del 03-12-2026): la misma pregunta de
 * Vender al tomar con seña, abonar o entregar (ver `lib/caja-cerrada-en-encargos`).
 *
 * `reintentar` es el mismo envío del formulario: se vuelve a llamar al abrir la
 * caja, o al decir que cobra sin abrirla, y entonces `cuerpo` le suma
 * `conCajaCerrada: true`.
 */
export function useCajaCerradaEnEncargos(reintentar: () => void): {
  /** El cuerpo a mandar, con la confirmación si quien cobra ya la dio. */
  cuerpo: <T extends object>(datos: T) => T & { conCajaCerrada?: true }
  /** Si el error es la caja cerrada, abre la pregunta y devuelve true. */
  preguntaSiEsLaCaja: (error: unknown) => boolean
  dialogo: ReactNode
} {
  const { user, config } = useAuth()
  const [preguntando, setPreguntando] = useState(false)
  const cobraSinAbrir = useRef(false)
  const reintento = useRef(reintentar)
  reintento.current = reintentar
  // La caja que se ofrece abrir, solo cuando se pregunta. Quien no ve las
  // cuentas igual puede cobrar sin abrir: sin caja, solo se ofrece eso.
  const cuentasQ = useFetch<Cuenta[] | null>(
    () => (preguntando ? cajaApi.cuentas().catch(() => []) : Promise.resolve(null)),
    [preguntando],
  )
  const destinosQ = useFetch<DestinoPorMedio[] | null>(
    () => (preguntando ? cajaApi.destinoPorMedio().catch(() => []) : Promise.resolve(null)),
    [preguntando],
  )
  const listos = preguntando && cuentasQ.data != null && destinosQ.data != null

  return {
    cuerpo: (datos) => conLaCajaCerrada(datos, cobraSinAbrir.current),
    preguntaSiEsLaCaja: (error) => {
      if (!esLaCajaCerrada(error)) return false
      setPreguntando(true)
      return true
    },
    dialogo: listos ? (
      <CajaCerradaAlCobrar
        cuenta={cajaParaAbrir(cuentasQ.data ?? [], destinosQ.data ?? [])}
        puedeAbrirla={puedeVerLaRuta(user, '/caja', config?.modulosActivos)}
        onAbierta={() => {
          setPreguntando(false)
          reintento.current()
        }}
        onCobrarSinAbrir={() => {
          cobraSinAbrir.current = true
          setPreguntando(false)
          reintento.current()
        }}
        onClose={() => setPreguntando(false)}
      />
    ) : null,
  }
}
