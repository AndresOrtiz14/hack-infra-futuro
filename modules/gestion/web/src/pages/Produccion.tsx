import { useMemo, useState } from 'react'
import { produccionApi, type ProduccionDeProducto } from '../api/inventario'
import { productosApi, type Producto } from '../api/productos'
import { useFetch } from '../lib/useFetch'
import { buscadorDe, camposDeProducto } from '../lib/buscar'
import { toast } from '../lib/toast'
import { cantidad, hoyLocal } from '../lib/format'
import { loQueSeHornea, notaDeLoPerdido, totalEscrito, totalesPorUnidad } from '../lib/cierre-de-produccion'
import { AvisoConsolidado } from '../components/SelectorSucursal'
import { Button, Card, EmptyState, ErrorBox, Input, Loading, PageHeader } from '../components/ui'

/**
 * El día del panadero: anota lo que hiciste y mira cómo cerró.
 *
 * Arriba se carga la horneada (todos los productos de una, como se trabaja de
 * verdad). Abajo, el cierre: **produjiste, vendiste, se perdió**. Ese cierre es
 * todo el punto del módulo — producir 100 y tirar 30 dos semanas seguidas es la
 * señal de que hay que amasar 80, y sin verlo junto nadie lo nota.
 */
/**
 * Una clave por carga. `crypto.randomUUID` donde exista (todo navegador
 * moderno en https o localhost) y una combinación de reloj y azar donde no: lo
 * único que se necesita es que dos cargas distintas no la compartan. Espejo de
 * `nuevaClaveDeCobro` del POS.
 */
