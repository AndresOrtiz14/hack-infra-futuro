import { useMemo, useState } from 'react'
import { productosApi, type Producto } from '../api/productos'
import { cantidad, clp } from '../lib/format'
import { toast } from '../lib/toast'
import { sePesaOMide } from '../lib/unidades'
import { useDeAPoco } from '../lib/useDeAPoco'
import {
  asiVaAQuedar,
  filaPropuesta,
  filaVacia,
  filasDelGrupo,
  gruposSugeridos,
  planDeVinculo,
  resumenDelGrupo,
  sePuedeSugerir,
  vincularUnaPorUna,
  type FilaDeVinculo,
  type ResultadoDeVincular,
} from '../lib/vincular-productos'
import { VerMas } from './ListaDeAPoco'
import { SelectorDeProducto } from './SelectorDeProducto'
import { Button, CampoCantidad, CampoPesos, Modal } from './ui'

/**
 * VINCULAR PRODUCTOS, DESDE LA LISTA (25-10-2026, la opción D que eligió el
 * dueño).
 *
 * Juntar el six pack con la lata se hacía desde la ficha del six pack, al
 * final, de a una (ver `JuntarComoPresentacion`, que sigue ahí). Acá se hace
 * desde Productos y de varias a la vez:
 *
 * 1. Primero los GRUPOS SUGERIDOS: por el nombre, los que parecen el mismo
 *    producto en distintos tamaños (ver `lib/vincular-productos`).
 * 2. "Revisar y vincular" abre el grupo para mirarlo: el suelto, sus packs con
 *    cuántas traen y su precio, y cómo va a quedar el stock. "Elegir a mano"
 *    abre lo mismo, vacío.
 *
 * NINGUNO SE JUNTA SIN REVISIÓN: la sugerencia solo llena los campos. Juntar
 * desactiva la ficha del pack y le pasa su stock a la lata.
 *
 * Fuera por ahora: "+ Un pack que no tiene ficha" del diseño. Eso es agregar
 * una presentación nueva, y ya se hace en la ficha del producto.
 */
