import { useMemo, useState, type ReactNode } from 'react'
import type { RenglonLeido } from '../api/proveedores'
import { productosApi, type Producto } from '../api/productos'
import { clp } from '../lib/format'
import {
  costoConIva,
  cuantosListos,
  estadoDelPar,
  nombreParaCrear,
  parecidos,
  siguientePorMirar,
  type EstadoDelPar,
} from '../lib/pares-de-la-foto'
import { laPreguntaDelPrecio, precioPorConfirmar, precioPorConfirmarDelServidor } from '../lib/precio-fuera-de-rango'
import { SelectorDeProducto } from './SelectorDeProducto'
import { Button } from './ui'

interface Eleccion {
  productoId?: string
  omitir?: boolean
}

/**
 * EL PAPEL Y TUS PRODUCTOS, EMPAREJADOS (la 4E, elegida el 11-11-2026).
 *
 * Antes cada producto era una caja grande con un buscador vacío y casillas, y
 * se elegía uno por uno. Ahora cada renglón del papel va a la izquierda y tu
 * producto a la derecha, ya puesto, unidos por una línea: llena si está claro,
 * punteada si hay que mirarlo. Se toca el de la derecha y se abren los
 * parecidos, el buscador y "Crear". Al elegir, pasa solo al siguiente.
 */
export function ParesDeLaFoto({
  renglones,
  elecciones,
  productos,
  soloLectura,
  onCambiar,
  onProductoCreado,
  extras,
}: {
  renglones: RenglonLeido[]
  elecciones: Record<number, Eleccion | undefined>
  productos: Producto[]
  soloLectura: boolean
  onCambiar: (numero: number, cambios: { productoId?: string; omitir?: boolean; presentacionId?: string }) => void
  /** Se creó un producto desde la factura: hay que volver a traer la lista. */
  onProductoCreado: () => void
  /** La caja, el impuesto a las bebidas y los avisos del renglón. */
  extras: (r: RenglonLeido) => ReactNode
}) {
  const [confirmados, setConfirmados] = useState<ReadonlySet<number>>(() => new Set())
  const porId = useMemo(() => new Map(productos.map((p) => [p.id, p])), [productos])
  const estados = renglones.map((r) => estadoDelPar(r, elecciones[r.numero], confirmados.has(r.numero)))
  const [abierto, setAbierto] = useState<number | null>(() => {
    const i = siguientePorMirar(estados, -1)
    return i === null ? null : renglones[i].numero
  })
  /** Los creados recién: el nombre se muestra aunque la lista todavía no vuelva. */
  const [creados, setCreados] = useState<Record<string, string>>({})

  function elegido(numero: number, cambios: Eleccion) {
    onCambiar(numero, { ...cambios, presentacionId: '' })
    const nuevos = new Set(confirmados).add(numero)
    setConfirmados(nuevos)
    // Al siguiente que falte mirar, sin volver a tocar nada.
    const ahora = renglones.map((r) =>
      r.numero === numero
        ? estadoDelPar(r, { ...elecciones[r.numero], ...cambios }, true)
        : estadoDelPar(r, elecciones[r.numero], nuevos.has(r.numero)),
    )
    const i = siguientePorMirar(
      ahora,
      renglones.findIndex((r) => r.numero === numero),
    )
    setAbierto(i === null ? null : renglones[i].numero)
  }

  const listos = cuantosListos(estados)

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <div className="text-sm font-medium">Los productos</div>
        <Anillo listos={listos} total={renglones.length} />
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-y-2 text-sm sm:grid-cols-[minmax(0,1fr)_3rem_minmax(0,1fr)] sm:items-start">
        <div className="hidden text-[11px] font-medium tracking-wide text-grisclaro uppercase sm:block">En el papel</div>
        <div className="hidden sm:block" />
        <div className="hidden text-[11px] font-medium tracking-wide text-grisclaro uppercase sm:block">En tu negocio</div>
        {renglones.map((r, i) => {
          const e = elecciones[r.numero]
          const estado = estados[i]
          const producto = e?.productoId ? porId.get(e.productoId) : undefined
          const nombre = producto?.nombre ?? (e?.productoId ? creados[e.productoId] : undefined)
          const estaAbierto = abierto === r.numero && !soloLectura
          return (
            <Par
              key={r.numero}
              r={r}
              estado={estado}
              nombre={nombre}
              abierto={estaAbierto}
              onTocar={() => setAbierto(estaAbierto ? null : r.numero)}
              soloLectura={soloLectura}
            >
              {estaAbierto && (
                <Opciones
                  r={r}
                  productos={productos}
                  elegidoId={e?.productoId ?? ''}
                  omitido={e?.omitir ?? false}
                  onElegir={(productoId) => elegido(r.numero, { productoId, omitir: false })}
                  onOmitir={() => elegido(r.numero, { omitir: true })}
                  onCreado={(id, nombreNuevo) => {
                    setCreados((antes) => ({ ...antes, [id]: nombreNuevo }))
                    onProductoCreado()
                    elegido(r.numero, { productoId: id, omitir: false })
                  }}
                  extras={extras(r)}
                />
              )}
            </Par>
          )
        })}
      </div>
    </div>
  )
}

