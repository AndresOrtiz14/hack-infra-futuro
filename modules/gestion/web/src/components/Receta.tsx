import { useMemo, useState } from 'react'
import { productosApi, type Producto, type Receta } from '../api/productos'
import { useFetch } from '../lib/useFetch'
import { buscadorDe, camposDeProducto } from '../lib/buscar'
import { toast } from '../lib/toast'
import { clp, porcentaje } from '../lib/format'
import { Button, ErrorBox, Input, Loading, Modal } from './ui'

/** Una línea de la receta tal como se escribe en pantalla, todavía en texto. */
interface FilaDeReceta {
  insumoId: string
  cantidad: string
  /** Vacío usa la unidad del insumo, que es como se comportan las recetas viejas. */
  unidad: string
}

/**
 * Qué hacer al tocar "Guardar receta".
 *
 * Mientras la receta del servidor no llegó hay que ESPERAR: la pantalla arranca
 * en blanco, y en blanco significa "este plato ya no lleva insumos". El que
 * abría la receta y guardaba rápido le borraba al plato la receta que ya tenía
 * cargada, sin haber tocado un solo campo.
 */
export function queHacerConLaReceta(input: {
  llegoDelServidor: boolean
  filas: FilaDeReceta[]
}):
  | { accion: 'esperar' }
  | { accion: 'borrar' }
  | { accion: 'guardar'; insumos: Array<{ insumoId: string; cantidad: number; unidad?: string }> } {
  if (!input.llegoDelServidor) return { accion: 'esperar' }
  const limpias = input.filas
    .filter((f) => f.insumoId !== '')
    .map((f) => ({
      insumoId: f.insumoId,
      cantidad: Number(f.cantidad.replace(',', '.')),
      ...(f.unidad.trim() !== '' ? { unidad: f.unidad.trim() } : {}),
    }))
  // Sin insumos es una decisión, no un descuido: el plato deja de tener receta.
  if (limpias.length === 0) return { accion: 'borrar' }
  return { accion: 'guardar', insumos: limpias }
}

/**
 * Por qué no se puede decir cuánto deja el plato.
 *
 * Son DOS problemas con arreglos distintos y la pantalla tiene que decir cuál
 * es. "Le falta el costo" cuando el costo está cargado y lo que no cuadra es la
 * unidad manda a la persona a mirar donde no es, y se vuelve con las manos
 * vacías creyendo que el sistema está roto.
 */
export function porQueNoSePuedeCostear(receta: {
  insumosSinCosto: number
  insumosSinConvertir: number
}): string | null {
  if (receta.insumosSinConvertir > 0) {
    const n = receta.insumosSinConvertir
    return n === 1
      ? 'A un insumo no le puedo pasar la unidad de la receta a la del stock (gramos contra litros, por ejemplo). Corrige la unidad de esa línea.'
      : `A ${n} insumos no les puedo pasar la unidad de la receta a la del stock (gramos contra litros, por ejemplo). Corrige la unidad de esas líneas.`
  }
  if (receta.insumosSinCosto > 0) {
    const n = receta.insumosSinCosto
    return n === 1
      ? 'A un insumo le falta el costo. Cárgalo en Productos.'
      : `A ${n} insumos les falta el costo. Cárgalos en Productos.`
  }
  return null
}

/** Cómo llegar a la receta de este producto. Cambia según de dónde se abra. */
export interface ApiDeReceta {
  leer: (productoId: string) => Promise<Receta | null>
  guardar: (
    productoId: string,
    insumos: Array<{ insumoId: string; cantidad: number; unidad?: string }>,
    /** El servidor del 19-10 contesta el costo que quedó en la ficha del plato; el de antes, nada. */
  ) => Promise<{ costo?: number | null } | void>
  borrar: (productoId: string) => Promise<void>
}

