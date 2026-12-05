import { useEffect, useMemo, useRef, useState, type KeyboardEvent as EventoDeTecla } from 'react'
import type { Promocion } from '../../api/promociones'
import { clp } from '../../lib/format'
import { TECLAS } from '../lib/teclas'
import { detalleDePromo, loQueFaltaParaLaPromo, ordenarPromos, type ProductoDeLaPromo } from '../lib/promos-de-la-caja'
import { Icono, TeclaDelAtajo } from './iconos'

/**
 * EL BOTÓN DE PROMOCIONES ACTIVAS (17-11-2026), bajo Cliente, Descuento y En
 * espera. Abre un desplegable con las promos que corren hoy: cada una con lo
 * que lleva, cuánto sale suelto y con la promo, y hasta cuándo dura. Al elegir
 * una se agrega a la cuenta lo que falta para completarla (ver
 * `lib/promos-de-la-caja`); la rebaja la pone sola la cuenta.
 *
 * Con el teclado: F10 lo abre, ↑ ↓ eligen, Enter agrega y Esc cierra.
 */
export function PromocionesActivas({
  promos,
  productos,
  cuenta,
  rebajaPorNombre,
  abierto,
  onAbrir,
  onCerrar,
  onAgregarPromo,
  onAgregarProducto,
}: {
  promos: readonly Promocion[]
  /** Los productos que se venden en este local (los apagados no están). */
  productos: readonly ProductoDeLaPromo[]
  cuenta: ReadonlyArray<{ productoId: string | null; cantidad: number }>
  /** Cuánto va rebajando cada promo en la cuenta de ahora, por su nombre. */
  rebajaPorNombre: ReadonlyMap<string, number>
  abierto: boolean
  onAbrir: () => void
  onCerrar: () => void
  onAgregarPromo: (promo: Promocion) => void
  onAgregarProducto: (productoId: string) => void
}) {
  const ordenadas = useMemo(() => ordenarPromos(promos), [promos])
  const porId = useMemo(() => new Map(productos.map((p) => [p.id, p])), [productos])
  const detalles = useMemo(() => ordenadas.map((p) => detalleDePromo(p, porId, productos)), [ordenadas, porId, productos])
  const [sel, setSel] = useState(0)
  const contenedorRef = useRef<HTMLDivElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const elegidaRef = useRef<HTMLDivElement>(null)

  // Al abrir: la primera elegida y el foco en la lista, para moverse con las flechas.
  useEffect(() => {
    if (!abierto) return
    setSel(0)
    panelRef.current?.focus()
  }, [abierto])

  // Un clic fuera lo cierra.
  useEffect(() => {
    if (!abierto) return
    const fuera = (e: MouseEvent) => {
      if (contenedorRef.current && !contenedorRef.current.contains(e.target as Node)) onCerrar()
    }
    document.addEventListener('mousedown', fuera)
    return () => document.removeEventListener('mousedown', fuera)
  }, [abierto, onCerrar])

  // La elegida siempre a la vista.
  useEffect(() => {
    elegidaRef.current?.scrollIntoView({ block: 'nearest' })
  }, [sel])

  function alApretar(e: EventoDeTecla<HTMLDivElement>) {
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      onCerrar()
    } else if (e.key === 'ArrowDown') {
      e.preventDefault()
      setSel((s) => Math.min(s + 1, Math.max(detalles.length - 1, 0)))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setSel((s) => Math.max(s - 1, 0))
    } else if (e.key === 'Enter') {
      e.preventDefault()
      const d = detalles[sel]
      if (d?.sePuedeAgregar) onAgregarPromo(ordenadas[sel])
    } else if (e.key === TECLAS.promociones) {
      e.preventDefault()
      onCerrar()
    }
  }

  const cuantas = promos.length
  return (
    <div ref={contenedorRef} className="relative">
      <button
        type="button"
        onClick={abierto ? onCerrar : onAbrir}
        aria-expanded={abierto}
        aria-haspopup="listbox"
        className={`flex h-[52px] w-full items-center gap-2.5 rounded-[10px] border px-4 text-left text-sm font-semibold hover:bg-bgsoft ${abierto ? 'border-acento bg-white text-tinta' : 'border-linea bg-white text-tinta'}`}
      >
        <span className="text-acento">
          <Icono nombre="etiqueta" tam={18} />
        </span>
        <span className="min-w-0 flex-1 truncate">Promociones activas</span>
        {cuantas > 0 && <span className="rounded-full bg-acento/10 px-2 py-0.5 font-mono text-xs font-semibold text-acento">{cuantas}</span>}
        <span className="font-mono text-[11px] font-medium text-grisclaro">{TECLAS.promociones}</span>
      </button>

      {abierto && (
        <div
          ref={panelRef}
          tabIndex={-1}
          role="listbox"
          aria-label="Promociones activas"
          onKeyDown={alApretar}
          className="absolute inset-x-0 top-full z-30 mt-1.5 max-h-[min(62vh,540px)] overflow-y-auto rounded-xl border border-linea bg-white shadow-[0_14px_36px_rgba(10,20,40,0.18)] outline-none!"
        >
          <div className="sticky top-0 z-10 border-b border-linea bg-white px-4 py-2.5">
            <div className="text-[13px] font-semibold text-tinta">Promociones activas hoy</div>
            <div className="text-xs text-grisclaro">Elige una y se agrega a la cuenta lo que falta. Con las flechas y Enter.</div>
          </div>
          {detalles.length === 0 ? (
            <div className="px-4 py-6 text-center">
              <div className="text-[15px] font-semibold text-tinta">Hoy no hay promociones corriendo</div>
              <p className="mt-1 text-[13px] leading-relaxed text-gris">Se crean en el sistema, en Promociones. Cuando haya una vigente, aparece aquí.</p>
            </div>
          ) : (
            detalles.map((d, i) => {
              const promo = ordenadas[i]
              const elegida = i === sel
              const rebaja = rebajaPorNombre.get(d.nombre) ?? 0
              const faltan = loQueFaltaParaLaPromo(promo, cuenta)
              const completa = promo.tipo === 'combo' ? promo.items.reduce((s, x) => s + x.cantidad, 0) : (promo.cantidad ?? 1)
              const faltanUnidades = faltan.reduce((s, f) => s + f.cantidad, 0)
              const yaHayParte = d.sePuedeAgregar && faltanUnidades < completa && promo.tipo !== 'porcentaje'
              const deLaCategoria = d.paraElegir.length > 0 ? cuenta.filter((r) => d.paraElegir.some((p) => p.id === r.productoId)).reduce((s, r) => s + r.cantidad, 0) : 0
              return (
                <div key={d.id} ref={elegida ? elegidaRef : undefined} role="option" aria-selected={elegida} className={`border-b border-linea last:border-b-0 ${elegida ? 'bg-acento/[0.06]' : ''}`}>
                  <button type="button" onClick={() => setSel(i)} className="flex w-full items-start gap-3 px-4 py-3 text-left">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[15px] font-semibold text-tinta">{d.nombre}</span>
                      <span className="block truncate text-[13px] text-gris">{d.queLleva}</span>
                    </span>
                    <span className="shrink-0 text-right">
                      <span className="block font-mono text-[15px] font-semibold text-tinta">
                        {d.tipo === 'porcentaje' ? `-${promo.porcentaje ?? 0}%` : d.precioConPromo !== null ? clp(d.precioConPromo) : ''}
                      </span>
                      {rebaja > 0 ? (
                        <span className="block text-[11px] font-semibold text-ok">En la cuenta</span>
                      ) : (
                        <span className="block text-[11px] text-grisclaro">{d.tipo === 'combo' ? 'Combo' : d.tipo === 'porcentaje' ? 'Descuento' : `Llevando ${promo.cantidad ?? 0}`}</span>
                      )}
                    </span>
                  </button>

                  {elegida && (
                    <div className="px-4 pb-3.5">
                      <div className="text-[13px] font-semibold text-acento">
                        {d.oferta} · <span className="font-normal text-gris">{d.vigencia}</span>
                      </div>
                      {d.lleva.length > 0 && (
                        <ul className="mt-2 space-y-1">
                          {d.lleva.map((l) => (
                            <li key={l.productoId} className="flex items-baseline justify-between gap-3 text-[13px]">
                              <span className={`min-w-0 truncate ${l.disponible ? 'text-tinta' : 'text-error'}`}>
                                <span className="font-mono">{l.cantidad} ×</span> {l.nombre}
                              </span>
                              {l.disponible && <span className="shrink-0 font-mono text-gris">{clp(Math.round(l.precio * l.cantidad))}</span>}
                            </li>
                          ))}
                        </ul>
                      )}
                      {d.precioNormal !== null && d.ahorro !== null && d.ahorro > 0 && (
                        <div className="mt-2 flex items-baseline justify-between gap-3 border-t border-linea pt-2 text-[13px]">
                          <span className="text-gris">
                            Suelto <span className="font-mono line-through">{clp(d.precioNormal)}</span>
                          </span>
                          <span className="font-semibold text-ok">Ahorra {clp(d.ahorro)}</span>
                        </div>
                      )}
                      {rebaja > 0 && <div className="mt-1 text-[13px] font-semibold text-ok">Ya va en la cuenta: rebaja {clp(rebaja)}.</div>}

                      {d.paraElegir.length > 0 && (
                        <div className="mt-2">
                          <div className="text-[13px] text-gris">
                            Elige cuáles lleva: se juntan de a {promo.cantidad ?? 0}
                            {deLaCategoria > 0 && <span className="font-semibold text-tinta"> · llevas {deLaCategoria.toLocaleString('es-CL')}</span>}
                          </div>
                          <div className="mt-1.5 flex flex-wrap gap-1.5">
                            {d.paraElegir.slice(0, 12).map((p) => (
                              <button
                                key={p.id}
                                type="button"
                                onClick={() => onAgregarProducto(p.id)}
                                className="inline-flex h-9 max-w-full items-center gap-1.5 rounded-lg border border-linea bg-white px-2.5 text-[13px] font-semibold text-tinta hover:border-acento hover:bg-bgsoft"
                              >
                                <span className="truncate">{p.nombre}</span>
                                <span className="font-mono text-xs font-medium text-gris">{clp(p.precio)}</span>
                              </button>
                            ))}
                          </div>
                          {d.paraElegir.length > 12 && <p className="mt-1 text-xs text-grisclaro">Hay {d.paraElegir.length - 12} más: búscalos en el buscador.</p>}
                        </div>
                      )}

                      {d.sePuedeAgregar ? (
                        <button
                          type="button"
                          onClick={() => onAgregarPromo(promo)}
                          className="mt-3 inline-flex h-11 w-full items-center justify-center gap-2 rounded-[10px] bg-acento text-[15px] font-semibold text-white hover:brightness-110"
                        >
                          {yaHayParte ? 'Agregar lo que falta' : rebaja > 0 ? 'Agregar otra vez' : 'Agregar a la cuenta'}
                          <TeclaDelAtajo>Enter</TeclaDelAtajo>
                        </button>
                      ) : (
                        d.paraElegir.length === 0 && <p className="mt-2 text-[13px] text-error">Uno de sus productos no se vende en este local o ya no está: no se puede agregar.</p>
                      )}
                    </div>
                  )}
                </div>
              )
            })
          )}
        </div>
      )}
    </div>
  )
}
