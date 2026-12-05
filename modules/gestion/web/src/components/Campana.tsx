import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { notificacionesApi } from '../api/notificaciones'
import { productosApi } from '../api/productos'
import { useAuth } from '../lib/auth'
import { useSucursal } from '../lib/sucursal'
import { useFetch } from '../lib/useFetch'
import { useRefrescar } from '../lib/useRefrescar'
import { toast } from '../lib/toast'
import { avisoEnPalabras, juntarRepetidos } from '../lib/aviso-en-palabras'
import { etiquetaDelAviso } from '../lib/etiqueta-del-aviso'
import { AVISOS_POR_VEZ, losQueNoSeVen, siguienteTope, type PaginaDeAvisos } from '../lib/campana-con-tope'
import { Icono } from './Icono'
import { TextoConCorreo } from './TextoConCorreo'

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i

/**
 * LOS AVISOS, EN LA CABECERA.
 *
 * El backend los generaba desde siempre y no había dónde verlos. Van acá y no
 * en una pantalla propia porque un aviso se mira de paso, mientras se hace otra
 * cosa: mandarlo a una pantalla aparte es garantizar que no lo mire nadie.
 *
 * El punto solo aparece cuando hay algo sin leer. Sin avisos, la campana está
 * quieta y en gris: una campana que siempre llama deja de llamar.
 */
