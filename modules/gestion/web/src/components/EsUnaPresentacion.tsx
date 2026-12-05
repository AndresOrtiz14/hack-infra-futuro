import { useState, type FormEvent } from 'react'
import type { Producto } from '../api/productos'
import { clp } from '../lib/format'
import { numeroEscrito } from '../lib/presentaciones'
import { Button, CampoPesos, Field, Input } from './ui'

/**
 * "ES UN PACK O UNA CAJA DE ALGO QUE YA VENDES".
 *
 * La pistola leyó un código que no está en el catálogo, y es el six-pack de una
 * cerveza que se vende suelta. En vez de cargarlo como producto nuevo (con su
 * propio stock, que nunca cuadra con el de la lata), se le suma al producto
 * suelto una presentación con ese código: cuántas trae y a cuánto se vende.
 * El stock se sigue llevando en latas.
 */
export function EsUnaPresentacion({
  producto,
  codigo,
  ocupado,
  onCancelar,
  onGuardar,
}: {
  producto: Producto
  codigo: string
  ocupado: boolean
  onCancelar: () => void
  onGuardar: (presentacion: {
    nombre: string
    equivalencia: number
    precio: number | null
    codigo: string
    paraVender: boolean
    paraComprar: boolean
  }) => Promise<void>
}) {
  const [nombre, setNombre] = useState('')
  const [trae, setTrae] = useState('')
  const [precio, setPrecio] = useState('')
  const [problema, setProblema] = useState<string | null>(null)
  const cuantas = numeroEscrito(trae)
  const unidad = (producto.unidad ?? '').trim() || 'unidades'
  const precioSugerido = Number.isFinite(cuantas) && cuantas > 0 ? Math.round(producto.precio * cuantas) : null

  async function guardar(e: FormEvent) {
    e.preventDefault()
    if (nombre.trim() === '') {
      setProblema('Ponle un nombre, como "Six-pack" o "Caja".')
      return
    }
    if (!Number.isFinite(cuantas) || cuantas <= 0) {
      setProblema(`Escribe cuántas ${unidad} trae, con un número mayor que cero.`)
      return
    }
    const p = precio.trim() === '' ? null : Math.round(Number(precio))
    setProblema(null)
    await onGuardar({
      nombre: nombre.trim(),
      equivalencia: cuantas,
      precio: p !== null && Number.isFinite(p) && p > 0 ? p : null,
      codigo,
      paraVender: true,
      paraComprar: false,
    })
  }

  return (
    <form onSubmit={(e) => void guardar(e)} className="mt-3 space-y-3 rounded-lg border border-acento/40 bg-bgsoft p-3">
      <div className="text-sm font-medium">Un pack o una caja de {producto.nombre}</div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Field label="Cómo se llama">
          <Input autoFocus value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="Six-pack" />
        </Field>
        <Field label={`Cuántas ${unidad} trae`}>
          <Input value={trae} onChange={(e) => setTrae(e.target.value)} inputMode="decimal" placeholder="6" />
        </Field>
        <Field label="A cuánto lo vendes">
          <CampoPesos
            value={precio}
            onChange={setPrecio}
            placeholder={precioSugerido !== null ? String(precioSugerido) : 'precio'}
          />
        </Field>
      </div>
      <p className="text-xs text-grisclaro">
        El stock se sigue llevando en {unidad}: al venderlo bajan las que trae.
        {precioSugerido !== null && precio.trim() === '' && ` En blanco, se cobra ${clp(precioSugerido)}.`}
      </p>
      {problema !== null && <p className="text-sm text-error">{problema}</p>}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onCancelar} disabled={ocupado}>
          Volver
        </Button>
        <Button type="submit" disabled={ocupado}>
          {ocupado ? 'Guardando...' : 'Guardar y agregar'}
        </Button>
      </div>
    </form>
  )
}
