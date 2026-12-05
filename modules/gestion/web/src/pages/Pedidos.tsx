import { useEffect, useMemo, useRef, useState } from 'react'
import { pedidosApi, type Pedido } from '../api/pedidos'
import { clientesApi, type Cliente } from '../api/clientes'
import { productosApi, type Producto } from '../api/productos'
import { useFetch } from '../lib/useFetch'
import { preciosClienteApi } from '../api/precios-cliente'
import {
  precioAlCambiarDeCantidad,
  precioAlCambiarDeCliente,
  precioParaElCliente,
  preciosEspeciales,
} from '../lib/precio-del-cliente'
import { toast } from '../lib/toast'
import { clp, fecha, hoyLocal } from '../lib/format'
import { SelectorDeProducto } from '../components/SelectorDeProducto'
import { AvisoConsolidado } from '../components/SelectorSucursal'
import { useConfirmar } from '../components/Confirmar'
import { guardarCarrito, leerCarrito } from '../lib/carrito-guardado'
import { renglonSinPrecio, renglonesParaVender } from '../lib/pedido-a-vender'
import { useNavigate } from 'react-router-dom'
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorBox,
  Field,
  Input,
  Loading,
  Modal,
  PageHeader,
  Select,
} from '../components/ui'

/**
 * Lo que hay que entregar.
 *
 * Un pedido NO toca stock: es una promesa. La mercadería sale cuando el pedido
 * se convierte en venta o guía, y por eso el botón dice "Entregar" y pide con
 * qué documento — no descuenta nada por su cuenta.
 */
