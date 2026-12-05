import { useMemo, useRef, useState, type KeyboardEvent } from 'react'
import type { Producto } from '../api/productos'
import { capturar, medidorDeTecleo } from '../lib/analitica'
import { buscadorDe, camposDeProducto } from '../lib/buscar'
import { consultarPrecio } from '../lib/consultar-precio'
import { clp } from '../lib/format'
import { Button, Input, Modal } from './ui'

type Visto = { tipo: 'encontrado'; producto: Producto; lector: boolean } | { tipo: 'no_esta' } | null

/**
 * VER UN PRECIO SIN ARMAR UNA VENTA. El cliente pregunta cuánto vale algo, el
 * cajero lo pasa por la pistola y el precio sale grande; la cuenta que estaba
 * armando no se toca. Queda abierta para seguir pasando productos, y si el
 * cliente decide llevarlo, se agrega desde acá.
 *
 * Antes la única forma era agregarlo a la cuenta y vaciarla después (ver
 * `lib/consultar-precio`).
 */
export function ConsultarPrecio({
  productos,
  onAgregar,
  onClose,
}: {
  productos: Producto[]
  onAgregar: (producto: Producto, lector: boolean) => void
  onClose: () => void
}) {
  const [q, setQ] = useState('')
  const [visto, setVisto] = useState<Visto>(null)
  const [tecleo] = useState(() => medidorDeTecleo())
  const campoRef = useRef<HTMLInputElement>(null)
  const buscador = useMemo(() => buscadorDe(productos, camposDeProducto), [productos])
  const lista = useMemo(() => buscador.buscar(q, 5).primeros, [buscador, q])

  function mostrar(producto: Producto, lector: boolean) {
    capturar('precio_consultado', { encontrado: true, lector })
    setVisto({ tipo: 'encontrado', producto, lector })
    tecleo.cambio(q, '')
    setQ('')
    campoRef.current?.focus()
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key !== 'Enter') return
    e.preventDefault()
    const lector = tecleo.esLector(q.trim().length)
    const r = consultarPrecio(q, productos, buscador)
    if (r === null) return
    if (r.tipo === 'encontrado') {
      mostrar(r.producto, lector)
      return
    }
    capturar('precio_consultado', { encontrado: false, lector })
    setVisto({ tipo: 'no_esta' })
    tecleo.cambio(q, '')
    setQ('')
  }

  const p = visto?.tipo === 'encontrado' ? visto.producto : null
  const porUnidad = p !== null && ((p.unidad ?? '').trim() || 'un') === 'un'

  return (
    <Modal open onClose={onClose} title="Ver un precio" sinPreguntarAlCerrar>
      <div className="space-y-4">
        <div className="relative">
          <Input
            ref={campoRef}
            autoFocus
            value={q}
            onChange={(e) => {
              tecleo.cambio(q, e.target.value)
              setQ(e.target.value)
            }}
            onKeyDown={onKeyDown}
            placeholder="Escanea o escribe el producto"
            className="py-3 text-base"
          />
          {lista.length > 0 && (
            <div className="anim-flotante absolute z-10 mt-1.5 w-full overflow-hidden rounded-xl border border-linea bg-white shadow-[0_12px_32px_rgba(26,34,49,.10)]">
              {lista.map((x) => (
                <button
                  key={x.id}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => mostrar(x, false)}
                  className="flex min-h-11 w-full items-center justify-between gap-3 px-4 py-2.5 text-left text-sm hover:bg-bgsoft"
                >
                  <span>{x.nombre}</span>
                  <span className="font-mono tabular-nums">{clp(x.precio)}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        {p ? (
          <div className="rounded-xl border border-linea px-4 py-4">
            <div className="text-base">{p.nombre}</div>
            <div className="mt-1 font-mono text-4xl font-semibold tabular-nums">
              {clp(p.precio)}
              {!porUnidad && <span className="ml-1 text-base font-normal text-gris">el {p.unidad}</span>}
            </div>
            {/* El six-pack, la caja, la palta de a una: a cuánto sale cada una. */}
            {p.presentaciones !== undefined
              ? p.presentaciones
                  .filter((pr) => pr.paraVender)
                  .map((pr) => (
                    <div key={pr.id} className="mt-1 text-sm text-gris">
                      {pr.nombre}: {clp(pr.precioDeVenta)}
                    </div>
                  ))
              : p.unidadAlternativa &&
                p.precioUnidadAlternativa != null && (
                  <div className="mt-1 text-sm text-gris">
                    {clp(p.precioUnidadAlternativa)} por {p.unidadAlternativa}
                  </div>
                )}
            {(p.escalonesDePrecio ?? []).map((e) => (
              <div key={e.desde} className="mt-1 text-sm text-gris">
                Desde {e.desde}: {clp(e.precio)}
              </div>
            ))}
          </div>
        ) : visto?.tipo === 'no_esta' ? (
          <p className="rounded-xl border border-linea px-4 py-4 text-base text-gris">Ese producto no está en el catálogo.</p>
        ) : (
          <p className="text-sm text-gris">Lo que veas acá no se agrega a la venta.</p>
        )}

        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            Listo
          </Button>
          {/* Lo que se pesa no se agrega desde acá: necesita la balanza o el peso. */}
          {p && porUnidad && visto?.tipo === 'encontrado' && (
            <Button onClick={() => onAgregar(p, visto.lector)}>Agregar a la cuenta</Button>
          )}
        </div>
      </div>
    </Modal>
  )
}
