import { pesosParaEscribir } from '../lib/numero-escrito'
import { ivaIncluido, ivaParaGuardar, loQueRestaElGasto } from '../lib/iva-del-gasto'
import { conPalabrasNuevas } from '../lib/palabras-viejas-guardadas'
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { intentoPara, type IntentoDeGuardado } from '../lib/intento-de-guardado'
import { gastosApi, type CategoriaGasto, type Gasto } from '../api/gastos'
import { cajaApi, type Cuenta, type DestinoPorMedio } from '../api/caja'
import { cuentaParaMedio, cuentasParaPagar, ordenarCuentas } from '../lib/cuenta-sugerida'
import { useFetch } from '../lib/useFetch'
import { useAuth } from '../lib/auth'
import { puedeVer } from '../lib/permisos'
import { Historial } from '../components/Historial'
import { ENTIDADES } from '../lib/historial-de-cambios'
import { clp, fecha, fechaCompacta, fechaLocal, hoyLocal } from '../lib/format'
import { esDeOtroDia, esDelMes, mesesParaElegir, motivoParaPedirLaClave, rangoDelMes } from '../lib/periodo-de-gastos'
import { rotuloDeCuenta } from '../lib/rotulo-de-cuenta'
import { descargarCsv } from '../lib/exportar'
import { toast } from '../lib/toast'
import { esCategoriaDeMercaderia, LA_MERCADERIA_VA_EN_COMPRAS, QUE_SE_ANOTA_EN_GASTOS } from '../lib/gasto-de-mercaderia'
import { useEsConsolidado, useSucursal } from '../lib/sucursal'
import {
  GENERAL_DEL_NEGOCIO,
  localDelGastoEnLaVentana,
  nombreDelLocal,
  partirGastos,
  totalesPorLocal,
  type LocalConNombre,
} from '../lib/gastos-y-notas-por-local'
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
  CampoPesos,
  AccionDeFila,
} from '../components/ui'

const MEDIOS_GASTO = [
  { id: 'efectivo', label: 'Efectivo' },
  { id: 'transferencia', label: 'Transferencia' },
  { id: 'tarjeta', label: 'Tarjeta' },
]


