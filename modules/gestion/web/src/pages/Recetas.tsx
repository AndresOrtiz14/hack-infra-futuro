import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  productosApi,
  type Producto,
  type ProductoConReceta,
  type ProductoParaRevisar,
  type Receta,
} from '../api/productos'
import { useAuth } from '../lib/auth'
import { useFetch } from '../lib/useFetch'
import { puedeVer } from '../lib/permisos'
import { enTandas } from '../lib/en-tandas'
import { candidatosAReceta } from '../lib/candidatos-a-receta'
import { buscadorDe } from '../lib/buscar'
import { useTerminos } from '../lib/terminologia'
import { RecetaDeProducto } from '../components/Receta'
import { QueDejaCadaPlato } from '../components/QueDeja'
import type { PlatoQueDeja } from '../lib/que-deja'
import { RECETA_POR_EL_PRODUCTO } from '../lib/receta-del-producto'
import {
  Button,
  Card,
  EmptyState,
  ErrorBox,
  Input,
  Loading,
  PageHeader,
  Select,
} from '../components/ui'

/** Un plato de la lista: el producto y la receta que le llegó del servidor. */
interface FilaDeReceta {
  producto: Producto
  /** `null` = ese plato todavía no tiene receta cargada. */
  receta: Receta | null
}

/**
 * CUÁNTAS RECETAS SE PIDEN A LA VEZ.
 *
 * Seis es lo que un navegador manda en paralelo por conexión sin encolar, y es
 * poco para el servidor. Con `Promise.all` sobre el catálogo entero salían
 * ochocientos pedidos de una: el celular en el mostrador quedaba pensando y el
 * resto del sistema esperaba atrás de esa avalancha.
 */
const RECETAS_A_LA_VEZ = 6

/**
 * QUÉ PRODUCTOS LLEVAN RECETA, TODOS JUNTOS.
 *
 * Para saber cuáles ya tenían receta había que abrir los productos de a uno.
 * Esta pantalla es la lista, y el editor que abre es EL MISMO de siempre
 * (`components/Receta`), el que también abre la ficha del producto.
 * No hay un segundo editor: si lo hubiera, el día que cambie la conversión de
 * unidades cambiaría en uno solo.
 *
 * IDA Y VUELTA, que es lo que el dueño pidió: de la receta se va al plato
 * (`/productos?abrir=`) y del plato se vuelve a su receta.
 *
 * DE DÓNDE SALE LA LISTA. `GET /recetas` dice qué productos tienen receta, y
 * se le suman los que se arman en el momento (llevan receta aunque todavía no
 * se la hayan escrito) y los que el servidor marca para revisar. La regla de
 * juntarlos vive en `lib/candidatos-a-receta`. Las recetas mismas se piden
 * después, solo de esos, y no del catálogo entero: sobre ochocientos productos
 * serían ochocientos viajes para dibujar una pantalla. Para cualquier otro, el
 * selector del final carga la receta de cualquier producto del catálogo.
 */
