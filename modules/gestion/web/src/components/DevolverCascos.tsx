import { useMemo, useRef, useState, type FormEvent } from 'react'
import { cajaApi } from '../api/caja'
import { productosApi, type Producto } from '../api/productos'
import { avisoSiYaHabiaSalido, cantidadDeCascos, intentoDeLaDevolucion, montoDeLaDevolucion, productosConCasco } from '../lib/devolver-cascos'
import { clp } from '../lib/format'
import { intentoDespuesDelError, type IntentoDeGuardado } from '../lib/intento-de-guardado'
import { toast } from '../lib/toast'
import { useFetch } from '../lib/useFetch'
import { Button, Field, Input, Loading, Modal, Select } from './ui'

/**
 * "DEVOLVER CASCOS" (#31 de la lista del 29-11). El cliente trae los cascos y
 * no compra nada: se le paga la garantía desde el cajón. Queda anotado como
 * devolución de garantía, no como un retiro suelto, y el monto lo pone el
 * servidor con el valor del casco del producto.
 */
export function DevolverCascos({
  cajaId,
  onClose,
  onListo,
}: {
  cajaId: string
  onClose: () => void
  onListo: () => void
}) {
  const productosQ = useFetch<Producto[]>(() => productosApi.listar())
  const conCasco = useMemo(() => productosConCasco(productosQ.data ?? []), [productosQ.data])
  const [productoId, setProductoId] = useState('')
  const [cantidad, setCantidad] = useState('')
  const [enviando, setEnviando] = useState(false)
  // El servidor pagó lo de un envío anterior y no lo que ahora dice la
  // pantalla: se queda a la vista hasta que la cajera lo lee (hallazgo 1.1).
  const [yaHabiaSalido, setYaHabiaSalido] = useState<string | null>(null)
  // La clave del envío: mientras no se sepa cómo terminó el último (corte de
  // señal), se conserva aunque cambie la cantidad, para que el servidor no
  // pague dos veces (hallazgo 1.1 del ciclo del 01-12).
  const intento = useRef<IntentoDeGuardado | null>(null)

  const elegido = conCasco.find((p) => p.id === (productoId || conCasco[0]?.id))
  const cuantos = cantidadDeCascos(cantidad)
  const monto = montoDeLaDevolucion(elegido?.depositoEnvase, cuantos)

  async function devolver(e: FormEvent) {
    e.preventDefault()
    if (enviando || elegido === undefined || cuantos === null) return
    setEnviando(true)
    // Si queda un intento, el envío anterior no tuvo respuesta y este reusa su clave.
    const reutilizoLaClave = intento.current !== null
    intento.current = intentoDeLaDevolucion(intento.current, { cajaId, productoId: elegido.id, cantidad: cuantos })
    try {
      const r = await cajaApi.devolverGarantiaDeCascos(cajaId, {
        productoId: elegido.id,
        cantidad: cuantos,
        claveDeDevolucion: intento.current.clave,
      })
      intento.current = null
      const aviso = avisoSiYaHabiaSalido(monto, r.monto, reutilizoLaClave)
      if (aviso !== null) {
        setYaHabiaSalido(aviso)
        setEnviando(false)
        return
      }
      toast(`Le devolviste ${clp(r.monto)} de garantía.`)
      onListo()
    } catch (err) {
      // Si el servidor dijo que no, no hizo nada: el próximo envío es otro intento.
      intento.current = intentoDespuesDelError(intento.current, err)
      toast(err instanceof Error ? err.message : 'No se pudo devolver la garantía', 'error')
      setEnviando(false)
    }
  }

  return (
    <Modal open onClose={yaHabiaSalido !== null ? onListo : onClose} title="Devolver cascos">
      {yaHabiaSalido !== null ? (
        <div className="space-y-4">
          <p role="alert" className="text-sm font-medium">
            {yaHabiaSalido}
          </p>
          <p className="text-sm text-gris">La caja quedó anotada con ese monto, no con el que escribiste ahora.</p>
          <div className="flex justify-end pt-2">
            <Button type="button" onClick={onListo}>
              Entendido
            </Button>
          </div>
        </div>
      ) : productosQ.loading ? (
        <Loading />
      ) : conCasco.length === 0 ? (
        <p className="text-sm text-gris">
          Ningún producto tiene casco. El valor del casco se pone en la ficha del producto, en Productos.
        </p>
      ) : (
        <form onSubmit={devolver} className="space-y-4">
          <p className="text-sm text-gris">
            El cliente trae los cascos y no compra nada: le pagas la garantía con el dinero del cajón.
          </p>
          <Field label="De qué producto son">
            <Select value={elegido?.id ?? ''} onChange={(e) => setProductoId(e.target.value)}>
              {conCasco.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.nombre} ({clp(p.depositoEnvase ?? 0)} el casco)
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Cuántos cascos trajo">
            <Input autoFocus inputMode="numeric" value={cantidad} onChange={(e) => setCantidad(e.target.value)} placeholder="6" />
          </Field>
          {cuantos !== null && (
            <p className="text-sm">
              Sacas <span className="font-mono tabular-nums font-medium">{clp(monto)}</span> del cajón.
            </p>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancelar
            </Button>
            <Button type="submit" disabled={enviando || cuantos === null}>
              {enviando ? 'Devolviendo' : cuantos === null ? 'Devolver' : `Devolver ${clp(monto)}`}
            </Button>
          </div>
        </form>
      )}
    </Modal>
  )
}