/** "5 de 7 listos", con su anillo. */
function Anillo({ listos, total }: { listos: number; total: number }) {
  const largo = 2 * Math.PI * 15
  const lleno = total === 0 ? 0 : (listos / total) * largo
  return (
    <div className="flex items-center gap-2 text-sm text-gris">
      <svg viewBox="0 0 36 36" className="size-7" aria-hidden>
        <circle cx="18" cy="18" r="15" fill="none" className="stroke-linea" strokeWidth="4" />
        <circle
          cx="18"
          cy="18"
          r="15"
          fill="none"
          className="stroke-ok transition-[stroke-dasharray] duration-300"
          strokeWidth="4"
          strokeLinecap="round"
          strokeDasharray={`${lleno} ${largo}`}
          transform="rotate(-90 18 18)"
        />
      </svg>
      <span role="status">
        {listos} de {total} listos
      </span>
    </div>
  )
}

/** Un renglón: el papel, la línea y tu producto. */
function Par({
  r,
  estado,
  nombre,
  abierto,
  onTocar,
  soloLectura,
  children,
}: {
  r: RenglonLeido
  estado: EstadoDelPar
  nombre: string | undefined
  abierto: boolean
  onTocar: () => void
  soloLectura: boolean
  children: ReactNode
}) {
  const claro = estado === 'seguro'
  const texto =
    estado === 'fuera'
      ? 'No es mercadería'
      : estado === 'falta'
        ? 'Elegir producto'
        : (nombre ?? 'Producto elegido')
  return (
    <>
      <div
        className="flex min-h-9 items-center gap-2 rounded-md bg-bgsoft px-2.5 font-mono text-xs text-gris"
        title={`${r.cantidad} ${r.nombre}`}
      >
        <span className="truncate">
          {r.cantidad.toLocaleString('es-CL')} {r.nombre}
        </span>
        <span className="ml-auto shrink-0 text-grisclaro">{clp(r.montoNeto)}</span>
      </div>
      <svg viewBox="0 0 48 14" className="mt-[11px] hidden h-3.5 w-12 sm:block" aria-hidden>
        {estado === 'fuera' ? (
          <line x1="2" y1="7" x2="46" y2="7" className="stroke-linea" strokeWidth="1.5" />
        ) : (
          <>
            <line
              x1="2"
              y1="7"
              x2="44"
              y2="7"
              className={claro ? 'stroke-ok' : 'stroke-acento'}
              strokeWidth="1.5"
              strokeDasharray={claro ? undefined : '3 3'}
            />
            <circle
              cx="44"
              cy="7"
              r="2.5"
              className={claro ? 'fill-ok' : 'fill-white stroke-acento'}
              strokeWidth={claro ? 0 : 1.5}
            />
          </>
        )}
      </svg>
      <div className="mb-2 min-w-0 sm:mb-0">
        <button
          type="button"
          onClick={onTocar}
          disabled={soloLectura}
          aria-expanded={abierto}
          className={`flex min-h-9 w-full items-center gap-2 truncate rounded-md border px-2.5 py-1.5 text-left transition-colors disabled:cursor-default ${
            abierto
              ? 'border-acento ring-3 ring-acento/15'
              : estado === 'falta'
                ? 'border-dashed border-grisclaro text-gris hover:border-acento'
                : estado === 'fuera'
                  ? 'border-linea text-grisclaro'
                  : 'border-linea hover:border-acento'
          }`}
        >
          <span className="truncate">{texto}</span>
          {estado === 'mirar' && !abierto && <span className="ml-auto shrink-0 text-xs text-acento">¿Es este?</span>}
        </button>
        {children}
      </div>
    </>
  )
}

