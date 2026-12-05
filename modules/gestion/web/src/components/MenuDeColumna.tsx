import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Button, CampoCantidad, Input, Select } from './ui'
import type { Orden, Rango } from '../lib/orden-y-filtros'

/** Qué se puede filtrar en una columna: un número desde y hasta, lo que diga, o una opción de la lista. */
export type FiltroDeColumna =
  | { tipo: 'rango'; rango: Rango | undefined; alFiltrar: (rango: Rango) => void }
  | { tipo: 'texto'; valor: string; alFiltrar: (texto: string) => void }
  | { tipo: 'lista'; valor: string; opciones: readonly string[]; todas: string; alFiltrar: (valor: string) => void }

export function filtroPuesto(filtro: FiltroDeColumna | undefined): boolean {
  if (filtro === undefined) return false
  return filtro.tipo === 'rango' ? filtro.rango !== undefined : filtro.valor !== ''
}

const aRango = (filtro: FiltroDeColumna | undefined) => (filtro?.tipo === 'rango' ? filtro.rango : undefined)
const numero = (texto: string) => (texto === '' ? null : Number(texto))

/**
 * EL MENÚ DEL BOTÓN DE UNA COLUMNA: ordenar para los dos lados y filtrar, como
 * la flecha de las tablas de Excel. Va fijo a la pantalla, al lado de su botón,
 * para que la caja de la tabla no lo corte.
 */
export function MenuDeColumna({
  titulo,
  numerica,
  boton,
  orden,
  alOrdenar,
  filtro,
  onClose,
}: {
  titulo: string
  numerica: boolean
  /** El que lo abrió: va debajo de él y, al cerrar, recibe el foco. */
  boton: HTMLElement
  /** El de esta columna, o `null`. */
  orden: Orden['sentido'] | null
  /** Ausente: esta columna solo se filtra. */
  alOrdenar?: (sentido: Orden['sentido'] | null) => void
  filtro?: FiltroDeColumna
  onClose: () => void
}) {
  const caja = useRef<HTMLDivElement>(null)
  const cerrar = useRef(onClose)
  cerrar.current = onClose
  const [desde, setDesde] = useState(String(aRango(filtro)?.desde ?? ''))
  const [hasta, setHasta] = useState(String(aRango(filtro)?.hasta ?? ''))
  const [texto, setTexto] = useState(filtro?.tipo === 'texto' ? filtro.valor : '')

  useEffect(() => {
    caja.current?.querySelector<HTMLElement>('button, input, select')?.focus()
    const afuera = (e: Event) => {
      const donde = e.target as Node
      // El botón que lo abrió ya lo cierra él.
      if (!caja.current?.contains(donde) && !boton.contains(donde)) cerrar.current()
    }
    const alTeclear = (e: KeyboardEvent) => {
      if (e.key === 'Escape') cerrar.current()
    }
    document.addEventListener('pointerdown', afuera)
    document.addEventListener('keydown', alTeclear)
    return () => {
      document.removeEventListener('pointerdown', afuera)
      document.removeEventListener('keydown', alTeclear)
      if (document.activeElement === document.body) boton.focus({ preventScroll: true })
    }
  }, [boton])

  function filtrar(e: FormEvent) {
    e.preventDefault()
    if (filtro?.tipo === 'rango') filtro.alFiltrar({ desde: numero(desde), hasta: numero(hasta) })
    if (filtro?.tipo === 'texto') filtro.alFiltrar(texto.trim())
    onClose()
  }
  function quitar() {
    if (orden !== null) alOrdenar?.(null)
    if (filtro?.tipo === 'rango') filtro.alFiltrar({ desde: null, hasta: null })
    else filtro?.alFiltrar('')
    onClose()
  }

  const ancho = 256
  const lugar = boton.getBoundingClientRect()
  const opcion = 'min-h-11 w-full rounded-lg px-3 text-left text-sm hover:bg-bgsoft'
  return (
    <div
      ref={caja}
      role="dialog"
      aria-label={`Ordenar o filtrar ${titulo}`}
      style={{
        width: ancho,
        top: lugar.bottom + 6,
        left: Math.max(8, Math.min(lugar.right - ancho, window.innerWidth - ancho - 8)),
      }}
      className="fixed z-40 rounded-xl border border-linea bg-white p-2 text-tinta shadow-[0_16px_48px_rgba(26,34,49,.14)]"
    >
      {alOrdenar &&
        (['sube', 'baja'] as const).map((sentido) => (
          <button
            key={sentido}
            type="button"
            aria-pressed={orden === sentido}
            onClick={() => {
              alOrdenar(sentido)
              onClose()
            }}
            className={`${opcion} ${orden === sentido ? 'font-semibold text-acento' : ''}`}
          >
            {numerica
              ? sentido === 'sube'
                ? 'De menor a mayor'
                : 'De mayor a menor'
              : sentido === 'sube'
                ? 'De la A a la Z'
                : 'De la Z a la A'}
          </button>
        ))}

      {filtro?.tipo === 'lista' && (
        <div className="border-t border-linea p-2">
          <Select
            aria-label={`Filtrar ${titulo}`}
            value={filtro.valor}
            onChange={(e) => {
              filtro.alFiltrar(e.target.value)
              onClose()
            }}
          >
            <option value="">{filtro.todas}</option>
            {filtro.opciones.map((o) => (
              <option key={o} value={o}>
                {o}
              </option>
            ))}
          </Select>
        </div>
      )}

      {(filtro?.tipo === 'rango' || filtro?.tipo === 'texto') && (
        <form onSubmit={filtrar} className="border-t border-linea p-2">
          {filtro.tipo === 'rango' ? (
            <div className="grid grid-cols-2 gap-2 text-sm text-gris">
              <label>
                Desde
                <CampoCantidad porUnidad value={desde} onChange={setDesde} className="text-right" />
              </label>
              <label>
                Hasta
                <CampoCantidad porUnidad value={hasta} onChange={setHasta} className="text-right" />
              </label>
            </div>
          ) : (
            <label className="text-sm text-gris">
              Que diga
              <Input value={texto} onChange={(e) => setTexto(e.target.value)} />
            </label>
          )}
          <Button className="mt-2 w-full">Filtrar</Button>
        </form>
      )}

      {(orden !== null || filtroPuesto(filtro)) && (
        <button type="button" onClick={quitar} className={`${opcion} border-t border-linea text-gris`}>
          Quitar orden y filtro
        </button>
      )}
    </div>
  )
}