export function Campana() {
  const { user } = useAuth()
  const { local } = useSucursal()
  const [abierta, setAbierta] = useState(false)
  const cajaRef = useRef<HTMLDivElement>(null)
  /**
   * NOMBRES EN VEZ DE CÓDIGOS.
   *
   * El aviso de stock bajo llega con el id del producto en el título, porque el
   * módulo de notificaciones no conoce el catálogo. Un "Producto 58f9905c-…"
   * no le dice nada a nadie: acá se cambia por el nombre, y si no se puede
   * (sin permiso de catálogo, sin conexión) por "Un producto".
   */
  const [nombres, setNombres] = useState<Record<string, string> | null>(null)
  /** Cuántos pide: los 50 más nuevos, y de a 50 más con "Ver más" (ver `lib/campana-con-tope`). */
  const [tope, setTope] = useState(AVISOS_POR_VEZ)
  const { data, reload } = useFetch<PaginaDeAvisos>(
    () => (user ? notificacionesApi.pagina(user.usuarioId, tope) : Promise.resolve({ avisos: [], total: 0 })),
    // Al cambiar de local cambian los avisos: los de un local se ven solo ahí.
    [user?.usuarioId, local?.sucursalId, tope],
    // "Ver más" pide los mismos con más: lo que ya se ve se queda mientras llega.
    { mantenerAlCambiar: true },
  )

  // Los avisos nuevos llegan sin recargar: la campana preguntaba una sola vez.
  useRefrescar(reload)

  const avisos = useMemo(() => data?.avisos ?? [], [data])
  const total = data?.total ?? 0
  const pagina = data ?? { avisos: [], total: 0 }
  const masTope = siguienteTope(tope, pagina)
  const faltan = losQueNoSeVen(pagina)
  useEffect(() => {
    if (nombres !== null || !avisos.some((a) => UUID.test(`${a.titulo} ${a.mensaje}`))) return
    productosApi
      .listar(true)
      .then((ps) => setNombres(Object.fromEntries(ps.map((p) => [p.id, p.nombre]))))
      .catch(() => setNombres({}))
  }, [avisos, nombres])
  const humano = (texto: string) =>
    texto.replace(/Producto ([0-9a-f-]{36})/gi, (_, id: string) => nombres?.[id] ?? 'Un producto')
  // Traducidos a palabras del negocio y sin repetir: ver `lib/aviso-en-palabras`.
  const grupos = juntarRepetidos(avisos, (a) => {
    const p = avisoEnPalabras(a)
    return { ...p, titulo: humano(p.titulo), mensaje: humano(p.mensaje) }
  })

  // Cerrar al hacer click afuera y con Esc: es un panel flotante, no un modal.
  useEffect(() => {
    if (!abierta) return
    function afuera(e: MouseEvent) {
      if (cajaRef.current && !cajaRef.current.contains(e.target as Node)) setAbierta(false)
    }
    function tecla(e: KeyboardEvent) {
      if (e.key === 'Escape') setAbierta(false)
    }
    document.addEventListener('mousedown', afuera)
    document.addEventListener('keydown', tecla)
    return () => {
      document.removeEventListener('mousedown', afuera)
      document.removeEventListener('keydown', tecla)
    }
  }, [abierta])

  async function marcar(fn: () => Promise<unknown>) {
    try {
      await fn()
      reload()
    } catch (e) {
      toast(e instanceof Error ? e.message : 'No se pudo marcar el aviso', 'error')
    }
  }

  return (
    <div ref={cajaRef} className="relative">
      <button
        onClick={() => setAbierta((a) => !a)}
        aria-label={total > 0 ? `Avisos: ${total} sin leer` : 'Avisos'}
        aria-expanded={abierta}
        className="relative grid h-11 w-11 place-items-center rounded-lg text-gris transition-colors hover:bg-bgsoft hover:text-tinta"
      >
        <Icono nombre="campana" />
        {total > 0 && (
          <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-acento ring-2 ring-white" />
        )}
      </button>

      {abierta && (
        // En el celular la campana no está en la orilla (a su derecha va el menú de la persona) y el
        // panel, anclado a ella, empezaba fuera de la pantalla: ahí va fijo, de orilla a orilla.
        <div className="anim-flotante absolute right-0 z-50 mt-2 w-[min(92vw,24rem)] overflow-hidden max-sm:fixed max-sm:inset-x-3 max-sm:top-16 max-sm:w-auto rounded-xl border border-linea bg-white shadow-[0_12px_32px_rgba(26,34,49,.10)]">
          <div className="flex min-h-11 items-center justify-between border-b border-linea px-4 py-1">
            <span className="text-sm font-semibold">Avisos</span>
            {avisos.length > 0 && user && (
              <button
                onClick={() => void marcar(() => notificacionesApi.marcarTodasLeidas(user.usuarioId))}
                className="min-h-11 px-2 text-sm text-acento hover:underline"
              >
                Marcar todo como leído
              </button>
            )}
          </div>

          {avisos.length === 0 ? (
            <p className="px-4 py-8 text-center text-sm text-gris">
              No tienes avisos sin leer.
            </p>
          ) : (
            <>
            <p className="border-b border-linea px-4 py-2 text-xs text-grisclaro">
              Lo que marcas como leído se te quita solo a ti: los demás lo siguen viendo.
            </p>
            <ul className="max-h-96 divide-y divide-linea overflow-y-auto">
              {grupos.map(({ aviso: a, palabras, ids }) => (
                <li key={a.id} className="px-4 py-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-start gap-1.5 text-sm font-medium">
                        {palabras.icono && <Icono nombre={palabras.icono} className="mt-px text-alerta" />}
                        <span>{palabras.titulo}</span>
                      </div>
                      <p className="mt-0.5 text-sm leading-relaxed text-gris">
                        <TextoConCorreo texto={palabras.mensaje} />
                      </p>
                      {palabras.enlace && (
                        <Link
                          to={palabras.enlace.to}
                          onClick={() => setAbierta(false)}
                          className="mt-1 inline-flex min-h-11 items-center text-sm font-medium text-acento hover:underline"
                        >
                          {palabras.enlace.texto}
                        </Link>
                      )}
                      {etiquetaDelAviso(a, local, ids.length) && (
                        <span className="mt-1 block text-xs text-grisclaro">{etiquetaDelAviso(a, local, ids.length)}</span>
                      )}
                    </div>
                    <button
                      onClick={() => void marcar(() => Promise.all(ids.map((id) => notificacionesApi.marcarLeida(id))))}
                      aria-label={`Marcar como leído: ${palabras.titulo}`}
                      className="min-h-11 shrink-0 rounded-lg border border-linea px-3 text-sm font-medium text-gris transition-colors hover:bg-bgsoft hover:text-tinta"
                    >
                      Listo
                    </button>
                  </div>
                </li>
              ))}
            </ul>
            {faltan && (
              <div className="flex min-h-11 items-center justify-between gap-2 border-t border-linea px-4 py-1">
                <span className="text-xs text-grisclaro">{faltan}</span>
                {masTope !== null && (
                  <button
                    onClick={() => setTope(masTope)}
                    className="min-h-11 px-2 text-sm text-acento hover:underline"
                  >
                    Ver más
                  </button>
                )}
              </div>
            )}
            </>
          )}
        </div>
      )}
    </div>
  )
}
