import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { busquedaPorElPapel, idDeBoleta, type DatosDelPapel } from '../lib/enlace-de-boleta'
import { siLaConsultaFalla } from '../lib/boleta-publica'
import { PAGINAS, TITULO_DEL_CASCARON } from '../../servidor/metadatos.js'

/**
 * LA PUERTA DE ENTRADA A LA CONSULTA PÚBLICA.
 *
 * Es la dirección que el SII exige declarar y que va impresa en cada boleta
 * bajo el timbre. El que llega con el enlace completo, del QR, nunca ve esta
 * pantalla: cae directo en su documento. Esta es para el que llega sin él.
 *
 * ANTES ESTA DIRECCIÓN CAÍA EN EL LOGIN, o sea que el sitio de consulta
 * declarado ante el SII le pedía usuario y contraseña a un comprador que no es
 * usuario de nada y nunca lo va a ser.
 *
 * Acepta el enlace entero pegado, no solo el código. Alguien que copia algo de
 * un ticket copia lo que ve, y exigirle que recorte la parte final es pedirle
 * que entienda una estructura que no tiene por qué conocer.
 *
 * Y SE PUEDE BUSCAR CON EL PAPEL EN LA MANO. Antes la única forma de entrar era
 * el enlace, y el papel no lo traía impreso: esta página decía que "aparece
 * impreso" y no era cierto. Ahora el papel trae un QR, y el que no puede
 * escanearlo busca con el RUT del negocio, el número, el día y el total, que sí
 * vienen impresos.
 */

const BASE = import.meta.env.VITE_API_URL ?? '/api'
const VACIO: DatosDelPapel = { rut: '', folio: '', fecha: '', total: '' }
const CAMPO =
  'mt-1 w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm text-neutral-900 placeholder:text-neutral-400 focus:border-neutral-500 focus:outline-none'

export function ConsultaDeBoleta() {
  const navegar = useNavigate()
  const [texto, setTexto] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [papel, setPapel] = useState<DatosDelPapel>(VACIO)
  const [errorDelPapel, setErrorDelPapel] = useState<string | null>(null)
  const [buscando, setBuscando] = useState(false)

  function cambiar(campo: keyof DatosDelPapel, valor: string) {
    setPapel((actual) => ({ ...actual, [campo]: valor }))
    setErrorDelPapel(null)
  }

  async function buscarConElPapel(evento: React.FormEvent) {
    evento.preventDefault()
    const busqueda = busquedaPorElPapel(papel)
    if ('error' in busqueda) {
      setErrorDelPapel(busqueda.error)
      return
    }
    setBuscando(true)
    try {
      const res = await fetch(`${BASE}${busqueda.ruta}`)
      if (res.ok) {
        const { id } = (await res.json()) as { id: string }
        navegar(`/boleta/${id}`)
        return
      }
      const fallo = siLaConsultaFalla(res.status, await res.json().catch(() => null))
      setErrorDelPapel(
        fallo.tipo === 'espera'
          ? fallo.mensaje
          : 'No encontramos una boleta con esos datos. Revisa el RUT, el número, el día y el total tal como vienen en tu boleta.',
      )
    } catch {
      setErrorDelPapel('No pudimos buscar ahora. Revisa tu conexión y vuelve a intentarlo.')
    } finally {
      setBuscando(false)
    }
  }

  // El mismo título que el servidor pone en el HTML (`servidor/metadatos.js`):
  // es la dirección impresa en cada boleta, y la que se busca en Google.
  useEffect(() => {
    document.title = PAGINAS['/boleta'].titulo
    return () => {
      document.title = TITULO_DEL_CASCARON
    }
  }, [])

  function buscar(evento: React.FormEvent) {
    evento.preventDefault()
    const id = idDeBoleta(texto)
    if (!id) {
      setError('Ese no parece el enlace de una boleta. Cópialo completo, tal como está en el papel.')
      return
    }
    navegar(`/boleta/${id}`)
  }

  return (
    <div className="min-h-screen bg-neutral-100 px-4 py-10">
      <div className="mx-auto w-full max-w-lg">
        <div className="rounded-xl border border-neutral-200 bg-white p-8">
          <h1 className="text-lg font-semibold text-neutral-900">Consulta tu boleta electrónica</h1>
          <p className="mt-2 text-sm text-neutral-600">
            Escanea el código que viene en tu boleta y vas a llegar directo a ella. Si no puedes,
            búscala abajo con los datos que trae impresos.
          </p>

          <form onSubmit={buscar} className="mt-6">
            <label htmlFor="enlace" className="block text-sm font-medium text-neutral-800">
              Enlace de tu boleta
            </label>
            <input
              id="enlace"
              type="text"
              value={texto}
              onChange={(e) => {
                setTexto(e.target.value)
                setError(null)
              }}
              placeholder="higestio.com/boleta/..."
              className="mt-2 w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm text-neutral-900 placeholder:text-neutral-400 focus:border-neutral-500 focus:outline-none"
            />
            {error && <p className="mt-2 text-sm text-red-600">{error}</p>}
            <button
              type="submit"
              className="mt-4 w-full rounded-lg bg-neutral-900 px-4 py-2 text-sm font-medium text-white hover:bg-neutral-800"
            >
              Ver mi boleta
            </button>
          </form>

          <form onSubmit={buscarConElPapel} className="mt-8 border-t border-neutral-200 pt-6">
            <h2 className="text-sm font-medium text-neutral-800">Buscar con los datos de la boleta</h2>
            <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="block text-sm text-neutral-700">
                RUT del negocio
                <input
                  type="text"
                  value={papel.rut}
                  onChange={(e) => cambiar('rut', e.target.value)}
                  placeholder="76.123.456-7"
                  className={CAMPO}
                />
              </label>
              <label className="block text-sm text-neutral-700">
                N° de la boleta
                <input
                  type="text"
                  inputMode="numeric"
                  value={papel.folio}
                  onChange={(e) => cambiar('folio', e.target.value)}
                  placeholder="801"
                  className={CAMPO}
                />
              </label>
              <label className="block text-sm text-neutral-700">
                Día de la compra
                <input type="date" value={papel.fecha} onChange={(e) => cambiar('fecha', e.target.value)} className={CAMPO} />
              </label>
              <label className="block text-sm text-neutral-700">
                Total pagado
                <input
                  type="text"
                  inputMode="numeric"
                  value={papel.total}
                  onChange={(e) => cambiar('total', e.target.value)}
                  placeholder="$12.990"
                  className={CAMPO}
                />
              </label>
            </div>
            {errorDelPapel && <p className="mt-2 text-sm text-red-600">{errorDelPapel}</p>}
            <button
              type="submit"
              disabled={buscando}
              className="mt-4 w-full rounded-lg bg-neutral-900 px-4 py-2 text-sm font-medium text-white hover:bg-neutral-800 disabled:opacity-60"
            >
              {buscando ? 'Buscando...' : 'Buscar mi boleta'}
            </button>
          </form>

          <p className="mt-6 border-t border-neutral-200 pt-4 text-sm text-neutral-600">
            Las boletas quedan disponibles para consulta durante tres meses desde su emisión. Si no
            encuentras la tuya, consulta directamente en el comercio donde compraste.
          </p>
        </div>

        <p className="mt-6 text-center text-xs text-neutral-400">Consulta provista por HiGestio</p>
      </div>
    </div>
  )
}
