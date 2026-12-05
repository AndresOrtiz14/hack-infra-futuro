import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { productosApi, type Producto } from '../api/productos'
import {
  inventarioApi,
  type LotePorVencer,
  type PaginaDeStock,
  type Stock,
  type MovimientoStock,
  type VistaDeStock,
} from '../api/inventario'
import { useFetch } from '../lib/useFetch'
import { claveDeMemoria, useFetchConMemoria } from '../lib/memoria-de-pantalla'
import { textoMientrasTraeElStock } from '../lib/carga-del-stock'
import { tokens } from '../api/client'
import { clp, fechaHora } from '../lib/format'
import { descargarCsv } from '../lib/exportar'
import { toast } from '../lib/toast'
import {
  Badge,
  Button,
  CampoCantidad,
  Card,
  EmptyState,
  ErrorBox,
  Field,
  Input,
  EsqueletoDeTabla,
  Modal,
  PageHeader,
  AccionDeFila,
} from '../components/ui'
import { AvisoConsolidado } from '../components/SelectorSucursal'
import { useEsConsolidado } from '../lib/sucursal'
import { subtituloDelStock } from '../lib/todos-los-locales'
import { MermaDelPeriodo } from '../components/Merma'
import {
  PARTES_CON_ENCABEZADO,
  hayQueLlevarALaVista,
  parametroCanonico,
  vistaDesdeParametro,
  vistaPermitida,
  type Vista,
} from '../lib/stock-vistas'
import { useAuth } from '../lib/auth'
import { lecturaDeLaFicha } from '../lib/ficha-de-stock'
import { cantidadParaEscribir, leerCantidad } from '../lib/numero-escrito'
import { sePesaOMide } from '../lib/unidades'
import { presentacionesParaComprar } from '../lib/presentaciones'
import { cantidad as cantidadConUnidad } from '../lib/format'
import { Hueco, TablaExcel, type ColumnaDeTabla } from '../components/TablaExcel'
import { GuardarCambios } from '../components/CambiosDeLaTabla'
import { avisarLoGuardado, useBorrador } from '../lib/borrador'
import { cantidadEscrita } from '../lib/celdas'
import { guardarStock } from '../lib/guardar-stock'
import { escribirRangos, leerOrden, leerRangos, type Orden, type Rango } from '../lib/orden-y-filtros'
import { useFilasPorPantalla } from '../lib/useFilasPorPantalla'
import { anotarLlegada, respuestaYaEstaba } from '../lib/llegada-de-mercaderia'
import { nuevaClaveDeIntento } from '../api/clave-de-intento'
import { MOVIMIENTOS_POR_TRAMO, hayMasAtras, juntarTramos, lecturaDelMovimiento } from '../lib/historial-de-stock'
import {
  CAUSAS_DE_LA_MERMA,
  LO_QUE_TRAE_FACTURA_VA_EN_COMPRAS,
  SUMAR_STOCK_SIN_FACTURA,
  accionesDeUnProducto,
  avisoDeLaCausa,
  comoSeAnotaLaMerma,
  lasAccionesVanEnUnMenu,
  type CausaDeLaMerma,
} from '../lib/acciones-de-la-fila'
import { useTamanoDeLetra } from '../lib/useTamanoDeLetra'
import { avisoDeLaCantidad, esRecuentoSinCambio, recuentoCoincide } from '../lib/cantidad-de-la-accion'
import { useTerminos } from '../lib/terminologia'
import { Paginas } from '../components/Paginas'
import { paginaDeLaDireccion, rangoDeLaPagina } from '../lib/paginas'
import { filasComoLaPantalla } from '../lib/stock-como-la-pantalla'
import { traspasosApi, type EnCamino } from '../api/traspasos'
import { seOfrecenTraspasos } from '../lib/traspasos'
import { useLocalesDelNegocio } from '../lib/useLocalesDelNegocio'
import { usePorRecibir } from '../lib/usePorRecibir'
import { nadaCalzaCon } from '../lib/vacio-de-la-busqueda'

interface Fila {
  producto: Producto
  stock: Stock
}

/** La cifra de las tarjetas de resumen: achica con la tarjeta, nunca se corta. */
const CIFRA_DEL_RESUMEN =
  'mt-1 font-mono tabular-nums text-[length:clamp(1rem,12cqi,1.5rem)] leading-tight font-medium wrap-anywhere'

/**
 * En la pantalla grande las cuatro van en una franja baja, con la cifra al lado:
 * lo que ocupaban son dos filas más de la tabla sin tener que bajar.
 */
const TARJETA_DEL_RESUMEN =
  '@container min-w-0 p-4 lg:grid lg:grid-cols-[1fr_auto] lg:items-center lg:gap-x-3 lg:py-2 lg:*:nth-2:col-start-2 lg:*:nth-2:row-span-2 lg:*:nth-2:row-start-1 lg:*:nth-2:mt-0 lg:*:nth-2:text-xl'

type Accion = 'entrada' | 'ajuste' | 'merma'

const SE_ORDENA_POR = ['nombre', 'stock', 'minimo', 'plata']