function nuevaClaveDeCarga(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return `carga-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

export function Produccion() {
  const [dia, setDia] = useState(hoyLocal())
  const productosQ = useFetch<Producto[]>(() => productosApi.listar())
  const cierreQ = useFetch<ProduccionDeProducto[]>(
    () => produccionApi.delDia(`${dia}T00:00:00`, `${dia}T23:59:59.999`),
    [dia],
  )
  const [cantidades, setCantidades] = useState<Record<string, string>>({})
  const [q, setQ] = useState('')
  const [guardando, setGuardando] = useState(false)
  /** Lo que no se pudo anotar en la última carga, con el nombre del producto y el motivo. */
  const [fallidos, setFallidos] = useState<Array<{ nombre: string; motivo: string }>>([])
  // LA IDENTIDAD DE ESTA CARGA, generada acá y no en el servidor: es lo que
  // hace que el doble toque (o el reintento cuando vuelve el wifi) anote la
  // horneada UNA vez en vez de dos, y con ella los insumos que la receta
  // descuenta. Se renueva cuando el panadero toca una cantidad y después de
  // anotar: corregir la bandeja de 10 a 12 es otra carga y tiene que entrar.
  const [claveDeCarga, setClaveDeCarga] = useState(nuevaClaveDeCarga)

  // SIN LOS INSUMOS (29-11-2026): la harina y la levadura de las recetas se
  // compran, no salen del horno. Si no se sabe cuáles son, se ofrece todo.
  const insumosQ = useFetch<string[]>(() => productosApi.insumos())
  const horneables = useMemo(
    () => loQueSeHornea(productosQ.data ?? [], insumosQ.data ?? []),
    [productosQ.data, insumosQ.data],
  )
  const buscador = useMemo(() => buscadorDe(horneables, camposDeProducto), [horneables])
  const productos = useMemo(() => horneables.filter(buscador.filtro(q)), [horneables, q, buscador])

  const aRegistrar = useMemo(
    () =>
      Object.entries(cantidades)
        .map(([productoId, valor]) => ({
          productoId,
          cantidad: Number(valor.replace(',', '.')),
        }))
        .filter((i) => Number.isFinite(i.cantidad) && i.cantidad > 0),
    [cantidades],
  )

  async function guardar() {
    setGuardando(true)
    try {
      const resultado = await produccionApi.registrar(aRegistrar, claveDeCarga)
      if (resultado.fallidos.length === 0) {
        // Lo que ya estaba se dice, no se disfraza de anotado: es el reintento
        // que el servidor reconoció, y el panadero tiene que saber que esas
        // unidades no se sumaron de nuevo.
        if (resultado.yaEstaban > 0 && resultado.registrados === 0) {
          toast('Esta horneada ya estaba anotada')
        } else {
          toast(
            resultado.registrados === 1 ? 'Producción anotada' : `${resultado.registrados} anotados`,
          )
        }
      } else {
        // QUÉ PRODUCTO FALLÓ Y POR QUÉ, y lo escrito de ese producto se queda.
        // Antes decía "2 con problema" y borraba todo: el panadero no sabía
        // cuáles volver a anotar ni qué arreglar.
        const nombres = new Map((productosQ.data ?? []).map((p) => [p.id, p.nombre]))
        setFallidos(
          resultado.fallidos.map((f) => ({ nombre: nombres.get(f.productoId) ?? 'Un producto', motivo: f.motivo })),
        )
        toast(
          `${resultado.registrados} anotados, ${resultado.fallidos.length} con problema: mira abajo cuáles`,
          'error',
        )
      }
      const quedan = new Set(resultado.fallidos.map((f) => f.productoId))
      setCantidades((actuales) => Object.fromEntries(Object.entries(actuales).filter(([id]) => quedan.has(id))))
      if (resultado.fallidos.length === 0) setFallidos([])
      setClaveDeCarga(nuevaClaveDeCarga())
      cierreQ.reload()
    } catch (e) {
      toast(e instanceof Error ? e.message : 'No se pudo anotar', 'error')
    } finally {
      setGuardando(false)
    }
  }

  const cierre = cierreQ.data ?? []
  // Por unidad: sumar kilos de pan con tortas daba un número que no era nada.
  // El porcentaje de lo que se tiró es el número que decide cuánto amasar
  // mañana. Sobre lo PRODUCIDO, no sobre lo vendido: es lo que se perdió del
  // trabajo hecho.
  const totales = totalesPorUnidad(cierre)
  const perdioAlgo = totales.some((t) => t.perdido > 0)

  return (
    <div>
      <PageHeader
        title="Producción del día"
        subtitle="Anota lo que hiciste hoy y mira cómo cerró el día."
        action={
          <Button onClick={() => void guardar()} disabled={aRegistrar.length === 0 || guardando}>
            {guardando
              ? 'Anotando'
              : aRegistrar.length === 0
                ? 'Anotar producción'
                : `Anotar ${aRegistrar.length}`}
          </Button>
        }
      />

      <AvisoConsolidado accion="anotar la producción" />

      {fallidos.length > 0 && (
        <Card className="mb-4 p-4">
          <div role="alert" className="text-sm">
            <div className="font-semibold text-error">
              {fallidos.length === 1 ? 'Un producto no se anotó' : `${fallidos.length} productos no se anotaron`}
            </div>
            <ul className="mt-1 space-y-0.5 text-tinta">
              {fallidos.map((f) => (
                <li key={`${f.nombre}-${f.motivo}`}>
                  <span className="font-medium">{f.nombre}</span>: {f.motivo}
                </li>
              ))}
            </ul>
            <p className="mt-1 text-xs text-gris">Lo que escribiste de esos productos sigue abajo: corrige y vuelve a anotar.</p>
          </div>
        </Card>
      )}

      <Card className="mb-4 p-4">
        <div className="mb-3 flex flex-wrap items-end gap-3">
          <Input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Buscar un producto"
            className="max-w-xs"
          />
        </div>
        {productosQ.loading && <Loading />}
        {productos.length === 0 && !productosQ.loading && (
          <EmptyState message="No tienes productos activos." />
        )}
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {productos.map((p) => (
            <label key={p.id} className="flex items-center gap-2 rounded-lg border border-linea px-3 py-2">
              <span className="min-w-0 flex-1 truncate text-sm">{p.nombre}</span>
              <Input
                value={cantidades[p.id] ?? ''}
                onChange={(e) => {
                  setCantidades((prev) => ({ ...prev, [p.id]: e.target.value }))
                  // Corregir una cantidad es otra carga: con la clave vieja el
                  // servidor la descartaría como "ya estaba" y la corrección
                  // no entraría nunca.
                  setClaveDeCarga(nuevaClaveDeCarga())
                }}
                inputMode="decimal"
                placeholder="0"
                className="w-20 text-right font-mono tabular-nums"
                aria-label={`Cuánto hiciste de ${p.nombre}`}
              />
            </label>
          ))}
        </div>
      </Card>

      <Card className="p-5">
        <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
          <h2 className="font-semibold">Cómo cerró el día</h2>
          <label className="flex items-center gap-2 text-sm text-gris">
            <span>Día</span>
            <Input type="date" value={dia} onChange={(e) => setDia(e.target.value)} />
          </label>
        </div>

        {cierreQ.loading && <Loading />}
        {cierreQ.error !== null && <ErrorBox message={cierreQ.error} />}

        {cierre.length === 0 && !cierreQ.loading && (
          <p className="text-sm text-gris">No anotaste producción ese día.</p>
        )}

        {cierre.length > 0 && (
          <>
            <div className="mb-4 grid grid-cols-3 gap-4">
              <Dato titulo="Produjiste" valor={totalEscrito(totales, 'producido')} />
              <Dato titulo="Vendiste" valor={totalEscrito(totales, 'vendido')} />
              {/* "Merma", la palabra del botón de Stock: es justo lo que se
                  anota ahí (y lo vencido que se da de baja), y con otra palabra
                  acá parecían dos cuentas distintas. */}
              <Dato
                titulo="Merma"
                valor={totalEscrito(totales, 'perdido')}
                nota={notaDeLoPerdido(totales)}
                alerta={perdioAlgo}
              />
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="border-b border-linea bg-bgsoft/70 text-left text-xs font-medium uppercase tracking-[0.06em] text-grisclaro">
                  <tr>
                    <th className="py-2 font-medium">Producto</th>
                    <th className="py-2 text-right font-medium">Hiciste</th>
                    <th className="py-2 text-right font-medium">Vendiste</th>
                    <th className="py-2 text-right font-medium">Merma</th>
                    <th className="py-2 text-right font-medium">Queda</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-linea">
                  {cierre.map((f) => (
                    <tr key={f.productoId}>
                      <td className="py-2">
                        {f.nombre}
                        {f.unidad.trim() !== '' && (
                          <span className="text-xs text-gris"> · {f.unidad}</span>
                        )}
                      </td>
                      <td className="py-2 text-right font-mono tabular-nums">{cantidad(f.producido)}</td>
                      <td className="py-2 text-right font-mono tabular-nums">{cantidad(f.vendido)}</td>
                      <td className={`py-2 text-right font-mono tabular-nums ${f.perdido > 0 ? 'text-error' : ''}`}>
                        {cantidad(f.perdido)}
                      </td>
                      <td className="py-2 text-right font-mono tabular-nums text-gris">{cantidad(f.enStock)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </Card>
    </div>
  )
}

function Dato({
  titulo,
  valor,
  nota,
  alerta = false,
}: {
  titulo: string
  valor: string
  nota?: string
  alerta?: boolean
}) {
  return (
    <div>
      <div className="text-sm text-gris">{titulo}</div>
      <div className={`font-mono tabular-nums text-xl font-medium sm:text-2xl ${alerta ? 'text-error' : ''}`}>{valor}</div>
      {nota !== undefined && <div className="mt-0.5 text-xs text-gris">{nota}</div>}
    </div>
  )
}