export function Recetas() {
  const { user, config } = useAuth()
  const t = useTerminos()
  const modulos = config?.modulosActivos ?? []
  /**
   * EL CATÁLOGO, CON GUARDA.
   *
   * Esta pantalla se para sobre la lista de productos: los candidatos salen de
   * ahí y el selector del final también. Pero `GET /productos` exige el módulo
   * de inventario, y quien tiene recetas no siempre lo tiene otorgado: al
   * panadero al que solo le dieron Recetas la pantalla se le abría con un error
   * crudo del servidor y nada más. Sin catálogo no se pide, y la pantalla dice
   * qué falta y a quién pedírselo.
   */
  const conCatalogo = puedeVer(user, 'inventario', modulos)

  const productosQ = useFetch<Producto[]>(
    () => (conCatalogo ? productosApi.listar() : Promise.resolve([])),
    [conCatalogo],
  )

  const [q, setQ] = useState('')
  const [editando, setEditando] = useState<Producto | null>(null)
  const [otroProducto, setOtroProducto] = useState('')
  /** Escribir las recetas y mirar qué deja cada plato son dos trabajos distintos. */
  const [vista, setVista] = useState<'recetas' | 'costeo'>('recetas')

  const productos = productosQ.data ?? []

  /**
   * A quiénes hay que preguntarles cómo se reponen.
   *
   * Tienen receta Y ficha de stock propia, y nunca registraron una producción.
   * Puede ser una panadería que todavía no anotó su primera horneada —y
   * entonces está perfecta— o un producto al que se le olvidó marcar "se arma
   * en el momento", que es el que no descuenta NADA al venderse. Desde afuera
   * se ven igual, así que el sistema no elige por el dueño: pregunta.
   */
  const revisarQ = useFetch<ProductoParaRevisar[]>(() => productosApi.paraRevisar(), [])
  const [contestados, setContestados] = useState<string[]>([])

  /**
   * Los que tienen receta. Un servidor anterior a `GET /recetas` contesta con
   * error: la lista se arma igual con las otras dos fuentes, como antes.
   */
  const conRecetaQ = useFetch<ProductoConReceta[]>(
    () => productosApi.conReceta().catch(() => []),
    [],
  )

  /** Los productos que van en la lista: con receta, para revisar o que se arman en el momento. */
  const candidatos = useMemo(
    () => candidatosAReceta(productosQ.data ?? [], conRecetaQ.data ?? [], revisarQ.data ?? []),
    [productosQ.data, conRecetaQ.data, revisarQ.data],
  )

  /**
   * Las recetas de esos platos, de a seis por vez.
   *
   * La clave de las dependencias son los ids pegados con coma y no el arreglo:
   * un arreglo nuevo en cada render volvería a pedir las recetas para siempre.
   */
  const clave = candidatos.map((p) => p.id).join(',')
  const recetasQ = useFetch<Record<string, Receta | null>>(async () => {
    if (clave === '') return {}
    const ids = clave.split(',')
    const recetas = await enTandas(ids, RECETAS_A_LA_VEZ, (id) =>
      // Un plato que falla no puede dejar la pantalla entera en blanco: se
      // dibuja como "sin receta" y los demás se muestran igual.
      productosApi.receta(id).catch(() => null),
    )
    return Object.fromEntries(ids.map((id, i) => [id, recetas[i]]))
  }, [clave])

  const buscador = useMemo(() => buscadorDe(candidatos, (p) => ({ nombre: p.nombre })), [candidatos])
  const filas: FilaDeReceta[] = useMemo(() => {
    const recetas = recetasQ.data ?? {}
    const calza = buscador.filtro(q)
    return candidatos
      .filter(calza)
      .map((producto) => ({ producto, receta: recetas[producto.id] ?? null }))
  }, [candidatos, recetasQ.data, q, buscador])

  /**
   * Los mismos platos, con lo que deja cada uno.
   *
   * Los números salen de la receta que ya se pidió para la lista: no hay un
   * segundo pedido ni una segunda cuenta. El dibujo es el de
   * `components/QueDeja`.
   */
  const queDejan: PlatoQueDeja[] = useMemo(
    () =>
      filas.flatMap((f) =>
        f.receta === null || f.receta.insumos.length === 0
          ? []
          : [
              {
                id: f.producto.id,
                nombre: f.producto.nombre,
                costo: f.receta.costo,
                precio: f.receta.precio,
                deja: f.receta.deja,
                margenPct: f.receta.margenPct,
                insumosSinCosto: f.receta.insumosSinCosto,
              },
            ],
      ),
    [filas],
  )

  const conReceta = queDejan.length
  const cargando = productosQ.loading || conRecetaQ.loading || recetasQ.loading

  const paraRevisar = (revisarQ.data ?? []).filter((p) => !contestados.includes(p.productoId))

  async function contestar(productoId: string, seArmaEnElMomento: boolean) {
    if (seArmaEnElMomento) {
      await productosApi.actualizar(productoId, { sePrepara: true })
      recargar()
    }
    // El que produce por tandas no necesita ningún cambio: ya está bien. Se
    // saca de la lista sin tocarle nada, que es exactamente lo que corresponde.
    setContestados((ya) => [...ya, productoId])
  }

  function recargar() {
    productosQ.reload()
    conRecetaQ.reload()
    recetasQ.reload()
    revisarQ.reload()
  }

  return (
    <div>
      <PageHeader
        title="Recetas"
        subtitle={`Qué insumos lleva cada ${t.producto.min} que se prepara, cuánto te cuesta armarlo y cuánto te deja.`}
      />

      {!conCatalogo ? (
        <Card className="p-5">
          <EmptyState
            message={`Para las recetas necesito ver tus ${t.producto.pluralMin}.`}
            hint={`Una receta se escribe con ${t.producto.pluralMin} del catálogo, y a esta cuenta no le dieron acceso a ${t.producto.plural}. Pídele a quien administra el sistema que te lo habilite y esta pantalla se llena sola.`}
          />
        </Card>
      ) : (
        <>
          {productosQ.error !== null && <ErrorBox message={productosQ.error} />}

          {paraRevisar.length > 0 && (
            <Card className="mb-4 border-alertalinea bg-alertabg p-5">
              <h2 className="text-sm font-medium text-tinta">
                Necesito que me digas una cosa de {paraRevisar.length === 1 ? 'este' : 'estos'}{' '}
                {paraRevisar.length === 1 ? t.producto.min : t.producto.pluralMin}
              </h2>
              <p className="mt-1 text-sm text-gris">
                Tienen receta cargada y además se les llevan existencias. Según cuál de las dos
                sea, el sistema descuenta cosas distintas al venderlos, y no quiero elegir por ti.
              </p>
              <ul className="mt-3 space-y-3">
                {paraRevisar.map((p) => (
                  <li
                    key={p.productoId}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-linea bg-bg p-3"
                  >
                    <span className="text-sm font-medium text-tinta">{p.nombre}</span>
                    <span className="flex flex-wrap gap-2">
                      <Button variant="ghost" onClick={() => contestar(p.productoId, true)}>
                        Se arma en el momento
                      </Button>
                      <Button variant="ghost" onClick={() => contestar(p.productoId, false)}>
                        Lo hago en tandas y lo guardo
                      </Button>
                    </span>
                  </li>
                ))}
              </ul>
              <p className="mt-3 text-xs text-gris">
                Si se arma en el momento, al venderlo bajan sus insumos y deja de contarse como
                existencias. Si lo haces en tandas, al venderlo baja él y sus insumos ya bajaron
                cuando lo produjiste.
              </p>
            </Card>
          )}

          {cargando && <Loading />}

          {!cargando && (
            <>
              {candidatos.length > 0 && (
                <>
                  <div className="mb-3 flex flex-wrap gap-2">
                    <Button
                      variant={vista === 'recetas' ? 'primary' : 'ghost'}
                      onClick={() => setVista('recetas')}
                    >
                      Las recetas
                    </Button>
                    <Button
                      variant={vista === 'costeo' ? 'primary' : 'ghost'}
                      onClick={() => setVista('costeo')}
                    >
                      Qué deja cada {t.producto.min}
                    </Button>
                  </div>
                  <div className="mb-3 flex flex-wrap items-center gap-2">
                    <div className="min-w-[220px] flex-1">
                      <Input
                        placeholder={`Buscar un ${t.producto.min} por nombre`}
                        aria-label={`Buscar un ${t.producto.min} por nombre`}
                        value={q}
                        onChange={(e) => setQ(e.target.value)}
                      />
                    </div>
                    <div className="text-sm text-gris">
                      {conReceta} con receta · {filas.length - conReceta} sin receta
                    </div>
                  </div>
                </>
              )}

              {candidatos.length === 0 ? (
                <EmptyState
                  message={`Todavía no hay ${t.producto.pluralMin} que lleven receta.`}
                  hint={`Elige abajo el ${t.producto.min} que se prepara y escríbele sus insumos: desde ahí el sistema descuenta solo lo que consume.`}
                />
              ) : vista === 'costeo' ? (
                <Card className="p-5">
                  <QueDejaCadaPlato platos={queDejan} />
                </Card>
              ) : filas.length === 0 ? (
                <EmptyState message={`Ningún ${t.producto.min} con ese nombre.`} />
              ) : (
                <Card>
                  <ul className="divide-y divide-linea">
                    {filas.map((f) => (
                      <FilaPlato
                        key={f.producto.id}
                        fila={f}
                        onEditar={() => setEditando(f.producto)}
                      />
                    ))}
                  </ul>
                </Card>
              )}

              {/* CUALQUIER OTRO PRODUCTO. Arriba están los que ya tienen receta; la
                  primera receta de un pan o de la masa base que entra en otros se
                  escribe desde acá. */}
              <Card className="mt-4 p-4">
                <div className="mb-1 text-sm font-medium">
                  Escribirle la receta a otro {t.producto.min}
                </div>
                <p className="mb-3 text-sm text-gris">
                  Sirve para lo que todavía no tiene receta: un pan, un relleno, una masa.
                </p>
                <div className="flex flex-wrap gap-2">
                  <div className="min-w-[220px] flex-1">
                    <Select
                      value={otroProducto}
                      aria-label={`Elegir un ${t.producto.min}`}
                      onChange={(e) => setOtroProducto(e.target.value)}
                    >
                      <option value="">Elige un {t.producto.min}</option>
                      {[...productos]
                        .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'))
                        .map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.nombre}
                          </option>
                        ))}
                    </Select>
                  </div>
                  <Button
                    disabled={otroProducto === ''}
                    onClick={() => {
                      const elegido = productos.find((p) => p.id === otroProducto)
                      if (elegido) setEditando(elegido)
                    }}
                  >
                    Escribir la receta
                  </Button>
                </div>
              </Card>
            </>
          )}
        </>
      )}

      {editando !== null && (
        <RecetaDeProducto
          productoId={editando.id}
          nombre={editando.nombre}
          api={RECETA_POR_EL_PRODUCTO}
          onClose={() => {
            setEditando(null)
            // La receta puede haber prendido "se arma en el momento", que cambia
            // quién entra en esta lista: hay que volver a preguntar.
            recargar()
          }}
        />
      )}
    </div>
  )
}