export function VincularProductos({
  productos,
  stock,
  onClose,
  onVinculado,
  titulo = 'Vincular productos',
}: {
  /** El catálogo entero, como lo trae Productos (con los inactivos). */
  productos: Producto[]
  /** Cuánto hay de cada uno en este local, o `null` sin permiso de Stock o mientras llega. */
  stock: ReadonlyMap<string, { cantidad: number }> | null
  onClose: () => void
  /** Se juntó al menos una ficha: la lista de atrás tiene que recargarse. */
  onVinculado: () => void
  /** Con la palabra del rubro, igual que el botón que la abre. */
  titulo?: string
}) {
  const [revisando, setRevisando] = useState(false)
  const [baseId, setBaseId] = useState('')
  const [cambiandoBase, setCambiandoBase] = useState(false)
  const [filas, setFilas] = useState<FilaDeVinculo[]>([])
  const [paraComprar, setParaComprar] = useState(false)
  const [guardando, setGuardando] = useState(false)
  const [resultado, setResultado] = useState<ResultadoDeVincular | null>(null)

  const porId = useMemo(() => new Map(productos.map((p) => [p.id, p])), [productos])
  const grupos = useMemo(() => gruposSugeridos(productos), [productos])
  const tramo = useDeAPoco(grupos, 'grupos')

  /** Las fichas ya puestas en una fila (y el suelto): no se ofrecen en otra. */
  const claveDeOcupadas = [baseId, ...filas.map((f) => f.fichaId)].filter((id) => id !== '').join('|')
  const ocupadas = useMemo(() => new Set(claveDeOcupadas.split('|')), [claveDeOcupadas])
  /** El suelto puede tener ya sus presentaciones; lo que se arma en la cocina, no (no lleva stock). */
  const candidatosBase = useMemo(
    () => productos.filter((p) => p.activo && !p.sePrepara && (p.id === baseId || !ocupadas.has(p.id))),
    [productos, ocupadas, baseId],
  )
  /** La ficha que va adentro no puede tener presentaciones propias: el servidor no la junta. */
  const elegibles = useMemo(() => productos.filter((p) => sePuedeSugerir(p) && p.id !== baseId), [productos, baseId])

  const base = porId.get(baseId) ?? null
  const plan = planDeVinculo({ base, filas, productos: porId, paraComprar })
  const stockDe = stock === null ? null : (id: string) => stock.get(id)?.cantidad ?? 0
  const queda = plan.ok && base !== null ? asiVaAQuedar({ base, pedidos: plan.pedidos, stockDe }) : null
  const porUnidad = !sePesaOMide(base?.unidad)

  function abrir(nuevoBaseId: string, nuevasFilas: FilaDeVinculo[]) {
    setBaseId(nuevoBaseId)
    setCambiandoBase(false)
    setFilas(nuevasFilas)
    setParaComprar(false)
    setResultado(null)
    setRevisando(true)
  }

  async function vincular() {
    if (!plan.ok || base === null) {
      toast(plan.ok ? 'Elige el producto suelto, el más chico.' : plan.problema, 'error')
      return
    }
    setGuardando(true)
    setResultado(null)
    const r = await vincularUnaPorUna(plan.pedidos, (id, body) => productosApi.juntar(id, body))
    setGuardando(false)
    if (r.quedaron.length > 0) onVinculado()
    if (r.noQuedaron.length === 0) {
      const cuales = r.quedaron.map((q) => q.nombre).join(', ')
      toast(
        r.quedaron.length === 1
          ? `Listo: ${cuales} quedó como presentación de ${base.nombre}`
          : `Listo: ${cuales} quedaron como presentaciones de ${base.nombre}`,
      )
      setRevisando(false)
      return
    }
    // Las que quedaron salen de la lista: tocar Vincular otra vez manda solo las que faltan.
    const quedaron = new Set(r.quedaron.map((q) => q.id))
    setFilas((fs) => fs.filter((f) => !quedaron.has(f.fichaId)))
    setResultado(r)
    toast(
      r.quedaron.length === 0 ? 'No se pudo vincular: mira el motivo abajo' : 'Algunas no se pudieron vincular: mira cuáles abajo',
      'error',
    )
  }

  const cambiarFila = (clave: string, fila: FilaDeVinculo) => setFilas((fs) => fs.map((f) => (f.clave === clave ? fila : f)))

  return (
    <Modal open onClose={onClose} title={titulo} ancho="lg">
      {!revisando ? (
        <div>
          <p className="-mt-2 mb-4 text-sm text-gris">
            Por el nombre, estos parecen ser el mismo producto en distintos tamaños.
          </p>
          {grupos.length === 0 ? (
            <div className="rounded-xl border border-dashed border-linea p-4 text-sm">
              <p className="font-medium">No encontramos productos que parezcan el mismo en distintos tamaños.</p>
              <p className="mt-1 text-gris">Si tienes el six pack o la caja cargados aparte, elígelos a mano.</p>
            </div>
          ) : (
            <ul className="space-y-2.5">
              {tramo.visibles.map((g, i) => (
                <li key={g.suelto.id} className="flex flex-wrap items-center gap-3 rounded-xl border border-linea px-4 py-3.5">
                  <div className="min-w-0 flex-[1_1_320px]">
                    <div className="text-base font-semibold">{g.suelto.nombre}</div>
                    <div className="mt-1 text-[13px] text-gris">{resumenDelGrupo(g)}</div>
                  </div>
                  <Button
                    variant={i === 0 ? 'primary' : 'ghost'}
                    className="w-full whitespace-nowrap font-semibold sm:w-auto"
                    onClick={() => abrir(g.suelto.id, filasDelGrupo(g))}
                  >
                    Revisar y vincular
                  </Button>
                </li>
              ))}
            </ul>
          )}
          <VerMas tramo={tramo} onClick={tramo.verMas} />
          <div className="mt-5 flex flex-wrap items-center justify-between gap-2">
            <span className="text-[13px] text-gris">
              {grupos.length === 0
                ? 'Nada se junta sin que lo revises.'
                : `${cantidad(grupos.length)} ${grupos.length === 1 ? 'grupo encontrado' : 'grupos encontrados'}. Ninguno se junta sin que lo revises.`}
            </span>
            <Button variant="ghost" className="font-semibold" onClick={() => abrir('', [filaVacia()])}>
              Elegir a mano
            </Button>
          </div>
        </div>
      ) : (
        <div>
          <p className="-mt-2 mb-4 text-sm text-gris">
            La lata, el six pack y la caja quedan como un solo producto, con un solo stock.
          </p>

          <section className="space-y-2">
            <h3 className="text-[13px] font-semibold text-gris">1 · El producto suelto, el más chico</h3>
            {base !== null && !cambiandoBase ? (
              <div className="flex items-center justify-between gap-3 rounded-xl border border-linea px-3.5 py-3">
                <div className="min-w-0">
                  <div className="text-base font-semibold">{base.nombre}</div>
                  <div className="text-xs text-gris">
                    {[
                      stockDe !== null ? `Stock ${cantidad(stockDe(base.id), base.unidad)}` : null,
                      clp(base.precio),
                      base.codigo,
                    ]
                      .filter((x) => x !== null && x !== '')
                      .join(' · ')}
                  </div>
                </div>
                <button
                  type="button"
                  className="min-h-11 shrink-0 rounded-lg px-3 text-sm text-acento hover:bg-bgsoft"
                  onClick={() => setCambiandoBase(true)}
                >
                  Cambiar
                </button>
              </div>
            ) : (
              <SelectorDeProducto
                productos={candidatosBase}
                value={baseId}
                onChange={(id) => {
                  setBaseId(id)
                  setCambiandoBase(false)
                }}
                etiqueta="El producto suelto"
                placeholder="Escribe o escanea el producto suelto"
                detalle={(p) => clp(p.precio)}
              />
            )}
          </section>

          <section className="mt-5 space-y-2">
            <h3 className="text-[13px] font-semibold text-gris">2 · Sus packs y cajas</h3>
            <div className="hidden grid-cols-[1fr_96px_130px_44px] gap-2 px-0.5 text-xs text-gris sm:grid">
              <span>Ficha que va adentro</span>
              <span>Trae</span>
              <span>Precio</span>
              <span />
            </div>
            {filas.map((fila) => (
              <FilaDeFicha
                key={fila.clave}
                fila={fila}
                elegibles={elegibles}
                ocupadas={ocupadas}
                porUnidad={porUnidad}
                nombre={porId.get(fila.fichaId)?.nombre ?? null}
                onChange={(f) => cambiarFila(fila.clave, f)}
                onElegir={(id) => {
                  const ficha = porId.get(id)
                  if (ficha) cambiarFila(fila.clave, filaPropuesta(ficha, fila.clave))
                }}
                onQuitar={() => setFilas((fs) => fs.filter((f) => f.clave !== fila.clave))}
              />
            ))}
            <div className="flex flex-wrap gap-4">
              <button
                type="button"
                className="min-h-11 px-1 text-sm font-semibold text-acento"
                onClick={() => setFilas((fs) => [...fs, filaVacia()])}
              >
                + Agregar otra ficha
              </button>
            </div>
            <label className="flex min-h-11 items-center gap-2 text-sm">
              <input
                type="checkbox"
                className="h-5 w-5"
                checked={paraComprar}
                onChange={(e) => setParaComprar(e.target.checked)}
              />
              También los compras así al proveedor
            </label>
          </section>

          <section className="mt-4 space-y-2 rounded-xl border border-linea bg-bgsoft p-4">
            <h3 className="text-[13px] font-semibold text-gris">Así va a quedar</h3>
            {queda === null ? (
              <p className="text-sm text-gris">{plan.ok ? 'Elige el producto suelto, el más chico.' : plan.problema}</p>
            ) : (
              <>
                <div className="flex flex-wrap gap-2 text-sm">
                  {queda.presentaciones.map((texto) => (
                    <span key={texto} className="rounded-lg border border-linea bg-white px-3 py-2">
                      {texto}
                    </span>
                  ))}
                </div>
                {queda.stock !== null && (
                  <p className="text-sm">
                    Stock: {queda.stock.cuenta} = <strong>{queda.stock.total}</strong>
                  </p>
                )}
              </>
            )}
            <p className="text-xs text-gris">
              Los códigos de barras de cada ficha siguen funcionando en Vender. Las fichas de los packs y las cajas se
              desactivan, y sus ventas de antes se siguen viendo.
            </p>
          </section>

          {resultado !== null && (
            <div role="alert" className="mt-4 space-y-2 rounded-xl border border-errorlinea bg-errorbg p-4 text-sm">
              {resultado.quedaron.length > 0 && (
                <p>
                  <span className="font-medium">Quedaron vinculadas: </span>
                  {resultado.quedaron.map((q) => q.nombre).join(', ')}.
                </p>
              )}
              <div>
                <p className="font-medium text-error">No quedaron:</p>
                <ul className="mt-1 list-disc space-y-1 pl-5">
                  {resultado.noQuedaron.map((x) => (
                    <li key={x.id}>
                      {x.nombre}: {x.motivo}
                    </li>
                  ))}
                </ul>
              </div>
              <p className="text-gris">Corrige lo que dice y vuelve a tocar Vincular: se mandan solo las que faltan.</p>
            </div>
          )}

          <div className="mt-5 flex flex-wrap justify-end gap-2">
            <Button variant="ghost" onClick={() => setRevisando(false)} disabled={guardando}>
              Volver a las sugerencias
            </Button>
            <Button onClick={() => void vincular()} disabled={guardando} className="font-semibold">
              {guardando ? 'Vinculando...' : 'Vincular'}
            </Button>
          </div>
        </div>
      )}
    </Modal>
  )
}

