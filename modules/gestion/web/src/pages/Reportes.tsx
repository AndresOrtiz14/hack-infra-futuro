import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  reportesApi,
  type ReporteVentas,
  type ComisionDeVendedor,
  type RotacionPorMarca,
  type VentasPorProducto,
} from '../api/reportes'
import { MermaDelPeriodo } from '../components/Merma'
import { useAuth } from '../lib/auth'
import { puedeVer, puedeVerLaRuta } from '../lib/permisos'
import { puedeVerLoQueQuedo, SIN_GASTOS_NO_SE_RESTAN } from '../lib/tarjetas-del-resumen'
import { useFetch } from '../lib/useFetch'
import { cantidad, clp, fechaCorta, hoyLocal, porcentaje } from '../lib/format'
import { diasDelPeriodo } from '../lib/dia-a-dia'
import { EL_MARGEN_ES_SIN_IVA, loQueDeja, margenSobreElCosto } from '../lib/que-deja'
import { margenConLoQueDeja } from '../lib/margen-del-producto'
import { productosApi, type Producto } from '../api/productos'
import { GraficoDeBarras } from '../components/graficos'
import { descargarCsv } from '../lib/exportar'
import { EN_LAS_BEBIDAS_EL_COSTO_LLEVA_EL_ILA } from '../lib/impuesto-a-las-bebidas'
import { avisoDeCorte } from '../lib/corte-del-reporte'
import { cifrasDeLoVendido } from '../lib/cifras-de-lo-vendido'
import { toast } from '../lib/toast'
import { gastosApi, type Gasto } from '../api/gastos'
import { conLoQueResta, GASTOS_SIN_IVA } from '../lib/iva-del-gasto'
import { useEsConsolidado, useSucursal } from '../lib/sucursal'
import { GENERAL_DEL_NEGOCIO, partirGastos, totalesPorLocal } from '../lib/gastos-y-notas-por-local'
import { Button, Card, EmptyState, ErrorBox, Field, Input, Loading, PageHeader } from '../components/ui'
import { limitesDelPeriodo } from '../lib/guias-del-periodo'
import { informesApi } from '../api/informes'
import { LoQueQuedo } from '../components/LoQueQuedo'

/** Los períodos que un comerciante pide de memoria, sin tener que elegir fechas. */
const ATAJOS = [
  { clave: 'mes', label: 'Este mes' },
  { clave: 'mesPasado', label: 'Mes pasado' },
  { clave: 'treinta', label: 'Últimos 30 días' },
] as const

type Atajo = (typeof ATAJOS)[number]['clave']

function rangoDe(atajo: Atajo): { desde: string; hasta: string } {
  const hoy = new Date()
  const iso = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  if (atajo === 'mes') {
    return { desde: iso(new Date(hoy.getFullYear(), hoy.getMonth(), 1)), hasta: hoyLocal() }
  }
  if (atajo === 'mesPasado') {
    const primero = new Date(hoy.getFullYear(), hoy.getMonth() - 1, 1)
    const ultimo = new Date(hoy.getFullYear(), hoy.getMonth(), 0)
    return { desde: iso(primero), hasta: iso(ultimo) }
  }
  const hace30 = new Date(hoy)
  hace30.setDate(hace30.getDate() - 30)
  return { desde: iso(hace30), hasta: hoyLocal() }
}

/**
 * Los números que el dueño mira para decidir.
 *
 * Todo se calcula en el backend y no acá: un mes son cientos de ventas con sus
 * líneas, y traerlas al navegador para sumarlas sería lento y obligaría a
 * paginar a mano.
 */
