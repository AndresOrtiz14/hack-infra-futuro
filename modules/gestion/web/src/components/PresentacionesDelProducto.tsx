import { clp } from '../lib/format'
import { FILA_NUEVA, numeroEscrito, type FilaDePresentacion } from '../lib/presentaciones'
import { Button, CampoPesos, Field, Input } from './ui'

/**
 * LA LATA, EL SIX-PACK Y LA CAJA, EN LA FICHA.
 *
 * Una fila por presentación: cómo se llama, cuánto trae de la unidad base, a
 * cuánto se vende (en blanco, el precio de la unidad por lo que trae), su
 * propio código de barras, y si sirve para vender, para comprar o para las
 * dos. Es lo mismo para cualquier negocio: el saco de 25 kg de la bodega, la
 * caja de 24 de la botillería, la palta de a una de la verdulería.
 *
 * El stock se sigue llevando en la unidad base, y la ficha lo dice.
 */
export function PresentacionesDelProducto({
  filas,
  onChange,
  unidad,
  precioBase,
}: {
  filas: FilaDePresentacion[]
  onChange: (filas: FilaDePresentacion[]) => void
  /** La unidad base ("un", "kg"): en lo que se lleva el stock. */
  unidad: string
  /** El precio de la unidad base, para sugerir el de cada presentación. */
  precioBase: number
}) {
  const base = unidad.trim() === '' || unidad === 'un' ? 'unidades' : unidad
  const cambiar = (i: number, cambio: Partial<FilaDePresentacion>) =>
    onChange(filas.map((f, j) => (j === i ? { ...f, ...cambio } : f)))

  return (
    <div className="rounded-lg border border-linea p-3">
      <div className="mb-1 text-sm font-medium">Presentaciones: pack, caja, saco</div>
      <p className="mb-3 text-xs text-grisclaro">
        Si lo vendes o lo compras también en pack, en caja o en saco, ponlo acá con su propio código de
        barras. El stock se sigue llevando en {base}: al vender un pack de 6 bajan 6, y al recibir 10
        cajas de 24 entran 240.
      </p>
      {filas.map((f, i) => {
        const trae = numeroEscrito(f.equivalencia)
        const sugerido = Number.isFinite(trae) && trae > 0 ? Math.round(precioBase * trae) : null
        return (
          <div key={f.id ?? `nueva-${i}`} className="mb-3 space-y-2 rounded-lg bg-bgsoft p-2">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <Field label="Cómo se llama">
                <Input value={f.nombre} onChange={(e) => cambiar(i, { nombre: e.target.value })} placeholder="Ej.: Six-pack" />
              </Field>
              <Field label={`Cuántas ${base} trae`}>
                <Input
                  value={f.equivalencia}
                  onChange={(e) => cambiar(i, { equivalencia: e.target.value })}
                  inputMode="decimal"
                  placeholder="Ej.: 6"
                />
              </Field>
              <Field label="A cuánto lo vendes">
                <CampoPesos
                  value={f.precio}
                  onChange={(precio) => cambiar(i, { precio })}
                  placeholder={sugerido !== null ? String(sugerido) : 'precio'}
                />
              </Field>
            </div>
            <Field label="Su código de barras">
              <Input
                value={f.codigo}
                onChange={(e) => cambiar(i, { codigo: e.target.value })}
                onKeyDown={(e) => {
                  // La pistola manda Enter al terminar: sin esto, guardaba la ficha a medias.
                  if (e.key === 'Enter') e.preventDefault()
                }}
                placeholder="opcional, el del pack o la caja"
                className="font-mono tabular-nums"
              />
            </Field>
            <div className="flex flex-wrap items-center gap-4 text-sm">
              <label className="flex min-h-11 items-center gap-2">
                <input
                  type="checkbox"
                  className="h-5 w-5"
                  checked={f.paraVender}
                  onChange={(e) => cambiar(i, { paraVender: e.target.checked })}
                />
                Se vende así
              </label>
              <label className="flex min-h-11 items-center gap-2">
                <input
                  type="checkbox"
                  className="h-5 w-5"
                  checked={f.paraComprar}
                  onChange={(e) => cambiar(i, { paraComprar: e.target.checked })}
                />
                Se compra así
              </label>
              {sugerido !== null && f.precio.trim() === '' && f.paraVender && (
                <span className="text-xs text-grisclaro">En blanco, se cobra {clp(sugerido)}.</span>
              )}
              <Button
                type="button"
                variant="ghost"
                className="ml-auto"
                onClick={() => onChange(filas.filter((_, j) => j !== i))}
              >
                Quitar
              </Button>
            </div>
          </div>
        )
      })}
      <Button type="button" variant="ghost" onClick={() => onChange([...filas, { ...FILA_NUEVA }])}>
        + Agregar pack, caja o saco
      </Button>
    </div>
  )
}
