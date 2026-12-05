import { useMemo, useState } from 'react'
import { preciosApi, productosApi, type PrecioDelDia as Fila, type Producto } from '../api/productos'
import { useFetch } from '../lib/useFetch'
import { buscadorDe } from '../lib/buscar'
import { toast } from '../lib/toast'
import { clp, fecha } from '../lib/format'
import { EL_MARGEN_ES_SIN_IVA, loQueDeja, tasaSegunElCatalogo } from '../lib/que-deja'
import { Button, Card, EmptyState, ErrorBox, Input, Loading, Modal, PageHeader, Select } from '../components/ui'
import {
  cambiosDelDia,
  categoriasDeLaPlanilla,
  costosNetos,
  filtrarPlanilla,
  leerPorcentaje,
  PORCENTAJE_MAXIMO,
  PORCENTAJE_MINIMO,
  preciosConPorcentaje,
  type Redondeo,
} from '../lib/precio-del-dia'
import { GuardarCambios, usePreguntaDeLosPrecios } from '../components/CambiosDeLaTabla'
import { Hueco, TablaExcel, type ColumnaDeTabla } from '../components/TablaExcel'
import { avisarLoGuardado, useBorrador } from '../lib/borrador'
import { precioEscrito } from '../lib/celdas'
import { escribirRangos, ordenarYFiltrar, type Orden, type Rangos } from '../lib/orden-y-filtros'
import { rangoDeLaPagina } from '../lib/paginas'
import { useFilasPorPantalla } from '../lib/useFilasPorPantalla'

/**
 * Re-preciar a las seis de la mañana.
 *
 * El verdulero y el panadero vuelven del mercado con lo que pagaron esa mañana
 * y tienen que rehacer quince precios. Hacerlo producto por producto, entrando
 * y saliendo de una ficha, es media hora. Acá se tipea todo de corrido y se
 * guarda una vez.
 *
 * Las dos columnas que hacen que la decisión sea buena: **el precio anterior**
 * (con qué comparar) y **cuánto deja** contra el costo. Sin eso es tipear a
 * ciegas.
 */
