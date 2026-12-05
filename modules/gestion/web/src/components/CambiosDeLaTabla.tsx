import { useState } from 'react'
import { useAvisoAlSalir } from '../lib/aviso-al-salir'
import { laPreguntaDelPrecio, precioPorConfirmar, type PrecioARevisar, type PrecioPorConfirmar } from '../lib/precio-fuera-de-rango'
import { Button, Modal } from './ui'

/**
 * LO ESCRITO EN UNA TABLA SE GUARDA TODO JUNTO, con este botón. Dice cuántos
 * cambios hay, y salir de la pantalla con alguno pendiente pregunta antes.
 */
export function GuardarCambios({
  cuantos,
  guardando,
  onGuardar,
  onDeshacer,
}: {
  cuantos: number
  guardando: boolean
  onGuardar: () => void
  onDeshacer: (() => void) | null
}) {
  const alSalir = useAvisoAlSalir(cuantos > 0 && !guardando)
  return (
    <div className="flex gap-2">
      {onDeshacer !== null && (
        <Button variant="ghost" onClick={onDeshacer} disabled={guardando}>
          Deshacer
        </Button>
      )}
      <Button onClick={onGuardar} disabled={cuantos === 0 || guardando} className="whitespace-nowrap">
        {guardando ? 'Guardando' : cuantos === 0 ? 'Sin cambios' : cuantos === 1 ? 'Guardar 1 cambio' : `Guardar ${cuantos} cambios`}
      </Button>
      {alSalir.pendiente !== null && (
        <Modal open onClose={alSalir.quedarse} title="Tienes cambios sin guardar" sinPreguntarAlCerrar>
          <div className="space-y-4">
            <p className="text-sm text-gris">
              {cuantos === 1 ? 'Hiciste 1 cambio y no lo guardaste.' : `Hiciste ${cuantos} cambios y no los guardaste.`} Si
              sales ahora, se pierden.
            </p>
            <div className="flex flex-wrap justify-end gap-2">
              <Button variant="ghost" onClick={alSalir.salir}>
                Salir sin guardar
              </Button>
              <Button onClick={alSalir.quedarse}>Quedarme y guardar</Button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  )
}

interface PrecioConNombre extends PrecioARevisar {
  nombre: string
}

/**
 * UN CERO DE MÁS NO SE GUARDA SIN PREGUNTAR, tampoco de a varios: al pegar una
 * columna de Excel corrida, los precios malos son veinte. Es la misma regla de
 * la ficha (`lib/precio-fuera-de-rango`), con todos en una sola pregunta.
 */
export function usePreguntaDeLosPrecios() {
  const [pendiente, setPendiente] = useState<{
    raros: Array<{ nombre: string; pregunta: PrecioPorConfirmar }>
    guardar: () => void
  } | null>(null)
  return {
    /** Guarda al tiro, o pregunta primero si algún precio quedó fuera de rango. */
    revisar(precios: readonly PrecioConNombre[], guardar: () => void) {
      const raros = precios.flatMap(({ nombre, ...p }) => {
        const pregunta = precioPorConfirmar(p)
        return pregunta === null ? [] : [{ nombre, pregunta }]
      })
      if (raros.length === 0) guardar()
      else setPendiente({ raros, guardar })
    },
    pregunta: pendiente && (
      <Modal open onClose={() => setPendiente(null)} title="Revisa estos precios" sinPreguntarAlCerrar>
        <ul className="max-h-72 space-y-3 overflow-y-auto text-sm">
          {pendiente.raros.map(({ nombre, pregunta }, i) => (
            <li key={i}>
              <span className="block font-medium">{nombre}</span>
              <span className="text-alerta">{laPreguntaDelPrecio(pregunta)}</span>
            </li>
          ))}
        </ul>
        <div className="mt-4 flex flex-wrap justify-end gap-2">
          <Button
            variant="ghost"
            onClick={() => {
              pendiente.guardar()
              setPendiente(null)
            }}
          >
            Están bien, guardar
          </Button>
          <Button autoFocus onClick={() => setPendiente(null)}>
            Corregir
          </Button>
        </div>
      </Modal>
    ),
  }
}