/**
 * Qué insumos consume un producto y cuánto deja.
 *
 * VIVE EN COMPONENTES Y NO EN UNA PÁGINA porque se abre desde dos lados: desde
 * la lista de Recetas y desde la ficha del producto, que es donde están el
 * stock, el costo y la unidad con la que esta pantalla hace las cuentas. Las
 * dos escriben la misma receta.
 *
 * La forma de llegar al servidor entra por `api` en vez de estar cableada (hoy
 * es siempre `lib/receta-del-producto`, la ruta del producto, que pide el
 * módulo de recetas).
 */
export function RecetaDeProducto({
  productoId,
  nombre,
  api,
  onClose,
}: {
  productoId: string
  nombre: string
  api: ApiDeReceta
  onClose: () => void
}) {
  const recetaQ = useFetch<Receta | null>(() => api.leer(productoId), [productoId])
  /**
   * LA RECETA DEL PLATO, o `null` si todavía no tiene.
   *
   * El servidor contesta "todavía no tiene receta" con una respuesta SIN CUERPO,
   * y sin cuerpo el cliente devuelve `undefined`, no `null`. Comparar contra
   * `null` dejaba pasar ese `undefined` y la pantalla reventaba entera —en
   * blanco, sin poder cerrar— justo al tocar "Cargar la receta" en un plato que
   * no la tiene, que es el caso más común de todos. Se normaliza acá, una vez,
   * y las dos puertas (Recetas y la ficha del producto) quedan arregladas.
   */
  const receta = recetaQ.data ?? null
  const productosQ = useFetch<Producto[]>(() => productosApi.listar())
  const [insumos, setInsumos] = useState<FilaDeReceta[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busqueda, setBusqueda] = useState('')
  const producto = (productosQ.data ?? []).find((p) => p.id === productoId)
  const [sePrepara, setSePrepara] = useState<boolean | null>(null)
  const seArmaEnElMomento = sePrepara ?? producto?.sePrepara ?? false

  // Sin tildes y en cualquier orden, como en Vender. Se prepara una vez por catálogo, no por tecla.
  const buscador = useMemo(() => buscadorDe(productosQ.data ?? [], camposDeProducto), [productosQ.data])

  /**
   * Los insumos que se ofrecen, por orden alfabético.
   *
   * Venían en el orden en que se cargaron, que para un catálogo de ochocientos
   * productos es ninguno. El buscador filtra los tres desplegables a la vez: es
   * un control y no uno por renglón, que en una receta de diez líneas serían
   * diez cajas de texto para lo mismo.
   */
  const productos = useMemo(() => {
    return (productosQ.data ?? [])
      .filter((p) => p.id !== productoId)
      .filter(buscador.filtro(busqueda))
      .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'))
  }, [productosQ.data, productoId, busqueda, buscador])

  /**
   * Si ya sabemos qué receta tiene el plato.
   *
   * Con el pedido en el aire no se puede editar ni guardar: lo que hay en
   * pantalla todavía no es la receta del plato, es el vacío de antes de que
   * llegue. Si falló, tampoco: no sabemos qué había, y guardar encima sería
   * apostar.
   */
  const llegoLaReceta = !recetaQ.loading && recetaQ.error === null
  // El estado editable nace de lo que vino del servidor, la primera vez que llega.
  const filas =
    insumos ??
    (receta?.insumos ?? []).map((i) => ({
      insumoId: i.insumoId,
      cantidad: String(i.cantidad),
      unidad: i.unidad ?? '',
    }))

  function cambiar(indice: number, campo: 'insumoId' | 'cantidad' | 'unidad', valor: string) {
    setInsumos(filas.map((f, i) => (i === indice ? { ...f, [campo]: valor } : f)))
  }

  async function guardar() {
    const plan = queHacerConLaReceta({ llegoDelServidor: llegoLaReceta, filas })
    // Todavía no sabemos qué receta tiene el plato: guardar ahora la borraría.
    if (plan.accion === 'esperar') return
    try {
      // Se guarda junto con la receta: si un producto lleva insumos y no tiene
      // stock propio, es porque se arma en el momento, y separarlo en dos pantallas lleva a que uno quede sin
      // el otro y el stock del plato se hunda en negativo.
      if (sePrepara !== null && sePrepara !== (producto?.sePrepara ?? false)) {
        await productosApi.actualizar(productoId, { sePrepara })
      }
      let costo: number | null = null
      if (plan.accion === 'borrar') {
        await api.borrar(productoId)
      } else {
        const respuesta = await api.guardar(productoId, plan.insumos)
        costo = typeof respuesta?.costo === 'number' ? respuesta.costo : null
      }
      // El costo de la receta queda escrito en la ficha del plato: se dice, para
      // que no sorprenda verlo cambiado en Productos.
      toast(costo !== null ? `Receta guardada. El costo del plato quedó en ${clp(costo)}` : 'Receta guardada')
      onClose()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo guardar')
    }
  }

  const noSePuedeCostear = receta === null ? null : porQueNoSePuedeCostear(receta)

  return (
    <Modal open onClose={onClose} title={`Receta de ${nombre}`}>
      <div className="space-y-3">
        {recetaQ.loading && <Loading />}

        {/* Lo que cuesta y lo que deja, arriba de todo: es la razón por la que
            alguien carga una receta. */}
        {receta !== null && receta.insumos.length > 0 && (
          <div className="rounded-lg border border-linea p-3 text-sm">
            {noSePuedeCostear !== null ? (
              <p className="text-alerta">No puedo decirte cuánto deja: {noSePuedeCostear}</p>
            ) : (
              <div className="flex flex-wrap gap-x-6 gap-y-1">
                <span>
                  <span className="text-gris">Te cuesta</span>{' '}
                  <span className="font-mono tabular-nums font-medium">
                    {clp(receta.costo ?? 0)}
                  </span>
                </span>
                <span>
                  <span className="text-gris">Lo vendes a</span>{' '}
                  <span className="font-mono tabular-nums font-medium">
                    {clp(receta.precio)}
                  </span>
                </span>
                <span>
                  <span className="text-gris">Te deja</span>{' '}
                  <span
                    className={`font-mono tabular-nums font-medium ${
                      (receta.deja ?? 0) <= 0 ? 'text-error' : 'text-ok'
                    }`}
                  >
                    {clp(receta.deja ?? 0)}
                  </span>
                  {receta.margenPct !== null && (
                    <span className="ml-1 text-xs text-grisclaro">
                      ({porcentaje(receta.margenPct)})
                    </span>
                  )}
                </span>
              </div>
            )}
            <p className="mt-1 text-xs text-grisclaro">
              Lo que deja es sin IVA: esa parte se le debe al SII, no es tuya.
            </p>
          </div>
        )}

        <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-linea p-3 text-sm">
          <input
            type="checkbox"
            className="mt-0.5"
            checked={seArmaEnElMomento}
            onChange={(e) => setSePrepara(e.target.checked)}
          />
          <span>
            <span className="block font-medium">Se arma en el momento</span>
            <span className="block text-xs text-gris">
              Deja de contarse como existencias: no hay "seis sándwiches en la bodega". Lo que baja
              son sus insumos, cuando se vende.
            </span>
          </span>
        </label>

        {/* EL AVISO VA DONDE SE COMETE EL ERROR.
            Un producto o lleva su propio stock, o se explota por receta: nunca
            las dos. Con la marca apagada, vender esto NO baja los insumos —baja
            él—, y quien acaba de escribir "0,25 kg de carne" espera lo
            contrario. Decirlo acá, en el momento, evita el descubrimiento caro:
            el inventario de fin de mes con un hoyo que nadie sabe explicar. */}
        {llegoLaReceta && filas.length > 0 && !seArmaEnElMomento && (
          <p className="rounded-lg border border-alertalinea bg-alertabg p-3 text-xs text-alerta">
            Sin esta marca, este producto lleva su propio stock: al venderlo baja él y sus insumos
            no se tocan. La receta sirve igual para saber cuánto cuesta y para descontar al
            producir. Si se arma en el momento, márcalo arriba.
          </p>
        )}

        {/* Los insumos aparecen recién cuando llegó la receta del plato. Antes
            de eso la lista está vacía porque no sabemos, no porque el plato no
            lleve nada, y dejar editar ahí borraba lo que ya había cargado. */}
        {llegoLaReceta && filas.length > 0 && (
          <Input
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
            placeholder="Buscar un insumo por nombre"
            aria-label="Buscar un insumo"
          />
        )}

        {llegoLaReceta &&
          filas.map((fila, indice) => (
            <div key={indice} className="flex gap-2">
              <select
                value={fila.insumoId}
                onChange={(e) => cambiar(indice, 'insumoId', e.target.value)}
                className="min-w-0 flex-1 rounded-lg border border-linea bg-white px-3 py-2 text-sm outline-none focus:border-acento"
                aria-label="Insumo"
              >
                <option value="">Elige un insumo</option>
                {productos.map((p) => (
                  <option key={p.id} value={p.id}>
                    {/* La unidad del insumo va en el nombre porque es de lo que
                        depende la conversión: si el stock está en kilos, "250"
                        con la unidad en gramos es lo correcto y sin ella son
                        250 kilos. */}
                    {p.unidad ? `${p.nombre} (${p.unidad})` : p.nombre}
                  </option>
                ))}
              </select>
              {/* El ancho va en el envoltorio: `Input` ya trae `w-full`, y en un
                  flex el que gana es el del stylesheet, no el de la clase suelta. */}
              <div className="w-20 shrink-0">
                <Input
                  value={fila.cantidad}
                  onChange={(e) => cambiar(indice, 'cantidad', e.target.value)}
                  inputMode="decimal"
                  className="text-right font-mono tabular-nums"
                  aria-label="Cantidad"
                />
              </div>
              {/* En qué unidad se escribe la línea. Vacío usa la del insumo, que
                  es como se comportan todas las recetas que ya existían. */}
              <div className="w-20 shrink-0">
                <select
                  value={fila.unidad}
                  onChange={(e) => cambiar(indice, 'unidad', e.target.value)}
                  aria-label="Unidad"
                  className="w-full rounded-lg border border-linea bg-white px-2 py-2 text-sm outline-none focus:border-acento"
                >
                  <option value="">su unidad</option>
                  <option value="g">g</option>
                  <option value="kg">kg</option>
                  <option value="ml">ml</option>
                  <option value="lt">lt</option>
                  <option value="un">un</option>
                </select>
              </div>
              <Button
                variant="ghost"
                onClick={() => setInsumos(filas.filter((_, i) => i !== indice))}
              >
                ×
              </Button>
            </div>
          ))}

        {llegoLaReceta && (
          <Button
            variant="ghost"
            onClick={() => setInsumos([...filas, { insumoId: '', cantidad: '1', unidad: '' }])}
          >
            + Agregar insumo
          </Button>
        )}

        <p className="text-xs text-gris">
          Las cantidades son por UNA unidad del producto. Si escribes 250 en gramos y el insumo
          se lleva en kilos, la conversión la hace el sistema. Se descuentan del stock al producir,
          o al venderlo si se arma en el momento.
        </p>

        {/* Si no se pudo leer la receta no se guarda encima: no sabemos qué
            tenía el plato, y guardar sería borrarle lo que tuviera. */}
        {recetaQ.error !== null && (
          <ErrorBox message={`No se pudo leer la receta: ${recetaQ.error}. Vuelve a abrirla.`} />
        )}
        {error !== null && <ErrorBox message={error} />}

        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button onClick={() => void guardar()} disabled={!llegoLaReceta}>
            Guardar receta
          </Button>
        </div>
      </div>
    </Modal>
  )
}