export function PrecioDelDia() {
  const { data, loading, error, reload } = useFetch<Fila[]>(() => preciosApi.delDia())
  /**
   * SOLO PARA SABER QUIÉN ES EXENTO. La planilla de precios no trae la tasa, y
   * sin ella "cuánto deja" tendría que adivinar si ese 19% es del negocio o del
   * SII. Va aparte y no traba la pantalla, que es la más pesada de las dos.
   *
   * MIENTRAS NO LLEGA, LA COLUMNA "DEJA" NO DICE NADA. Calcular a todos como
   * gravados pintaba el número de un exento un 19% más bajo del real, sin
   * ninguna señal, y cuando llegaba el catálogo el número saltaba solo. El
   * guion es el mismo que ya usa para "sin costo": todavía no lo sé.
   */
  const catalogoQ = useFetch<Producto[]>(() => productosApi.listar())
  const tasaDe = useMemo(
    () => tasaSegunElCatalogo(catalogoQ.data, catalogoQ.error !== null),
    [catalogoQ.data, catalogoQ.error],
  )
  /** El precio nuevo y el costo de hoy (lo que pagó esa mañana en el mercado), como se escribieron. */
  const borrador = useBorrador<Fila>()
  const escritos = (campo: 'precio' | 'costo') =>
    Object.fromEntries(borrador.celdas.filter((c) => c.campo === campo).map((c) => [c.id, String(c.valor)]))
  /** "Lo escribo con IVA, como viene en la factura", igual que en Productos: se guarda neto. */
  const [costoConIva, setCostoConIva] = useState(false)
  const netos = costosNetos(escritos('costo'), costoConIva)
  const losPrecios = usePreguntaDeLosPrecios()
  const [q, setQ] = useState('')
  const [soloPorKilo, setSoloPorKilo] = useState(false)
  const [categoria, setCategoria] = useState('')
  const [guardando, setGuardando] = useState(false)
  /** La ventana de subir o bajar un porcentaje a todo un estante. */
  const [porEstante, setPorEstante] = useState(false)

  // Sin tildes y en cualquier orden, como en Vender: "pan amasado" o "marraqueta".
  const buscador = useMemo(() => buscadorDe(data ?? [], (f) => ({ nombre: f.nombre })), [data])
  const filas = useMemo(
    () => filtrarPlanilla((data ?? []).filter(buscador.filtro(q)), { soloPorKilo, categoria }),
    [data, q, buscador, soloPorKilo, categoria],
  )
  const categorias = useMemo(() => categoriasDeLaPlanilla(data ?? []), [data])

  const precioDe = (f: Fila) => Number(borrador.valor(f.productoId, 'precio') ?? f.precio)
  const costoDe = (f: Fila) => (netos[f.productoId] === undefined ? f.costo : Number(netos[f.productoId]))
  /**
   * El margen se calcula sobre el precio que se está escribiendo, no sobre el
   * guardado: es lo que permite decidir ANTES de guardar. Y se le saca el IVA
   * (ver `lib/que-deja`). Sin la tasa todavía no hay margen que mostrar.
   */
  const dejaEl = (f: Fila, precio: number, costo: number | null) => {
    const tasaIva = tasaDe(f.productoId)
    return tasaIva === null ? null : loQueDeja({ precio, costo, tasaIva })
  }

  const [orden, setOrden] = useState<Orden | null>(null)
  const [rangos, setRangos] = useState<Rangos>({})
  /** Con lo guardado y no con lo escrito: si no, la fila saltaría de lugar al cambiarle el precio. */
  const ordenadas = ordenarYFiltrar(filas, { orden, rangos }, (f, columna) => {
    if (columna === 'nombre') return f.nombre
    if (columna === 'antes') return f.precioAnterior
    if (columna === 'costo') return f.costo
    return columna === 'deja' ? dejaEl(f, f.precio, f.costo) : f.precio
  })
  const porPagina = useFilasPorPantalla(25)
  const paginas = Math.max(1, Math.ceil(ordenadas.length / porPagina))
  /** Buscar, filtrar u ordenar es otra lista: se vuelve a la primera página. */
  const deCual = JSON.stringify([q, soloPorKilo, categoria, orden, rangos])
  const [lugar, setLugar] = useState({ deCual, pagina: 1 })
  const pagina = lugar.deCual === deCual ? Math.min(lugar.pagina, paginas) : 1

  /** Solo lo que el usuario tocó Y que además cambia (ver `lib/precio-del-dia`). */
  const cambios = cambiosDelDia(data ?? [], escritos('precio'), netos)

  async function guardar() {
    setGuardando(true)
    const celdas = borrador.celdas
    try {
      const { fallidos } = cambios.length === 0 ? { fallidos: [] } : await preciosApi.repreciar(cambios)
      // No es todo o nada: lo que no se pudo queda escrito en la tabla, en vez
      // de dejar al usuario adivinando si tiene que volver a tipear todo.
      const guardadas = celdas.filter((c) => !fallidos.some((f) => f.productoId === c.id))
      borrador.guardadas(guardadas)
      avisarLoGuardado(guardadas.length, fallidos)
      reload()
    } catch (e) {
      toast(e instanceof Error ? e.message : 'No se pudieron guardar', 'error')
    } finally {
      setGuardando(false)
    }
  }
  function guardarSiEstanBien() {
    const porId = new Map((data ?? []).map((f) => [f.productoId, f]))
    losPrecios.revisar(
      cambios.flatMap(({ productoId, precio }) => {
        const f = porId.get(productoId)
        if (f === undefined || precio === undefined) return []
        return [
          { nombre: f.nombre, precioNuevo: precio, precioAnterior: f.precio, costo: costoDe(f), tasaIva: tasaDe(productoId) ?? '19' },
        ]
      }),
      () => void guardar(),
    )
  }

  const filtro = (id: string): ColumnaDeTabla<Fila>['filtro'] => ({
    tipo: 'rango',
    rango: rangos[id],
    alFiltrar: ({ desde, hasta }) => {
      const { [id]: _, ...otros } = rangos
      setRangos(desde === null && hasta === null ? otros : { ...otros, [id]: { desde, hasta } })
    },
  })
  const columnas: Array<ColumnaDeTabla<Fila>> = [
    {
      id: 'nombre',
      titulo: 'Producto',
      ancho: 16,
      ordena: true,
      texto: (f) => f.nombre,
      ver: (f) => (
        <div className="max-w-96 truncate font-medium max-sm:line-clamp-2 max-sm:whitespace-normal" title={f.nombre}>
          {f.nombre}
          {/* La unidad viene vacía en los productos que se venden por unidad
              simple: "por" solo, sin nada atrás, se lee como un error. */}
          {f.unidad.trim() !== '' && <span className="ml-2 text-xs font-normal text-gris">por {f.unidad}</span>}
        </div>
      ),
    },
    {
      id: 'antes',
      titulo: 'Antes',
      ancho: 11,
      ordena: true,
      numero: (f) => f.precioAnterior,
      ver: (f) =>
        f.precioAnterior === null ? (
          <span className="font-sans text-grisclaro">sin cambios</span>
        ) : (
          <span className="text-gris">
            {f.cambiadoEl !== null && <span className="mr-2 text-xs text-grisclaro">{fecha(f.cambiadoEl)}</span>}
            {clp(f.precioAnterior)}
          </span>
        ),
    },
    { id: 'hoy', titulo: 'Hoy', ancho: 7, ordena: true, filtro: filtro('hoy'), numero: (f) => f.precio, ver: (f) => clp(f.precio) },
    {
      // Lo que pagó esta mañana: sin el costo de hoy, "Deja" se calcula con el
      // de ayer y el precio se decide con un número viejo.
      id: 'costo',
      titulo: 'Costo de hoy',
      detalle: 'sin IVA',
      ancho: 9.5,
      ordena: true,
      filtro: filtro('costo'),
      numero: costoDe,
      ver: (f) => {
        const escrito = borrador.valor(f.productoId, 'costo')
        const costo = costoDe(f)
        if (costo === null) return <span className="font-sans text-grisclaro">sin costo</span>
        return (
          <>
            {escrito !== undefined && costoConIva && <span className="mr-2 text-xs text-gris">{clp(Number(escrito))} con IVA</span>}
            {clp(costo)}
          </>
        )
      },
      alEditar: (f) => String(borrador.valor(f.productoId, 'costo') ?? ''),
      leer: (texto, f) =>
        precioEscrito(texto, { actual: costoConIva ? null : costoDe(f), guardado: costoConIva ? null : f.costo, puedeSerCero: true }),
    },
    {
      id: 'precio',
      titulo: 'Precio nuevo',
      ancho: 9,
      numero: (f) => (borrador.valor(f.productoId, 'precio') === undefined ? null : precioDe(f)),
      ver: (f) =>
        borrador.valor(f.productoId, 'precio') === undefined ? (
          <Hueco>{clp(f.precio)}</Hueco>
        ) : (
          <span className="font-semibold">{clp(precioDe(f))}</span>
        ),
      leer: (texto, f) => precioEscrito(texto, { actual: precioDe(f), guardado: f.precio }),
    },
    {
      id: 'deja',
      titulo: 'Deja',
      detalle: 'sin IVA',
      ancho: 7,
      ordena: true,
      filtro: filtro('deja'),
      numero: (f) => dejaEl(f, precioDe(f), costoDe(f)),
      ver: (f) => {
        const deja = dejaEl(f, precioDe(f), costoDe(f))
        return deja === null ? <span className="text-grisclaro">—</span> : <span className={deja <= 0 ? 'text-error' : ''}>{clp(deja)}</span>
      },
    },
  ]
  // En el celular caben dos columnas: el nombre y el precio nuevo. Las demás, deslizando.
  const [enCelular] = useState(() => window.matchMedia('(max-width: 639px)').matches)
  const esDeLasPrimeras = (c: { id: string }) => c.id === 'nombre' || c.id === 'precio'
  const aLaVista = enCelular ? [...columnas.filter(esDeLasPrimeras), ...columnas.filter((c) => !esDeLasPrimeras(c))] : columnas

  return (
    <div>
      <PageHeader
        title="Cambiar precios"
        subtitle="Rehace los precios de hoy de una sola vez. Solo se guarda lo que cambies."
        action={
          <GuardarCambios
            cuantos={borrador.celdas.length}
            guardando={guardando}
            onGuardar={guardarSiEstanBien}
            onDeshacer={borrador.deshacer}
          />
        }
      />

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Buscar un producto"
          className="max-w-sm"
        />
        {categorias.length > 0 && (
          <div className="w-full sm:w-52">
            <Select value={categoria} onChange={(e) => setCategoria(e.target.value)} aria-label="Estante">
              <option value="">Todos los estantes</option>
              {categorias.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </Select>
          </div>
        )}
        {categorias.length > 0 && (
          <Button variant="ghost" onClick={() => setPorEstante(true)}>
            Subir o bajar un estante
          </Button>
        )}
        <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={soloPorKilo}
            onChange={(e) => setSoloPorKilo(e.target.checked)}
            className="h-5 w-5 accent-acento"
          />
          Solo lo que se vende por kilo
        </label>
        <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={costoConIva}
            onChange={(e) => setCostoConIva(e.target.checked)}
            className="h-5 w-5 accent-acento"
          />
          Escribo el costo con IVA, como viene en la factura
        </label>
      </div>

      {loading && <Loading />}
      {error !== null && <ErrorBox message={error} />}

      {data !== null && ordenadas.length === 0 && (
        <EmptyState
          accion={escribirRangos(rangos) === '' ? undefined : { texto: 'Quitar los filtros', onClick: () => setRangos({}) }}
          message={
            q.trim() === '' && !soloPorKilo && categoria === '' && escribirRangos(rangos) === ''
              ? 'No tienes productos activos.'
              : 'Ningún producto coincide con lo que elegiste.'
          }
        />
      )}

      {ordenadas.length > 0 && (
        <>
          <Card>
            <TablaExcel
              nombre="Precios"
              columnas={aLaVista}
              filas={ordenadas.slice((pagina - 1) * porPagina, pagina * porPagina)}
              idDe={(f) => f.productoId}
              cambiada={(f, campo) => borrador.valor(f.productoId, campo) !== undefined}
              onCambios={borrador.anotar}
              onDeshacer={borrador.deshacer}
              orden={orden}
              onOrden={setOrden}
              cuenta={rangoDeLaPagina(pagina, porPagina, ordenadas.length, { singular: 'producto', plural: 'productos' }, (data ?? []).length)}
              pagina={pagina}
              paginas={paginas}
              onIr={(n) => setLugar({ deCual, pagina: n })}
            />
          </Card>
          {/* QUE LA COLUMNA "DEJA" NO SE LEA COMO PRECIO MENOS COSTO. El que
              rehace los precios a las seis de la mañana tiene que saber que el
              IVA ya está descontado, o va a creer que le bajaron la ganancia.

              Y SI EL CATÁLOGO NO LLEGÓ, DECIRLO. Sin él no se sabe quién es
              exento y a todos se les descuenta el 19%: es la única forma de que
              la pantalla siga sirviendo a las seis de la mañana, pero callarlo
              sería mostrar un número más bajo del real sin avisar. */}
          <p className="mt-2 text-xs text-gris">
            {EL_MARGEN_ES_SIN_IVA}
            {catalogoQ.error !== null &&
              ' No se pudo leer cuáles productos son exentos, así que la columna Deja les descuenta el 19% a todos.'}
          </p>
        </>
      )}

      {porEstante && data !== null && (
        <PorcentajeAlEstante
          filas={data}
          categorias={categorias}
          categoriaInicial={categoria}
          onClose={() => setPorEstante(false)}
          onGuardado={(ids) => {
            // Lo tipeado a mano en esos productos ya no vale: manda lo recién guardado.
            borrador.guardadas(borrador.celdas.filter((c) => c.campo === 'precio' && ids.includes(c.id)))
            setPorEstante(false)
            reload()
          }}
        />
      )}

      {losPrecios.pregunta}
    </div>
  )
}

/**
 * SUBIR O BAJAR UN PORCENTAJE A TODO UN ESTANTE (24-10-2026).
 *
 * "Subió la cerveza un 8%" eran cuarenta precios tipeados uno por uno. Acá se
 * elige el estante, cuánto sube o baja y a cuánto se redondea, se mira cómo
 * queda cada precio y recién ahí se confirma. Nada se guarda sin ver la lista.
 */
function PorcentajeAlEstante({
  filas,
  categorias,
  categoriaInicial,
  onClose,
  onGuardado,
}: {
  filas: readonly Fila[]
  categorias: readonly string[]
  categoriaInicial: string
  onClose: () => void
  onGuardado: (productoIds: string[]) => void
}) {
  const [categoria, setCategoria] = useState(categoriaInicial || categorias[0] || '')
  const [sube, setSube] = useState(true)
  const [texto, setTexto] = useState('')
  const [redondeo, setRedondeo] = useState<Redondeo>(10)
  const [guardando, setGuardando] = useState(false)

  const escrito = leerPorcentaje(texto)
  const porcentaje = escrito === null ? null : sube ? Math.abs(escrito) : -Math.abs(escrito)
  const fueraDeRango = porcentaje !== null && (porcentaje < PORCENTAJE_MINIMO || porcentaje > PORCENTAJE_MAXIMO)
  const quedan = useMemo(
    () => (porcentaje === null ? [] : preciosConPorcentaje(filas, { categoria, porcentaje, redondeo })),
    [filas, categoria, porcentaje, redondeo],
  )

  async function confirmar() {
    setGuardando(true)
    try {
      const resultado = await preciosApi.repreciar(quedan.map((p) => ({ productoId: p.productoId, precio: p.queda })))
      if (resultado.fallidos.length === 0) {
        toast(resultado.actualizados === 1 ? 'Precio cambiado' : `${resultado.actualizados} precios cambiados`)
      } else {
        toast(`${resultado.actualizados} cambiados, ${resultado.fallidos.length} con problema`, 'error')
      }
      onGuardado(quedan.map((p) => p.productoId))
    } catch (e) {
      toast(e instanceof Error ? e.message : 'No se pudieron cambiar los precios', 'error')
    } finally {
      setGuardando(false)
    }
  }

  return (
    <Modal open onClose={onClose} title="Subir o bajar todo un estante" ancho="lg">
      <div className="space-y-4">
        <div className="flex flex-wrap items-end gap-3">
          <label className="block text-sm">
            <span className="mb-1 block font-medium">Estante</span>
            <Select value={categoria} onChange={(e) => setCategoria(e.target.value)} className="w-52">
              {categorias.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </Select>
          </label>
          <div className="flex gap-2" role="group" aria-label="Subir o bajar">
            <Button variant={sube ? 'primary' : 'ghost'} onClick={() => setSube(true)}>
              Subir
            </Button>
            <Button variant={sube ? 'ghost' : 'primary'} onClick={() => setSube(false)}>
              Bajar
            </Button>
          </div>
          <label className="block text-sm">
            <span className="mb-1 block font-medium">Cuánto (%)</span>
            <Input
              value={texto}
              onChange={(e) => setTexto(e.target.value)}
              inputMode="decimal"
              placeholder="8"
              className="w-24 text-right font-mono tabular-nums"
            />
          </label>
          <label className="block text-sm">
            <span className="mb-1 block font-medium">Redondear a</span>
            <Select
              value={String(redondeo)}
              onChange={(e) => setRedondeo(Number(e.target.value) as Redondeo)}
              className="w-40"
            >
              <option value="10">$10</option>
              <option value="50">$50</option>
              <option value="1">Sin redondear</option>
            </Select>
          </label>
        </div>

        {fueraDeRango && (
          <p className="text-sm text-error">
            Eso es mucho de una vez. Se puede bajar hasta un {Math.abs(PORCENTAJE_MINIMO)}% y subir hasta un{' '}
            {PORCENTAJE_MAXIMO}%.
          </p>
        )}
        {porcentaje !== null && !fueraDeRango && quedan.length === 0 && (
          <p className="text-sm text-gris">Con eso ningún precio de {categoria} cambia.</p>
        )}
        {porcentaje === null && (
          <p className="text-sm text-gris">Escribe cuánto sube o baja, y te mostramos cómo queda cada precio.</p>
        )}

        {quedan.length > 0 && (
          <div>
            <p className="mb-2 text-sm">
              {quedan.length === 1 ? 'Así queda el precio' : `Así quedan los ${quedan.length} precios`} de {categoria}.
              Revísalos antes de confirmar.
            </p>
            <div className="max-h-72 overflow-y-auto rounded-lg border border-linea">
              <table className="w-full text-sm">
                <thead className="sticky top-0 bg-bgsoft text-left text-xs text-grisclaro">
                  <tr>
                    <th className="px-3 py-2 font-medium">Producto</th>
                    <th className="px-3 py-2 text-right font-medium">Antes</th>
                    <th className="px-3 py-2 text-right font-medium">Queda</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-linea">
                  {quedan.map((p) => (
                    <tr key={p.productoId}>
                      <td className="px-3 py-2">{p.nombre}</td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums text-gris">{clp(p.antes)}</td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums font-medium">{clp(p.queda)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button onClick={() => void confirmar()} disabled={quedan.length === 0 || fueraDeRango || guardando}>
            {guardando
              ? 'Guardando'
              : quedan.length === 1
                ? 'Cambiar 1 precio'
                : `Cambiar ${quedan.length} precios`}
          </Button>
        </div>
      </div>
    </Modal>
  )
}
