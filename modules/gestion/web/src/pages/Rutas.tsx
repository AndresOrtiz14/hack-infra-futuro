import { useMemo, useState } from 'react'
import { rutasApi, type EnvasesDeCliente, type ParadaRuta, type Ruta } from '../api/rutas'
import { pedidosApi, type ItemPedido, type Pedido } from '../api/pedidos'
import { clientesApi, type Cliente } from '../api/clientes'
import { promocionesApi, type Promocion } from '../api/promociones'
import { productosApi, type Producto } from '../api/productos'
import { useAuth } from '../lib/auth'
import { useFetch } from '../lib/useFetch'
import { toast } from '../lib/toast'
import { clp, hoyLocal, nombreMedio } from '../lib/format'
import {
  cobroEnLaPuerta,
  devolucionesParaMarcar,
  hayDevoluciones,
  renglonesDevolvibles,
  type DevueltoPorItem,
} from '../lib/devolucion-en-la-puerta'
import { AvisoConsolidado } from '../components/SelectorSucursal'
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

const ESTADO_PARADA: Record<ParadaRuta['estado'], { label: string; tone: 'green' | 'gray' | 'red' }> = {
  por_entregar: { label: 'por entregar', tone: 'gray' },
  entregada: { label: 'entregada', tone: 'green' },
  no_estaba: { label: 'no estaba', tone: 'red' },
  rechazo: { label: 'rechazó', tone: 'red' },
}

/**
 * La hoja de ruta del camión.
 *
 * Las dos cosas que el sistema anterior no sabía representar y que son la mitad
 * del día del repartidor: que una entrega puede FALLAR, y que al cerrar el día
 * lo que no se entregó volvió al depósito.
 */