export function Gastos() {
  const meses = useMemo(() => mesesParaElegir(), [])
  /** El mes que se mira ('AAAA-MM'), o 'todo'. Parte en este mes. */
  const [vista, setVista] = useState<string>(meses[0].valor)
  const gastosQ = useFetch<Gasto[]>(() => gastosApi.listar(vista === 'todo' ? undefined : rangoDelMes(vista)), [vista])
  const categoriasQ = useFetch<CategoriaGasto[]>(() => gastosApi.categorias())
  /** El gasto de otro día que se está por anular: pide la clave de un administrador. */
  const [anulandoConClave, setAnulandoConClave] = useState<Gasto | null>(null)
  /** Por qué el de hoy pide la clave (lo anotó otro, o su caja ya se cerró); null = es de otro día. */
  const [motivoDeLaClave, setMotivoDeLaClave] = useState<string | null>(null)
  const [modal, setModal] = useState(false)
  const [editandoCategorias, setEditandoCategorias] = useState(false)
  const [anulando, setAnulando] = useState<string | null>(null)
  /**
   * CADA GASTO ES DE UN LOCAL, O GENERAL DEL NEGOCIO. Parado en un local se
   * ven los suyos y, aparte, los generales; en "Todos los locales", todos con
   * una columna que dice de cuál es.
   */
  const { local } = useSucursal()
  const consolidado = useEsConsolidado()
  const locales = useMemo(() => local?.disponibles ?? [], [local])
  const variosLocales = locales.length > 1
  /** El gasto cuyo historial se está mirando. El gasto no tiene ficha: se abre desde su fila. */
  const [historialDe, setHistorialDe] = useState<Gasto | null>(null)
  const { user, config } = useAuth()
  const conHistorial = puedeVer(user, 'auditoria', config?.modulosActivos)

  const nombreCategoria = useMemo(() => {
    const map = new Map((categoriasQ.data ?? []).map((c) => [c.id, c.nombre]))
    return (id: string) => map.get(id) ?? 'Sin categoría'
  }, [categoriasQ.data])

  const gastos = useMemo(() => {
    let list = gastosQ.data ?? []
    // El servidor ya manda solo el mes; uno anterior manda todo y se filtra acá.
    if (vista !== 'todo') list = list.filter((g) => esDelMes(g.fecha, vista))
    return [...list].sort((a, b) => fechaLocal(b.fecha).getTime() - fechaLocal(a.fecha).getTime())
  }, [gastosQ.data, vista])

  const resumen = useMemo(() => {
    const registrados = gastos.filter((g) => g.estado === 'registrado')
    // Parado en un local, lo gastado es lo de ese local; los generales del
    // negocio se dicen aparte y no se le cargan.
    const { propios: activos, generales } = partirGastos(registrados, consolidado)
    const total = activos.reduce((s, g) => s + g.monto, 0)
    const porCategoria = new Map<string, number>()
    for (const g of activos) {
      porCategoria.set(g.categoriaId, (porCategoria.get(g.categoriaId) ?? 0) + g.monto)
    }
    const top = [...porCategoria.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4)
    return {
      total,
      // Lo que resta en Lo que quedó y lo que dice el Resumen: sin el IVA de las facturas.
      sinIva: activos.reduce((s, g) => s + loQueRestaElGasto(g), 0),
      n: activos.length,
      top,
      generales: generales.reduce((s, g) => s + g.monto, 0),
      porLocal: consolidado && variosLocales ? totalesPorLocal(registrados, locales) : [],
    }
  }, [gastos, consolidado, variosLocales, locales])

  // El botón queda "armado" esperando el segundo click; si no llega, se desarma
  // solo. Si no, un gasto queda a un click de anularse por el resto del día.
  useEffect(() => {
    if (!anulando) return
    const t = setTimeout(() => setAnulando(null), 5000)
    return () => clearTimeout(t)
  }, [anulando])

  async function anular(g: Gasto) {
    // El de otro día cambia números que ya pasaron por un cierre: lo autoriza un administrador.
    if (esDeOtroDia(g.fecha, hoyLocal())) {
      setMotivoDeLaClave(null)
      setAnulandoConClave(g)
      return
    }
    if (anulando !== g.id) {
      setAnulando(g.id)
      return
    }
    try {
      await gastosApi.anular(g.id)
      toast('Gasto anulado: la plata volvió a la cuenta')
      setAnulando(null)
      gastosQ.reload()
    } catch (e) {
      // El de hoy que anotó otra persona, o de una caja ya cerrada: lo autoriza un administrador.
      const motivo = motivoParaPedirLaClave(e)
      setAnulando(null)
      if (motivo !== null) {
        setMotivoDeLaClave(motivo)
        setAnulandoConClave(g)
        return
      }
      toast(e instanceof Error ? e.message : 'No se pudo anular', 'error')
    }
  }

  return (
    <div>
      <PageHeader
        title="Gastos"
        subtitle="En qué se va la plata. Cada gasto sale solo de la cuenta que elijas."
        action={
          <div className="flex gap-2">
            <Button
              variant="ghost"
              disabled={gastos.length === 0}
              onClick={() =>
                descargarCsv('gastos',
                  [
                    { encabezado: 'Fecha', valor: (g: Gasto) => fecha(g.fecha) },
                    { encabezado: 'Detalle', valor: (g: Gasto) => conPalabrasNuevas(g.descripcion) },
                    { encabezado: 'Categoría', valor: (g: Gasto) => nombreCategoria(g.categoriaId) },
                    ...(variosLocales
                      ? [{ encabezado: 'Local', valor: (g: Gasto) => nombreDelLocal(g.sucursalId, locales) }]
                      : []),
                    { encabezado: 'Monto', valor: (g: Gasto) => g.monto },
                    { encabezado: 'Estado', valor: (g: Gasto) => g.estado },
                  ],
                  gastos,
                )
              }
            >
              Bajar a Excel
            </Button>
            {/* Siempre activo: gris y sin explicación parecía roto. Sin categorías,
                la ventana se abre igual y deja crear la primera ahí mismo. */}
            <Button variant="ghost" onClick={() => setEditandoCategorias(true)}>
              Categorías
            </Button>
            <Button onClick={() => setModal(true)} data-recorrido="gastos-anotar" data-ph-capture-attribute-elemento="gastos-anotar">
              + Anotar gasto
            </Button>
          </div>
        }
      />

      {gastosQ.loading && <Loading />}
      {gastosQ.error && <ErrorBox message={gastosQ.error} />}

      {gastosQ.data && (
        <>
          <div className="mb-4 grid grid-cols-1 gap-3 lg:grid-cols-[1fr_1.6fr]">
            <Card className="p-4">
              <div className="text-sm text-gris">
                {vista === 'todo'
                  ? 'Gastado en total'
                  : vista === meses[0].valor
                    ? 'Gastado este mes'
                    : `Gastado en ${meses.find((m) => m.valor === vista)?.nombre ?? vista}`}
              </div>
              <div className="mt-1 font-mono tabular-nums text-2xl font-medium">{clp(resumen.total)}</div>
              <div className="mt-0.5 text-xs text-grisclaro">
                {resumen.n} {resumen.n === 1 ? 'gasto' : 'gastos'}
                {!consolidado && variosLocales && ' de este local'}
              </div>
              {/* UNA SOLA CIFRA DE GASTO (28-11-2026): lo pagado, y al lado la cifra
                  sin IVA que muestran el Resumen y Reportes, para que se reconozca. */}
              {resumen.sinIva !== resumen.total && (
                <div className="mt-2 text-sm text-gris">
                  Sin el IVA de las facturas:{' '}
                  <span className="font-mono tabular-nums text-tinta">{clp(resumen.sinIva)}</span>
                  <div className="text-xs text-grisclaro">Es lo que se resta en Lo que quedó.</div>
                </div>
              )}
              {resumen.generales > 0 && (
                <div className="mt-2 text-sm text-gris">
                  Gastos generales del negocio:{' '}
                  <span className="font-mono tabular-nums text-tinta">{clp(resumen.generales)}</span>
                </div>
              )}
              {resumen.porLocal.length > 0 && (
                <div className="mt-3 space-y-1 border-t border-linea pt-2">
                  {resumen.porLocal.map((l) => (
                    <div key={l.id ?? 'general'} className="flex items-center justify-between text-sm">
                      <span className="truncate text-gris">{l.nombre}</span>
                      <span className="font-mono tabular-nums">{clp(l.total)}</span>
                    </div>
                  ))}
                </div>
              )}
            </Card>
            <Card className="p-4">
              <div className="mb-2 text-sm text-gris">Dónde se fue</div>
              {resumen.top.length === 0 ? (
                <div className="text-sm text-grisclaro">Sin gastos en el período.</div>
              ) : (
                <div className="space-y-1.5">
                  {resumen.top.map(([catId, monto]) => (
                    <div key={catId} className="flex items-center justify-between text-sm">
                      <span className="truncate">{nombreCategoria(catId)}</span>
                      <span className="font-mono tabular-nums">{clp(monto)}</span>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          </div>

          <div className="mb-3 w-full max-w-xs">
            <Field label="Qué mes mirar">
              <Select value={vista} onChange={(e) => setVista(e.target.value)}>
                {meses.map((m) => (
                  <option key={m.valor} value={m.valor}>
                    {m.nombre}
                  </option>
                ))}
                <option value="todo">Todo</option>
              </Select>
            </Field>
          </div>

          <Card>
            {gastos.length === 0 ? (
              <EmptyState
                message="Todavía no anotaste gastos."
                hint={QUE_SE_ANOTA_EN_GASTOS}
                accion={{ texto: 'Anotar el primer gasto', onClick: () => setModal(true) }}
              />
            ) : (
              <>
              {/* EN EL CELULAR, UNA TARJETA POR GASTO. La tabla se cortaba: el monto
                  quedaba a medias y "Anular" fuera de la pantalla. */}
              <ul className="divide-y divide-linea md:hidden">
                {gastos.map((g) => (
                  <li key={g.id} className="flex items-start justify-between gap-3 px-4 py-3">
                    <div className="min-w-0">
                      <span className={g.estado === 'anulado' ? 'text-grisclaro line-through' : 'font-medium'}>
                        {conPalabrasNuevas(g.descripcion)}
                      </span>
                      {g.estado === 'anulado' && (
                        <span className="ml-2">
                          <Badge tone="red">anulado</Badge>
                        </span>
                      )}
                      <div className="mt-0.5 text-xs text-gris">
                        <span className="font-mono tabular-nums">{fechaCompacta(g.fecha)}</span> ·{' '}
                        {nombreCategoria(g.categoriaId)}
                        {variosLocales && (consolidado || g.sucursalId === null) && nombreDelLocal(g.sucursalId, locales) && (
                          <> · {nombreDelLocal(g.sucursalId, locales)}</>
                        )}
                      </div>
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-1.5">
                      <span className="font-mono text-base tabular-nums">{clp(g.monto)}</span>
                      {g.ivaFactura != null && (
                        <span className="text-xs text-gris">con factura, IVA {clp(g.ivaFactura)}</span>
                      )}
                      {g.estado === 'registrado' && (
                        <AccionDeFila tono={anulando === g.id ? 'peligro' : 'normal'} onClick={() => anular(g)}>
                          {anulando === g.id ? 'Confirmar anulación' : 'Anular'}
                        </AccionDeFila>
                      )}
                      {conHistorial && <AccionDeFila onClick={() => setHistorialDe(g)}>Historial</AccionDeFila>}
                    </div>
                  </li>
                ))}
              </ul>
              <div className="hidden overflow-x-auto md:block">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-linea text-left text-xs font-medium text-gris">
                      <th className="px-4 py-2.5">Fecha</th>
                      <th className="px-4 py-2.5">Detalle</th>
                      <th className="px-4 py-2.5">Categoría</th>
                      {consolidado && variosLocales && <th className="px-4 py-2.5">Local</th>}
                      <th className="px-4 py-2.5 text-right">Monto</th>
                      <th className="px-4 py-2.5"></th>
                    </tr>
                  </thead>
                  <tbody>
                    {gastos.map((g) => (
                      <tr key={g.id} className="border-b border-linea last:border-0">
                        <td className="whitespace-nowrap px-4 py-2.5 font-mono tabular-nums text-gris">
                          {fechaCompacta(g.fecha)}
                        </td>
                        <td className="px-4 py-2.5">
                          <span className={g.estado === 'anulado' ? 'text-grisclaro line-through' : 'font-medium'}>
                            {conPalabrasNuevas(g.descripcion)}
                          </span>
                          {g.estado === 'anulado' && (
                            <span className="ml-2">
                              <Badge tone="red">anulado</Badge>
                            </span>
                          )}
                          {/* Parado en un local, el general del negocio se ve pero se marca. */}
                          {!consolidado && variosLocales && g.sucursalId === null && (
                            <span className="ml-2 text-xs text-gris">{GENERAL_DEL_NEGOCIO}</span>
                          )}
                        </td>
                        <td className="px-4 py-2.5 text-gris">{nombreCategoria(g.categoriaId)}</td>
                        {consolidado && variosLocales && (
                          <td className="whitespace-nowrap px-4 py-2.5 text-gris">
                            {nombreDelLocal(g.sucursalId, locales)}
                          </td>
                        )}
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                          {clp(g.monto)}
                          {g.ivaFactura != null && (
                            <div className="font-sans text-xs text-gris">con factura, IVA {clp(g.ivaFactura)}</div>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-4 py-2 text-right">
                          {g.estado === 'registrado' && (
                            <AccionDeFila tono={anulando === g.id ? 'peligro' : 'normal'} onClick={() => anular(g)}>
                              {anulando === g.id ? 'Confirmar anulación' : 'Anular'}
                            </AccionDeFila>
                          )}
                          {conHistorial && <AccionDeFila onClick={() => setHistorialDe(g)}>Historial</AccionDeFila>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              </>
            )}
          </Card>
        </>
      )}

      {anulandoConClave && (
        <AnularConClaveModal
          gasto={anulandoConClave}
          motivo={motivoDeLaClave}
          onClose={() => setAnulandoConClave(null)}
          onAnulado={() => {
            setAnulandoConClave(null)
            gastosQ.reload()
          }}
        />
      )}

      {historialDe && (
        <Modal open onClose={() => setHistorialDe(null)} title="Historial del gasto">
          <Historial entidad={ENTIDADES.gasto} objetoId={historialDe.id} abierto />
        </Modal>
      )}

      {editandoCategorias && (
        <CategoriasModal
          categorias={(categoriasQ.data ?? []).filter((c) => c.activa)}
          onClose={() => setEditandoCategorias(false)}
          onRenombrada={() => {
            categoriasQ.reload()
            gastosQ.reload()
          }}
          onCreada={() => categoriasQ.reload()}
        />
      )}

      <AnotarGastoModal
        open={modal}
        consolidado={consolidado}
        locales={locales}
        categorias={categoriasQ.data ?? []}
        onClose={() => setModal(false)}
        onCreated={() => {
          setModal(false)
          gastosQ.reload()
          categoriasQ.reload()
        }}
      />
    </div>
  )
}

/**
 * CORREGIR UNA CATEGORÍA MAL ESCRITA.
 *
 * Antes quedaba para siempre: "Elecricidad" aparecía en el selector de cada
 * gasto y en el resumen de dónde se fue la plata. El nombre corregido vale
 * también para los gastos ya anotados, porque el gasto guarda la categoría,
 * no su texto.
 *
 * Y CREAR UNA NUEVA SIN ANOTAR UN GASTO: antes la única puerta era el selector
 * de "Anotar gasto", y quien quería dejar armadas sus categorías (Arriendo,
 * Luz, Sueldos) antes del primer gasto encontraba este botón gris.
 */
function CategoriasModal({
  categorias,
  onClose,
  onRenombrada,
  onCreada,
}: {
  categorias: CategoriaGasto[]
  onClose: () => void
  onRenombrada: () => void
  onCreada: () => void
}) {
  // Solo guarda lo que la persona tocó; el resto muestra el nombre que viene
  // del servidor. Así una categoría recién creada aparece con su nombre y no
  // como un campo vacío.
  const [nombres, setNombres] = useState<Record<string, string>>({})
  const [guardando, setGuardando] = useState<string | null>(null)
  const [nueva, setNueva] = useState('')
  const [creando, setCreando] = useState(false)
  const nombreDe = (c: CategoriaGasto) => nombres[c.id] ?? c.nombre
  const yaExiste = categorias.some((c) => c.nombre.trim().toLowerCase() === nueva.trim().toLowerCase())

  async function crear(e: FormEvent) {
    e.preventDefault()
    const nombre = nueva.trim()
    if (nombre === '' || yaExiste || creando) return
    setCreando(true)
    try {
      await gastosApi.crearCategoria(nombre)
      toast('Categoría creada')
      setNueva('')
      onCreada()
    } catch (err) {
      toast(err instanceof Error ? err.message : 'No se pudo crear la categoría', 'error')
    } finally {
      setCreando(false)
    }
  }

  async function renombrar(c: CategoriaGasto) {
    const nombre = nombreDe(c).trim()
    if (nombre === '' || nombre === c.nombre) return
    setGuardando(c.id)
    try {
      await gastosApi.renombrarCategoria(c.id, nombre)
      toast('Categoría corregida')
      onRenombrada()
    } catch (e) {
      toast(e instanceof Error ? e.message : 'No se pudo corregir', 'error')
    } finally {
      setGuardando(null)
    }
  }

  return (
    <Modal open onClose={onClose} title="Categorías de gasto">
      <div className="space-y-3">
        <form onSubmit={crear} className="space-y-1.5">
          {/* El botón fuera del <label>: dentro, tocar la etiqueta podía
              apuntar al botón en vez del campo. */}
          <div className="flex items-end gap-2">
            <div className="min-w-0 flex-1">
              <Field label="Categoría nueva">
                <Input
                  autoFocus={categorias.length === 0}
                  value={nueva}
                  onChange={(e) => setNueva(e.target.value)}
                  placeholder="Ej: Arriendo, Luz, Sueldos"
                  maxLength={60}
                />
              </Field>
            </div>
            <Button type="submit" disabled={creando || nueva.trim() === '' || yaExiste}>
              {creando ? 'Creando…' : 'Crear'}
            </Button>
          </div>
          {yaExiste && nueva.trim() !== '' && <p className="text-xs text-alerta">Ya tienes una categoría con ese nombre.</p>}
        </form>

        {categorias.length === 0 ? (
          <p className="text-sm text-gris">Todavía no tienes categorías. Crea la primera arriba o al anotar un gasto.</p>
        ) : (
          <>
            <p className="text-sm text-gris">
              Corrige el nombre de una categoría mal escrita. Los gastos que ya anotaste quedan bajo el nombre nuevo.
            </p>
            <ul className="divide-y divide-linea">
              {categorias.map((c) => (
                <li key={c.id} className="flex items-center gap-2 py-2">
                  <Input
                    className="flex-1"
                    value={nombreDe(c)}
                    onChange={(e) => setNombres((prev) => ({ ...prev, [c.id]: e.target.value }))}
                    aria-label={`Nombre de la categoría ${c.nombre}`}
                  />
                  <AccionDeFila
                    disabled={guardando !== null || nombreDe(c).trim() === '' || nombreDe(c).trim() === c.nombre}
                    onClick={() => void renombrar(c)}
                  >
                    {guardando === c.id ? 'Guardando…' : 'Guardar'}
                  </AccionDeFila>
                </li>
              ))}
            </ul>
          </>
        )}
        <div className="flex justify-end pt-1">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cerrar
          </Button>
        </div>
      </div>
    </Modal>
  )
}

function AnotarGastoModal({
  open,
  consolidado,
  locales,
  categorias,
  onClose,
  onCreated,
}: {
  open: boolean
  /** Mirando "Todos los locales": el gasto con el banco puede ser de un local o General. */
  consolidado: boolean
  locales: Array<LocalConNombre & { activa?: boolean }>
  categorias: CategoriaGasto[]
  onClose: () => void
  onCreated: () => void
}) {
  const cuentasQ = useFetch<Cuenta[]>(() => cajaApi.cuentas())
  const destinosQ = useFetch<DestinoPorMedio[]>(() => cajaApi.destinoPorMedio())
  const cuentas = cuentasParaPagar(ordenarCuentas((cuentasQ.data ?? []).filter((c) => c.activa)))
  const [monto, setMonto] = useState('')
  /** Si trae factura y su IVA (24-10-2026): "Lo que quedó" resta el neto. */
  const [conFactura, setConFactura] = useState(false)
  const [ivaEscrito, setIvaEscrito] = useState('')
  const [descripcion, setDescripcion] = useState('')
  const [categoriaId, setCategoriaId] = useState('')
  const [catNueva, setCatNueva] = useState('')
  const [cuentaId, setCuentaId] = useState('')
  const [medioPago, setMedioPago] = useState('efectivo')
  /**
   * EL DÍA DEL GASTO. No había cómo decirlo: la luz que se pagó ayer quedaba
   * anotada hoy, y la del último día del mes caía en el mes siguiente. Parte
   * en hoy, que es lo más común, y se cambia si fue otro día.
   */
  const [cuando, setCuando] = useState(hoyLocal())
  /** Desde "Todos los locales" y con el banco: el local del gasto, o '' para General. */
  const [localElegido, setLocalElegido] = useState('')
  const [saving, setSaving] = useState(false)
  // La clave del intento: el reintento por señal cortada no anota el gasto dos veces.
  const intento = useRef<IntentoDeGuardado | null>(null)

  // Al abrir de nuevo vuelve a hoy: si la ventana quedó abierta desde ayer, o
  // se anotó uno de la semana pasada, el siguiente no hereda esa fecha.
  useEffect(() => {
    if (open) setCuando(hoyLocal())
  }, [open])

  const activas = categorias.filter((c) => c.activa)
  // Mientras no se elija, la cuenta sigue al medio: en efectivo sale del
  // cajón, por transferencia del Banco. Antes salía siempre de la caja, así
  // que una cuenta de la luz pagada por transferencia le bajaba el saldo al
  // cajón y el día siguiente abría con menos plata de la que había.
  const effectiveCuenta =
    cuentaId || cuentaParaMedio(cuentas, destinosQ.data, medioPago, 'sale')?.id || ''
  const variosLocales = locales.length > 1
  const abiertos = locales.filter((l) => l.activa !== false)
  /** De qué local va a quedar, dicho antes de guardar (la misma regla del servidor). */
  const dondeQueda = localDelGastoEnLaVentana({
    consolidado: consolidado && variosLocales,
    localDeLaCuenta: cuentas.find((c) => c.id === effectiveCuenta)?.sucursalId,
  })
  /** El nombre de la cuenta con su local al lado: en "Todos los locales" las cajas se llaman todas "Caja". */
  const nombreDeCuenta = (c: Cuenta) => {
    const nombre = veLosSaldos ? rotuloDeCuenta(c) : c.nombre
    return consolidado && variosLocales && typeof c.sucursalId === 'string'
      ? `${nombre} · ${nombreDelLocal(c.sucursalId, locales)}`
      : nombre
  }
  const { user, config } = useAuth()
  /**
   * CUÁNTA PLATA HAY EN CADA CUENTA ES DE CAJA, NO DE GASTOS.
   *
   * El que anota gastos necesita decir DE DÓNDE sale la plata, y por eso el
   * servidor le deja leer la lista de cuentas. Eso no lo convierte en alguien
   * que puede mirar el saldo del cajón: si no tiene Caja, el selector dice el
   * nombre de la cuenta y nada más.
   */
  const veLosSaldos = puedeVer(user, 'tesoreria', config?.modulosActivos)
  /**
   * LA CATEGORÍA QUE SE VE ES LA QUE VALE.
   *
   * Antes el estado arrancaba vacío y, cuando ya había categorías, el select
   * mostraba la primera como elegida sin que el sistema la tuviera tomada: al
   * apretar "Anotar gasto" salía "Ponle un nombre a la categoría" y no había
   * ningún campo para hacerlo. Volver a elegir la misma tampoco servía, porque
   * para el navegador ya estaba elegida. Ahora, sin elección explícita, la
   * categoría efectiva es la primera activa: lo que se ve.
   */
  const effectiveCategoria = categoriaId || (activas.length > 0 ? activas[0].id : '')
  const usaNueva = effectiveCategoria === '__nueva__' || (activas.length === 0 && !categoriaId)

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (saving) return
    if (!effectiveCuenta) {
      // Al que no puede entrar a Caja no se lo manda a Caja: rebotaría con "no
      // tienes acceso" y se quedaría sin saber qué hacer.
      toast(
        veLosSaldos
          ? 'Crea una cuenta en Caja antes de anotar gastos'
          : 'Todavía no hay ninguna cuenta para descontar el gasto. Pídesela al administrador.',
        'error',
      )
      return
    }
    const iva = ivaParaGuardar(conFactura, ivaEscrito, Number(monto))
    if (iva.error) {
      toast(iva.error, 'error')
      return
    }
    setSaving(true)
    intento.current = intentoPara(
      intento.current,
      { effectiveCategoria, catNueva, descripcion, monto, effectiveCuenta, medioPago, cuando },
      'gasto',
    )
    try {
      let cat = effectiveCategoria && effectiveCategoria !== '__nueva__' ? effectiveCategoria : ''
      if (!cat) {
        if (!catNueva.trim()) {
          toast('Ponle un nombre a la categoría', 'error')
          setSaving(false)
          return
        }
        const creada = await gastosApi.crearCategoria(catNueva.trim())
        cat = creada.id
      }
      await gastosApi.registrar({
        categoriaId: cat,
        descripcion: descripcion.trim() || nombreDefecto(),
        monto: Number(monto),
        // Día local, no UTC: ver `hoyLocal`. La columna es `date`, sin hora.
        // Vacío (se borró el campo) es hoy.
        fecha: cuando || hoyLocal(),
        cuentaId: effectiveCuenta,
        medioPago,
        // Solo cuando se elige: con una caja manda el local de la caja, y
        // parado en un local el servidor usa ese.
        ...(dondeQueda.tipo === 'se-elige' ? { sucursalId: localElegido || null } : {}),
        ...(iva.ivaFactura !== undefined ? { ivaFactura: iva.ivaFactura } : {}),
      }, intento.current.clave)
      intento.current = null
      toast('Gasto anotado: ya salió de la cuenta')
      setMonto('')
      setConFactura(false)
      setIvaEscrito('')
      setDescripcion('')
      setCategoriaId('')
      setCatNueva('')
      setMedioPago('efectivo')
      setCuando(hoyLocal())
      setLocalElegido('')
      onCreated()
    } catch (err) {
      toast(err instanceof Error ? err.message : 'No se pudo anotar', 'error')
    } finally {
      setSaving(false)
    }
  }

  function nombreDefecto(): string {
    const c = activas.find((x) => x.id === effectiveCategoria)
    return c ? c.nombre : catNueva.trim() || 'Gasto'
  }

  return (
    <Modal open={open} onClose={onClose} title="Anotar gasto">
      <form onSubmit={submit} className="space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <Field label="¿Cuánto?">
            <CampoPesos autoFocus value={monto} onChange={setMonto} required />
          </Field>
          <Field label="¿Cómo se pagó?">
            <Select value={medioPago} onChange={(e) => setMedioPago(e.target.value)}>
              {MEDIOS_GASTO.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </Select>
          </Field>
        </div>

        {/* TRAE FACTURA (24-10-2026): con factura, en Lo que quedó se resta sin
            IVA, porque ese IVA se recupera. Sin marcar, se resta entero. */}
        <div className="space-y-2">
          <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={conFactura}
              onChange={(e) => setConFactura(e.target.checked)}
              className="h-5 w-5 accent-acento"
            />
            Trae factura
          </label>
          {conFactura && (
            <Field label="IVA de la factura">
              <CampoPesos
                value={ivaEscrito}
                onChange={setIvaEscrito}
                placeholder={ivaIncluido(Number(monto)) > 0 ? pesosParaEscribir(ivaIncluido(Number(monto))) : '0'}
              />
              <p className="mt-1 text-[13px] text-gris">
                Si lo dejas vacío, se toma el 19% incluido en el total. En Lo que quedó se resta el gasto sin IVA.
              </p>
            </Field>
          )}
        </div>

        <Field label="¿En qué?">
          <Select value={effectiveCategoria} onChange={(e) => setCategoriaId(e.target.value)}>
            {activas.length === 0 && <option value="">Nueva categoría</option>}
            {activas.map((c) => (
              <option key={c.id} value={c.id}>
                {c.nombre}
              </option>
            ))}
            {activas.length > 0 && <option value="__nueva__">Otra categoría nueva</option>}
          </Select>
        </Field>
        {/* LA MERCADERÍA VA EN COMPRAS (28-11-2026): se puede anotar acá para que
            el cajón cuadre, pero no se resta en Lo que quedó y no entra al stock. */}
        {esCategoriaDeMercaderia(usaNueva ? catNueva : activas.find((c) => c.id === effectiveCategoria)?.nombre) && (
          <p className="-mt-2 text-xs text-gris">{LA_MERCADERIA_VA_EN_COMPRAS}</p>
        )}
        {usaNueva && (
          <Field label="Nombre de la categoría nueva">
            <Input
              value={catNueva}
              onChange={(e) => setCatNueva(e.target.value)}
              placeholder="Arriendo, luz, aseo"
            />
          </Field>
        )}

        <Field label="Detalle (opcional)">
          <Input
            value={descripcion}
            onChange={(e) => setDescripcion(e.target.value)}
            placeholder="Cuenta de la luz de julio"
          />
        </Field>

        {/* Hasta hoy: un gasto que todavía no se paga no ha salido de la cuenta. */}
        <Field label="¿Cuándo?">
          <Input type="date" value={cuando} max={hoyLocal()} onChange={(e) => setCuando(e.target.value)} />
        </Field>
        {/* LA PLATA DE UN DÍA YA CERRADO NO SE DESCUENTA DOS VECES: lo que faltó
            en el cajón ese día ya quedó en el descuadre de su cierre. */}
        {cuando < hoyLocal() && cuentas.find((c) => c.id === effectiveCuenta)?.tipo === 'caja' && (
          <p className="-mt-2 text-xs text-gris">
            Es de otro día: si la caja de ese día ya se cerró, este gasto queda anotado en Gastos pero no
            vuelve a descontarse del cajón, porque ese día ya se contó.
          </p>
        )}

        {cuentas.length > 1 && (
          <Field label="Sale de">
            <Select value={effectiveCuenta} onChange={(e) => setCuentaId(e.target.value)}>
              {cuentas.map((c) => (
                <option key={c.id} value={c.id}>
                  {nombreDeCuenta(c)}
                </option>
              ))}
            </Select>
          </Field>
        )}

        {dondeQueda.tipo === 'el-de-la-caja' && (
          <p className="text-sm text-gris">
            Queda en {nombreDelLocal(dondeQueda.sucursalId, locales)}: la plata sale de la caja de ese local.
          </p>
        )}
        {dondeQueda.tipo === 'se-elige' && (
          <Field label="¿De qué local es?">
            <Select value={localElegido} onChange={(e) => setLocalElegido(e.target.value)}>
              <option value="">{GENERAL_DEL_NEGOCIO}</option>
              {abiertos.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.nombre}
                </option>
              ))}
            </Select>
            <span className="mt-1 block text-xs text-grisclaro">
              General es lo que no es de ningún local, como el contador o la patente. No se reparte entre los locales.
            </span>
          </Field>
        )}

        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" disabled={saving}>
            {saving ? 'Anotando' : 'Anotar gasto'}
          </Button>
        </div>
      </form>
    </Modal>
  )
}

/**
 * ANULAR UN GASTO CON LA CLAVE DE UN ADMINISTRADOR. El de otro día: ese día
 * ya pasó por un cierre y el dueño ya miró sus números. El de hoy, cuando lo
 * anotó otra persona o su caja ya se cerró (`motivo`, lo dice el servidor).
 * El de hoy de uno mismo se anula con dos toques, como siempre.
 */
function AnularConClaveModal({
  gasto,
  motivo,
  onClose,
  onAnulado,
}: {
  gasto: Gasto
  /** Por qué pide la clave el de hoy; null = es de otro día. */
  motivo: string | null
  onClose: () => void
  onAnulado: () => void
}) {
  const [clave, setClave] = useState('')
  const [saving, setSaving] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (saving || clave === '') return
    setSaving(true)
    try {
      await gastosApi.anular(gasto.id, clave)
      toast('Gasto anulado')
      onAnulado()
    } catch (err) {
      toast(err instanceof Error ? err.message : 'No se pudo anular', 'error')
    } finally {
      // La clave no queda escrita: si falló, se tipea de nuevo.
      setClave('')
      setSaving(false)
    }
  }

  return (
    <Modal open onClose={onClose} title={motivo === null ? 'Anular un gasto de otro día' : 'Anular un gasto'}>
      <form onSubmit={submit} className="space-y-4" data-analitica-ocultar>
        <p className="text-sm text-gris">
          "{conPalabrasNuevas(gasto.descripcion)}" por {clp(gasto.monto)}, del {fecha(gasto.fecha)}.{' '}
          {motivo ?? 'Es de otro día, así que lo autoriza un administrador.'}
        </p>
        <Field label="Clave de administrador">
          <Input autoFocus type="password" autoComplete="off" value={clave} onChange={(e) => setClave(e.target.value)} required />
        </Field>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" variant="danger" disabled={saving || clave === ''}>
            {saving ? 'Anulando' : 'Anular el gasto'}
          </Button>
        </div>
      </form>
    </Modal>
  )
}
