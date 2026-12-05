import { useMemo, useState, type FormEvent } from 'react'
import { promocionesApi, type Promocion, type TipoPromocion } from '../api/promociones'
import { productosApi, type Producto } from '../api/productos'
import { SelectorDeProducto } from '../components/SelectorDeProducto'
import { PedirClaveDeAdmin } from '../components/PedirClaveDeAdmin'
import { pideLaClaveDeLaPromo } from '../lib/promo-pide-clave'
import { useFetch } from '../lib/useFetch'
import { toast } from '../lib/toast'
import { clp, porcentaje } from '../lib/format'
import { vigenciaDePromo } from '../lib/vigencia-de-promo'
import {
  Badge,
  Button,
  CampoPesos,
  Card,
  EmptyState,
  ErrorBox,
  Field,
  Input,
  Loading,
  Modal,
  PageHeader,
  Select,
  AccionDeFila,
} from '../components/ui'

/**
 * "LLEVANDO 3, $1.000".
 *
 * Es con lo que el almacén de barrio le compite al minimarket. La promo se
 * define UNA vez acá y el mostrador la aplica solo: nadie tipea descuentos con
 * el cliente esperando, que es donde se olvidaba o se equivocaba de monto.
 */
export function Promociones() {
  const promosQ = useFetch<Promocion[]>(() => promocionesApi.listar())
  const productosQ = useFetch<Producto[]>(() => productosApi.listar())
  const [creando, setCreando] = useState(false)
  /** La promo de más de la mitad que se quiere prender: pide la clave (#29). */
  const [prendiendoConClave, setPrendiendoConClave] = useState<{ promo: Promocion; motivo: string } | null>(null)

  const productos = productosQ.data ?? []
  const nombreDe = useMemo(
    () => new Map(productos.map((p) => [p.id, p.nombre])),
    [productos],
  )

  if (promosQ.loading) return <Loading />
  if (promosQ.error) return <ErrorBox message={promosQ.error} />

  const promos = promosQ.data ?? []

  const detalleDe = (p: Promocion) =>
    p.tipo === 'llevando'
      ? `Llevando ${p.cantidad}, ${clp(p.precio ?? 0)}`
      : p.tipo === 'combo'
        ? `El combo sale ${clp(p.precio ?? 0)}`
        : `${porcentaje(p.porcentaje ?? 0)} de descuento`
  const productoDe = (p: Promocion) =>
    p.categoria
      ? `Cualquiera de ${p.categoria}`
      : p.tipo === 'combo'
      ? p.items.map((i) => `${i.cantidad} ${nombreDe.get(i.productoId) ?? 'Producto'}`).join(' + ')
      : (nombreDe.get(p.productoId ?? '') ?? 'Producto')
  // Vigente es distinto de activa: una promo prendida puede estar fuera de
  // fecha, y decir solo "activa" haría creer que se está aplicando cuando no.
  const estadoDe = (p: Promocion) =>
    p.vigente ? (
      <Badge tone="green">corriendo</Badge>
    ) : p.activa ? (
      <Badge tone="amber">fuera de fecha</Badge>
    ) : (
      <Badge>apagada</Badge>
    )

  /**
   * La promo cargada mal no vuelve: apagarla solo la deja estorbando en la
   * lista, donde hay que leerla cada vez para no confundirla con la buena.
   */
  async function borrar(promo: Promocion) {
    if (!confirm(`Borrar la promoción "${promo.nombre}". No se puede deshacer, y lo ya vendido no cambia.`)) return
    try {
      await promocionesApi.borrar(promo.id)
      toast('Promoción borrada')
      promosQ.reload()
    } catch (err) {
      toast(err instanceof Error ? err.message : 'No se pudo borrar', 'error')
    }
  }

  async function cambiarEstado(promo: Promocion) {
    try {
      await promocionesApi.cambiarEstado(promo.id, !promo.activa)
      promosQ.reload()
    } catch (err) {
      const motivo = pideLaClaveDeLaPromo(err)
      if (motivo !== null) setPrendiendoConClave({ promo, motivo })
      else toast(err instanceof Error ? err.message : 'No se pudo cambiar', 'error')
    }
  }

  async function prenderConClave(promo: Promocion, clave: string) {
    await promocionesApi.cambiarEstado(promo.id, true, clave)
    setPrendiendoConClave(null)
    promosQ.reload()
  }

  return (
    <div>
      <PageHeader
        title="Promociones"
        subtitle="Defínela una vez y el mostrador la aplica solo en cada venta."
        action={<Button onClick={() => setCreando(true)}>+ Nueva promoción</Button>}
      />

      <Card>
        {promos.length === 0 ? (
          <EmptyState
            message="Todavía no hay promociones."
            hint="La típica es “llevando 3, $1.000”. Se aplica sola en Vender cuando la cuenta la cumple."
            accion={{ texto: 'Armar la primera promoción', onClick: () => setCreando(true) }}
          />
        ) : (
          <>
          {/* EN EL CELULAR, UNA TARJETA POR PROMOCIÓN. En columnas, el estado y el
              botón para apagarla quedaban fuera de la pantalla. */}
          <ul className="divide-y divide-linea md:hidden">
            {promos.map((p) => (
              <li key={p.id} className="flex items-start justify-between gap-3 px-4 py-3">
                <div className="min-w-0">
                  <div className="font-medium">{p.nombre}</div>
                  <div className="text-xs text-gris">{productoDe(p)}</div>
                  <div className="text-xs text-gris">
                    {detalleDe(p)} · {vigenciaDePromo(p.desde, p.hasta)}
                  </div>
                </div>
                <div className="flex shrink-0 flex-col items-end gap-1.5">
                  {estadoDe(p)}
                  <div className="flex gap-1.5">
                    <AccionDeFila onClick={() => void cambiarEstado(p)}>{p.activa ? 'Apagar' : 'Prender'}</AccionDeFila>
                    <AccionDeFila tono="peligro" onClick={() => void borrar(p)}>
                      Borrar
                    </AccionDeFila>
                  </div>
                </div>
              </li>
            ))}
          </ul>
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-linea text-left text-xs uppercase tracking-wide text-grisclaro">
                  <th className="px-4 py-2.5 font-medium">Promoción</th>
                  <th className="px-4 py-2.5 font-medium">Producto</th>
                  <th className="px-4 py-2.5 font-medium">Cuándo</th>
                  <th className="px-4 py-2.5 font-medium">Estado</th>
                  <th className="px-4 py-2.5" />
                </tr>
              </thead>
              <tbody>
                {promos.map((p) => (
                  <tr key={p.id} className="border-b border-linea last:border-0">
                    <td className="px-4 py-2.5">
                      <div className="font-medium">{p.nombre}</div>
                      <div className="text-xs text-grisclaro">{detalleDe(p)}</div>
                    </td>
                    <td className="px-4 py-2.5 text-sm">{productoDe(p)}</td>
                    <td className="whitespace-nowrap px-4 py-2.5 text-xs">{vigenciaDePromo(p.desde, p.hasta)}</td>
                    <td className="px-4 py-2.5">{estadoDe(p)}</td>
                    <td className="px-4 py-2 text-right">
                      {/* Botón y no texto: como el resto de las acciones de fila (R-5.2). */}
                      <AccionDeFila onClick={() => void cambiarEstado(p)}>{p.activa ? 'Apagar' : 'Prender'}</AccionDeFila>
                      <AccionDeFila tono="peligro" onClick={() => void borrar(p)}>
                        Borrar
                      </AccionDeFila>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          </>
        )}
      </Card>

      {creando && (
        <NuevaPromocion
          productos={productos}
          onClose={() => setCreando(false)}
          onCreada={() => {
            setCreando(false)
            promosQ.reload()
          }}
        />
      )}
      {prendiendoConClave && (
        <PedirClaveDeAdmin
          titulo={`Prender "${prendiendoConClave.promo.nombre}"`}
          verbo="Prender"
          onClose={() => setPrendiendoConClave(null)}
          onConfirmar={(clave) => prenderConClave(prendiendoConClave.promo, clave)}
        >
          {prendiendoConClave.motivo} Queda anotado en la bitácora.
        </PedirClaveDeAdmin>
      )}
    </div>
  )
}

function NuevaPromocion({
  productos,
  onClose,
  onCreada,
}: {
  productos: Producto[]
  onClose: () => void
  onCreada: () => void
}) {
  const [productoId, setProductoId] = useState('')
  const [tipo, setTipo] = useState<TipoPromocion>('llevando')
  /**
   * "CUALQUIER LATA, 3 POR $3.000" (24-10-2026): la promo por cantidad puede
   * ser de toda una categoría, sumando productos distintos de ella.
   */
  const [deCategoria, setDeCategoria] = useState(false)
  const [categoria, setCategoria] = useState('')
  const categorias = useMemo(
    () =>
      [...new Set(productos.map((p) => (p.categoria ?? '').trim()).filter((c) => c !== ''))].sort((a, b) =>
        a.localeCompare(b, 'es'),
      ),
    [productos],
  )
  const porCategoria = tipo === 'llevando' && deCategoria
  /** Lo que lleva el combo: al menos dos productos distintos. */
  const [items, setItems] = useState<Array<{ productoId: string; cantidad: string }>>([
    { productoId: '', cantidad: '6' },
    { productoId: '', cantidad: '1' },
  ])
  const [cantidad, setCantidad] = useState('3')
  const [precio, setPrecio] = useState('')
  const [porcentaje, setPorcentaje] = useState('10')
  const [desde, setDesde] = useState('')
  const [hasta, setHasta] = useState('')
  const [guardando, setGuardando] = useState(false)
  /** Rebaja más de la mitad: el servidor pide la clave de un administrador (#29). */
  const [pideClave, setPideClave] = useState<string | null>(null)

  const producto = productos.find((p) => p.id === productoId)
  /**
   * El nombre se arma solo con lo que el comerciante ya escribió.
   *
   * Es lo que sale en el ticket del cliente. Pedirlo aparte era un campo más
   * que llenar para escribir exactamente lo mismo.
   */
  const itemsCargados = items.filter((i) => i.productoId !== '' && Number(i.cantidad) > 0)
  const nombreDelProducto = (id: string) => productos.find((p) => p.id === id)?.nombre ?? ''
  const nombre =
    porCategoria
      ? `${categoria || 'Categoría'}: llevando ${cantidad || '?'}, ${precio === '' ? '?' : clp(Number(precio))}`
      : tipo === 'llevando'
      ? `Llevando ${cantidad || '?'}, ${precio === '' ? '?' : clp(Number(precio))}`
      : tipo === 'combo'
        ? itemsCargados
            .map((i) => `${i.cantidad} ${nombreDelProducto(i.productoId)}`)
            .join(' + ') || 'Combo'
        : `${porcentaje || '?'}% de descuento`

  /** El descuento que se lleva el cliente con la promo, para verlo antes de guardar. */
  const ahorro = porCategoria
    ? categoria === ''
      ? null
      : 0
    : tipo === 'combo'
      ? itemsCargados.length < 2 || precio === ''
        ? null
        : itemsCargados.reduce(
            (suma, i) =>
              suma +
              (productos.find((p) => p.id === i.productoId)?.precio ?? 0) * Number(i.cantidad),
            0,
          ) - Number(precio)
      : producto === undefined
        ? null
        : tipo === 'llevando'
          ? producto.precio * Number(cantidad || 0) - Number(precio || 0)
          : Math.round((producto.precio * Number(porcentaje || 0)) / 100)

  async function guardar(e: FormEvent) {
    e.preventDefault()
    if (tipo === 'combo') {
      if (itemsCargados.length < 2) {
        toast('Un combo cruza al menos dos productos distintos', 'error')
        return
      }
      if (new Set(itemsCargados.map((i) => i.productoId)).size !== itemsCargados.length) {
        toast('Un producto no puede ir dos veces en el mismo combo', 'error')
        return
      }
    } else if (porCategoria) {
      if (categoria === '') {
        toast('Elige a qué categoría se le aplica', 'error')
        return
      }
    } else if (productoId === '') {
      toast('Elige a qué producto se le aplica', 'error')
      return
    }
    await enviar()
  }

  /** Guarda la promo; con `clave` si el servidor la pidió. */
  async function enviar(clave?: string) {
    setGuardando(true)
    try {
      await promocionesApi.crear({
        ...(clave ? { clave } : {}),
        nombre,
        tipo,
        ...(tipo === 'combo'
          ? {
              items: itemsCargados.map((i) => ({
                productoId: i.productoId,
                cantidad: Number(i.cantidad),
              })),
              precio: Math.round(Number(precio)),
            }
          : porCategoria
            ? { categoria }
            : { productoId }),
        ...(tipo === 'llevando'
          ? { cantidad: Number(cantidad), precio: Math.round(Number(precio)) }
          : tipo === 'porcentaje'
            ? { porcentaje: Number(porcentaje) }
            : {}),
        ...(desde !== '' ? { desde } : {}),
        ...(hasta !== '' ? { hasta } : {}),
      })
      toast('Promoción guardada')
      onCreada()
    } catch (err) {
      setGuardando(false)
      const motivo = clave ? null : pideLaClaveDeLaPromo(err)
      if (motivo !== null) {
        setPideClave(motivo)
        return
      }
      // Con la clave mala, la ventana de la clave muestra el error y deja tipearla de nuevo.
      if (clave) throw err
      toast(err instanceof Error ? err.message : 'No se pudo guardar', 'error')
    }
  }

  if (pideClave !== null) {
    return (
      <PedirClaveDeAdmin titulo={`Guardar "${nombre}"`} verbo="Guardar" onClose={() => setPideClave(null)} onConfirmar={(clave) => enviar(clave)}>
        {pideClave} Queda anotado en la bitácora.
      </PedirClaveDeAdmin>
    )
  }

  return (
    <Modal open onClose={onClose} title="Nueva promoción">
      <form onSubmit={guardar} className="space-y-4">
        <Field label="Qué tipo de promoción">
          <Select value={tipo} onChange={(e) => setTipo(e.target.value as TipoPromocion)}>
            {/* Sin la "N": es letra de matemática, no del mostrador. El
                ejemplo dice de una qué es. */}
            <option value="llevando">Varias del mismo a un precio fijo (3 x $1.000)</option>
            <option value="porcentaje">Un porcentaje de descuento</option>
            <option value="combo">Un combo de varios productos</option>
          </Select>
        </Field>

        {tipo === 'llevando' && categorias.length > 0 && (
          <Field label="A qué se le aplica">
            <div className="flex flex-wrap gap-2" role="group" aria-label="A qué se le aplica">
              <Button type="button" variant={deCategoria ? 'ghost' : 'primary'} onClick={() => setDeCategoria(false)}>
                Un producto
              </Button>
              <Button type="button" variant={deCategoria ? 'primary' : 'ghost'} onClick={() => setDeCategoria(true)}>
                Toda una categoría
              </Button>
            </div>
          </Field>
        )}

        {porCategoria && (
          <Field label="Qué categoría">
            <Select value={categoria} onChange={(e) => setCategoria(e.target.value)}>
              <option value="">Elige una categoría</option>
              {categorias.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </Select>
            <p className="mt-1 text-[13px] text-gris">
              Suma productos distintos de esa categoría: con “3 por $3.000”, una lata de cerveza y dos de bebida ya
              hacen la promoción. Si no valen lo mismo, entran primero las más caras.
            </p>
          </Field>
        )}

        {tipo !== 'combo' && !porCategoria && (
          <Field label="A qué producto">
            {/* Con buscador: la lista del navegador con 827 productos no tenía
                orden alfabético ni forma de buscar. */}
            <SelectorDeProducto
              productos={productos}
              value={productoId}
              onChange={setProductoId}
              etiqueta="A qué producto"
              detalle={(p) => clp(p.precio)}
            />
          </Field>
        )}

        {/* EL COMBO. Es la forma de vender de la botillería: "6 cervezas y el
            hielo". El mostrador lo arma solo cuando el carrito los tiene todos. */}
        {tipo === 'combo' && (
          <div className="rounded-lg border border-linea p-3">
            <div className="mb-2 text-sm font-medium">Qué lleva el combo</div>
            <div className="space-y-2">
              {items.map((item, i) => (
                <div key={i} className="flex gap-2">
                  <Input
                    type="number"
                    min={1}
                    value={item.cantidad}
                    onChange={(e) =>
                      setItems((prev) =>
                        prev.map((x, j) => (j === i ? { ...x, cantidad: e.target.value } : x)),
                      )
                    }
                    className="w-20 text-right"
                    aria-label="Cuántas unidades"
                  />
                  <div className="min-w-0 flex-1">
                    <SelectorDeProducto
                      productos={productos}
                      value={item.productoId}
                      onChange={(productoId) =>
                        setItems((prev) => prev.map((x, j) => (j === i ? { ...x, productoId } : x)))
                      }
                      etiqueta="Qué lleva el combo"
                      detalle={(p) => clp(p.precio)}
                    />
                  </div>
                  {items.length > 2 && (
                    <Button
                      type="button"
                      variant="ghost"
                      onClick={() => setItems((prev) => prev.filter((_, j) => j !== i))}
                    >
                      ×
                    </Button>
                  )}
                </div>
              ))}
            </div>
            <Button
              type="button"
              variant="ghost"
              onClick={() => setItems((prev) => [...prev, { productoId: '', cantidad: '1' }])}
              className="mt-2"
            >
              Agregar otro producto
            </Button>
          </div>
        )}

        {tipo === 'combo' ? (
          <Field label="Cuánto sale el combo completo">
            <CampoPesos mayorQueCero value={precio} onChange={setPrecio} placeholder="12.000" />
          </Field>
        ) : tipo === 'llevando' ? (
          <div className="grid grid-cols-2 gap-3">
            <Field label="Cuántas lleva">
              <Input
                type="number"
                min={2}
                value={cantidad}
                onChange={(e) => setCantidad(e.target.value)}
              />
            </Field>
            <Field label="Paga por todas">
              {/* "2.000" son dos mil: el campo numérico lo dejaba en $2. */}
              <CampoPesos mayorQueCero value={precio} onChange={setPrecio} placeholder="1.000" />
            </Field>
          </div>
        ) : (
          <Field label="Descuento (%)">
            <Input
              type="number"
              min={1}
              max={100}
              value={porcentaje}
              onChange={(e) => setPorcentaje(e.target.value)}
            />
          </Field>
        )}

        <div className="grid grid-cols-2 gap-3">
          <Field label="Desde (opcional)">
            <Input type="date" value={desde} onChange={(e) => setDesde(e.target.value)} />
          </Field>
          <Field label="Hasta (opcional)">
            <Input type="date" value={hasta} onChange={(e) => setHasta(e.target.value)} />
          </Field>
        </div>
        {/* Antes: "Sin fechas corre hasta que la apagues. La promo del 18 se
            apaga y se vuelve a prender el año que viene...". Mezclaba dos ideas
            en una frase y no se entendía ninguna. */}
        <p className="text-[13px] text-gris">
          Si no pones fechas, la promoción sigue hasta que la apagues. Una que se repite cada año, como la del 18, la
          apagas al terminar y la vuelves a prender el próximo año: no hay que armarla de nuevo.
        </p>

        {ahorro !== null && (
          <div className="rounded-lg bg-bgsoft px-3 py-2 text-sm">
            En el ticket va a decir <span className="font-medium">{nombre}</span>
            {ahorro > 0 && (
              <span className="text-gris"> · descuento de {clp(ahorro)} para el cliente</span>
            )}
          </div>
        )}

        <div className="flex justify-end gap-2 pt-1">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" disabled={guardando}>
            {guardando ? 'Guardando' : 'Guardar promoción'}
          </Button>
        </div>
      </form>
    </Modal>
  )
}