/**
 * UNA FILA DE "SUS PACKS Y CAJAS": la ficha (con buscador y lector), cuántas
 * trae, el precio y quitar. En el celular la ficha va arriba, a todo el ancho,
 * y lo demás abajo con su nombre a la vista.
 */
function FilaDeFicha({
  fila,
  elegibles,
  ocupadas,
  porUnidad,
  nombre,
  onChange,
  onElegir,
  onQuitar,
}: {
  fila: FilaDeVinculo
  elegibles: Producto[]
  ocupadas: ReadonlySet<string>
  porUnidad: boolean
  nombre: string | null
  onChange: (fila: FilaDeVinculo) => void
  onElegir: (fichaId: string) => void
  onQuitar: () => void
}) {
  // Una lista por fila, sin las que ya están en otra; memorizada para que el
  // buscador del selector no se rearme en cada tecla.
  const opciones = useMemo(
    () => elegibles.filter((p) => p.id === fila.fichaId || !ocupadas.has(p.id)),
    [elegibles, ocupadas, fila.fichaId],
  )
  const de = nombre ?? 'esta ficha'
  return (
    <div className="grid grid-cols-[1fr_1fr_44px] items-start gap-2 sm:grid-cols-[1fr_96px_130px_44px]">
      <div className="col-span-3 sm:col-span-1">
        <SelectorDeProducto
          productos={opciones}
          value={fila.fichaId}
          onChange={onElegir}
          etiqueta="Ficha que va adentro"
          placeholder="El six pack o la caja"
          detalle={(p) => clp(p.precio)}
        />
      </div>
      <label className="block">
        <span className="mb-1 block text-xs text-gris sm:hidden">Trae</span>
        <CampoCantidad
          porUnidad={porUnidad}
          value={fila.trae}
          onChange={(trae) => onChange({ ...fila, trae })}
          aria-label={`Cuántas trae ${de}`}
          placeholder="6"
          className="text-right"
        />
      </label>
      <label className="block">
        <span className="mb-1 block text-xs text-gris sm:hidden">Precio</span>
        <CampoPesos
          value={fila.precio}
          onChange={(precio) => onChange({ ...fila, precio })}
          aria-label={`Precio de ${de}`}
          className="text-right"
        />
      </label>
      <button
        type="button"
        aria-label={`Quitar ${de}`}
        onClick={onQuitar}
        className="mt-5 grid h-11 w-11 place-items-center rounded-lg text-xl text-gris transition-colors hover:bg-bgsoft hover:text-tinta sm:mt-0"
      >
        ×
      </button>
    </div>
  )
}
