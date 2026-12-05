import { useMemo, useState, type FormEvent } from 'react'
import { productosApi, type Producto } from '../api/productos'
import { clp } from '../lib/format'
import { numeroEscrito } from '../lib/presentaciones'
import { toast } from '../lib/toast'
import { SelectorDeProducto } from './SelectorDeProducto'
import { Button, CampoPesos, Field, Input, Modal } from './ui'

/**
 * "ESTE PRODUCTO ES UN PACK O UNA CAJA DE OTRO".
 *
 * Antes de las presentaciones, la botillería cargaba la lata, el six-pack y la
 * caja como tres productos, cada uno con su stock. Desde la ficha del six-pack
 * se elige la lata y se dice cuántas trae: el six-pack pasa a ser una
 * presentación de la lata con su precio y sus códigos de barras, su stock entra
 * a la lata convertido (4 six-packs, 24 latas) y esta ficha queda desactivada.
 * Las ventas de antes siguen apuntando a ella y se siguen viendo.
 */
export function JuntarComoPresentacion({
  producto,
  productos,
  onClose,
  onJuntado,
}: {
  /** La ficha que se va a juntar (el six-pack cargado aparte). */
  producto: Producto
  /** El catálogo, para elegir de cuál es presentación. */
  productos: Producto[]
  onClose: () => void
  onJuntado: () => void
}) {
  const [baseId, setBaseId] = useState('')
  const [nombre, setNombre] = useState(producto.nombre)
  const [trae, setTrae] = useState('')
  const [precio, setPrecio] = useState(String(producto.precio))
  const [paraComprar, setParaComprar] = useState(false)
  const [guardando, setGuardando] = useState(false)
  const candidatos = useMemo(
    () => productos.filter((p) => p.activo && p.id !== producto.id && !p.sePrepara),
    [productos, producto.id],
  )
  const base = candidatos.find((p) => p.id === baseId) ?? null
  const unidad = base ? ((base.unidad ?? '').trim() === '' || base.unidad === 'un' ? 'unidades' : base.unidad) : 'unidades'
  const cuantas = numeroEscrito(trae)

  async function juntar(e: FormEvent) {
    e.preventDefault()
    if (base === null) {
      toast('Elige de qué producto es pack o caja', 'error')
      return
    }
    if (!Number.isFinite(cuantas) || cuantas <= 0) {
      toast(`Escribe cuántas ${unidad} de ${base.nombre} trae`, 'error')
      return
    }
    setGuardando(true)
    try {
      await productosApi.juntar(producto.id, {
        productoBaseId: base.id,
        nombre: nombre.trim() || producto.nombre,
        equivalencia: cuantas,
        precio: precio.trim() === '' ? null : Math.round(Number(precio)),
        paraVender: true,
        paraComprar,
      })
      toast(`${producto.nombre} ahora es "${nombre.trim() || producto.nombre}" de ${base.nombre}`)
      onJuntado()
    } catch (err) {
      toast(err instanceof Error ? err.message : 'No se pudieron juntar', 'error')
      setGuardando(false)
    }
  }

  return (
    <Modal open onClose={onClose} title={`${producto.nombre} es un pack o una caja de otro`}>
      <form onSubmit={(e) => void juntar(e)} className="space-y-4">
        <p className="text-sm text-gris">
          Elige el producto suelto y di cuántos trae. Esta ficha pasa a ser una presentación de ese
          producto, con su precio y sus códigos de barras, y su stock se suma convertido. Esta ficha
          queda desactivada; sus ventas de antes se siguen viendo.
        </p>
        <Field label="Es pack o caja de">
          <SelectorDeProducto
            productos={candidatos}
            value={baseId}
            onChange={setBaseId}
            etiqueta="El producto suelto"
            detalle={(p) => clp(p.precio)}
          />
        </Field>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Field label="Cómo se va a llamar">
            <Input value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="Six-pack" />
          </Field>
          <Field label={`Cuántas ${unidad} trae`}>
            <Input value={trae} onChange={(e) => setTrae(e.target.value)} inputMode="decimal" placeholder="6" />
          </Field>
          <Field label="A cuánto lo vendes">
            <CampoPesos value={precio} onChange={setPrecio} />
          </Field>
        </div>
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <input type="checkbox" className="h-5 w-5" checked={paraComprar} onChange={(e) => setParaComprar(e.target.checked)} />
          También lo compras así al proveedor
        </label>
        {base !== null && Number.isFinite(cuantas) && cuantas > 0 && (
          <p className="rounded-lg bg-bgsoft p-2 text-sm">
            Cada {nombre.trim() || producto.nombre} que tengas en stock se suma como {String(cuantas).replace('.', ',')}{' '}
            {unidad} de {base.nombre}.
          </p>
        )}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose} disabled={guardando}>
            Cancelar
          </Button>
          <Button type="submit" disabled={guardando}>
            {guardando ? 'Juntando...' : 'Juntar'}
          </Button>
        </div>
      </form>
    </Modal>
  )
}
