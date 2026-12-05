import { useState, type FormEvent } from 'react'
import { Button, CampoCantidad, CampoPesos, Field, Modal } from './ui'
import { clp } from '../lib/format'
import { pesoParaMonto } from '../lib/unidades'

/**
 * ¿CUÁNTO LLEVA? Lo que se vende por kilo (o por litro, o por metro) entraba a
 * la cuenta como 1 kg sin preguntar. Ahora se pide el peso, o la plata ("dame
 * dos mil de queso"), y recién ahí entra. La etiqueta de la balanza no pasa por
 * acá: ella ya trae el peso.
 */
export function PedirPeso({
  nombre,
  unidad,
  precio,
  onAgregar,
  onClose,
}: {
  nombre: string
  /** 'kg', 'lt'... para decirlo en el campo. */
  unidad: string
  /** Precio por unidad (por kilo), el que se cobra. */
  precio: number
  onAgregar: (cantidad: number) => void
  onClose: () => void
}) {
  const [peso, setPeso] = useState('')
  const [monto, setMonto] = useState('')
  const porPeso = Number(peso)
  const porMonto = pesoParaMonto(Number(monto || 0), precio)
  const cantidad = peso !== '' && porPeso > 0 ? porPeso : porMonto
  const total = Math.round(cantidad * precio)

  function agregar(e: FormEvent) {
    e.preventDefault()
    if (cantidad > 0) onAgregar(cantidad)
  }

  return (
    <Modal open onClose={onClose} title={`¿Cuánto lleva de ${nombre}?`} sinPreguntarAlCerrar>
      <form onSubmit={agregar} className="space-y-4">
        <p className="text-sm text-gris">
          {clp(precio)} el {unidad}. Escribe lo que marcó la balanza, o cuánta plata quiere llevar.
        </p>
        <div className="grid grid-cols-2 gap-3">
          <Field label={`Peso (${unidad})`}>
            <CampoCantidad
              autoFocus
              value={peso}
              onChange={(v) => {
                setPeso(v)
                if (v !== '') setMonto('')
              }}
              placeholder="0,5"
              aria-label={`Cuántos ${unidad} lleva`}
            />
          </Field>
          <Field label="O por plata">
            <CampoPesos
              value={monto}
              onChange={(v) => {
                setMonto(v)
                if (v !== '') setPeso('')
              }}
              placeholder="2.000"
              aria-label="Por cuánta plata"
            />
          </Field>
        </div>
        <div className="flex items-baseline justify-between rounded-lg bg-bgsoft px-3 py-2 text-sm">
          <span className="text-gris">
            {cantidad > 0 ? `${cantidad.toLocaleString('es-CL', { maximumFractionDigits: 3 })} ${unidad}` : 'Sin peso todavía'}
          </span>
          <span className="font-mono text-lg font-semibold tabular-nums">{clp(total)}</span>
        </div>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" disabled={cantidad <= 0}>
            Agregar a la cuenta
          </Button>
        </div>
      </form>
    </Modal>
  )
}