/** Lo que se abre al tocar tu producto: los parecidos, buscar otro, crearlo o sacarlo. */
function Opciones({
  r,
  productos,
  elegidoId,
  omitido,
  onElegir,
  onOmitir,
  onCreado,
  extras,
}: {
  r: RenglonLeido
  productos: Producto[]
  elegidoId: string
  omitido: boolean
  onElegir: (productoId: string) => void
  onOmitir: () => void
  onCreado: (id: string, nombre: string) => void
  extras: ReactNode
}) {
  const [buscando, setBuscando] = useState(false)
  const [creando, setCreando] = useState(false)
  // Lo elegido primero, después los parecidos.
  const sugeridos = useMemo(() => {
    const lista = parecidos(r.nombre, productos)
    const elegido = productos.find((p) => p.id === elegidoId)
    return elegido === undefined ? lista : [elegido, ...lista.filter((p) => p.id !== elegido.id)].slice(0, 3)
  }, [r.nombre, productos, elegidoId])

  return (
    <div className="mt-1.5 overflow-hidden rounded-lg border border-linea bg-white text-sm shadow-[0_8px_24px_rgba(26,34,49,.08)]">
      {sugeridos.map((p, i) => (
        <button
          key={p.id}
          type="button"
          onClick={() => onElegir(p.id)}
          className={`flex w-full items-center justify-between gap-2 border-t border-linea px-3 py-2 text-left first:border-t-0 hover:bg-bgsoft ${
            i === 0 && !omitido ? 'bg-acento/5 font-medium text-acento' : ''
          }`}
        >
          <span className="truncate">{p.nombre}</span>
          <span className="shrink-0 text-xs font-normal text-grisclaro">
            {p.id === elegidoId ? 'propuesto' : 'se parece'}
          </span>
        </button>
      ))}
      {buscando ? (
        <div className="border-t border-linea p-2">
          <SelectorDeProducto
            productos={productos}
            value=""
            onChange={onElegir}
            etiqueta={`Buscar cuál de tus productos es ${r.nombre}`}
            placeholder="Escribe o escanea el producto"
            detalle={(p) => p.unidad}
          />
        </div>
      ) : creando ? (
        <CrearProducto r={r} onCreado={onCreado} onCancelar={() => setCreando(false)} />
      ) : (
        <div className="flex flex-wrap gap-x-4 gap-y-1 border-t border-linea px-3 py-2 text-xs">
          <button type="button" className="font-medium text-acento" onClick={() => setBuscando(true)}>
            Buscar otro
          </button>
          <button type="button" className="font-medium text-acento" onClick={() => setCreando(true)}>
            Crear «{nombreParaCrear(r.nombre)}»
          </button>
          <button type="button" className="text-gris" onClick={onOmitir}>
            No es mercadería
          </button>
        </div>
      )}
      <div className="border-t border-linea px-3 py-2 empty:hidden">{extras}</div>
    </div>
  )
}

/** Crear el producto ahí mismo: el nombre del papel y el precio de venta, nada más. */
function CrearProducto({
  r,
  onCreado,
  onCancelar,
}: {
  r: RenglonLeido
  onCreado: (id: string, nombre: string) => void
  onCancelar: () => void
}) {
  const [nombre, setNombre] = useState(() => nombreParaCrear(r.nombre))
  const [precio, setPrecio] = useState('')
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [pregunta, setPregunta] = useState<string | null>(null)
  const tasaIva = r.exento ? '0' : '19'
  const costo = costoConIva(r.precioUnitario, r.exento)

  async function crear() {
    const valor = Number(precio)
    if (nombre.trim() === '' || !Number.isFinite(valor) || valor <= 0) {
      setError('Pon el nombre y el precio de venta.')
      return
    }
    // El mismo cuidado que en la ficha: un precio muy lejos del costo se pregunta una vez.
    const dudoso = precioPorConfirmar({ precioNuevo: valor, precioAnterior: null, costo: r.precioUnitario, tasaIva })
    if (dudoso !== null && pregunta === null) {
      setPregunta(laPreguntaDelPrecio(dudoso))
      return
    }
    setGuardando(true)
    setError(null)
    try {
      const { id } = await productosApi.crear({
        nombre: nombre.trim(),
        precio: valor,
        tasaIva,
        costo: r.precioUnitario,
        codigo: r.codigo ?? undefined,
        codigoIla: r.codigoIla ?? undefined,
        confirmarPrecio: pregunta !== null ? true : undefined,
      })
      onCreado(id, nombre.trim())
    } catch (e) {
      const delServidor = precioPorConfirmarDelServidor(e, tasaIva)
      if (delServidor !== null) setPregunta(laPreguntaDelPrecio(delServidor))
      else setError(e instanceof Error ? e.message : 'No se pudo crear')
    } finally {
      setGuardando(false)
    }
  }

  return (
    <form
      className="grid gap-2 border-t border-linea p-3"
      onSubmit={(ev) => {
        ev.preventDefault()
        void crear()
      }}
    >
      <label className="grid gap-1 text-xs text-gris">
        Nombre
        <input
          value={nombre}
          onChange={(ev) => setNombre(ev.target.value)}
          className="min-h-10 rounded-lg border border-linea px-2.5 text-sm text-tinta outline-none focus:border-acento"
        />
      </label>
      <label className="grid gap-1 text-xs text-gris">
        <span>
          Precio de venta <span className="text-grisclaro">· te cuesta {clp(costo)} con IVA</span>
        </span>
        <input
          inputMode="numeric"
          autoFocus
          value={precio}
          onChange={(ev) => {
            setPrecio(ev.target.value.replace(/\D/g, ''))
            setPregunta(null)
          }}
          placeholder="Ej. 1.290"
          className="min-h-10 rounded-lg border border-linea px-2.5 text-sm text-tinta outline-none focus:border-acento"
        />
      </label>
      {pregunta !== null && <p className="text-xs text-tinta">{pregunta} Toca Crear otra vez para dejarlo así.</p>}
      {error !== null && <p className="text-xs text-error">{error}</p>}
      <div className="flex justify-end gap-2">
        {/* type="button": si no, el Enter del precio lo tomaba como "Volver". */}
        <Button type="button" variant="ghost" onClick={onCancelar} disabled={guardando}>
          Volver
        </Button>
        <Button type="submit" disabled={guardando}>
          {guardando ? 'Creando' : 'Crear'}
        </Button>
      </div>
    </form>
  )
}