export function Rutas() {
  const [dia, setDia] = useState(hoyLocal())
  const rutasQ = useFetch<Ruta[]>(() => rutasApi.delDia(dia), [dia])
  const pedidosQ = useFetch<Pedido[]>(() => pedidosApi.pendientes())
  const clientesQ = useFetch<Cliente[]>(() => clientesApi.listar())
  const [armando, setArmando] = useState(false)
  /** La parada que se está entregando, mientras se anota cuánto cobró. */
  const [cobrando, setCobrando] = useState<{ ruta: Ruta; parada: ParadaRuta } | null>(null)
  /** La ruta que está rindiendo al volver el camión. */
  const [rindiendo, setRindiendo] = useState<Ruta | null>(null)
  // LAS PROMOCIONES QUE LLEVA LA BOLETA DEL REPARTO (revisión del 28-11): para
  // que "Poner $X" sugiera lo que va a decir la boleta y no el total de lista.
  // Las vigentes las lee cualquiera que venda. Sin el módulo, no hay.
  const { config } = useAuth()
  const conPromociones = (config?.modulosActivos ?? []).includes('promociones')
  const promosQ = useFetch<Promocion[]>(
    () => (conPromociones ? promocionesApi.vigentes().catch(() => []) : Promise.resolve([])),
    [conPromociones],
  )
  const promociones = promosQ.data ?? []
  // La categoría de cada producto, solo si hay una promo de categoría entera.
  const conCategoria = promociones.some((p) => p.vigente && (p.categoria ?? null) !== null)
  const productosQ = useFetch<Producto[]>(
    () => (conCategoria ? productosApi.listar().catch(() => []) : Promise.resolve([])),
    [conCategoria],
  )
  const categoriaDe = useMemo(() => {
    const mapa = new Map((productosQ.data ?? []).map((p) => [p.id, p.categoria ?? null]))
    return (id: string) => mapa.get(id)
  }, [productosQ.data])

  const nombreCliente = useMemo(() => {
    const clientePorPedido = new Map((pedidosQ.data ?? []).map((p) => [p.id, p.clienteId]))
    const nombrePorCliente = new Map((clientesQ.data ?? []).map((c) => [c.id, c.nombre]))
    return (pedidoId: string) =>
      nombrePorCliente.get(clientePorPedido.get(pedidoId) ?? '') ?? 'Cliente'
  }, [pedidosQ.data, clientesQ.data])

  /**
   * Lo que lleva cada pedido, sacado de la lista que esta pantalla YA pidió.
   *
   * No se pide el pedido de nuevo: ya está en la lista. Hasta el 24-10-2026
   * Rutas era su propio módulo y al repartidor que solo tenía ese le habría
   * llegado un 403; desde entonces es "Pedidos y reparto", un solo módulo.
   */
  const itemsDelPedido = useMemo(() => {
    const map = new Map((pedidosQ.data ?? []).map((p) => [p.id, p.items]))
    return (pedidoId: string) => map.get(pedidoId) ?? []
  }, [pedidosQ.data])

  async function accion(fn: () => Promise<unknown>, mensaje: string) {
    try {
      await fn()
      toast(mensaje)
      rutasQ.reload()
      pedidosQ.reload()
    } catch (e) {
      toast(e instanceof Error ? e.message : 'No se pudo', 'error')
    }
  }

  const rutas = rutasQ.data ?? []

  return (
    <div>
      <PageHeader
        title="Rutas de reparto"
        subtitle="Qué lleva cada camión, en qué orden, y cómo terminó cada entrega."
        action={
          <Button
            onClick={() => setArmando(true)}
            disabled={(pedidosQ.data ?? []).length === 0}
          >
            + Armar ruta
          </Button>
        }
      />

      <AvisoConsolidado accion="armar una ruta" />

      <Card className="mb-4 p-4">
        <label className="flex items-center gap-2 text-sm text-gris">
          <span>Día</span>
          <Input type="date" value={dia} onChange={(e) => setDia(e.target.value)} />
        </label>
      </Card>

      {rutasQ.loading && <Loading />}
      {rutasQ.error !== null && <ErrorBox message={rutasQ.error} />}
      {rutasQ.data !== null && rutas.length === 0 && (
        <EmptyState message="No hay rutas armadas para ese día." />
      )}

      <div className="space-y-4">
        {rutas.map((ruta) => (
          <Card key={ruta.id} className="p-5">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-semibold">{ruta.nombre}</h2>
                <div className="text-xs text-gris">
                  {ruta.pendientes === 0
                    ? 'Todas las paradas hechas'
                    : `${ruta.pendientes} por entregar`}
                </div>
              </div>
              <div className="flex items-center gap-2">
                {/* LO QUE TRAE EL CAMIÓN. Mientras está afuera esa plata NO
                    está en la caja: está en el bolsillo del repartidor. */}
                {ruta.totalCobrado > 0 && (
                  <span className="text-sm text-gris">
                    trae <span className="font-mono tabular-nums font-medium text-tinta">{clp(ruta.totalCobrado)}</span>
                  </span>
                )}
                <Badge tone={ruta.estado === 'cerrada' ? 'gray' : 'green'}>
                  {ruta.estado === 'en_calle' ? 'en calle' : ruta.estado}
                </Badge>
                {/* EL CAMIÓN CARGA Y SALE. Con el circuito de guías, acá es
                    donde la mercadería deja el depósito de verdad. */}
                {ruta.estado === 'armada' && (
                  <Button
                    variant="ghost"
                    onClick={() => void accion(() => rutasApi.salir(ruta.id), 'El camión salió')}
                  >
                    Salió el camión
                  </Button>
                )}
                {ruta.estado !== 'cerrada' && (
                  <Button variant="ghost" onClick={() => setRindiendo(ruta)}>
                    Cerrar y rendir
                  </Button>
                )}
              </div>
            </div>

            <div className="divide-y divide-linea">
              {ruta.paradas.map((parada) => (
                <div key={parada.pedidoId} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                  <div>
                    <div className="text-sm">
                      <span className="text-gris">{parada.orden}.</span>{' '}
                      {nombreCliente(parada.pedidoId)}
                    </div>
                    {parada.notas !== null && (
                      <div className="text-xs text-gris">{parada.notas}</div>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    {parada.cobrado !== null && (
                      <span className="font-mono tabular-nums text-sm text-acento">{clp(parada.cobrado)}</span>
                    )}
                    <Badge tone={ESTADO_PARADA[parada.estado].tone}>
                      {ESTADO_PARADA[parada.estado].label}
                    </Badge>
                    {ruta.estado !== 'cerrada' && parada.estado === 'por_entregar' && (
                      <>
                        {/* EL COBRO EN LA PUERTA. Es el momento del rubro: sin
                            esto la plata del día viajaba en un cuaderno. */}
                        <Button
                          variant="ghost"
                          onClick={() => setCobrando({ ruta, parada })}
                        >
                          Entregada
                        </Button>
                        <Button
                          variant="ghost"
                          onClick={() => {
                            const notas = prompt('¿Qué pasó?') ?? ''
                            void accion(
                              () =>
                                rutasApi.marcar(ruta.id, parada.pedidoId, 'no_estaba', { notas }),
                              'Parada anotada',
                            )
                          }}
                        >
                          No estaba
                        </Button>
                        {/* NO LO QUISO. Pasa todos los días en el reparto y
                            antes había que anotarlo como "no estaba", que es
                            otra cosa: el cliente estaba y no se quedó nada. */}
                        <Button
                          variant="ghost"
                          onClick={() => {
                            const notas = prompt('¿Por qué lo rechazó?') ?? ''
                            void accion(
                              () => rutasApi.marcar(ruta.id, parada.pedidoId, 'rechazo', { notas }),
                              'Rechazo anotado',
                            )
                          }}
                        >
                          Rechazó
                        </Button>
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </Card>
        ))}
      </div>

      <EnvasesEnLaCalle />

      {cobrando !== null && (
        <CobrarEnLaPuerta
          items={itemsDelPedido(cobrando.parada.pedidoId)}
          promociones={promociones}
          categoriaDe={categoriaDe}
          onClose={() => setCobrando(null)}
          onMarcada={async (extra) => {
            await rutasApi.marcar(cobrando.ruta.id, cobrando.parada.pedidoId, 'entregada', extra)
            setCobrando(null)
            rutasQ.reload()
          }}
        />
      )}

      {rindiendo !== null && (
        <RendirRuta
          ruta={rindiendo}
          onClose={() => setRindiendo(null)}
          onCerrada={() => {
            setRindiendo(null)
            rutasQ.reload()
          }}
        />
      )}

      {armando && (
        <FormularioRuta
          dia={dia}
          pedidos={pedidosQ.data ?? []}
          nombreCliente={nombreCliente}
          onClose={() => setArmando(false)}
          onArmada={() => {
            setArmando(false)
            rutasQ.reload()
          }}
        />
      )}
    </div>
  )
}

function FormularioRuta({
  dia,
  pedidos,
  nombreCliente,
  onClose,
  onArmada,
}: {
  dia: string
  pedidos: Pedido[]
  nombreCliente: (pedidoId: string) => string
  onClose: () => void
  onArmada: () => void
}) {
  const [nombre, setNombre] = useState('')
  // El ORDEN de este arreglo es el orden de las paradas: se van agregando en el
  // orden en que el que conoce el barrio los quiere entregar.
  const [elegidos, setElegidos] = useState<string[]>([])
  const [error, setError] = useState<string | null>(null)
  const [guardando, setGuardando] = useState(false)

  function alternar(pedidoId: string) {
    setElegidos((prev) =>
      prev.includes(pedidoId) ? prev.filter((id) => id !== pedidoId) : [...prev, pedidoId],
    )
  }

  async function guardar() {
    setGuardando(true)
    setError(null)
    try {
      await rutasApi.armar({ nombre: nombre.trim(), fecha: dia, pedidoIds: elegidos })
      toast('Ruta armada')
      onArmada()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo armar')
    } finally {
      setGuardando(false)
    }
  }

  return (
    <Modal open onClose={onClose} title="Armar una ruta">
      <div className="space-y-3">
        <Field label="Nombre de la ruta">
          <Input
            value={nombre}
            onChange={(e) => setNombre(e.target.value)}
            placeholder="Zona sur · camión 1"
            autoFocus
          />
        </Field>

        <div>
          <div className="mb-1 text-sm font-medium">Pedidos</div>
          <p className="mb-2 text-xs text-gris">
            Se entregan en el orden en que los marques. El primero que marques es la primera parada.
          </p>
          <div className="max-h-64 divide-y divide-linea overflow-y-auto rounded-lg border border-linea">
            {pedidos.map((p) => {
              const posicion = elegidos.indexOf(p.id)
              return (
                <label key={p.id} className="flex cursor-pointer items-center gap-3 px-3 py-2">
                  <input
                    type="checkbox"
                    checked={posicion >= 0}
                    onChange={() => alternar(p.id)}
                  />
                  <span className="flex-1 text-sm">
                    {posicion >= 0 && <span className="text-acento">{posicion + 1}. </span>}
                    {nombreCliente(p.id)}
                    <span className="text-xs text-gris">
                      {' '}
                      · {p.items.map((i) => `${i.cantidad} ${i.descripcion}`).join(', ')}
                    </span>
                  </span>
                </label>
              )
            })}
          </div>
        </div>

        {error !== null && <ErrorBox message={error} />}
        <div className="flex justify-end gap-2 pt-1">
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button
            onClick={() => void guardar()}
            disabled={guardando || nombre.trim() === '' || elegidos.length === 0}
          >
            {guardando ? 'Armando' : `Armar con ${elegidos.length}`}
          </Button>
        </div>
      </div>
    </Modal>
  )
}

/**
 * EL COBRO EN LA PUERTA.
 *
 * Es el momento que define al rubro: el repartidor entrega y cobra ahí mismo.
 * Sin esto, la ruta decía "entregado" y la plata del día viajaba en un cuaderno
 * al lado del camión.
 *
 * Se puede entregar SIN cobrar, y no es un caso raro: media distribuidora
 * entrega y cobra a fin de mes. Por eso el monto arranca vacío y hay dos
 * botones distintos, en vez de un campo que obligue a poner cero.
 */
function CobrarEnLaPuerta({
  items,
  promociones,
  categoriaDe,
  onClose,
  onMarcada,
}: {
  /** Lo que lleva el pedido, de la lista que la pantalla ya tiene cargada. */
  items: ItemPedido[]
  /** Las que corren hoy: la boleta de la entrega sale con ellas. */
  promociones: Promocion[]
  categoriaDe: (productoId: string) => string | null | undefined
  onClose: () => void
  onMarcada: (extra?: {
    cobrado?: number
    medioPago?: string
    envasesDejados?: number
    envasesRecuperados?: number
    devoluciones?: Array<{ productoId: string; cantidad: number }>
  }) => Promise<void>
}) {
  const [monto, setMonto] = useState('')
  const [medioPago, setMedioPago] = useState('efectivo')
  const [guardando, setGuardando] = useState(false)
  /** Los cajones que deja y los vacíos que trae de vuelta. */
  const [dejados, setDejados] = useState('')
  const [recuperados, setRecuperados] = useState('')
  /** Lo que el cliente NO se quedó, por renglón del pedido. */
  const [devuelto, setDevuelto] = useState<DevueltoPorItem>({})
  const devolvibles = renglonesDevolvibles(items)
  const { aCobrar, rebaja } = cobroEnLaPuerta(items, devuelto, promociones, categoriaDe)
  const devoluciones = devolucionesParaMarcar(items, devuelto)

  async function marcar(conCobro: boolean) {
    const cobrado = Math.round(Number(monto))
    if (conCobro && (!Number.isFinite(cobrado) || cobrado <= 0)) {
      toast('Pon cuánto te pagó', 'error')
      return
    }
    setGuardando(true)
    const envases =
      dejados !== '' || recuperados !== ''
        ? { envasesDejados: Number(dejados) || 0, envasesRecuperados: Number(recuperados) || 0 }
        : {}
    const loQueVolvio = devoluciones.length > 0 ? { devoluciones } : {}
    try {
      await onMarcada(
        conCobro
          ? { cobrado, medioPago, ...envases, ...loQueVolvio }
          : { ...envases, ...loQueVolvio },
      )
      toast(conCobro ? `Entregada y cobrada ${clp(cobrado)}` : 'Entregada, quedó fiada')
    } catch (err) {
      toast(err instanceof Error ? err.message : 'No se pudo marcar', 'error')
      setGuardando(false)
    }
  }

  return (
    <Modal open onClose={onClose} title="Entrega">
      <div className="space-y-4">
        {/* LO QUE NO SE QUEDÓ. El almacén pidió 20 y se queda con 15: sin
            anotarlo, se le boleteaban los 20 y el stock quedaba mintiendo. */}
        {devolvibles.length > 0 && (
          <div className="rounded-lg border border-linea p-3">
            <div className="mb-1 text-sm font-medium">¿Volvió algo en el camión?</div>
            <p className="mb-2 text-xs text-grisclaro">
              Lo que anotes acá se descuenta de lo que se le factura y vuelve al stock.
            </p>
            <div className="space-y-2">
              {devolvibles.map((item) => (
                <div key={item.id} className="flex items-center justify-between gap-2 text-sm">
                  <span className="min-w-0 flex-1 truncate">
                    {item.descripcion}
                    <span className="text-gris"> · llevó {item.cantidad}</span>
                  </span>
                  <Input
                    type="number"
                    min={0}
                    max={item.cantidad}
                    value={devuelto[item.id] ?? ''}
                    onChange={(e) => setDevuelto((prev) => ({ ...prev, [item.id]: e.target.value }))}
                    placeholder="0"
                    className="w-24 text-right font-mono tabular-nums"
                  />
                </div>
              ))}
            </div>
          </div>
        )}

        <Field label="Cuánto te pagó">
          <Input
            autoFocus
            type="number"
            min={1}
            value={monto}
            onChange={(e) => setMonto(e.target.value)}
            placeholder="0"
            className="text-right font-mono tabular-nums"
          />
        </Field>
        {items.length > 0 && (
          <p className="text-xs text-gris">
            {hayDevoluciones(items, devuelto)
              ? `Con lo que volvió${rebaja > 0 ? ' y la promoción' : ''}, le corresponde cobrar ${clp(aCobrar)}.`
              : rebaja > 0
                ? `Con la promoción, el pedido es de ${clp(aCobrar)}.`
                : `El pedido es de ${clp(aCobrar)}.`}{' '}
            <button
              type="button"
              className="font-medium text-acento underline"
              onClick={() => setMonto(String(aCobrar))}
            >
              Poner {clp(aCobrar)}
            </button>
          </p>
        )}
        <Field label="Con qué">
          <Select value={medioPago} onChange={(e) => setMedioPago(e.target.value)}>
            <option value="efectivo">Efectivo</option>
            <option value="transferencia">Transferencia</option>
            <option value="cheque">Cheque</option>
            <option value="debito">Débito</option>
          </Select>
        </Field>
        {/* LOS CAJONES QUE VIAJAN. El saldo de cada cliente se llevaba en una
            libreta que nadie cuadra, y todos los años se perdían unos cuantos. */}
        <div className="grid grid-cols-2 gap-3">
          <Field label="Cajones que dejaste">
            <Input
              type="number"
              min={0}
              value={dejados}
              onChange={(e) => setDejados(e.target.value)}
              placeholder="0"
              className="text-right font-mono tabular-nums"
            />
          </Field>
          <Field label="Vacíos que trajiste">
            <Input
              type="number"
              min={0}
              value={recuperados}
              onChange={(e) => setRecuperados(e.target.value)}
              placeholder="0"
              className="text-right font-mono tabular-nums"
            />
          </Field>
        </div>
        <p className="text-xs text-grisclaro">
          La plata queda anotada en la ruta y entra a la caja recién cuando el camión vuelve y
          rinde: hasta entonces está en el bolsillo del repartidor.
        </p>
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button variant="ghost" disabled={guardando} onClick={() => void marcar(false)}>
            Quedó fiada
          </Button>
          <Button disabled={guardando} onClick={() => void marcar(true)}>
            Entregada y cobrada
          </Button>
        </div>
      </div>
    </Modal>
  )
}

/**
 * VUELVE EL CAMIÓN Y RINDE.
 *
 * Muestra lo que trae separado por medio de pago, que es contra lo que se
 * cuenta: el efectivo con la mano y la transferencia en el banco. Al confirmar,
 * cada medio entra a SU cuenta (el backend la resuelve, C1): el efectivo al
 * cajón, la tarjeta a "Transbank por cobrar", la transferencia al banco.
 */
function RendirRuta({
  ruta,
  onClose,
  onCerrada,
}: {
  ruta: Ruta
  onClose: () => void
  onCerrada: () => void
}) {
  const [guardando, setGuardando] = useState(false)
  /**
   * LO DEVUELTO VA A MERMA (29-11-2026). El servidor ya lo aceptaba, pero la
   * pantalla nunca lo mandaba: el pan de ayer que volvía en el camión entraba
   * al stock como fresco. Solo con guía, que es donde esa mercadería salió del
   * depósito; al entregar, nunca salió.
   */
  const { config } = useAuth()
  const conGuia = config?.circuitoDespacho === 'con_guia'
  const [aMerma, setAMerma] = useState(false)

  const pendientes = ruta.paradas.filter((p) => p.estado === 'por_entregar').length

  async function cerrar() {
    setGuardando(true)
    try {
      const rendicion = await rutasApi.cerrar(ruta.id, undefined, conGuia && aMerma)
      toast(
        rendicion.total > 0
          ? `Rendido: ${clp(rendicion.total)} entraron a la caja`
          : 'Ruta cerrada',
      )
      onCerrada()
    } catch (err) {
      toast(err instanceof Error ? err.message : 'No se pudo cerrar', 'error')
      setGuardando(false)
    }
  }

  return (
    <Modal open onClose={onClose} title={`Rendir ${ruta.nombre}`}>
      <div className="space-y-4">
        {ruta.cobradoPorMedio.length === 0 ? (
          <p className="text-sm text-gris">Esta ruta no trae plata: no se cobró en ninguna parada.</p>
        ) : (
          <div className="rounded-lg border border-linea">
            {ruta.cobradoPorMedio.map((m) => (
              <div
                key={m.medioPago}
                className="flex items-baseline justify-between border-b border-linea px-3 py-2 text-sm last:border-0"
              >
                {/* Con el nombre de siempre ("Débito", no "Debito" a punta de mayúscula). */}
                <span>{nombreMedio(m.medioPago)}</span>
                <span className="font-mono tabular-nums font-medium">{clp(m.monto)}</span>
              </div>
            ))}
            <div className="flex items-baseline justify-between bg-bgsoft px-3 py-2">
              <span className="font-medium">Total</span>
              <span className="font-mono tabular-nums text-lg font-medium">{clp(ruta.totalCobrado)}</span>
            </div>
          </div>
        )}

        {conGuia && (
          <label className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              className="mt-0.5"
              checked={aMerma}
              onChange={(e) => setAMerma(e.target.checked)}
            />
            <span>
              Lo que devolvieron en la puerta va a merma
              <span className="block text-xs text-gris">
                Márcalo si ya no se vende, como el pan de ayer. Si no, vuelve al estante. Los pedidos que no se
                entregaron vuelven al estante igual.
              </span>
            </span>
          </label>
        )}

        {pendientes > 0 && (
          <p className="rounded-lg bg-alertabg px-3 py-2 text-xs text-alerta">
            {pendientes === 1 ? 'Queda 1 parada' : `Quedan ${pendientes} paradas`} sin marcar. Al
            cerrar quedan como no entregadas: esa mercadería volvió en el camión.
          </p>
        )}

        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button disabled={guardando} onClick={() => void cerrar()}>
            {guardando ? 'Cerrando' : 'Cerrar y rendir'}
          </Button>
        </div>
      </div>
    </Modal>
  )
}

/**
 * CUÁNTOS CAJONES HAY EN LA CALLE Y EN PODER DE QUIÉN.
 *
 * El saldo de envases de cada cliente se llevaba en una libreta que nadie
 * cuadra, y todos los años se pierden unos cuantos sin que nadie sepa dónde
 * quedaron. Cuenta todo el historial y no un período: un cajón que se dejó en
 * marzo sigue afuera en agosto.
 */
function EnvasesEnLaCalle() {
  const { data } = useFetch<EnvasesDeCliente[]>(() => rutasApi.envases())
  const filas = (data ?? []).filter((f) => f.enSuPoder !== 0)
  if (filas.length === 0) return null

  const total = filas.reduce((suma, f) => suma + f.enSuPoder, 0)

  return (
    <Card className="mt-4 p-5">
      <h2 className="mb-1 font-semibold">Envases en la calle</h2>
      <p className="mb-3 text-xs text-gris">
        Cajones y sifones que están en poder de un cliente. Son {total} en total.
      </p>
      <div className="divide-y divide-linea">
        {filas.map((f) => (
          <div key={f.clienteId} className="flex items-baseline justify-between py-2 text-sm">
            <span>{f.nombre}</span>
            <span className="font-mono tabular-nums">
              {f.enSuPoder > 0 ? f.enSuPoder : `${f.enSuPoder} (devolvió de más)`}
            </span>
          </div>
        ))}
      </div>
    </Card>
  )
}