export function Inventario() {
  // En "Todos los locales" las cantidades vienen sumadas de todos: el subtítulo
  // lo dice, para que nadie lea el total como lo que hay en un mesón.
  const consolidado = useEsConsolidado()
  const { config, user } = useAuth()
  const quien = user ? { tenantId: user.tenantId, usuarioId: user.usuarioId } : null
  /**
   * QUÉ PARTE DE STOCK SE ESTÁ MIRANDO, EN LA DIRECCIÓN Y NO EN LA MEMORIA.
   *
   * Los vencimientos y las mermas son pestañas de acá adentro, pero se llega
   * desde otra pantalla: el "Ver todo" de "Por vencer" del Resumen es
   * un enlace a `/inventario?ver=vencimientos`. Guardada la parte en un
   * `useState` ese enlace no tendría cómo pedirla, porque venir de otra
   * pantalla no vuelve a montar esta.
   */
  const [params, setParams] = useSearchParams()
  // Módulos de rubro: cada uno se muestra solo si el negocio lo encendió.
  // `undefined` mientras la configuración no llegó, para no decidir con datos
  // que todavía no están (ver `vistaPermitida`).
  const modulosDelNegocio = config?.modulosActivos
  const tieneVencimientos = modulosDelNegocio?.includes('vencimientos') ?? false
  /**
   * La parte pedida, y la que se puede mostrar de verdad.
   *
   * Con el módulo apagado no hay sección que ofrecer: cae en el Stock de
   * siempre en vez de dibujar un encabezado con una tarjeta vacía abajo.
   */
  const enLaUrl = params.get('ver')
  const vista: Vista = vistaPermitida(vistaDesdeParametro(enLaUrl), modulosDelNegocio)
  /**
   * UNA PARTE, UNA SOLA DIRECCIÓN.
   *
   * El alias en singular (`?ver=merma`) abre la sección pero no es el texto que
   * el menú compara para resaltar, así que encendía Stock mientras la pantalla
   * mostraba las mermas. Y con el módulo apagado quedaba en la dirección un
   * parámetro que ya no lleva a ningún lado. Se reescribe con `replace`: llegar
   * no es navegar, y el botón de volver tiene que sacar de la pantalla.
   */
  /**
   * Cambia parte de lo que se mira y deja lo demás: la pestaña, lo buscado y
   * la página van juntos en la dirección. `null` o '' saca el parámetro.
   * `replace` para no llenar la historia: ir y venir entre las pestañas no es
   * navegar, y con `push` el botón de volver del navegador quedaba inservible.
   */
  const mirar = useCallback(
    (cambios: Record<string, string | null>) => {
      setParams(
        (actuales) => {
          const nuevos = new URLSearchParams(actuales)
          for (const [clave, valor] of Object.entries(cambios)) {
            if (valor === null || valor === '') nuevos.delete(clave)
            else nuevos.set(clave, valor)
          }
          return nuevos
        },
        { replace: true },
      )
    },
    [setParams],
  )
  useEffect(() => {
    const canonico = parametroCanonico(vista)
    if (canonico === enLaUrl) return
    mirar({ ver: canonico })
  }, [vista, enLaUrl, mirar])
  /** Otra pestaña es otra lista: vuelve a la primera página, y lo buscado se queda. */
  function verParte(nueva: Vista) {
    mirar({ ver: parametroCanonico(nueva), pagina: null })
  }

  /**
   * LAS QUE CABEN EN LA PANTALLA, PEDIDAS AL SERVIDOR (26-11-2026, ver `lib/paginas`). La pantalla
   * se bajaba todas las fichas y el catálogo entero, y los cruzaba, filtraba y
   * sumaba acá. Ahora lo hace la base con las mismas reglas y manda la página
   * que se mira con las cuatro tarjetas de arriba ya sumadas.
   *
   * Lo buscado va en la dirección como la página, para que recargar o volver
   * deje a la persona donde estaba; lo escrito se pide un cuarto de segundo
   * después de que para de escribir, no en cada tecla.
   */
  const buscar = params.get('buscar') ?? ''
  const pagina = paginaDeLaDireccion(params.get('pagina'))
  const orden = leerOrden(params, SE_ORDENA_POR)
  const rangos = leerRangos(params.get('rangos'))
  const porPagina = useFilasPorPantalla(27)
  const [q, setQ] = useState(buscar)
  useEffect(() => {
    const escrito = q.trim()
    if (escrito === buscar.trim()) return
    const espera = setTimeout(() => mirar({ buscar: escrito, pagina: null }), 250)
    return () => clearTimeout(espera)
  }, [q, buscar, mirar])
  /** Por vencer y Mermas no filtran fichas: la lista de abajo es la de siempre. */
  const vistaDeLaLista: VistaDeStock = vista === 'bajo' || vista === 'negativo' ? vista : 'todas'
  /**
   * RECORDADA (ver `lib/memoria-de-pantalla`): Vencimientos y Mermas del menú
   * abren esta misma pantalla, y volver a Stock muestra al tiro lo último que
   * llegó mientras se pone al día por detrás. Pasar de página deja la anterior
   * a la vista hasta que llega la nueva.
   */
  const paginaQ = useFetchConMemoria<PaginaDeStock>(
    claveDeMemoria(`stock:pagina:${vistaDeLaLista}|${buscar}|${pagina}|${porPagina}|${orden?.columna} ${orden?.sentido}|${escribirRangos(rangos)}`, quien, tokens.sucursal),
    () => inventarioApi.paginaDeStock({ pagina, porPagina, vista: vistaDeLaLista, buscar, orden, rangos }),
    { mantenerAlCambiar: true },
  )
  const [accion, setAccion] = useState<{ fila: Fila; tipo: Accion } | null>(null)
  const [kardex, setKardex] = useState<Fila | null>(null)
  const [minimoEdit, setMinimoEdit] = useState<{ id: string; valor: string } | null>(null)
  /**
   * Con letra grande los botones de cada fila se parten en dos líneas y la
   * lista muestra cuatro productos: ahí van en un menú (ver
   * `lib/acciones-de-la-fila`). El tamaño se mira en vivo (ver
   * `lib/useTamanoDeLetra`): leyéndolo una sola vez, cambiar la letra desde el
   * menú de arriba no movía nada acá hasta volver a entrar a la pantalla.
   */
  const [menuDeFila, setMenuDeFila] = useState<Fila | null>(null)
  const accionesEnMenu = lasAccionesVanEnUnMenu(useTamanoDeLetra())

  /**
   * Lo que se está por perder.
   *
   * Se mira con 14 días: alcanza para bajarle el precio o moverlo a la punta de
   * góndola, que es lo único que se puede hacer con algo que se vence.
   */
  /**
   * TRASPASOS ENTRE LOCALES. El botón aparece con dos locales abiertos y el
   * módulo encendido. En "Todos los locales" se dice aparte lo que va en
   * camino: salió de un local y no entró al otro, así que no está en ninguna
   * ficha y sin esto el total del negocio parece haberse achicado.
   */
  const localesDelNegocio = useLocalesDelNegocio()
  const conTraspasos = seOfrecenTraspasos(localesDelNegocio?.length ?? 0, modulosDelNegocio)
  const porRecibir = usePorRecibir()
  const enCaminoQ = useFetch<EnCamino[]>(
    () => (conTraspasos && consolidado ? traspasosApi.enCamino() : Promise.resolve([])),
    [conTraspasos, consolidado],
  )
  const enCaminoPorProducto = useMemo(
    () => new Map((enCaminoQ.data ?? []).map((e) => [e.productoId, e.cantidad])),
    [enCaminoQ.data],
  )
  const unidadesEnCamino = (enCaminoQ.data ?? []).reduce((s, e) => s + e.cantidad, 0)

  const vencerQ = useFetch<LotePorVencer[]>(
    () => (tieneVencimientos ? inventarioApi.porVencer(14) : Promise.resolve([])),
    [tieneVencimientos],
  )
  const porVencer = vencerQ.data ?? []

  function reload() {
    paginaQ.reload()
    vencerQ.reload()
  }

  /**
   * El período de la merma: los últimos 30 días.
   *
   * Sin selector de fechas a propósito. Acá la pregunta es "cuánto vengo
   * perdiendo", no un informe: el que necesita un mes cerrado o comparar dos
   * períodos lo tiene en Reportes, con el mismo componente y el mismo número.
   */
  const ultimos30 = useMemo(() => {
    const hasta = new Date()
    const desde = new Date()
    desde.setDate(desde.getDate() - 29)
    const iso = (d: Date) =>
      `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
    return { desde: iso(desde), hasta: iso(hasta) }
  }, [])

  /**
   * QUE SE NOTE QUE LLEGASTE.
   *
   * Los ítems "Vencimientos" y "Mermas" del menú abren esta misma pantalla, y
   * Stock arranca con cuatro tarjetas de resumen arriba: en un notebook, la
   * parte pedida quedaba abajo del pliegue y la persona veía el Stock de
   * siempre, creyendo que el menú no le había hecho caso.
   *
   * Dos cosas hacían que no se moviera nada:
   *
   * `nearest` no scrollea si el elemento ya está técnicamente dentro de la
   * ventana, aunque esté al fondo y arriba estén las cuatro tarjetas ocupando
   * todo. En 1366 x 650, que es el notebook de la mayoría, eso era siempre.
   *
   * Y al llegar desde el menú los stocks todavía no habían vuelto, así que la
   * sección no estaba dibujada y no había nodo al que ir; como la parte tampoco
   * volvía a cambiar, el intento no se repetía nunca. Por eso el efecto espera
   * a que la sección exista, y se acuerda de cuál ya llevó para no saltar de
   * nuevo en cada recarga de datos.
   */
  const seccionRef = useRef<HTMLDivElement>(null)
  const yaLlevada = useRef<Vista | null>(null)
  const seccionDibujada = !paginaQ.loading && paginaQ.data !== null
  useEffect(() => {
    if (!hayQueLlevarALaVista({ vista, dibujada: seccionDibujada, yaLlevada: yaLlevada.current })) {
      // Al volver al Stock de siempre se olvida, así que entrar otra vez a la
      // misma parte vuelve a llevar a la vista.
      if (!PARTES_CON_ENCABEZADO.includes(vista)) yaLlevada.current = null
      return
    }
    yaLlevada.current = vista
    seccionRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' })
  }, [vista, seccionDibujada])

  const t = useTerminos()
  /** Las fichas de la página, cada una con su producto, en el orden del servidor. */
  const filas: Fila[] = paginaQ.data?.filas ?? []
  /**
   * Las cuatro tarjetas, de todas las fichas y no de la página. Sin mínimo
   * cargado el dominio apaga la alerta (RN-07), pero un negativo siempre
   * significa que el papel y el estante no coinciden.
   */
  const resumen = paginaQ.data?.resumen ?? { fichas: 0, plata: 0, bajo: 0, sinStock: 0, negativos: 0 }
  /** Al cambiar de página se sube al principio de la lista: si no, se queda mirando el pie de la nueva. */
  const lista = useRef<HTMLDivElement>(null)
  const irALaPagina = (n: number) => {
    mirar({ pagina: n > 1 ? String(n) : null })
    lista.current?.scrollIntoView({ block: 'nearest' })
  }
  const deCuantos =
    paginaQ.data &&
    rangoDeLaPagina(
      paginaQ.data.pagina,
      paginaQ.data.porPagina,
      paginaQ.data.total,
      { singular: t.producto.min, plural: t.producto.pluralMin },
      resumen.fichas,
    )
  const ordenarPor = (o: Orden | null) =>
    mirar({ orden: o?.columna ?? null, sentido: o?.sentido === 'baja' ? 'baja' : null, pagina: null })
  const filtrarPor = (columna: string) => (rango: Rango) =>
    mirar({ rangos: escribirRangos({ ...rangos, [columna]: rango }), pagina: null })

  /** Lo escrito en la tabla, que se guarda todo junto. Pasar de página o buscar no lo pierde. */
  const borrador = useBorrador<Fila>()
  const [guardando, setGuardando] = useState(false)
  /**
   * LA IDENTIDAD DE CADA MOVIMIENTO ESCRITO, la misma en cada intento de
   * guardarlo. Se olvida al quedar guardado: sumar otras 12 mañana es otra
   * llegada.
   */
  const claves = useRef(new Map<string, string>())
  const cualEs = (c: { id: string; campo: string; valor: unknown }) => `${c.id}|${c.campo}|${c.valor}`
  async function guardar() {
    setGuardando(true)
    const { guardadas, fallidos } = await guardarStock(inventarioApi, borrador.celdas, (c) => {
      const clave = claves.current.get(cualEs(c)) ?? nuevaClaveDeIntento('stock')
      claves.current.set(cualEs(c), clave)
      return clave
    })
    for (const c of guardadas) claves.current.delete(cualEs(c))
    borrador.guardadas(guardadas)
    avisarLoGuardado(guardadas.length, fallidos)
    setGuardando(false)
    reload()
  }

  /** "Bajar a Excel" trae todas las fichas que calzan, no solo la página: pide las dos listas y filtra igual. */
  const [bajando, setBajando] = useState(false)
  async function bajarAExcel() {
    setBajando(true)
    try {
      const [productos, fichas] = await Promise.all([productosApi.listar(true), inventarioApi.listarStocks()])
      descargarCsv(
        'stock',
        [
          { encabezado: 'Código', valor: (f: Fila) => f.producto.codigo ?? '' },
          { encabezado: 'Producto', valor: (f: Fila) => f.producto.nombre },
          { encabezado: 'Stock', valor: (f: Fila) => f.stock.cantidad },
          {
            encabezado: 'Faltante',
            valor: (f: Fila) => (f.stock.cantidad < 0 ? -f.stock.cantidad : ''),
          },
          { encabezado: 'Mínimo', valor: (f: Fila) => f.stock.stockMinimo },
          { encabezado: 'Costo', valor: (f: Fila) => f.producto.costo ?? '' },
          {
            encabezado: 'En plata',
            valor: (f: Fila) =>
              f.producto.costo && f.stock.cantidad > 0 ? f.stock.cantidad * f.producto.costo : '',
          },
        ],
        filasComoLaPantalla(productos, fichas, { vista: vistaDeLaLista, buscar, orden, rangos }),
      )
    } catch (e) {
      toast(e instanceof Error ? e.message : 'No se pudo bajar el stock', 'error')
    } finally {
      setBajando(false)
    }
  }

  /** `null` es lo que no se entendió: no se guarda nada, en vez de un cero. */
  async function guardarMinimo(id: string, n: number | null) {
    setMinimoEdit(null)
    if (n === null) return
    try {
      await inventarioApi.fijarMinimo(id, n)
      toast('Mínimo actualizado')
      reload()
    } catch (e) {
      toast(e instanceof Error ? e.message : 'No se pudo actualizar', 'error')
    }
  }

  const cargando = paginaQ.loading

  /*
   * LO QUE SE DIBUJA DE CADA FICHA, UNA SOLA VEZ. La tabla (pantalla grande) y
   * las tarjetas (celular y tablet) muestran lo mismo: si cada una armara su
   * propio stock, su mínimo o sus botones, tarde o temprano dirían distinto.
   */
  /**
   * EL ROJO, SOLO PARA LO URGENTE.
   *
   * Pintaba en rojo todo lo que estaba en cero, y en una botillería con dos mil
   * productos la mitad está en cero porque no se trae todos los meses: la
   * pantalla era un mar rojo y el faltante de verdad no se distinguía. Ahora el
   * rojo es solo para el faltante (se vendió más de lo cargado, hay que contar),
   * el ámbar para lo que está bajo su mínimo, y el cero sin mínimo va en gris:
   * es un producto que no se está trayendo, no una emergencia.
   */
  const tonoDelStock = (f: Fila) =>
    f.stock.cantidad < 0
      ? 'text-gris'
      : f.stock.bajoMinimo
        ? 'font-medium text-alerta'
        : f.stock.cantidad === 0
          ? 'text-gris'
          : ''
  const cantidadEnGondola = (f: Fila) => {
    const { enGondola, faltan } = lecturaDeLaFicha(f.stock, f.producto.costo)
    return (
      <>
        {cantidadConUnidad(enGondola, f.producto.unidad)}
        {faltan !== null && (
          <span className="ml-2 font-sans text-xs font-medium text-error">faltan {cantidadConUnidad(faltan, f.producto.unidad)}</span>
        )}
        {(enCaminoPorProducto.get(f.stock.productoId) ?? 0) > 0 && (
          <span className="ml-2 font-sans text-xs text-gris">
            y {cantidadConUnidad(enCaminoPorProducto.get(f.stock.productoId) ?? 0, f.producto.unidad)} en camino
          </span>
        )}
      </>
    )
  }
  const plataDeLaFicha = (f: Fila) => {
    const { plata } = lecturaDeLaFicha(f.stock, f.producto.costo)
    return plata !== null ? clp(plata) : ''
  }
  const minimoDeLaFicha = (f: Fila) =>
    minimoEdit?.id === f.stock.productoId ? (
      <input
        autoFocus
        type="text"
        inputMode="decimal"
        defaultValue={cantidadParaEscribir(f.stock.stockMinimo)}
        onBlur={(e) => guardarMinimo(f.stock.productoId, leerCantidad(e.target.value, { porUnidad: !sePesaOMide(f.producto.unidad) }))}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            const escrito = (e.target as HTMLInputElement).value
            guardarMinimo(f.stock.productoId, leerCantidad(escrito, { porUnidad: !sePesaOMide(f.producto.unidad) }))
          }
          if (e.key === 'Escape') setMinimoEdit(null)
        }}
        className="w-16 rounded-lg border border-acento px-2 py-0.5 text-right text-sm outline-none"
      />
    ) : (
      <button
        onClick={() => setMinimoEdit({ id: f.stock.productoId, valor: '' })}
        // Era un "0" de 16 px que no parecía botón: ahora tiene borde y un
        // tamaño que se acierta con el dedo.
        className="inline-flex min-h-10 min-w-10 items-center justify-end rounded-lg border border-linea px-2 hover:bg-bgsoft hover:text-tinta"
        title="Cambiar el mínimo"
      >
        {cantidadConUnidad(f.stock.stockMinimo, f.producto.unidad)}
      </button>
    )
  /**
   * EN LAS TARJETAS DEL CELULAR, UNA ACCIÓN A LA VISTA Y LAS DEMÁS JUNTAS.
   *
   * Eran cinco botones por fila: no cabían, "Historial" bajaba a un segundo
   * renglón en cada producto y con dos mil productos la pantalla tenía casi
   * trece mil botones. Queda a la vista "Sumar stock sin factura", que es lo
   * que se hace todos los días, y "Más" abre las otras
   * (Recontar, Merma e Historial) en el mismo cuadro que ya se usaba con letra
   * grande. Con letra grande sigue siendo un solo botón, "Qué hago", con todas
   * adentro. El botón dice lo mismo que el título de su ventana: con "Llegó" a
   * secas en la fila y "Llegó mercadería" arriba de la ventana parecían dos
   * cosas distintas.
   */
  const accionesDeLaFicha = (f: Fila) =>
    accionesEnMenu ? (
      <AccionDeFila tono="acento" aria-haspopup="dialog" onClick={() => setMenuDeFila(f)}>
        Qué hago
      </AccionDeFila>
    ) : (
      <>
        <AccionDeFila
          tono="acento"
          aria-label={`${SUMAR_STOCK_SIN_FACTURA}: ${f.producto.nombre}`}
          onClick={() => setAccion({ fila: f, tipo: 'entrada' })}
        >
          {SUMAR_STOCK_SIN_FACTURA}
        </AccionDeFila>
        <AccionDeFila
          aria-haspopup="dialog"
          aria-label={`Más acciones de ${f.producto.nombre}`}
          onClick={() => setMenuDeFila(f)}
        >
          Más
        </AccionDeFila>
      </>
    )

  /**
   * LA TABLA DE LA PANTALLA GRANDE. Se escribe en la misma celda: en Stock lo
   * que se contó y en Sumar lo que llegó sin factura, que son los movimientos de
   * siempre (Recontar y Sumar stock). Cada fila repetía un botón grande para lo
   * que ahora es una columna. En "Todos los locales" solo se mira: las
   * cantidades vienen sumadas y no hay un local al que cargarle el movimiento.
   */
  const escrito = (f: Fila, campo: string) => {
    const valor = borrador.valor(f.stock.productoId, campo)
    return typeof valor === 'number' ? valor : null
  }
  const contado = (f: Fila) => escrito(f, 'stock') ?? f.stock.cantidad
  const queda = (f: Fila) => contado(f) + (escrito(f, 'sumar') ?? 0)
  const enPlata = (f: Fila) => lecturaDeLaFicha({ cantidad: queda(f), bajoMinimo: false }, f.producto.costo).plata
  const leerCelda = (campo: string, guardado: (f: Fila) => number) =>
    consolidado
      ? undefined
      : (texto: string, f: Fila) =>
          cantidadEscrita(texto, { porUnidad: !sePesaOMide(f.producto.unidad), guardado: campo === 'sumar' ? 0 : guardado(f) })
  /** Lo que llega en cajas o lleva fecha de vencimiento se anota en su ventana, que lo pregunta. */
  const seSumaEnSuVentana = (f: Fila) =>
    tieneVencimientos || presentacionesParaComprar(f.producto).length > 0 || (f.producto.unidadesPorBulto ?? 0) > 0
  const columnaDeNumero = (
    id: 'stock' | 'minimo' | 'plata',
    resto: Omit<ColumnaDeTabla<Fila>, 'id' | 'ordena' | 'filtro'>,
  ): ColumnaDeTabla<Fila> => ({
    ...resto,
    id,
    ordena: true,
    filtro: { tipo: 'rango', rango: rangos[id], alFiltrar: filtrarPor(id) },
  })
  const columnas: Array<ColumnaDeTabla<Fila>> = [
    {
      id: 'nombre',
      titulo: 'Producto',
      ancho: 18,
      ordena: true,
      texto: (f) => f.producto.nombre,
      ver: (f) => (
        <div className="flex max-w-96 items-center gap-2 font-medium" title={f.producto.nombre}>
          <span className="truncate">{f.producto.nombre}</span>
          {!f.producto.activo && <Badge>inactivo</Badge>}
        </div>
      ),
      total: 'Total',
    },
    columnaDeNumero('stock', {
      titulo: 'Stock',
      detalle: 'lo que contaste',
      ancho: 9.5,
      formato: 'cantidad',
      numero: (f) => Math.max(0, contado(f)),
      ver: (f) =>
        escrito(f, 'stock') === null ? (
          <span className={tonoDelStock(f)}>{cantidadEnGondola(f)}</span>
        ) : (
          cantidadConUnidad(contado(f), f.producto.unidad)
        ),
      leer: leerCelda('stock', (f) => f.stock.cantidad),
    }),
    {
      id: 'sumar',
      titulo: 'Sumar',
      detalle: 'sin factura',
      ancho: 7,
      formato: 'cantidad',
      numero: (f) => escrito(f, 'sumar'),
      ver: (f) => {
        const suma = escrito(f, 'sumar')
        if (suma !== null) return `+${cantidadConUnidad(suma, f.producto.unidad)}`
        return seSumaEnSuVentana(f) && !consolidado ? (
          <button
            type="button"
            tabIndex={-1}
            aria-label={`${SUMAR_STOCK_SIN_FACTURA}: ${f.producto.nombre}`}
            onClick={() => setAccion({ fila: f, tipo: 'entrada' })}
            className="chico font-sans font-medium text-acento hover:underline"
          >
            Sumar
          </button>
        ) : (
          !consolidado && <Hueco />
        )
      },
      leer: leerCelda('sumar', () => 0),
      abrir: (f) => (seSumaEnSuVentana(f) && !consolidado ? () => setAccion({ fila: f, tipo: 'entrada' }) : null),
    },
    {
      id: 'queda',
      titulo: 'Queda',
      ancho: 6,
      formato: 'cantidad',
      numero: (f) => Math.max(0, queda(f)),
      ver: (f) => cantidadConUnidad(Math.max(0, queda(f)), f.producto.unidad),
    },
    columnaDeNumero('minimo', {
      titulo: 'Mínimo',
      ancho: 7,
      formato: 'cantidad',
      numero: (f) => escrito(f, 'minimo') ?? f.stock.stockMinimo,
      ver: (f) => cantidadConUnidad(escrito(f, 'minimo') ?? f.stock.stockMinimo, f.producto.unidad),
      leer: leerCelda('minimo', (f) => f.stock.stockMinimo),
    }),
    columnaDeNumero('plata', {
      titulo: 'En el estante',
      detalle: 'al costo',
      ancho: 9.5,
      numero: enPlata,
      ver: (f) => (enPlata(f) === null ? '' : clp(enPlata(f))),
      total: paginaQ.data?.plata === undefined ? undefined : clp(paginaQ.data.plata),
    }),
    {
      id: 'mas',
      titulo: '',
      ancho: 4,
      abrir: (f) => () => setMenuDeFila(f),
      ver: (f) => (
        <button
          type="button"
          tabIndex={-1}
          aria-haspopup="dialog"
          aria-label={`Más acciones de ${f.producto.nombre}`}
          onClick={() => setMenuDeFila(f)}
          className="chico h-7 rounded-md px-2 font-medium text-acento hover:bg-bgsoft"
        >
          Más
        </button>
      ),
    },
  ]

  return (
    <div>
      <PageHeader
        title="Stock"
        subtitle={subtituloDelStock(consolidado)}
        action={
          <div className="flex flex-wrap items-center gap-2">
          {/* LA TOMA DE INVENTARIO: la lista entera de una vez, no producto por producto. */}
          <Link
            to="/inventario/contar"
            className="inline-flex min-h-11 items-center rounded-lg bg-acento px-4 py-2 text-sm font-medium text-white shadow-sm hover:brightness-110"
          >
            Contar inventario
          </Link>
          {conTraspasos && (
            <Link
              to="/inventario/traspasos"
              className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-linea bg-white px-4 py-2 text-sm font-medium text-tinta hover:bg-bgsoft"
            >
              Traspasos
              {porRecibir > 0 && (
                <span className="rounded-full bg-alerta px-1.5 text-xs font-semibold leading-5 text-white">
                  {porRecibir} por recibir
                </span>
              )}
            </Link>
          )}
          <Button
            variant="ghost"
            disabled={!paginaQ.data || paginaQ.data.total === 0 || bajando}
            onClick={() => void bajarAExcel()}
          >
            {bajando ? 'Preparando…' : 'Bajar a Excel'}
          </Button>
          </div>
        }
      />

      <AvisoConsolidado accion="mover stock" />

      {consolidado && unidadesEnCamino > 0 && (
        <Card className="mb-4 p-4">
          <div className="text-sm font-semibold">En camino entre locales</div>
          <p className="mt-1 text-sm text-tinta">
            Hay {cantidadConUnidad(unidadesEnCamino, 'un')} {unidadesEnCamino === 1 ? 'unidad' : 'unidades'} que salieron de
            un local y todavía no las reciben en el otro. No están en el stock de ningún local hasta que alguien las reciba.
          </p>
          <Link to="/inventario/traspasos" className="mt-1 inline-flex min-h-11 items-center text-sm font-medium text-acento underline">
            Ver los traspasos
          </Link>
        </Card>
      )}

      {/* LA PRIMERA CARGA, EN PALABRAS. Solo la tabla gris no decía si la
          pantalla estaba trabajando o se había colgado. */}
      {cargando && (
        <div role="status" aria-live="polite">
          <p className="mb-2 text-sm text-gris">
            {textoMientrasTraeElStock(null)}
          </p>
          <EsqueletoDeTabla columnas={5} />
        </div>
      )}
      {/* Con lo recordado a la vista, que se note que se está poniendo al día:
          los números pueden moverse un segundo después. */}
      {!cargando && paginaQ.deLaMemoria && (
        <p role="status" className="mb-2 text-xs text-grisclaro">
          Poniendo al día el stock…
        </p>
      )}
      {paginaQ.error && <ErrorBox message={paginaQ.error} />}

      {!cargando && paginaQ.data && (
        <>
          {resumen.negativos > 0 && (
            // El título en rojo, que es lo urgente; la explicación en tinta
            // normal. Con la tarjeta entera roja, más el rojo de cada fila, el
            // aviso se perdía entre todo lo demás que también era rojo.
            <Card className="mb-4 p-4 lg:flex lg:items-center lg:gap-4 lg:py-1.5">
              <div className="shrink-0 text-sm font-semibold text-error">
                {resumen.negativos === 1
                  ? 'Hay 1 producto con faltante'
                  : `Hay ${resumen.negativos} productos con faltante`}
              </div>
              <p className="mt-1 text-sm text-tinta lg:mt-0">
                Vendiste más de lo que el sistema tenía cargado: lo que dice la pantalla no es lo
                que hay en el estante. Cuenta y corrige con Recontar.
              </p>
              <button
                onClick={() => verParte('negativo')}
                className="mt-1 inline-flex min-h-11 items-center whitespace-nowrap text-sm font-medium text-acento underline lg:ml-auto lg:mt-0"
              >
                Ver cuáles son
              </button>
            </Card>
          )}

          {/* LA CIFRA GRANDE NUNCA SE CORTA. En el celular cada tarjeta mide
              media pantalla y "$482.400.000" en letra de 24 px no cabía: se
              salía de la tarjeta y se leía cortada. Cada tarjeta es un
              contenedor y el número achica la letra según su ancho (`cqi`),
              hasta un mínimo de 16 px; si aun así no cabe, salta de línea en
              vez de salirse. `min-w-0` deja que la tarjeta se angoste dentro de
              la grilla en vez de empujar al lado. */}
          <div data-recorrido="stock-resumen" data-ph-capture-attribute-elemento="stock-resumen" className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-[1.5fr_1fr_1fr_1fr]">
            <Card className={TARJETA_DEL_RESUMEN}>
              <div className="text-sm text-gris">Plata en el estante</div>
              <div className={CIFRA_DEL_RESUMEN}>{clp(resumen.plata)}</div>
              <div className="mt-0.5 text-xs text-grisclaro">al costo de compra</div>
            </Card>
            <Card className={TARJETA_DEL_RESUMEN}>
              <div className="text-sm text-gris">Para reponer</div>
              <div className={CIFRA_DEL_RESUMEN}>{resumen.bajo}</div>
              <div className="mt-0.5 text-xs text-grisclaro">bajo su mínimo</div>
            </Card>
            <Card className={TARJETA_DEL_RESUMEN}>
              <div className="text-sm text-gris">Sin stock</div>
              <div className={CIFRA_DEL_RESUMEN}>{resumen.sinStock}</div>
              <div className="mt-0.5 text-xs text-grisclaro">en cero</div>
            </Card>
            {/* Solo el número va en rojo: es lo único urgente de las cuatro. */}
            <Card className={TARJETA_DEL_RESUMEN}>
              <div className="text-sm text-gris">Con faltante</div>
              <div className={`${CIFRA_DEL_RESUMEN} ${resumen.negativos > 0 ? 'text-error' : ''}`}>
                {resumen.negativos}
              </div>
              <div className="mt-0.5 text-xs text-grisclaro">hay que recontar</div>
            </Card>
          </div>

          <div className="mb-3 flex flex-wrap items-center gap-2">
            {/* En el celular las pestañas se deslizan: con "Con faltante" eran
                cinco y la última quedaba cortada contra el borde. */}
            <div className="flex max-w-full overflow-x-auto rounded-lg bg-white p-0.5 shadow-[0_0_0_1px_var(--color-linea)] [&>button]:shrink-0 [&>button]:whitespace-nowrap">
              <button
                onClick={() => verParte('todos')}
                className={`rounded-lg px-3 py-1.5 text-sm transition ${
                  vista === 'todos' ? 'bg-bgsoft font-semibold text-tinta' : 'text-gris'
                }`}
              >
                Todos
              </button>
              <button
                data-recorrido="stock-reponer"
                data-ph-capture-attribute-elemento="stock-reponer"
                onClick={() => verParte('bajo')}
                className={`rounded-lg px-3 py-1.5 text-sm transition ${
                  vista === 'bajo' ? 'bg-bgsoft font-semibold text-tinta' : 'text-gris'
                }`}
              >
                Para reponer{resumen.bajo > 0 ? ` (${resumen.bajo})` : ''}
              </button>
              {tieneVencimientos && (
                <button
                  onClick={() => verParte('vencer')}
                  className={`rounded-lg px-3 py-1.5 text-sm transition ${
                    vista === 'vencer' ? 'bg-bgsoft font-semibold text-tinta' : 'text-gris'
                  }`}
                >
                  Por vencer{porVencer.length > 0 ? ` (${porVencer.length})` : ''}
                </button>
              )}
              {/* Las mermas, con su pestaña propia: anotar lo que se perdió
                  ya estaba en cada fila ("Merma"), pero para VER cuánto se
                  perdió había que irse a Reportes. Es la misma cuenta y el
                  mismo componente, acá donde se registra. Desde el 24-10-2026
                  es parte de Stock, sin interruptor: se ve siempre. */}
              <button
                data-recorrido="stock-mermas"
                data-ph-capture-attribute-elemento="stock-mermas"
                onClick={() => verParte('merma')}
                className={`rounded-lg px-3 py-1.5 text-sm transition ${
                  vista === 'merma' ? 'bg-bgsoft font-semibold text-tinta' : 'text-gris'
                }`}
              >
                Mermas
              </button>
              {resumen.negativos > 0 && (
                <button
                  onClick={() => verParte('negativo')}
                  className={`rounded-lg px-3 py-1.5 text-sm transition ${
                    vista === 'negativo' ? 'bg-bgsoft font-semibold text-tinta' : 'text-gris'
                  }`}
                >
                  Con faltante ({resumen.negativos})
                </button>
              )}
            </div>
            {/* El buscador filtra la lista de fichas: en Por vencer y en
                Mermas no filtra nada, y una caja de texto que no hace nada es
                peor que no tenerla. */}
            {!PARTES_CON_ENCABEZADO.includes(vista) && (
              <div className="min-w-[220px] flex-1">
                <Input
                  placeholder="Buscar por nombre o código"
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                />
              </div>
            )}
            {!PARTES_CON_ENCABEZADO.includes(vista) && !consolidado && (
              <div className="hidden lg:block">
                <GuardarCambios
                  cuantos={borrador.celdas.length}
                  guardando={guardando}
                  onGuardar={() => void guardar()}
                  onDeshacer={borrador.deshacer}
                />
              </div>
            )}
          </div>

          <div ref={seccionRef}>
          {/* El nombre de la parte, con las mismas palabras de la pestaña: el
              que tocó "Por vencer" tiene que leer de qué le están hablando. */}
          {PARTES_CON_ENCABEZADO.includes(vista) && (
            <div className="mb-3">
              <h2 className="text-lg font-semibold tracking-[-0.01em]">
                {vista === 'vencer' ? 'Por vencer' : 'Mermas'}
              </h2>
              <p className="mt-0.5 max-w-2xl text-sm leading-relaxed text-gris">
                {vista === 'vencer'
                  ? 'Lo que se te vence en las próximas dos semanas, y lo que ya se pasó. Es parte de tu Stock: acá mismo lo marcas como vendido o como merma.'
                  : 'Lo que se perdió en los últimos 30 días: lo que se venció, se rompió o no se vendió, valorizado al costo que tienes cargado. Se anota desde la lista de Stock, con el botón "Merma" de cada producto.'}
              </p>
            </div>
          )}

          {vista === 'vencer' ? (
            <>
              {/* DECIR LA VERDAD DE LO QUE ES. Anotar un vencimiento no toca el
                  stock: son 12 yogures anotados y 12 yogures que siguen
                  anotados aunque hayas vendido 10. Sin este renglón, la
                  pantalla se lee como control de lotes y el aviso del jueves
                  parece un error del sistema en vez de lo que es. */}
              <p className="mb-3 rounded-lg border border-linea bg-bgsoft p-3 text-xs leading-relaxed text-gris">
                Esto es un recordatorio, no una cuenta de existencias: lo que anotas acá no
                descuenta stock por sí solo. Si vendes parte de un lote, el número de arriba no
                cambia hasta que lo marques como vendido o como merma.
              </p>
              <PorVencer lotes={porVencer} onCambio={reload} />
            </>
          ) : vista === 'merma' ? (
            <Card className="p-5">
              <MermaDelPeriodo desde={ultimos30.desde} hasta={ultimos30.hasta} sinTarjeta />
            </Card>
          ) : (
          <>
          {/* Lo que trae factura va en Compras: se dice mientras todavía no se guarda. */}
          {borrador.celdas.some((c) => c.campo === 'sumar') && (
            <p className="mb-3 hidden rounded-lg border border-alertalinea bg-alertabg px-3 py-2 text-sm text-tinta lg:block">
              {LO_QUE_TRAE_FACTURA_VA_EN_COMPRAS}{' '}
              <Link to="/compras" className="font-medium text-acento underline">
                Ir a Compras
              </Link>
            </p>
          )}
          <Card>
            {paginaQ.data.total === 0 ? (
              <EmptyState
                accion={
                  escribirRangos(rangos) === ''
                    ? undefined
                    : { texto: 'Quitar los filtros', onClick: () => mirar({ rangos: null, pagina: null }) }
                }
                message={
                  // Con una búsqueda escrita la lista vacía es "no calza", no
                  // un negocio nuevo ni una pestaña sin nada.
                  buscar.trim() !== ''
                    ? nadaCalzaCon(buscar)
                    : escribirRangos(rangos) !== ''
                      ? `No hay ${t.producto.pluralMin} con esos filtros.`
                      : vista === 'bajo'
                        ? 'Nada para reponer.'
                        : vista === 'negativo'
                          ? 'Ningún producto con faltante.'
                          : 'No hay fichas de stock todavía.'
                }
                hint={
                  buscar.trim() !== ''
                    ? 'Prueba con menos letras o con el código de barras.'
                    : vista === 'bajo' || vista === 'negativo' || escribirRangos(rangos) !== ''
                      ? undefined
                      : 'Cada producto que agregas en Productos, uno por uno o con Subir mi lista, aparece acá con su stock.'
                }
              />
            ) : (
              <div
                ref={lista}
                // La página de antes queda a la vista mientras llega la nueva, más tenue.
                aria-busy={paginaQ.refrescando}
                className={`scroll-mt-4 transition-opacity ${paginaQ.refrescando && !paginaQ.deLaMemoria ? 'opacity-60' : ''}`}
              >
              <p aria-live="polite" className="px-4 pb-2 pt-3 text-xs text-gris lg:hidden">
                {deCuantos}
              </p>
              {/* EN EL CELULAR Y LA TABLET, UNA TARJETA POR PRODUCTO. La tabla no
                  cabía: los cinco botones se apilaban en una columna angosta,
                  cada fila medía media pantalla y quedaban fuera, a la derecha.
                  La acción del día sigue a la vista, como en la tabla (R-5.2). */}
              <ul className="divide-y divide-linea border-t border-linea lg:hidden">
                {filas.map((f) => (
                  <li key={f.stock.productoId} className="px-4 py-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="font-medium">
                          {f.producto.nombre}
                          {!f.producto.activo && (
                            <span className="ml-2">
                              <Badge>inactivo</Badge>
                            </span>
                          )}
                        </div>
                        {plataDeLaFicha(f) && (
                          <div className="mt-0.5 text-xs text-gris">
                            <span className="font-mono tabular-nums">{plataDeLaFicha(f)}</span> en el estante
                          </div>
                        )}
                      </div>
                      <div className={`shrink-0 text-right font-mono text-lg tabular-nums ${tonoDelStock(f)}`}>
                        {cantidadEnGondola(f)}
                      </div>
                    </div>
                    {/* El mínimo y los botones en UNA fila: en dos, cada producto
                        se comía un cuarto de la pantalla del celular y cabían
                        cuatro por vista. */}
                    <div className="mt-2 flex flex-wrap items-center justify-between gap-1.5">
                      <div className="flex items-center gap-1.5 text-xs text-gris">
                        <span>Mínimo</span>
                        <span className="font-mono tabular-nums">{minimoDeLaFicha(f)}</span>
                      </div>
                      <div className="flex flex-wrap gap-1.5">{accionesDeLaFicha(f)}</div>
                    </div>
                  </li>
                ))}
              </ul>
              <div className="hidden lg:block">
                <TablaExcel
                  nombre="Stock"
                  columnas={columnas}
                  filas={filas}
                  idDe={(f) => f.stock.productoId}
                  cambiada={(f, campo) => borrador.valor(f.stock.productoId, campo) !== undefined}
                  onCambios={borrador.anotar}
                  onDeshacer={borrador.deshacer}
                  orden={orden}
                  onOrden={ordenarPor}
                  cuenta={deCuantos ?? ''}
                  pagina={paginaQ.data.pagina}
                  paginas={paginaQ.data.paginas}
                  onIr={irALaPagina}
                />
              </div>
              <div className="lg:hidden">
                <Paginas pagina={paginaQ.data.pagina} paginas={paginaQ.data.paginas} onIr={irALaPagina} />
              </div>
              </div>
            )}
          </Card>
          </>
          )}
          </div>
        </>
      )}

      {accion && (
        <AccionModal
          key={`${accion.fila.stock.productoId}-${accion.tipo}`}
          fila={accion.fila}
          tipo={accion.tipo}
          conVencimientos={tieneVencimientos}
          // Lo que se pierde queda siempre como merma (24-10-2026).
          conModuloDeMerma
          onClose={() => setAccion(null)}
          onDone={() => {
            setAccion(null)
            reload()
          }}
        />
      )}
      {/* Las acciones del producto, una por renglón y grandes. Con letra normal
          lo abre "Más" y no repite "Sumar stock sin factura", que ya está a la vista en la fila;
          con letra grande lo abre "Qué hago" y trae todas. */}
      {menuDeFila !== null && (
        <Modal open onClose={() => setMenuDeFila(null)} title={menuDeFila.producto.nombre}>
          <div className="grid gap-2">
            {accionesDeUnProducto()
              .filter((a) => accionesEnMenu || a.tipo !== 'entrada')
              .map((a) => (
              <AccionDeFila
                key={a.tipo}
                tono={a.tono}
                className="justify-center"
                onClick={() => {
                  const fila = menuDeFila
                  setMenuDeFila(null)
                  if (a.tipo === 'historial') setKardex(fila)
                  else setAccion({ fila, tipo: a.tipo })
                }}
              >
                {a.texto}
              </AccionDeFila>
            ))}
          </div>
        </Modal>
      )}
      <KardexModal key={kardex?.stock.productoId ?? ''} fila={kardex} onClose={() => setKardex(null)} />
    </div>
  )
}

/**
 * El título de cada ventana es la misma palabra del botón que la abrió
 * ("Sumar stock sin factura", "Recontar", "Merma"): con "Ajuste por conteo" arriba de
 * lo que se abrió con "Recontar", la persona dudaba de haber tocado lo que
 * quería.
 */
const ACCIONES = {
  entrada: {
    titulo: SUMAR_STOCK_SIN_FACTURA,
    label: '¿Cuántas sumas?',
    boton: 'Sumar al stock',
  },
  ajuste: {
    titulo: 'Recontar',
    label: '¿Cuántas contaste? El stock quedará en ese número',
    boton: 'Guardar el conteo',
  },
  merma: {
    titulo: 'Merma',
    label: '¿Cuánto salió sin venderse? (se venció, se rompió, se usó en el local)',
    boton: 'Anotar merma',
  },
} as const

function AccionModal({
  fila,
  tipo,
  conVencimientos,
  conModuloDeMerma,
  onClose,
  onDone,
}: {
  fila: Fila
  tipo: Accion
  /** El negocio tiene encendido el control de vencimientos. */
  conVencimientos: boolean
  /** El negocio lleva la cuenta de lo perdido: la merma se valoriza. */
  conModuloDeMerma: boolean
  onClose: () => void
  onDone: () => void
}) {
  const [cantidad, setCantidad] = useState('')
  /** Por qué salió, en la merma (#113): sin elegir, no se manda. */
  const [causa, setCausa] = useState('')
  const [saving, setSaving] = useState(false)
  /** Lo que hay que corregir en lo escrito, dicho al lado del campo y no después de ir al servidor. */
  const [aviso, setAviso] = useState<string | null>(null)
  const cfg = ACCIONES[tipo]
  /**
   * El producto se compra por bulto (saco, caja) y se vende fraccionado.
   *
   * Se ofrece marcado por defecto cuando el producto lo declara: quien compra
   * sacos piensa en sacos, y hacerle tipear los kilos es pedirle la cuenta que
   * el sistema puede hacer sin equivocarse.
   */
  const puedeBultos =
    tipo === 'entrada' &&
    fila.producto.unidadesPorBulto !== null &&
    fila.producto.unidadesPorBulto !== undefined &&
    fila.producto.unidadesPorBulto > 0
  /**
   * EN QUÉ CAJA LLEGÓ, cuando el producto tiene presentaciones de compra: la
   * de 24 o la de 12. Arranca en la primera, igual que el bulto de antes.
   */
  const cajas = tipo === 'entrada' ? presentacionesParaComprar(fila.producto) : []
  const conCajas = fila.producto.presentaciones !== undefined
  const [presentacionId, setPresentacionId] = useState(cajas[0]?.id ?? '')
  const caja = cajas.find((c) => c.id === presentacionId)
  const [enBultosAMano, setEnBultos] = useState(puedeBultos)
  const enBultos = conCajas ? caja !== undefined : enBultosAMano
  /**
   * Hasta cuándo dura lo que está entrando.
   *
   * Se pide ACÁ, cuando la mercadería llega y el envase está en la mano. Si se
   * pide después, no se carga nunca: nadie vuelve a la pantalla a anotar la
   * fecha de algo que ya guardó en la heladera.
   */
  const [vence, setVence] = useState('')
  /**
   * LA IDENTIDAD DE ESTA ACCIÓN, mientras la ventana siga abierta.
   *
   * Se repite tal cual si la persona vuelve a apretar después de un error: si
   * lo anterior sí había quedado, el servidor contesta que ya estaba y no suma
   * ni descuenta otra vez. Cerrar y volver a abrir la ventana es otra acción, y
   * lleva otra clave.
   */
  const [clave] = useState(() => nuevaClaveDeIntento('stock'))
  /** Lo que ya quedó de esta llegada: la fecha de vencimiento se anota una sola vez. */
  const avance = useRef({ vencimientoAnotado: false })
  const equivalen =
    caja !== undefined && Number(cantidad) > 0
      ? Math.round(Number(cantidad) * caja.equivalencia * 1000) / 1000
      : !conCajas && puedeBultos && enBultos && Number(cantidad) > 0
        ? Number(cantidad) * (fila.producto.unidadesPorBulto as number)
        : null

  async function submit(e: FormEvent) {
    e.preventDefault()
    const n = Number(cantidad)
    const problema = avisoDeLaCantidad(tipo, n) ?? (tipo === 'merma' ? avisoDeLaCausa(causa) : null)
    if (problema !== null) {
      setAviso(problema)
      return
    }
    // CONTAR Y QUE CALCE NO ES UN ERROR: no hay nada que mandar.
    if (recuentoCoincide(tipo, n, fila.stock.cantidad)) {
      toast(`${fila.producto.nombre}: el stock ya estaba en ${cantidadConUnidad(n, fila.producto.unidad)}, quedó igual`)
      onDone()
      return
    }
    setSaving(true)
    try {
      const id = fila.stock.productoId
      let yaEstaba = false
      if (tipo === 'entrada') {
        // La cantidad que vence es la que ENTRÓ en unidades de venta: si vino
        // en bultos, lo que vence son las unidades, no los sacos.
        const unidades = enBultos && equivalen !== null ? equivalen : n
        const llegada = {
          productoId: id,
          cantidad: n,
          enBultos,
          ...(caja !== undefined ? { presentacionId: caja.id } : {}),
          unidadesQueVencen: unidades,
          vence,
          clave,
        }
        yaEstaba = (await anotarLlegada(inventarioApi, llegada, avance.current)).yaEstaba
      }
      // Con el módulo de merma va con su propio motivo, no como salida
      // genérica: es lo que permite después contestar "cuánto tiré este mes".
      // Sin el módulo, es la salida a mano que antes hacía "Salió" (ver
      // `comoSeAnotaLaMerma`).
      else if (tipo === 'merma')
        yaEstaba = respuestaYaEstaba(
          comoSeAnotaLaMerma(conModuloDeMerma) === 'merma'
            ? await inventarioApi.merma(id, n, clave, causa as CausaDeLaMerma)
            : await inventarioApi.salida(id, n, 'ajuste_manual', clave, causa as CausaDeLaMerma),
        )
      else {
        const respuesta = await inventarioApi.ajuste(id, n, 'ajuste_manual', clave)
        if (esRecuentoSinCambio(respuesta)) {
          toast(`${fila.producto.nombre}: el stock ya estaba en ${cantidadConUnidad(n, fila.producto.unidad)}, quedó igual`)
          onDone()
          return
        }
        yaEstaba = respuestaYaEstaba(respuesta)
      }
      toast(
        yaEstaba
          ? `${fila.producto.nombre}: ya había quedado anotado, no se repitió`
          : `${fila.producto.nombre}: listo`,
      )
      onDone()
    } catch (err) {
      // El servidor de antes contestaba el recuento que calza como error.
      if (esRecuentoSinCambio(err)) {
        toast(`${fila.producto.nombre}: el stock ya estaba en ${cantidadConUnidad(n, fila.producto.unidad)}, quedó igual`)
        onDone()
        return
      }
      toast(err instanceof Error ? err.message : 'No se pudo anotar', 'error')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal open onClose={onClose} title={`${cfg.titulo} · ${fila.producto.nombre}`}>
      <form onSubmit={submit} className="space-y-4">
        {tipo === 'entrada' && (
          <p className="rounded-lg border border-alertalinea bg-alertabg px-3 py-2 text-sm text-tinta">
            {LO_QUE_TRAE_FACTURA_VA_EN_COMPRAS}{' '}
            <Link to="/compras" className="font-medium text-acento underline">
              Ir a Compras
            </Link>
          </p>
        )}
        <p className="text-sm text-gris">
          Stock actual: <span className="font-mono tabular-nums font-medium text-tinta">{cantidadConUnidad(fila.stock.cantidad, fila.producto.unidad)}</span>
        </p>
        <Field label={cfg.label}>
          {/* Con coma: recontar "3,5" kg deja 3,5 y no 35. */}
          <CampoCantidad
            autoFocus
            porUnidad={enBultos || !sePesaOMide(fila.producto.unidad)}
            value={cantidad}
            onChange={(valor) => {
              setCantidad(valor)
              setAviso(null)
            }}
            required
          />
        {aviso !== null && (
          <p role="alert" className="mt-1 text-sm text-error">
            {aviso}
          </p>
        )}
        {cajas.length > 0 && (
          <label className="mt-2 flex flex-wrap items-center gap-2 text-sm">
            <span>Llegó en</span>
            <select
              value={presentacionId}
              onChange={(e) => setPresentacionId(e.target.value)}
              className="min-h-11 rounded-lg border border-linea bg-white px-2 text-sm"
            >
              <option value="">unidades sueltas</option>
              {cajas.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nombre} (trae {String(c.equivalencia).replace('.', ',')})
                </option>
              ))}
            </select>
            {equivalen !== null && (
              <span className="text-gris">· son {String(equivalen).replace('.', ',')} {fila.producto.unidad || 'unidades'}</span>
            )}
          </label>
        )}
        {!conCajas && puedeBultos && (
          <label className="mt-2 flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={enBultos}
              onChange={(e) => setEnBultos(e.target.checked)}
            />
            <span>
              La cantidad está en {fila.producto.presentacion ?? 'bultos'}
              {equivalen !== null && (
                <span className="text-gris"> · son {equivalen} {fila.producto.unidad || 'unidades'}</span>
              )}
            </span>
          </label>
        )}
        </Field>
        {tipo === 'merma' && (
          <Field label="¿Por qué salió?">
            <select
              value={causa}
              onChange={(e) => {
                setCausa(e.target.value)
                setAviso(null)
              }}
              required
              className="min-h-11 w-full rounded-lg border border-linea bg-white px-2 text-sm"
            >
              <option value="" disabled>
                Elige el motivo
              </option>
              {CAUSAS_DE_LA_MERMA.map((c) => (
                <option key={c.valor} value={c.valor}>
                  {c.texto}
                </option>
              ))}
            </select>
          </Field>
        )}
        {tipo === 'merma' && conModuloDeMerma && (
          <p className="text-xs text-grisclaro">
            Se suma a Mermas, valorizada al costo que tienes cargado.
          </p>
        )}
        {tipo === 'entrada' && conVencimientos && (
          <Field label="Vence el (opcional)">
            <Input type="date" value={vence} onChange={(e) => setVence(e.target.value)} />
            <p className="mt-1 text-xs text-grisclaro">
              Anótalo ahora, con el envase en la mano. El sistema te avisa unos días antes para que
              alcances a venderlo o bajarlo de precio.
            </p>
          </Field>
        )}
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" disabled={saving}>
            {saving ? 'Guardando' : cfg.boton}
          </Button>
        </div>
      </form>
    </Modal>
  )
}

function KardexModal({ fila, onClose }: { fila: Fila | null; onClose: () => void }) {
  const { data: primero, loading } = useFetch<MovimientoStock[]>(
    () => (fila ? inventarioApi.movimientos(fila.stock.productoId) : Promise.resolve([])),
    [fila?.stock.productoId],
  )
  // LOS TRAMOS DE MÁS ATRÁS (#118): "Ver más antiguos" trae el siguiente.
  const [masAtras, setMasAtras] = useState<MovimientoStock[]>([])
  const [ultimoTramo, setUltimoTramo] = useState<number | null>(null)
  const [trayendo, setTrayendo] = useState(false)
  const data = primero === null ? null : juntarTramos(primero, masAtras)
  const quedanMas = data !== null && hayMasAtras(ultimoTramo ?? primero?.length ?? 0)

  async function verMasAntiguos() {
    if (!fila || data === null) return
    setTrayendo(true)
    try {
      const tramo = await inventarioApi.movimientos(fila.stock.productoId, { desde: data.length, cuantos: MOVIMIENTOS_POR_TRAMO })
      setMasAtras((antes) => juntarTramos(antes, tramo))
      setUltimoTramo(tramo.length)
    } catch (err) {
      toast(err instanceof Error ? err.message : 'No se pudo traer lo de más atrás', 'error')
    } finally {
      setTrayendo(false)
    }
  }

  return (
    <Modal open={!!fila} onClose={onClose} title={`Historial · ${fila?.producto.nombre ?? ''}`}>
      {loading ? (
        <EsqueletoDeTabla />
      ) : !data || data.length === 0 ? (
        <p className="py-6 text-center text-sm text-gris">Sin movimientos.</p>
      ) : (
        <div className="max-h-80 space-y-1 overflow-auto">
          {data.map((m, i) => {
            const lectura = lecturaDelMovimiento(m, data[i + 1])
            return (
              <div
                key={m.id}
                className="flex items-center justify-between rounded-lg border border-linea px-3 py-2 text-sm"
              >
                <div>
                  <div className="font-medium">{lectura.titulo}</div>
                  <div className="text-xs text-grisclaro">
                    {fechaHora(m.occurredOn)}
                  </div>
                </div>
                <div className="text-right font-mono tabular-nums">
                  <span
                    className={
                      lectura.tono === 'error' ? 'text-error' : lectura.tono === 'ok' ? 'text-ok' : 'text-gris'
                    }
                  >
                    {lectura.signo}
                    {cantidadConUnidad(m.cantidad, fila?.producto.unidad)}
                  </span>
                  <span className="ml-2 text-grisclaro">→ {cantidadConUnidad(m.cantidadResultante)}</span>
                </div>
              </div>
            )
          })}
          {quedanMas && (
            <div className="pt-1 text-center">
              <Button variant="ghost" onClick={() => void verMasAntiguos()} disabled={trayendo}>
                {trayendo ? 'Trayendo' : 'Ver más antiguos'}
              </Button>
            </div>
          )}
        </div>
      )}
    </Modal>
  )
}

/**
 * LO QUE SE ESTÁ POR PERDER.
 *
 * Lo ya vencido arriba de todo, porque eso hay que sacarlo de góndola hoy. Cada
 * fila tiene las dos únicas salidas que existen de verdad: se vendió a tiempo,
 * o se perdió y hay que tirarlo ("Merma"). Tirarlo baja el stock como merma, que es donde
 * esa plata tiene que aparecer a fin de mes.
 */
function PorVencer({ lotes, onCambio }: { lotes: LotePorVencer[]; onCambio: () => void }) {
  const [ocupado, setOcupado] = useState<string | null>(null)

  async function tirar(lote: LotePorVencer) {
    setOcupado(lote.id)
    try {
      // Se tira lo que QUEDA en góndola, no lo que llegó: el resto ya se vendió.
      await inventarioApi.darDeBajaVencido(lote.id, lote.enRiesgo)
      toast(`${lote.nombre}: anotado como merma`)
      onCambio()
    } catch (err) {
      toast(err instanceof Error ? err.message : 'No se pudo anotar la merma', 'error')
    } finally {
      setOcupado(null)
    }
  }

  async function seVendio(lote: LotePorVencer) {
    setOcupado(lote.id)
    try {
      await inventarioApi.vencimientoVendido(lote.id)
      onCambio()
    } catch (err) {
      toast(err instanceof Error ? err.message : 'No se pudo marcar', 'error')
    } finally {
      setOcupado(null)
    }
  }

  const enPeligro = lotes.reduce((suma, l) => suma + (l.costo ?? 0), 0)

  if (lotes.length === 0) {
    return (
      <Card>
        {/* VACÍO, DICE CÓMO SE LLENA. El que llega desde "Vencimientos" en el menú
            no tenía cómo saber que un vencimiento se anota al recibir mercadería. */}
        <EmptyState
          message="Nada por vencer en las próximas dos semanas."
          hint={`Los vencimientos se anotan cuando llega mercadería: en la lista de Stock, el botón ${SUMAR_STOCK_SIN_FACTURA} de cada producto pregunta hasta cuándo dura.`}
        />
      </Card>
    )
  }

  return (
    <Card>
      {enPeligro > 0 && (
        <div className="border-b border-linea px-4 py-3 text-sm text-gris">
          En juego: <span className="font-mono tabular-nums font-medium text-tinta">{clp(enPeligro)}</span> de
          mercadería que se pierde si no se vende.
        </div>
      )}
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-linea text-left text-xs uppercase tracking-wide text-grisclaro">
              <th className="px-4 py-2.5 font-medium">Producto</th>
              <th className="px-4 py-2.5 font-medium">Vence</th>
              <th className="px-4 py-2.5 text-right font-medium">En riesgo</th>
              <th className="hidden px-4 py-2.5 text-right font-medium sm:table-cell">Cuánto es</th>
              <th className="px-4 py-2.5" />
            </tr>
          </thead>
          <tbody>
            {lotes.map((l) => {
              const vencido = l.diasRestantes < 0
              return (
                <tr key={l.id} className="border-b border-linea last:border-0">
                  <td className="px-4 py-2.5">{l.nombre}</td>
                  <td className="px-4 py-2.5">
                    <span className={vencido ? 'font-medium text-error' : ''}>
                      {vencido
                        ? `Vencido hace ${Math.abs(l.diasRestantes)} ${Math.abs(l.diasRestantes) === 1 ? 'día' : 'días'}`
                        : l.diasRestantes === 0
                          ? 'Vence hoy'
                          : `En ${l.diasRestantes} ${l.diasRestantes === 1 ? 'día' : 'días'}`}
                    </span>
                    <div className="text-xs text-grisclaro">{l.fecha}</div>
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                    {l.enRiesgo} {l.unidad}
                  </td>
                  <td className="hidden px-4 py-2.5 text-right font-mono tabular-nums sm:table-cell">
                    {l.costo === null ? '' : clp(l.costo)}
                  </td>
                  {/* En el celular los dos botones van uno sobre otro: lado a lado quedaban fuera de la pantalla. */}
                  <td className="px-4 py-2 text-right whitespace-nowrap">
                    <div className="inline-flex flex-col gap-1.5 sm:flex-row">
                      <AccionDeFila disabled={ocupado === l.id} onClick={() => void seVendio(l)}>
                        Se vendió
                      </AccionDeFila>
                      {/* "Merma", como el botón de la lista: se anota igual,
                          como merma, y con dos palabras distintas para lo mismo
                          la persona creía que eran dos cosas. */}
                      <AccionDeFila tono="peligro" disabled={ocupado === l.id} onClick={() => void tirar(l)}>
                        Merma
                      </AccionDeFila>
                    </div>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </Card>
  )
}
