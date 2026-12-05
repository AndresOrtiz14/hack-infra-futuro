import { tokens } from '../api/client'
import { useSucursal } from '../lib/sucursal'
import { avisoDeLocalPorAsignar, eligeLocalAlEntrar } from '../lib/local-de-la-persona'
import { Modal } from './ui'

/**
 * En qué local estás trabajando, en el encabezado de toda la app.
 *
 * Se muestra SOLO cuando hay más de un local: al negocio de un solo local no le
 * sirve de nada y le ocupa la barra. Al vendedor con local asignado se le
 * muestra el nombre sin selector, porque no puede cambiarse y ofrecerle la
 * opción sería ofrecerle un error.
 */
export function SelectorSucursal() {
  const { local, nombre, cambiar } = useSucursal()

  if (local === null || local.disponibles.length <= 1) return null

  if (!local.puedeElegir) {
    return <div className="text-sm text-gris">{nombre}</div>
  }

  return (
    <label className="flex items-center gap-2">
      <span className="sr-only">Local en el que estás trabajando</span>
      <select
        value={local.alcance === 'consolidado' ? '' : (local.sucursalId ?? '')}
        onChange={(e) => cambiar(e.target.value === '' ? null : e.target.value)}
        className="min-h-11 rounded-lg border border-linea bg-white px-2.5 py-1.5 text-sm outline-none transition hover:bg-bgsoft focus:border-acento"
      >
        {/* Quien trabaja en varios locales elige entre los suyos, pero no ve
            todos juntos: eso es del administrador (24-10-2026). */}
        {local.puedeVerTodos !== false && <option value="">Todos los locales</option>}
        {local.disponibles.map((s) => (
          <option key={s.id} value={s.id}>
            {s.nombre}
          </option>
        ))}
      </select>
    </label>
  )
}

/**
 * El aviso de que se está mirando el negocio entero y por eso no se puede
 * operar. Va arriba de las pantallas que necesitan un local concreto (vender,
 * caja, stock), para que el usuario no descubra el problema recién al apretar
 * el botón.
 */
export function AvisoConsolidado({ accion }: { accion: string }) {
  const { local, cambiar } = useSucursal()

  if (local === null || local.alcance !== 'consolidado' || local.disponibles.length <= 1) {
    return null
  }

  return (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-linea bg-white px-4 py-3 text-sm">
      <span className="text-gris">
        Estás viendo todos los locales juntos. Elige uno para {accion}.
      </span>
      <div className="flex flex-wrap gap-2">
        {local.disponibles.map((s) => (
          <button
            key={s.id}
            onClick={() => cambiar(s.id)}
            className="rounded-lg border border-linea px-3 py-1.5 text-sm transition hover:bg-bgsoft hover:text-tinta"
          >
            {s.nombre}
          </button>
        ))}
      </div>
    </div>
  )
}

/**
 * El aviso de que a esta persona le falta su local: el negocio tiene varios,
 * nadie le asignó el suyo, y lo que hace queda en el local principal. Va
 * arriba de todas las pantallas porque afecta todo lo que haga.
 */
export function AvisoLocalPorAsignar() {
  const { local } = useSucursal()
  const texto = avisoDeLocalPorAsignar(local)
  if (texto === null) return null
  return (
    <div role="status" className="mb-4 rounded-lg border border-acento/40 bg-acento/5 px-4 py-3 text-sm text-tinta">
      {texto}
    </div>
  )
}

/**
 * ¿EN QUÉ LOCAL TRABAJAS HOY? (24-10-2026). A quien trabaja en más de un local
 * se le pregunta al entrar, antes de vender o abrir la caja. Lo que elige queda
 * para esta sesión, y se cambia desde el selector de arriba sin volver a entrar.
 * No se puede cerrar sin elegir: lo que haga tiene que quedar en un local.
 */
export function ElegirLocalAlEntrar() {
  const { local, cambiar } = useSucursal()
  if (!eligeLocalAlEntrar(local, tokens.sucursal) || local === null) return null
  return (
    <Modal open onClose={() => cambiar(local.sucursalId)} title="¿En qué local trabajas hoy?" sinPreguntarAlCerrar>
      <p className="mb-4 text-sm text-gris">
        Trabajas en más de un local. Elige dónde estás: lo que vendas y cobres queda en ese local. Puedes cambiarte
        después desde arriba, sin volver a entrar.
      </p>
      <div className="grid gap-2">
        {local.disponibles.map((s) => (
          <button
            key={s.id}
            onClick={() => cambiar(s.id)}
            className="min-h-12 rounded-lg border border-linea px-4 py-3 text-left text-base transition hover:bg-bgsoft hover:text-tinta"
          >
            {s.nombre}
          </button>
        ))}
      </div>
    </Modal>
  )
}