export function Pedidos() {
  const pedidosQ = useFetch<Pedido[]>(() => pedidosApi.pendientes())
  const clientesQ = useFetch<Cliente[]>(() => clientesApi.listar())
  const [tomando, setTomando] = useState(false)
  /** El pedido que está saliendo a reparto, mientras se elige quién lo lleva. */
  const [despachando, setDespachando] = useState<Pedido | null>(null)

  const nombreCliente = useMemo(() => {
    const porId = new Map((clientesQ.data ?? []).map((c) => [c.id, c.nombre]))
    return (id: string) => porId.get(id) ?? 'Cliente'
  }, [clientesQ.data])

  const pedidos = pedidosQ.data ?? []
  const total = pedidos.reduce((suma, p) => suma + p.total, 0)

  const { confirmar, dialogo } = useConfirmar()
  const navigate = useNavigate()
  const productosParaVenderQ = useFetch<Producto[]>(() => productosApi.listar())

  /**
   * LO RETIRA EL CLIENTE EN EL LOCAL: el pedido queda entregado y sus renglones
   * se cargan en Vender, listos para cobrar. Antes había que volver a escanear
   * todo (ver `lib/pedido-a-vender`).
   */
  async function entregadoEnElLocal(p: Pedido) {
    const hayCuentaEnVender = leerCarrito().length > 0
    const siguio = await confirmar({
      titulo: 'Entregado',
      texto:
        `${nombreCliente(p.clienteId)} se lo lleva. El pedido queda entregado y lo que lleva se carga en Vender para cobrarlo.` +
        (hayCuentaEnVender ? ' En Vender hay una cuenta a medio armar: se reemplaza por la de este pedido.' : ''),
      boton: 'Sí, cobrar en Vender',
    })
    if (!siguio) return
    try {
      await pedidosApi.entregar(p.id)
      guardarCarrito(renglonesParaVender(p, productosParaVenderQ.data ?? []))
      toast('Pedido entregado: cóbralo en Vender')
      navigate('/pos')
    } catch (e) {
      toast(e instanceof Error ? e.message : 'No se pudo marcar el pedido', 'error')
    }
  }

  async function accion(fn: () => Promise<unknown>, mensaje: string) {
    try {
      await fn()
      toast(mensaje)
      pedidosQ.reload()
    } catch (e) {
      toast(e instanceof Error ? e.message : 'No se pudo', 'error')
    }
  }

  return (
    <div>
      {dialogo}
      <PageHeader
        title="Pedidos"
        subtitle="Lo que tomaste para entregar. No descuenta stock hasta que lo entregas."
        action={<Button onClick={() => setTomando(true)}>+ Tomar pedido</Button>}
      />

      <AvisoConsolidado accion="tomar un pedido" />

      <Card className="mb-4 p-5">
        <div className="text-sm text-gris">Por entregar</div>
        <div className="font-mono tabular-nums text-2xl font-medium">{clp(total)}</div>
        <div className="mt-1 text-xs text-gris">
          {pedidos.length === 1 ? '1 pedido' : `${pedidos.length} pedidos`}
        </div>
      </Card>

      {pedidosQ.loading && <Loading />}
      {pedidosQ.error !== null && <ErrorBox message={pedidosQ.error} />}
      {pedidosQ.data !== null && pedidos.length === 0 && (
        <EmptyState message="No tienes pedidos por entregar." />
      )}

      {pedidos.length > 0 && (
        <Card sinBorde className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="border-b border-linea bg-bgsoft/70 text-left text-xs font-medium uppercase tracking-[0.06em] text-grisclaro">
              <tr>
                <th className="px-4 py-3 font-medium">Entrega</th>
                <th className="px-4 py-3 font-medium">Cliente</th>
                <th className="px-4 py-3 font-medium">Qué lleva</th>
                <th className="px-4 py-3 text-right font-medium">Total</th>
                <th className="px-4 py-3" />
              </tr>
            </thead>
            <tbody className="divide-y divide-linea">
              {pedidos.map((p) => (
                <tr key={p.id} className="transition-colors hover:bg-bgsoft">
                  <td className="px-4 py-3 whitespace-nowrap">{fecha(p.fechaEntrega)}</td>
                  <td className="px-4 py-3">
                    <div className="font-medium">{nombreCliente(p.clienteId)}</div>
                    {/* LA DIRECCIÓN Y EL TELÉFONO, en la fila. Son la mitad del
                        reparto: sin ellos el repartidor no sale y el que atiende
                        no puede llamar cuando nadie abre. */}
                    {p.direccionEntrega !== null && (
                      <div className="text-xs text-gris">{p.direccionEntrega}</div>
                    )}
                    {p.telefonoContacto !== null && (
                      <div className="text-xs text-grisclaro">{p.telefonoContacto}</div>
                    )}
                    {p.notas !== null && <div className="text-xs text-gris">{p.notas}</div>}
                  </td>
                  <td className="px-4 py-3 text-xs text-gris">
                    {p.items.map((i) => `${i.cantidad} ${i.descripcion}`).join(' · ')}
                  </td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums">{clp(p.total)}</td>
                  <td className="px-4 py-3 text-right whitespace-nowrap">
                    <Badge
                      tone={
                        p.estado === 'en_camino'
                          ? 'amber'
                          : p.estado === 'preparado'
                            ? 'green'
                            : 'gray'
                      }
                    >
                      {/* El servidor dice "preparado"; en pantalla es "armado", como el botón. */}
                      {p.estado === 'en_camino' ? 'en camino' : p.estado === 'preparado' ? 'armado' : p.estado}
                    </Badge>{' '}
                    {p.estado === 'pendiente' && (
                      <Button
                        variant="ghost"
                        onClick={() => void accion(() => pedidosApi.preparar(p.id), 'Pedido armado')}
                      >
                        Armado
                      </Button>
                    )}{' '}
                    {/* SALIÓ CON ALGUIEN. Queda quién lo lleva: es lo que
                        permite contestar el teléfono y saber a quién cobrarle la
                        plata cuando vuelve. */}
                    {(p.estado === 'pendiente' || p.estado === 'preparado') && (
                      <Button variant="ghost" onClick={() => setDespachando(p)}>
                        Sale a reparto
                      </Button>
                    )}{' '}
                    {/* LO RETIRA EL CLIENTE. Sin esto, el pedido que nadie iba a
                        repartir se quedaba "en camino" para siempre y la única
                        salida era anularlo, que dice otra cosa. */}
                    <Button variant="ghost" onClick={() => void entregadoEnElLocal(p)}>
                      Entregado
                    </Button>{' '}
                    <Button
                      variant="ghost"
                      onClick={async () => {
                        const siguio = await confirmar({
                          titulo: 'Anular el pedido',
                          texto: `Se anula el pedido de ${nombreCliente(p.clienteId)}. No mueve stock ni plata.`,
                          boton: 'Sí, anular',
                          peligro: true,
                        })
                        if (siguio) void accion(() => pedidosApi.anular(p.id), 'Pedido anulado')
                      }}
                    >
                      Anular
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}

      {despachando !== null && (
        <ElegirRepartidor
          pedido={despachando}
          onClose={() => setDespachando(null)}
          onDespachado={() => {
            setDespachando(null)
            pedidosQ.reload()
          }}
        />
      )}

      {tomando && (
        <FormularioPedido
          clientes={clientesQ.data ?? []}
          onClose={() => setTomando(false)}
          onTomado={() => {
            setTomando(false)
            pedidosQ.reload()
          }}
        />
      )}
    </div>
  )
}

interface Renglon {
  productoId: string
  descripcion: string
  cantidad: string
  precioUnitario: string
}

/** La cantidad escrita como número ("2,5" también); lo ilegible cuenta como una. */
function cantidadDelRenglon(escrito: string): number {
  const n = Number(escrito.replace(',', '.'))
  return Number.isFinite(n) && n > 0 ? n : 1
}

const RENGLON_VACIO: Renglon = { productoId: '', descripcion: '', cantidad: '1', precioUnitario: '' }

function FormularioPedido({
  clientes,
  onClose,
  onTomado,
}: {
  clientes: Cliente[]
  onClose: () => void
  onTomado: () => void
}) {
  const productosQ = useFetch<Producto[]>(() => productosApi.listar())
  const [clienteId, setClienteId] = useState(clientes[0]?.id ?? '')
  const [fechaEntrega, setFechaEntrega] = useState(hoyLocal())
  const [notas, setNotas] = useState('')
  /**
   * A dónde se lleva y a qué teléfono llamar.
   *
   * Van en el PEDIDO y no en la ficha del cliente porque el pedido de barrio lo
   * hace alguien que no está en ninguna ficha: dice su calle y corta. Obligar a
   * crear un cliente para anotar una dirección es trabajo que nadie hace un
   * viernes a las once de la noche.
   */
  const [direccionEntrega, setDireccionEntrega] = useState('')
  const [telefonoContacto, setTelefonoContacto] = useState('')
  const [renglones, setRenglones] = useState<Renglon[]>([{ ...RENGLON_VACIO }])
  const [error, setError] = useState<string | null>(null)
  const [guardando, setGuardando] = useState(false)

  const productos = productosQ.data ?? []

  /**
   * EL PRECIO ESPECIAL DEL CLIENTE (ver `lib/precio-del-cliente`): lo pactado
   * con él, no la lista. Al cambiar de cliente, los renglones a precio de lista
   * (o al especial del anterior) pasan al suyo; uno escrito a mano no se toca.
   */
  const especialesQ = useFetch(
    () => (clienteId ? preciosClienteApi.listar(clienteId).catch(() => []) : Promise.resolve([])),
    [clienteId],
  )
  const especiales = useMemo(() => preciosEspeciales(especialesQ.data ?? []), [especialesQ.data])
  const especialesAplicados = useRef(especiales)
  useEffect(() => {
    const antes = especialesAplicados.current
    if (antes === especiales) return
    especialesAplicados.current = especiales
    const lista = productosQ.data ?? []
    setRenglones((prev) =>
      prev.map((r) => {
        const producto = lista.find((p) => p.id === r.productoId)
        if (producto === undefined || r.precioUnitario === '') return r
        const precio = precioAlCambiarDeCliente(
          Number(r.precioUnitario),
          producto,
          cantidadDelRenglon(r.cantidad),
          antes,
          especiales,
        )
        return String(precio) === r.precioUnitario ? r : { ...r, precioUnitario: String(precio) }
      }),
    )
  }, [especiales, productosQ.data])

  /** Cambia la cantidad, y con ella el precio si era el automático (pedir por caja baja al mayorista). */
  function conOtraCantidad(r: Renglon, cantidad: string): Renglon {
    const producto = productos.find((p) => p.id === r.productoId)
    if (producto === undefined || r.precioUnitario === '') return { ...r, cantidad }
    const precio = precioAlCambiarDeCantidad(
      Number(r.precioUnitario),
      producto,
      cantidadDelRenglon(r.cantidad),
      cantidadDelRenglon(cantidad),
      especiales,
    )
    return { ...r, cantidad, precioUnitario: String(precio) }
  }

  function elegirProducto(indice: number, productoId: string) {
    const producto = productos.find((p) => p.id === productoId)
    setRenglones((prev) =>
      prev.map((r, i) =>
        i === indice
          ? {
              ...r,
              productoId,
              descripcion: producto?.nombre ?? '',
              precioUnitario:
                producto === undefined
                  ? r.precioUnitario
                  : String(precioParaElCliente(producto, cantidadDelRenglon(r.cantidad), especiales)),
            }
          : r,
      ),
    )
  }

  /** Un renglón escrito a mano sin precio: la boleta del reparto lo cobraba en $0. */
  const sinPrecio = renglonSinPrecio(renglones)
  const completo =
    clienteId !== '' &&
    sinPrecio === null &&
    renglones.some((r) => r.descripcion.trim() !== '' && Number(r.cantidad) > 0)

  async function guardar() {
    setGuardando(true)
    setError(null)
    try {
      await pedidosApi.tomar({
        clienteId,
        fechaEntrega,
        notas: notas.trim() === '' ? undefined : notas.trim(),
        direccionEntrega: direccionEntrega.trim() === '' ? undefined : direccionEntrega.trim(),
        telefonoContacto: telefonoContacto.trim() === '' ? undefined : telefonoContacto.trim(),
        items: renglones
          .filter((r) => r.descripcion.trim() !== '' && Number(r.cantidad) > 0)
          .map((r) => ({
            productoId: r.productoId === '' ? null : r.productoId,
            descripcion: r.descripcion.trim(),
            cantidad: Number(r.cantidad.replace(',', '.')),
            // Sin precio escrito, el que le toca a este cliente por esa
            // cantidad (pactado, mayorista o lista): así el pedido nunca sale
            // con un renglón a $0, ni con el servidor de antes.
            precioUnitario: (() => {
              if (r.precioUnitario !== '') return Math.round(Number(r.precioUnitario))
              const producto = productos.find((p) => p.id === r.productoId)
              return producto ? precioParaElCliente(producto, cantidadDelRenglon(r.cantidad), especiales) : null
            })(),
          })),
      })
      toast('Pedido tomado')
      onTomado()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo tomar el pedido')
    } finally {
      setGuardando(false)
    }
  }

  return (
    <Modal open onClose={onClose} title="Tomar un pedido">
      <div className="space-y-3">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Cliente">
            <Select value={clienteId} onChange={(e) => setClienteId(e.target.value)}>
              {clientes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nombre}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Cuándo se entrega">
            <Input
              type="date"
              value={fechaEntrega}
              onChange={(e) => setFechaEntrega(e.target.value)}
            />
          </Field>
        </div>

        <div className="space-y-2">
          {renglones.map((r, i) => (
            <div key={i} className="grid grid-cols-12 items-end gap-2">
              <div className="col-span-6">
                {/* Con buscador, como en Vender: la lista entera del catálogo
                    obligaba a bajar a mano entre miles de productos. */}
                <SelectorDeProducto
                  productos={productos}
                  value={r.productoId}
                  onChange={(productoId) => elegirProducto(i, productoId)}
                  detalle={(p) => clp(p.precio)}
                />
              </div>
              <div className="col-span-2">
                <Input
                  value={r.cantidad}
                  onChange={(e) =>
                    setRenglones((prev) =>
                      prev.map((x, j) => (j === i ? conOtraCantidad(x, e.target.value) : x)),
                    )
                  }
                  inputMode="decimal"
                  aria-label="Cantidad"
                />
              </div>
              <div className="col-span-3">
                <Input
                  value={r.precioUnitario}
                  onChange={(e) =>
                    setRenglones((prev) =>
                      prev.map((x, j) => (j === i ? { ...x, precioUnitario: e.target.value } : x)),
                    )
                  }
                  inputMode="numeric"
                  aria-label="Precio"
                  placeholder="Precio"
                />
              </div>
              <div className="col-span-1 text-right">
                {renglones.length > 1 && (
                  <Button
                    variant="ghost"
                    onClick={() => setRenglones((p) => p.filter((_, j) => j !== i))}
                  >
                    ×
                  </Button>
                )}
              </div>
            </div>
          ))}
          <Button variant="ghost" onClick={() => setRenglones((p) => [...p, { ...RENGLON_VACIO }])}>
            + Otro producto
          </Button>
          {sinPrecio !== null && (
            <p role="alert" className="text-sm text-error">
              Ponle precio a "{sinPrecio}": sin precio, la boleta del reparto lo cobraría en $0.
            </p>
          )}
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="A dónde se lleva">
            <Input
              value={direccionEntrega}
              onChange={(e) => setDireccionEntrega(e.target.value)}
              placeholder="Los Aromos 1234, depto 302"
            />
          </Field>
          <Field label="Teléfono">
            <Input
              value={telefonoContacto}
              onChange={(e) => setTelefonoContacto(e.target.value)}
              placeholder="+56912345678"
            />
          </Field>
        </div>
        <p className="text-xs text-grisclaro">
          Si lo dejas en blanco se usa la dirección de la ficha del cliente. El teléfono es al que
          se llama cuando nadie abre.
        </p>

        <Field label="Notas para el repartidor">
          <Input
            value={notas}
            onChange={(e) => setNotas(e.target.value)}
            placeholder="Dejar en la puerta de atrás"
          />
        </Field>

        {error !== null && <ErrorBox message={error} />}
        <div className="flex justify-end gap-2 pt-1">
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button onClick={() => void guardar()} disabled={guardando || !completo}>
            {guardando ? 'Guardando' : 'Tomar pedido'}
          </Button>
        </div>
      </div>
    </Modal>
  )
}

/**
 * QUIÉN LO LLEVA.
 *
 * Se elige de la gente del negocio, no se escribe a mano: el nombre tipeado
 * distinto cada vez hace imposible después contestar "cuántos llevó Juan" o
 * saber a quién cobrarle la plata que volvió.
 */
function ElegirRepartidor({
  pedido,
  onClose,
  onDespachado,
}: {
  pedido: Pedido
  onClose: () => void
  onDespachado: () => void
}) {
  // La gente a la que se le puede dar el pedido. Antes salía de GET /usuarios,
  // que es del dueño: al que atiende el mostrador le llegaba vacía y se quedaba
  // sin poder despachar.
  const repartidoresQ = useFetch<Array<{ id: string; nombre: string }>>(() => pedidosApi.repartidores())
  const [repartidorId, setRepartidorId] = useState('')
  const [guardando, setGuardando] = useState(false)

  const usuarios = repartidoresQ.data ?? []
  const elegido = repartidorId || usuarios[0]?.id || ''

  async function despachar() {
    if (elegido === '') {
      toast('No hay a quién asignarle el reparto', 'error')
      return
    }
    setGuardando(true)
    try {
      await pedidosApi.despachar(pedido.id, elegido)
      toast('Salió a reparto')
      onDespachado()
    } catch (err) {
      toast(err instanceof Error ? err.message : 'No se pudo despachar', 'error')
      setGuardando(false)
    }
  }

  return (
    <Modal open onClose={onClose} title="Sale a reparto">
      <div className="space-y-4">
        {pedido.direccionEntrega !== null && (
          <div className="rounded-lg bg-bgsoft px-3 py-2 text-sm">
            <div className="font-medium">{pedido.direccionEntrega}</div>
            {pedido.telefonoContacto !== null && (
              <div className="text-xs text-gris">{pedido.telefonoContacto}</div>
            )}
            <div className="mt-1 text-xs text-gris">Cobra {clp(pedido.total)}</div>
          </div>
        )}
        <Field label="Quién lo lleva">
          {usuarios.length === 0 && !repartidoresQ.loading && (
            <p className="mb-1 text-xs text-alerta">Todavía no hay nadie a quien darle el reparto.</p>
          )}
          <Select value={elegido} onChange={(e) => setRepartidorId(e.target.value)}>
            {usuarios.map((u) => (
              <option key={u.id} value={u.id}>
                {u.nombre}
              </option>
            ))}
          </Select>
        </Field>
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button onClick={() => void despachar()} disabled={guardando}>
            {guardando ? 'Guardando' : 'Salió'}
          </Button>
        </div>
      </div>
    </Modal>
  )
}