/**
 * Una fila: el plato, lo que lleva y las dos salidas (su receta y su ficha).
 *
 * LOS INSUMOS Y NADA MÁS. Lo que cuesta y lo que deja no se escribe acá: está
 * en "Qué deja cada producto". Estaba en los dos lados, con dos redacciones distintas para el mismo número, que es
 * justo lo que no puede pasar con la plata.
 */
function FilaPlato({ fila, onEditar }: { fila: FilaDeReceta; onEditar: () => void }) {
  const t = useTerminos()
  const { producto, receta } = fila
  const tiene = receta !== null && receta.insumos.length > 0

  return (
    <li className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
      <div className="min-w-[240px] flex-1">
        <div className="text-sm font-medium">{producto.nombre}</div>
        {tiene ? (
          /* LOS INSUMOS, A LA VISTA. Es lo que se viene a mirar: si falta el
             queso en la lista, la receta está mal y el stock miente. */
          <div className="mt-0.5 text-sm text-gris">
            Lleva{' '}
            {receta.insumos.map((i) => `${i.nombre} ${i.cantidad}${i.unidad ?? ''}`).join(' · ')}
          </div>
        ) : (
          <div className="mt-0.5 text-sm text-gris">
            Todavía no tiene receta: el sistema no puede descontar lo que consume ni decirte cuánto
            te deja.
          </div>
        )}
      </div>
      <div className="flex shrink-0 flex-wrap gap-2">
        <Button variant="ghost" onClick={onEditar}>
          {tiene ? 'Ver la receta' : 'Escribir la receta'}
        </Button>
        {/* AL PLATO: la ficha se abre sola, sin buscarlo en la lista entera. */}
        <Link
          to={`/productos?abrir=${producto.id}`}
          className="inline-flex min-h-11 items-center rounded-lg border border-linea px-4 text-sm font-medium text-tinta transition-colors hover:bg-bgsoft"
        >
          Ver el {t.producto.min}
        </Link>
      </div>
    </li>
  )
}
