import { useId, useMemo, useState, type ReactNode } from 'react'
import { Input } from './ui'
import {
  buscadorDelSelector,
  elQueEligeElEnter,
  loQueSeVeAlElegir,
  ordenadosPorNombre,
  textoDelCampo,
  type ProductoElegible,
} from '../lib/selector-de-producto'

/**
 * ELEGIR UN PRODUCTO ESCRIBIENDO, COMO EN VENDER.
 *
 * Reemplaza la lista desplegable del navegador, que con 827 productos no tenía
 * orden alfabético, ni buscador, ni forma de pasar el lector de códigos. Acá se
 * escribe (sin tildes, las palabras en cualquier orden) o se escanea, y se toca
 * el que corresponde.
 *
 * La lista va DEBAJO del campo y en el flujo, no flotando: adentro del panel de
 * Compras y del cuadro de Promociones una lista flotante queda cortada por el
 * borde, y en el celular tapa el resto del renglón.
 *
 * Lo que se muestra lo decide `lib/selector-de-producto`, que es lo que está
 * probado.
 */
export function SelectorDeProducto<T extends ProductoElegible>({
  productos,
  value,
  onChange,
  etiqueta = 'Producto',
  placeholder = 'Escribe o escanea el producto',
  detalle,
  tope = 8,
}: {
  productos: readonly T[]
  /** El id elegido, o '' si todavía no hay ninguno. */
  value: string
  onChange: (productoId: string) => void
  /** Lo que lee un lector de pantalla en el campo. */
  etiqueta?: string
  placeholder?: string
  /** Lo que se muestra al lado del nombre en la lista (el precio, la unidad). */
  detalle?: (producto: T) => ReactNode
  tope?: number
}) {
  const [consulta, setConsulta] = useState('')
  const [escribiendo, setEscribiendo] = useState(false)
  const idDeLaLista = useId()

  const ordenados = useMemo(() => ordenadosPorNombre(productos), [productos])
  const buscador = useMemo(() => buscadorDelSelector(productos), [productos])
  const elegido = useMemo(() => productos.find((p) => p.id === value) ?? null, [productos, value])
  const { opciones, aviso, sinResultados } = loQueSeVeAlElegir({ buscador, ordenados, consulta, tope })

  function elegir(productoId: string) {
    onChange(productoId)
    setConsulta('')
    setEscribiendo(false)
  }

  return (
    <div
      // Al salir del campo la lista se cierra, salvo que el foco haya ido a una
      // de sus opciones.
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          setConsulta('')
          setEscribiendo(false)
        }
      }}
    >
      <Input
        role="combobox"
        aria-expanded={escribiendo}
        aria-controls={idDeLaLista}
        aria-label={etiqueta}
        placeholder={placeholder}
        value={textoDelCampo({ consulta, escribiendo, elegido })}
        onChange={(e) => {
          setEscribiendo(true)
          setConsulta(e.target.value)
        }}
        onFocus={() => setEscribiendo(true)}
        onKeyDown={(e) => {
          // Enter elige el primero, igual que en Vender: es lo que hace que el
          // lector de códigos sirva sin tocar la pantalla. Sin nada escrito no
          // elige nada (ver `elQueEligeElEnter`) y el Enter sigue siendo el del
          // formulario.
          if (e.key === 'Enter') {
            const delEnter = elQueEligeElEnter({ consulta, opciones })
            if (delEnter !== null) {
              e.preventDefault()
              elegir(delEnter.id)
            }
          }
          if (e.key === 'Escape') {
            setConsulta('')
            setEscribiendo(false)
          }
        }}
      />

      {escribiendo && (
        <div id={idDeLaLista} role="listbox" className="mt-1 max-h-56 overflow-y-auto rounded-lg border border-linea bg-white">
          {sinResultados ? (
            <p className="px-3 py-2 text-xs text-gris">
              No encontramos ese producto. Revisa cómo se llama en Productos, o cárgalo ahí.
            </p>
          ) : (
            opciones.map((p) => (
              <button
                key={p.id}
                type="button"
                role="option"
                aria-selected={p.id === value}
                // Sin quitarle el foco al campo: si el campo pierde el foco, la
                // lista se cierra antes de que el toque llegue al botón.
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => elegir(p.id)}
                className={`flex w-full items-baseline justify-between gap-3 px-3 py-2 text-left text-sm transition-colors hover:bg-bgsoft ${
                  p.id === value ? 'bg-bgsoft font-medium' : ''
                }`}
              >
                <span className="min-w-0 truncate">{p.nombre}</span>
                {detalle !== undefined && (
                  <span className="shrink-0 font-mono tabular-nums text-xs text-gris">{detalle(p)}</span>
                )}
              </button>
            ))
          )}
          {aviso !== null && <p className="px-3 py-2 text-xs text-grisclaro">{aviso}</p>}
        </div>
      )}
    </div>
  )
}