export function Reportes() {
  const [atajo, setAtajo] = useState<Atajo | null>('mes')
  const [rango, setRango] = useState(() => rangoDe('mes'))
  // Las ventas van por el día del negocio, con la hora en que termina.
  const { config } = useAuth()
  const finDelDia = config?.horaFinDelDia
  // La garantía de los cascos se dice aparte solo si el negocio usa Envases (#30).
  const usaEnvases = (config?.modulosActivos ?? []).includes('envases_retornables')
  const limites = limitesDelPeriodo(rango.desde, rango.hasta, finDelDia)

  const { data, loading, error } = useFetch<ReporteVentas>(
    // El día "hasta" se toma completo: sin el final del día, las ventas de esa
    // tarde quedaban fuera del propio período que el usuario pidió.
    () => reportesApi.ventas(limites.desde, limites.hasta),
    [limites.desde, limites.hasta],
  )

  const [bajando, setBajando] = useState(false)
  async function bajarTodo() {
    setBajando(true)
    try {
      await informesApi.reportesEnExcel(rango.desde, rango.hasta)
    } catch (e) {
      toast(e instanceof Error ? e.message : 'No se pudo bajar el Excel', 'error')
    } finally {
      setBajando(false)
    }
  }

  function usarAtajo(clave: Atajo) {
    setAtajo(clave)
    setRango(rangoDe(clave))
  }

  const totales = data?.totales ?? null
  // Lo vendido menos lo devuelto, como el Resumen y Mis ventas (28-11-2026).
  const cifras = totales !== null ? cifrasDeLoVendido(totales) : null

  return (
    <div>
      <PageHeader
        title="Reportes"
        subtitle="Cuánto vendiste, qué se vendió y cuánto dejó. Del local en el que estás, o de todos tus locales juntos si arriba eliges verlos todos."
      />

      <Card className="mb-4 p-4">
        <div data-recorrido="reportes-periodo" data-ph-capture-attribute-elemento="reportes-periodo" className="flex flex-wrap items-end gap-3">
          <div className="flex flex-wrap gap-2">
            {ATAJOS.map((a) => (
              <Button
                key={a.clave}
                variant={atajo === a.clave ? 'primary' : 'ghost'}
                onClick={() => usarAtajo(a.clave)}
                // En el celular "Este mes" se partía en dos líneas adentro del botón.
                className="whitespace-nowrap"
              >
                {a.label}
              </Button>
            ))}
          </div>
          <Field label="Desde">
            <Input
              type="date"
              value={rango.desde}
              onChange={(e) => {
                setAtajo(null)
                setRango((r) => ({ ...r, desde: e.target.value }))
              }}
            />
          </Field>
          <Field label="Hasta">
            <Input
              type="date"
              value={rango.hasta}
              onChange={(e) => {
                setAtajo(null)
                setRango((r) => ({ ...r, hasta: e.target.value }))
              }}
            />
          </Field>
          {/* TODO REPORTES EN EXCEL, CON GRÁFICOS (19-10-2026): una hoja por tema,
              cada una con su gráfico al lado, del período elegido. */}
          <Button variant="ghost" className="ml-auto whitespace-nowrap" disabled={bajando} onClick={() => void bajarTodo()}>
            {bajando ? 'Armando el Excel...' : 'Bajar todo a Excel'}
          </Button>
        </div>
      </Card>

      {loading && <Loading />}
      {error !== null && <ErrorBox message={error} />}

      {totales !== null && (
        <>
          <div className="mb-4 grid grid-cols-2 gap-4 lg:grid-cols-4">
            <Indicador titulo="Vendido" valor={clp(cifras?.vendido ?? 0)} nota={cifras?.nota ?? ''} />
            <Indicador
              titulo="Documentos"
              valor={String(totales.documentos)}
              nota="boletas y facturas emitidas"
            />
            <Indicador titulo="Venta promedio" valor={clp(cifras?.promedio ?? 0)} nota="por documento" />
            <Indicador
              titulo="Devuelto"
              valor={clp(cifras?.devuelto ?? 0)}
              nota="notas de crédito del período"
              alerta={(cifras?.devuelto ?? 0) > 0}
            />
          </div>
          {usaEnvases && (cifras?.enGarantia ?? 0) !== 0 && (
            <p className="-mt-2 mb-4 text-sm text-gris">
              En garantía por cascos: <span className="font-mono tabular-nums">{clp(cifras?.enGarantia ?? 0)}</span>. No es
              venta: es dinero que le devuelves al cliente cuando trae el envase.
            </p>
          )}

          {data !== null && data.porLocal.length > 1 && (
            <Card className="mb-4 p-5">
              <h2 className="mb-3 font-semibold">Cuánto vendió cada local</h2>
              <div className="space-y-3">
                {data.porLocal.map((l) => (
                  <BarraLocal
                    key={l.sucursalId}
                    nombre={l.nombre}
                    total={l.total}
                    documentos={l.documentos}
                    maximo={Math.max(...data.porLocal.map((x) => x.total), 1)}
                  />
                ))}
              </div>
              <p className="mt-3 text-xs text-gris">
                Esta comparación siempre muestra todos los locales, aunque estés parado en uno.
              </p>
            </Card>
          )}

          <ResultadoDelPeriodo desde={rango.desde} hasta={rango.hasta} />

          <GastosDelPeriodo desde={rango.desde} hasta={rango.hasta} />

          {data !== null && (
            <TablaProductos
              filas={data.porProducto}
              // Cuántos hay EN TOTAL, no cuántos vinieron: con esto la tabla
              // puede decir que cortó en vez de hacerlo callada.
              total={data.productosDistintos}
              desde={limites.desde}
              hasta={limites.hasta}
            />
          )}

          {data !== null && data.porMarca.length > 0 && <TablaMarcas filas={data.porMarca} />}

          <TablaComisiones desde={limites.desde} hasta={limites.hasta} />

          {data !== null && data.porDia.length > 0 && (
            <Card className="mt-4 p-5">
              <h2 className="mb-3 font-semibold">Día a día</h2>
              {/* Con los días sin ventas en cero: un solo día vendido se dibujaba como
                  un bloque de lado a lado, y el día que no se vendió no aparecía. */}
              {(() => {
                const dias = diasDelPeriodo(rango.desde, rango.hasta, data.porDia)
                const hoy = hoyLocal()
                const mejor = data.porDia.reduce((a, b) => (b.total > a.total ? b : a))
                return (
                  <>
                    {/* El mejor día escrito arriba y no encima de la barra: con treinta
                        barras en un celular, el monto no cabía y salía "$…". */}
                    <p className="-mt-2 mb-3 text-xs text-gris">
                      El mejor día: {fechaCorta(mejor.dia)}, con{' '}
                      <span className="font-mono tabular-nums">{clp(mejor.total)}</span>
                    </p>
                    <GraficoDeBarras
                      datos={dias.map((d, i) => ({
                        label: fechaCorta(d.dia),
                        valor: d.total,
                        esActual: d.dia === hoy,
                        // Con muchos días, una fecha cada semana: todas juntas se pisan.
                        conLabel: dias.length <= 12 || i % 7 === 0 || i === dias.length - 1,
                      }))}
                    />
                  </>
                )
              })()}
            </Card>
          )}
        </>
      )}

      {totales !== null && totales.documentos === 0 && (
        <EmptyState message="No hay ventas emitidas en ese período." />
      )}

      <MermaDelPeriodo desde={rango.desde} hasta={rango.hasta} />

      <CaminoAlContador />
    </div>
  )
}

/**
 * Los libros del contador viven en su propia pantalla desde el 24-10-2026:
 * acá queda solo el camino, para el que los buscaba
 * donde estaban.
 */
function CaminoAlContador() {
  const { user, config } = useAuth()
  if (!puedeVerLaRuta(user, '/contador', config?.modulosActivos)) return null
  return (
    <p className="mt-4 text-sm text-gris">
      Los libros de compra y venta para tu contador están en{' '}
      <Link to="/contador" className="underline underline-offset-2 hover:text-tinta">
        Para el contador
      </Link>
      .
    </p>
  )
}

function Indicador({
  titulo,
  valor,
  nota,
  alerta = false,
}: {
  titulo: string
  valor: string
  nota: string
  alerta?: boolean
}) {
  return (
    <Card className="min-w-0 p-4">
      <div className="text-sm text-gris">{titulo}</div>
      <div className={`font-mono tabular-nums text-xl font-medium [overflow-wrap:anywhere] sm:text-2xl ${alerta ? 'text-error' : ''}`}>{valor}</div>
      <div className="mt-1 text-xs text-gris">{nota}</div>
    </Card>
  )
}

function BarraLocal({
  nombre,
  total,
  documentos,
  maximo,
}: {
  nombre: string
  total: number
  documentos: number
  maximo: number
}) {
  return (
    <div>
      <div className="flex items-baseline justify-between text-sm">
        <span>{nombre}</span>
        <span className="font-mono tabular-nums">{clp(total)}</span>
      </div>
      <div className="mt-1 h-2 w-full overflow-hidden rounded-full bg-bgsoft">
        <div className="h-full rounded-full bg-acento" style={{ width: `${(total / maximo) * 100}%` }} />
      </div>
      <div className="mt-0.5 text-xs text-gris">
        {documentos === 1 ? '1 documento' : `${documentos} documentos`}
      </div>
    </div>
  )
}

function TablaProductos({
  filas,
  total,
  desde,
  hasta,
}: {
  /** Los que más vendieron, ya cortados por el servidor. */
  filas: VentasPorProducto[]
  /** Cuántos productos distintos se vendieron. `undefined` en un servidor viejo. */
  total?: number
  desde: string
  hasta: string
}) {
  const [bajando, setBajando] = useState(false)
  const { user, config } = useAuth()
  const puedeCargarCostos = puedeVerLaRuta(user, '/productos', config?.modulosActivos)
  /**
   * "SIN COSTO" CON LA SALIDA AL LADO. Decía solo "sin costo" y el dueño no
   * sabía que el margen aparece apenas carga lo que le cuesta el producto, ni
   * dónde se carga. Lo que se vendió sin ficha (un monto libre) no tiene dónde
   * cargarlo, y al que no entra a Productos no se le ofrece una puerta cerrada.
   */
  const sinCosto = (productoId: string | null) =>
    productoId !== null && puedeCargarCostos ? (
      <>
        sin costo ·{' '}
        <Link to="/productos" className="font-sans text-acento underline">
          ponlo en Productos
        </Link>
      </>
    ) : (
      'sin costo'
    )
  // Por la unidad ("1,5 kg" de jamón y no "1.5", que se lee como mil quinientos)
  // y por el IVA: el reporte trae lo vendido pero no si el producto es exento, y
  // sin eso no se puede saber cuánto de esa plata es del negocio y cuánto del SII.
  const productosQ = useFetch<Producto[]>(() => productosApi.listar(true))
  const catalogo = useMemo(
    () => new Map((productosQ.data ?? []).map((p) => [p.id, p])),
    [productosQ.data],
  )
  const unidadDe = (id: string | null) => (id ? (catalogo.get(id)?.unidad ?? null) : null)
  /**
   * El margen de cada fila. Se saca del `useMemo` para poder aplicárselo TAMBIÉN
   * a las filas que se bajan al archivo, que son otras (todas) y no pasan por
   * la pantalla: si el Excel calculara el margen por su cuenta, el día que esta
   * cuenta cambie darían distinto sin que nadie se entere.
   */
  const conMargenDe = useMemo(
    () => (fs: VentasPorProducto[]) =>
      fs.map((f) => ({
        ...f,
        // Sin costo cargado no hay margen que mostrar. Poner 0 sería peor que
        // no decir nada: parecería que ese producto no deja nada.
        //
        // EL IVA NO ES GANANCIA. Acá se restaba el costo al precio CON IVA, y un
        // detergente de $2.205 con costo $1.235 aparecía dejando $970 cuando deja
        // $618. La cuenta es la de `lib/que-deja`, la misma de Productos, Precio
        // del día y Recetas. Lo vendido sin producto en el catálogo (una venta
        // escrita a mano) va como gravado, que es lo que era al cobrarla.
        //
        // EL NETO DE LA VENTA MANDA SOBRE LA TASA DE HOY. Cuando el servidor
        // manda `neto` (la suma de las líneas con la tasa que llevaban el día
        // que salieron), se usa ese y no se mira el catálogo: si no, corregir
        // un producto que estaba mal marcado como exento movería el margen de
        // todas sus ventas pasadas, y el mismo mes daría números distintos
        // según cuándo se mire el reporte.
        margen: loQueDeja({
          precio: f.vendido,
          neto: f.neto,
          costo: f.costo,
          tasaIva: (f.productoId ? catalogo.get(f.productoId)?.tasaIva : undefined) ?? '19',
        }),
        // El % sobre el costo, como en Productos (#163): "Margen" es lo mismo en las dos.
        margenPct: margenSobreElCosto({
          precio: f.vendido,
          neto: f.neto,
          costo: f.costo,
          tasaIva: (f.productoId ? catalogo.get(f.productoId)?.tasaIva : undefined) ?? '19',
        }),
      })),
    [catalogo],
  )
  const conMargen = useMemo(() => conMargenDe(filas), [filas, conMargenDe])
  /** Si alguna fila vino sin neto, el IVA de esa fila salió del catálogo de hoy. */
  const ivaDelCatalogoDeHoy = useMemo(
    () => filas.some((f) => (f.neto ?? null) === null),
    [filas],
  )

  const avisoDelCorte = avisoDeCorte(filas.length, total)

  /**
   * BAJA TODOS LOS PRODUCTOS, NO LOS 20 DE LA PANTALLA.
   *
   * Antes el archivo se armaba con `filas`, que son las que muestra la tabla:
   * el que lo abría para revisar un producto que no era de los más vendidos no
   * lo encontraba nunca, y ni la pantalla ni el archivo decían que faltaba el
   * resto. Se piden acá y no junto con el reporte porque son todas las filas y
   * casi siempre nadie las mira.
   *
   * Si el servidor todavía no tiene ese endpoint, baja lo que hay en pantalla
   * y lo avisa: un archivo cortado en silencio es justo lo que se está
   * arreglando.
   */
  async function bajarTodo() {
    if (bajando) return
    setBajando(true)
    try {
      let todas = filas
      try {
        todas = (await reportesApi.productosDelPeriodo(desde, hasta)).porProducto
      } catch {
        toast('No se pudieron traer todos los productos: el archivo lleva los que ves en pantalla.', 'error')
      }
      descargarCsv(
        'reporte-productos',
        [
          { encabezado: 'Producto', valor: (f: (typeof conMargen)[number]) => f.descripcion },
          { encabezado: 'Cantidad', valor: (f: (typeof conMargen)[number]) => f.cantidad },
          { encabezado: 'Vendido', valor: (f: (typeof conMargen)[number]) => f.vendido },
          {
            encabezado: 'Costo',
            valor: (f: (typeof conMargen)[number]) => f.costo ?? '',
          },
          {
            // EL ARCHIVO SE DEFIENDE SOLO. La nota al pie de la pantalla
            // no viaja adentro del CSV, y el contador que lo abre en Excel
            // tiene que saber por qué esta columna bajó respecto del mes
            // pasado: es el mismo margen, ahora sin el IVA.
            encabezado: 'Deja (sin IVA)',
            valor: (f: (typeof conMargen)[number]) => f.margen ?? '',
          },
          {
            // El mismo margen que en Productos: % sobre el costo (#163).
            encabezado: 'Margen %',
            valor: (f: (typeof conMargen)[number]) => f.margenPct ?? '',
          },
        ],
        conMargenDe(todas),
      )
    } finally {
      setBajando(false)
    }
  }

  if (filas.length === 0) return null

  return (
    <Card sinBorde className="overflow-x-auto">
      <div className="flex items-center justify-between px-4 pt-4">
        <h2 className="font-semibold">Lo más vendido</h2>
        <Button variant="ghost" disabled={bajando} onClick={bajarTodo}>
          {bajando ? 'Preparando...' : 'Bajar a Excel'}
        </Button>
      </div>
      {/* QUE LA TABLA DIGA QUE ESTÁ CORTADA. Mostraba 20 y se quedaba callada,
          así que el almacén que vende 300 cosas leía esas 20 como si fueran
          todas. El archivo sí los trae todos, y también hay que decirlo: si no,
          nadie tiene motivo para bajarlo. */}
      {avisoDelCorte !== null && <p className="px-4 pt-2 text-xs text-gris">{avisoDelCorte}</p>}
      {/* EN EL CELULAR, UNA FILA POR PRODUCTO CON TODO ADENTRO. La tabla cortaba
          el margen contra el borde y partía cada nombre en tres líneas. */}
      <ul className="mt-3 divide-y divide-linea border-t border-linea sm:hidden">
        {conMargen.map((f, i) => (
          <li key={f.productoId ?? `libre-${i}`} className="px-4 py-3">
            <div className="flex items-start justify-between gap-3">
              <span className="min-w-0">{f.descripcion}</span>
              <span className="shrink-0 font-mono tabular-nums">{clp(f.vendido)}</span>
            </div>
            <div className="mt-0.5 text-xs text-gris">
              <span className="font-mono tabular-nums">{cantidad(f.cantidad, unidadDe(f.productoId))}</span>
              {' · '}
              {f.margen === null ? (
                sinCosto(f.productoId)
              ) : (
                <>
                  margen <span className="font-mono tabular-nums">{margenConLoQueDeja(f.margenPct, f.margen)}</span>
                </>
              )}
            </div>
          </li>
        ))}
      </ul>
      <table className="mt-3 hidden w-full text-sm sm:table">
        <thead className="border-b border-linea bg-bgsoft/70 text-left text-xs font-medium uppercase tracking-[0.06em] text-grisclaro">
          <tr>
            <th className="px-4 py-3 font-medium">Producto</th>
            <th className="px-4 py-3 text-right font-medium">Cantidad</th>
            <th className="px-4 py-3 text-right font-medium">Vendido</th>
            <th className="px-4 py-3 text-right font-medium">Margen</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-linea">
          {conMargen.map((f, i) => (
            <tr key={f.productoId ?? `libre-${i}`} className="transition-colors hover:bg-bgsoft">
              <td className="px-4 py-3">{f.descripcion}</td>
              <td className="whitespace-nowrap px-4 py-3 text-right font-mono tabular-nums">
                {cantidad(f.cantidad, unidadDe(f.productoId))}
              </td>
              <td className="px-4 py-3 text-right font-mono tabular-nums">{clp(f.vendido)}</td>
              <td className="px-4 py-3 text-right font-mono tabular-nums">
                {f.margen === null ? (
                  <span className="font-sans text-gris">{sinCosto(f.productoId)}</span>
                ) : (
                  margenConLoQueDeja(f.margenPct, f.margen)
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {/* LA PANTALLA TIENE QUE DECIR LO QUE EL SISTEMA HACE. Este cartel decía
          que el margen usaba el costo de hoy, que es justo lo que se dejó de
          hacer: ahora cada venta guarda el costo del día en que salió. Dejarlo
          como estaba le seguía diciendo al dueño que no le creyera al número, y
          entonces iba a seguir sacando la cuenta aparte. */}
      {/* UNA LÍNEA A LA VISTA Y EL RESTO PLEGADO. El párrafo entero en gris
          bajo la tabla era más largo que la tabla en el celular, y nadie lo
          leía: lo que importa para leer el número (que es sin IVA) va arriba,
          y el detalle de cómo se calcula queda a un toque. */}
      <div className="px-4 py-3 text-xs text-gris">
        <p>{EL_MARGEN_ES_SIN_IVA}</p>
        <details className="mt-1">
          <summary className="cursor-pointer select-none text-sm font-medium text-acento">Cómo se calcula</summary>
          <p className="mt-1 leading-relaxed">
            Usa el costo que tenía cada producto el día que lo vendiste. Lo vendido antes de agosto de
            2026 no tiene ese dato guardado y se calcula con el costo de hoy, así que en esos meses es
            una aproximación.
            {/* DECIR DE DÓNDE SALE EL IVA QUE SE DESCUENTA. Mientras el servidor no
                mande el neto de cada venta, la tasa sale de la ficha de hoy: si
                cambiaste un producto de exento a 19%, sus ventas viejas se
                recalculan con la tasa nueva y el número se mueve. */}
            {ivaDelCatalogoDeHoy &&
              ' El IVA que se descuenta es el que cada producto tiene hoy en tu catálogo: si le cambiaste la tasa después de venderlo, su margen de esos meses se recalcula con la tasa nueva.'}
            {/* DE DÓNDE SALE EL COSTO DE UNA BOTELLA. El dueño compara el margen
                con su cuenta y el ILA es la diferencia más grande: decirlo
                evita que crea que el número está mal. */}
            {` ${EN_LAS_BEBIDAS_EL_COSTO_LLEVA_EL_ILA}`}
          </p>
        </details>
      </div>
    </Card>
  )
}

/**
 * LO QUE QUEDÓ EN EL PERÍODO (19-10-2026): ventas sin IVA menos lo que costó la
 * mercadería menos los gastos. Antes Reportes daba el margen solo producto por
 * producto y había que sacar la cuenta del negocio a mano. Para quien ve gastos
 * y ventas, igual que en el Resumen.
 */
function ResultadoDelPeriodo({ desde, hasta }: { desde: string; hasta: string }) {
  const { user, config } = useAuth()
  // Sin exigir Gastos (28-11-2026): el que no anota gastos también quiere saber si ganó.
  if (!puedeVerLoQueQuedo(user, config?.modulosActivos ?? [])) return null
  const anotaGastos = puedeVer(user, 'gastos', config?.modulosActivos ?? [])
  return (
    <LoQueQuedo
      desde={desde}
      hasta={hasta}
      nota={!anotaGastos && <p className="-mt-2 mb-4 text-xs text-gris">{SIN_GASTOS_NO_SE_RESTAN}</p>}
    />
  )
}

/**
 * LO QUE SE GASTÓ EN EL PERÍODO, POR LOCAL.
 *
 * Parado en un local: lo de ese local y, aparte, los gastos generales del
 * negocio (el contador, la patente), que no son de ningún local y no se
 * reparten. En "Todos los locales": una fila por local y una de General, que
 * suman el total del negocio. Solo para quien ve Gastos.
 */
function GastosDelPeriodo({ desde, hasta }: { desde: string; hasta: string }) {
  const { user, config } = useAuth()
  const encendido = puedeVer(user, 'gastos', config?.modulosActivos ?? [])
  const { local } = useSucursal()
  const consolidado = useEsConsolidado()
  const locales = local?.disponibles ?? []
  // Se piden al servidor los del período: antes venía todo lo anotado desde
  // que se abrió el negocio. El filtro de abajo se queda por si el servidor es
  // uno de antes, que no sabe de fechas.
  const gastosQ = useFetch<Gasto[]>(
    () => (encendido ? gastosApi.listar({ desde, hasta }) : Promise.resolve([])),
    [encendido, desde, hasta],
  )

  if (!encendido || gastosQ.data === null) return null
  // La fecha del gasto es un día sin hora: se compara como texto con el rango.
  // Cada uno con lo que resta (sin el IVA de su factura): la misma cifra de
  // "Lo que quedó", que está justo arriba, y del Resumen (28-11-2026).
  const delPeriodo = conLoQueResta(
    gastosQ.data.filter((g) => {
      const dia = g.fecha.slice(0, 10)
      return g.estado === 'registrado' && dia >= desde && dia <= hasta
    }),
  )
  if (delPeriodo.length === 0) return null

  const { propios, generales } = partirGastos(delPeriodo, consolidado)
  const suma = (gastos: Gasto[]) => gastos.reduce((s, g) => s + g.monto, 0)
  const filas = consolidado && locales.length > 1 ? totalesPorLocal(delPeriodo, locales) : []

  return (
    <Card className="mb-4 p-5">
      <h2 className="font-semibold">Gastos del período</h2>
      <p className="mb-3 text-xs text-gris">{GASTOS_SIN_IVA}</p>
      {filas.length > 0 ? (
        <div className="space-y-1.5 text-sm">
          {filas.map((f) => (
            <div key={f.id ?? 'general'} className="flex items-center justify-between">
              <span className={f.id === null ? 'text-gris' : ''}>{f.nombre}</span>
              <span className="font-mono tabular-nums">{clp(f.total)}</span>
            </div>
          ))}
          <div className="flex items-center justify-between border-t border-linea pt-1.5 font-medium">
            <span>Total del negocio</span>
            <span className="font-mono tabular-nums">{clp(suma(delPeriodo))}</span>
          </div>
        </div>
      ) : (
        <div className="space-y-1.5 text-sm">
          <div className="flex items-center justify-between">
            <span>{locales.length > 1 ? 'De este local' : 'Gastado'}</span>
            <span className="font-mono tabular-nums">{clp(suma(propios))}</span>
          </div>
          {generales.length > 0 && (
            <div className="flex items-center justify-between text-gris">
              <span>Gastos generales del negocio</span>
              <span className="font-mono tabular-nums">{clp(suma(generales))}</span>
            </div>
          )}
        </div>
      )}
      {(filas.some((f) => f.id === null) || generales.length > 0) && (
        <p className="mt-3 text-xs text-gris">
          {GENERAL_DEL_NEGOCIO} es lo que no es de ningún local, como el contador o la patente. No se reparte entre los
          locales.
        </p>
      )}
    </Card>
  )
}

/**
 * CUÁL MARCA SE MUEVE Y CUÁL ESTÁ PARADA.
 *
 * El aviso de stock mínimo dice cuándo se acabó algo. Esta tabla dice lo
 * contrario, que es la pregunta del que vive de tener veinte marcas en góndola:
 * cuál lleva un mes ocupando espacio y plata sin venderse. Esa es la que hay
 * que rematar, o dejar de pedir.
 */
function TablaMarcas({ filas }: { filas: RotacionPorMarca[] }) {
  const paradas = filas.filter((f) => f.unidadesVendidas === 0 && f.plataParada > 0)
  const plataQuieta = paradas.reduce((suma, f) => suma + f.plataParada, 0)

  return (
    <Card className="mt-4 p-5">
      <h2 className="mb-1 font-semibold">Rotación por marca</h2>
      <p className="mb-3 text-xs text-gris">
        Lo que se vendió en el período contra lo que quedó en góndola, al costo.
      </p>
      {plataQuieta > 0 && (
        <div className="mb-3 rounded-lg bg-alertabg px-3 py-2 text-sm text-alerta">
          {paradas.length === 1 ? 'Una marca no vendió' : `${paradas.length} marcas no vendieron`}{' '}
          nada en el período y tienen {clp(plataQuieta)} parados en góndola.
        </div>
      )}
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-linea text-left text-xs uppercase tracking-wide text-grisclaro">
              <th className="px-2 py-2 font-medium">Marca</th>
              <th className="px-2 py-2 text-right font-medium">Vendido</th>
              <th className="px-2 py-2 text-right font-medium">Unidades</th>
              <th className="px-2 py-2 text-right font-medium">En góndola</th>
              <th className="px-2 py-2 text-right font-medium">Plata parada</th>
              <th className="px-2 py-2 text-right font-medium">Última venta</th>
            </tr>
          </thead>
          <tbody>
            {filas.map((f) => (
              <tr key={f.marca} className="border-b border-linea last:border-0">
                <td className="px-2 py-2">{f.marca}</td>
                <td className="px-2 py-2 text-right font-mono tabular-nums">{clp(f.vendido)}</td>
                <td className="px-2 py-2 text-right font-mono tabular-nums">{f.unidadesVendidas}</td>
                <td className="px-2 py-2 text-right font-mono tabular-nums">{f.unidadesEnGondola}</td>
                <td className="px-2 py-2 text-right font-mono tabular-nums">{clp(f.plataParada)}</td>
                <td className="px-2 py-2 text-right text-xs">
                  {f.diasSinVender === null ? (
                    <span className="text-alerta">no vendió</span>
                  ) : f.diasSinVender === 0 ? (
                    'hoy'
                  ) : (
                    `hace ${f.diasSinVender} ${f.diasSinVender === 1 ? 'día' : 'días'}`
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  )
}

/**
 * CUÁNTO LE TOCA A CADA UNO, SOBRE LO COBRADO.
 *
 * Sobre lo cobrado y no sobre lo vendido, que es toda la diferencia: en una
 * distribuidora la mitad de lo que sale del camión queda fiado, y pagar
 * comisión por una venta que todavía no se cobró es pagar dos veces cuando el
 * cliente no paga.
 *
 * Solo aparece si hay alguien con comisión pactada: al negocio que le paga
 * sueldo fijo a todos, esta tabla no le dice nada.
 */
function TablaComisiones({ desde, hasta }: { desde: string; hasta: string }) {
  const { data } = useFetch<ComisionDeVendedor[]>(
    () => reportesApi.comisiones(desde, hasta),
    [desde, hasta],
  )

  const filas = data ?? []
  if (filas.every((f) => f.porcentaje === null)) return null

  return (
    <Card className="mt-4 p-5">
      <h2 className="mb-1 font-semibold">Comisiones</h2>
      <p className="mb-3 text-xs text-gris">
        Sobre lo que se COBRÓ en el período. Lo que quedó fiado todavía no genera comisión.
      </p>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-linea text-left text-xs uppercase tracking-wide text-grisclaro">
              <th className="px-2 py-2 font-medium">Quién</th>
              <th className="px-2 py-2 text-right font-medium">Cobrado</th>
              <th className="px-2 py-2 text-right font-medium">Su %</th>
              <th className="px-2 py-2 text-right font-medium">Le toca</th>
            </tr>
          </thead>
          <tbody>
            {filas.map((f) => (
              <tr key={f.usuarioId ?? 'sin'} className="border-b border-linea last:border-0">
                <td className="px-2 py-2">{f.nombre}</td>
                <td className="px-2 py-2 text-right font-mono tabular-nums">{clp(f.cobrado)}</td>
                <td className="px-2 py-2 text-right font-mono tabular-nums text-xs text-gris">
                  {f.porcentaje === null ? '' : porcentaje(f.porcentaje)}
                </td>
                <td className="px-2 py-2 text-right font-mono tabular-nums font-medium">
                  {f.comision === 0 ? '' : clp(f.comision)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  )
}
