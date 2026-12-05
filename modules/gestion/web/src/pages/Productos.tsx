import { CampoCostoNeto } from '../components/CampoCostoNeto'
import { DondeSeVende } from '../components/DondeSeVende'
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { preciosApi, productosApi, type ActualizarProductoInput, type PaginaDeProductos, type Producto } from '../api/productos'
import { inventarioApi, type Stock } from '../api/inventario'
import { tokens } from '../api/client'
import { claveDeMemoria, useFetchConMemoria } from '../lib/memoria-de-pantalla'
import { CLAVE_DE_LAS_FICHAS, fichasPorProducto, stockDeLaFila } from '../lib/stock-en-productos'
import { codigosBarrasApi } from '../api/codigos-barras'
import { esEanValido } from '../lib/ean'
import { useFetch } from '../lib/useFetch'
import { clp } from '../lib/format'
import { descargarCsv } from '../lib/exportar'
import {
  COLUMNAS_DEL_NOMBRE_DE_PRODUCTO,
  PLANTILLA_DE_PRODUCTOS,
  filaDeProducto,
} from '../lib/carga-inicial'
import { useEsConsolidado, useSucursal } from '../lib/sucursal'
import { CargaDesdePlanilla } from '../components/CargaDesdePlanilla'
import { mismaCategoria } from '../lib/categorias'
import { colorDelMargen, costoYMargen, margen, tonoDelMargen } from '../lib/margen-del-producto'
import { precioPorConfirmar, precioPorConfirmarDelServidor, type PrecioPorConfirmar } from '../lib/precio-fuera-de-rango'
import { PreguntaDelPrecio } from '../components/PreguntaDelPrecio'
import { EL_MARGEN_ES_SIN_IVA, elAvisoDelMargen, loQueDeja, margenSobreElCosto } from '../lib/que-deja'
import { abreMasDatos, productoNuevoParaCrear } from '../lib/ficha-de-producto'
import {
  EN_LAS_BEBIDAS_EL_COSTO_LLEVA_EL_ILA,
  OPCIONES_ILA,
  esCodigoIla,
  rotuloIla,
  vendeBebidas,
  type CodigoIla,
} from '../lib/impuesto-a-las-bebidas'
import { useTerminos } from '../lib/terminologia'
import { toast } from '../lib/toast'
import { useAuth } from '../lib/auth'
import { Historial } from '../components/Historial'
import { ENTIDADES } from '../lib/historial-de-cambios'
import { puedeVer, puedeVerLaRuta } from '../lib/permisos'
import { cargarStockDelProductoNuevo } from '../lib/llegada-de-mercaderia'
import { RecetaDeProducto } from '../components/Receta'
import { RECETA_POR_EL_PRODUCTO } from '../lib/receta-del-producto'
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorBox,
  Field,
  Input,
  EsqueletoDeTabla,
  Modal,
  PageHeader,
  Select,
  CampoCantidad,
  CampoPesos,
} from '../components/ui'
import { sePesaOMide } from '../lib/unidades'
import {
  cambiaronLasPresentaciones,
  filaDesdePresentacion,
  presentacionesParaGuardar,
  type FilaDePresentacion,
} from '../lib/presentaciones'
import { PresentacionesDelProducto } from '../components/PresentacionesDelProducto'
import { JuntarComoPresentacion } from '../components/JuntarComoPresentacion'
import { VincularProductos } from '../components/VincularProductos'
import { nadaCalzaCon } from '../lib/vacio-de-la-busqueda'
import { Paginas } from '../components/Paginas'
import { ConElCatalogoEntero } from '../components/ConElCatalogoEntero'
import { paginaDeLaDireccion, rangoDeLaPagina } from '../lib/paginas'
import { productosComoLaPantalla } from '../lib/productos-como-la-pantalla'
import { useCatalogoEntero, type CatalogoEntero } from '../lib/useCatalogoEntero'
import { DeDondeSalioElCosto } from '../components/DeDondeSalioElCosto'
import { TablaExcel, type ColumnaDeTabla } from '../components/TablaExcel'
import { GuardarCambios, usePreguntaDeLosPrecios } from '../components/CambiosDeLaTabla'
import { avisarLoGuardado, preciosDelBorrador, useBorrador } from '../lib/borrador'
import { precioEscrito } from '../lib/celdas'
import { escribirRangos, leerOrden, leerRangos, type Orden, type Rango } from '../lib/orden-y-filtros'
import { useFilasPorPantalla } from '../lib/useFilasPorPantalla'

/** Las columnas por las que ordena el servidor. El stock no: vive en sus fichas. */
const SE_ORDENA_POR = ['nombre', 'codigo', 'categoria', 'precio', 'costo', 'margen']

export function Productos() {
  /**
   * LO QUE SE ESTÁ MIRANDO VA EN LA DIRECCIÓN (26-11-2026): la pestaña, la
   * categoría, lo buscado y la página. Con la lista de a una página en el
   * servidor, el que estaba en la página doce y abrió una ficha, o recargó, no
   * puede volver a la primera. Se reescribe con `replace`, como las pestañas de
   * Stock: mirar no es navegar, y el botón de volver tiene que sacar de la
   * pantalla, no ir página por página hacia atrás.
   */
  const [params, setParams] = useSearchParams()
  const vista: 'activos' | 'inactivos' = params.get('ver') === 'inactivos' ? 'inactivos' : 'activos'
  /** La categoría elegida en el filtro; '' = todas. */
  const categoria = params.get('categoria') ?? ''
  /** Lo buscado que ya se le pidió al servidor (lo escrito llega un momento después, ver `q`). */
  const buscar = params.get('buscar') ?? ''
  const pagina = paginaDeLaDireccion(params.get('pagina'))
  const orden = leerOrden(params, SE_ORDENA_POR)
  const rangos = leerRangos(params.get('rangos'))
  const porPagina = useFilasPorPantalla(22)
  /** Cambia parte de lo que se mira. `null` o '' saca el parámetro; lo de siempre no se escribe. */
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
  /** Cambiar la pestaña, la categoría o la búsqueda es otra lista: se vuelve a la primera página. */
  const setVista = (v: 'activos' | 'inactivos') => mirar({ ver: v === 'inactivos' ? v : null, pagina: null })
  const setCategoria = (c: string) => mirar({ categoria: c, pagina: null })
  const ordenarPor = (o: Orden | null) =>
    mirar({ orden: o?.columna ?? null, sentido: o?.sentido === 'baja' ? 'baja' : null, pagina: null })
  const filtrarPor = (columna: string) => (rango: Rango) =>
    mirar({ rangos: escribirRangos({ ...rangos, [columna]: rango }), pagina: null })
  /**
   * LO ESCRITO EN EL BUSCADOR, AL TIRO EN EL CAMPO Y UN MOMENTO DESPUÉS EN EL
   * SERVIDOR. Pedir una página por tecla son ocho pedidos para "mantequilla",
   * y el que llega tarde pisaría al bueno; con un cuarto de segundo de espera
   * se pide cuando la persona para de escribir.
   */
  const [q, setQ] = useState(buscar)
  useEffect(() => {
    const escrito = q.trim()
    if (escrito === buscar.trim()) return
    const espera = setTimeout(() => mirar({ buscar: escrito, pagina: null }), 250)
    return () => clearTimeout(espera)
  }, [q, buscar, mirar])

  const paginaQ = useFetch<PaginaDeProductos>(
    () => productosApi.pagina({ pagina, porPagina, estado: vista, buscar, categoria, orden, rangos }),
    [pagina, porPagina, vista, buscar, categoria, orden?.columna, orden?.sentido, escribirRangos(rangos)],
    // Pasar de página deja la anterior a la vista hasta que llega la nueva: si
    // la tabla desapareciera en cada clic, el que está mirando pierde el lugar.
    { mantenerAlCambiar: true },
  )
  const { data, loading, error } = paginaQ
  /** Las categorías del catálogo entero: el filtro y la sugerencia al escribir. */
  const categoriasQ = useFetch<string[]>(() => productosApi.categorias())
  const categorias = categoriasQ.data ?? []
  /** Para Excel, Vincular y juntar presentaciones, que necesitan todos (ver `lib/useCatalogoEntero`). */
  const catalogo = useCatalogoEntero()
  const [bajando, setBajando] = useState(false)
  const [nuevo, setNuevo] = useState(false)
  const [importando, setImportando] = useState(false)
  /** "Vincular productos": la lata, el six pack y la caja cargados aparte, juntos desde acá. */
  const [vinculando, setVinculando] = useState(false)
  const [sel, setSel] = useState<Producto | null>(null)
  const t = useTerminos()
  /**
   * CUÁNTO QUEDA DE CADA UNO (ver `lib/stock-en-productos`). Las fichas de
   * Stock, con su misma memoria: si se viene de Stock no se piden de nuevo
   * para mostrarlas. Sin permiso de Stock no se piden ni se muestra la columna.
   */
  const { user, config } = useAuth()
  const conStock = puedeVerLaRuta(user, '/inventario', config?.modulosActivos)
  const quien = user ? { tenantId: user.tenantId, usuarioId: user.usuarioId } : null
  const fichasQ = useFetchConMemoria<Stock[]>(
    conStock ? claveDeMemoria(CLAVE_DE_LAS_FICHAS, quien, tokens.sucursal) : null,
    () => (conStock ? inventarioApi.listarStocks() : Promise.resolve([])),
  )
  const fichas = useMemo(() => fichasPorProducto(conStock ? fichasQ.data : null), [conStock, fichasQ.data])
  /**
   * Guardar o importar cambia la página, las categorías y puede abrir fichas
   * nuevas: se traen de nuevo, y el catálogo entero se olvida para que el
   * próximo Excel no salga con los datos de antes.
   */
  const recargar = () => {
    paginaQ.reload()
    categoriasQ.reload()
    catalogo.olvidar()
    if (conStock) fichasQ.reload()
  }
  /** Lo escrito en la tabla, que se guarda todo junto. Pasar de página o buscar no lo pierde. */
  const borrador = useBorrador<Producto>()
  const [guardando, setGuardando] = useState(false)
  const losPrecios = usePreguntaDeLosPrecios()
  const pesosDe = (p: Producto, campo: 'precio' | 'costo') => {
    const escrito = borrador.valor(p.id, campo)
    return typeof escrito === 'number' ? escrito : p[campo]
  }
  /** El producto con el precio y el costo que se están escribiendo: así el margen se ve antes de guardar. */
  const comoQueda = (p: Producto): Producto => ({ ...p, precio: pesosDe(p, 'precio') ?? 0, costo: pesosDe(p, 'costo') })

  async function guardar() {
    setGuardando(true)
    const celdas = borrador.celdas
    const precios = preciosDelBorrador(celdas)
    const fallidos: Array<{ id: string; motivo: string }> = []
    const conMotivo = (id: string) => (e: unknown) =>
      void fallidos.push({ id, motivo: e instanceof Error ? e.message : 'No se pudo guardar' })
    for (const c of celdas.filter((x) => x.campo === 'categoria')) {
      await productosApi.actualizar(c.id, { categoria: String(c.valor) }).catch(conMotivo(c.id))
    }
    if (precios.length > 0) {
      await preciosApi
        .repreciar(precios)
        .then((r) => fallidos.push(...r.fallidos.map((f) => ({ id: f.productoId, motivo: f.motivo }))))
        .catch((e: unknown) => precios.forEach((p) => conMotivo(p.productoId)(e)))
    }
    const guardadas = celdas.filter((c) => !fallidos.some((f) => f.id === c.id))
    borrador.guardadas(guardadas)
    avisarLoGuardado(guardadas.length, fallidos)
    setGuardando(false)
    recargar()
  }
  /** Un precio con un cero de más se pregunta antes, con la misma regla de la ficha. */
  const guardarSiEstanBien = () =>
    losPrecios.revisar(
      borrador.celdas
        .filter((c) => c.campo === 'precio')
        .map((c) => ({
          nombre: c.fila.nombre,
          precioNuevo: Number(c.valor),
          precioAnterior: c.fila.precio,
          costo: pesosDe(c.fila, 'costo'),
          tasaIva: c.fila.tasaIva,
        })),
      () => void guardar(),
    )

  /**
   * LA VUELTA DESDE LA RECETA: `/productos?abrir=<id>` abre esa ficha sola.
   *
   * Es la mitad del ida y vuelta que pidió el dueño: desde la receta se llega al
   * plato, y desde el plato a su receta. Sin esto, "ver el plato" dejaba a la
   * persona en una lista de ochocientos productos buscando a mano el que acababa
   * de mirar. El parámetro se limpia apenas se usa: si quedara pegado, cerrar la
   * ficha y recargar la volvería a abrir sola.
   *
   * Con la lista de a una página el plato puede no estar en la que se mira, así
   * que se pide él solo. Sin cancelar al limpiar el parámetro: limpiarlo es lo
   * que vuelve a correr este efecto, y cancelar ahí perdería la respuesta.
   */
  const abrir = params.get('abrir')
  useEffect(() => {
    if (abrir === null) return
    productosApi
      .ver(abrir)
      .then(setSel)
      .catch((e: unknown) => toast(e instanceof Error ? e.message : 'Ese producto ya no está en tu lista', 'error'))
    mirar({ abrir: null })
  }, [abrir, mirar])
  /**
   * `/productos?nuevo=1` abre la ficha nueva: es a donde lleva el "+ Nuevo
   * producto" del Resumen. Se limpia igual que `abrir`, para que recargar no la
   * vuelva a abrir.
   */
  const pideNuevo = params.get('nuevo') === '1'
  useEffect(() => {
    if (!pideNuevo) return
    setNuevo(true)
    mirar({ nuevo: null })
  }, [pideNuevo, mirar])
  /**
   * `/productos?subir=1` abre "Subir mi lista": es a donde entra el que dijo al
   * registrarse que tiene un Excel con sus productos (24-10-2026). Se limpia
   * igual que `nuevo`.
   */
  const pideSubir = params.get('subir') === '1'
  useEffect(() => {
    if (!pideSubir) return
    setImportando(true)
    mirar({ subir: null })
  }, [pideSubir, mirar])

  /**
   * LAS QUE CABEN EN LA PANTALLA, PEDIDAS AL SERVIDOR (ver `lib/paginas`). Hasta el 26-11-2026 la
   * pantalla se bajaba el catálogo entero y lo dibujaba de a 50 con "Ver más";
   * ahora la búsqueda, la categoría y la pestaña las hace el servidor con las
   * mismas reglas (sin tildes, palabras en cualquier orden, por código) y
   * manda solo la página que se mira.
   */
  const productos = data?.productos ?? []
  const inactivos = data?.inactivos ?? 0
  /** Cuántos hay en la pestaña, antes de la búsqueda y la categoría: el "de 2.149". */
  const totalDeLaPestana = data ? (vista === 'activos' ? data.activos : data.inactivos) : 0
  /** Al cambiar de página se sube al principio de la tabla: si no, se queda mirando el pie de la nueva. */
  const lista = useRef<HTMLDivElement>(null)
  const irALaPagina = (n: number) => {
    mirar({ pagina: n > 1 ? String(n) : null })
    lista.current?.scrollIntoView({ block: 'nearest' })
  }
  const deCuantos =
    data &&
    rangoDeLaPagina(
      data.pagina,
      data.porPagina,
      data.total,
      { singular: t.producto.min, plural: t.producto.pluralMin },
      totalDeLaPestana,
    )

  const columnaDePlata = (id: 'precio' | 'costo', titulo: string, detalle?: string): ColumnaDeTabla<Producto> => ({
    id,
    titulo,
    detalle,
    ancho: 7.5,
    numero: (p) => pesosDe(p, id),
    ver: (p) => (pesosDe(p, id) === null ? '' : clp(pesosDe(p, id))),
    leer: (texto, p) => precioEscrito(texto, { actual: pesosDe(p, id), guardado: p[id], puedeSerCero: id === 'costo' }),
    ordena: true,
    filtro: { tipo: 'rango', rango: rangos[id], alFiltrar: filtrarPor(id) },
  })
  const columnas: Array<ColumnaDeTabla<Producto>> = [
    {
      id: 'nombre',
      titulo: 'Producto',
      ancho: 16,
      ordena: true,
      texto: (p) => p.nombre,
      abrir: (p) => () => setSel(p),
      ver: (p) => {
        // DÓNDE ESTÁ GUARDADO y DESDE CUÁNTO SE VENDE: los dos datos que el que
        // arma el pedido necesita antes de caminar hasta la bodega.
        const detalle = [p.ubicacion, p.minimoDeVenta != null ? `se vende desde ${p.minimoDeVenta}` : null].filter(Boolean).join(' · ')
        return (
          <div className="flex max-w-80 items-center gap-2" title={[p.nombre, detalle].filter(Boolean).join(' · ')}>
            <button type="button" tabIndex={-1} onClick={() => setSel(p)} className="chico min-w-0 truncate font-medium hover:underline">
              {p.nombre}
            </button>
            {p.tasaIva === '0' && <Badge>exento</Badge>}
            {detalle !== '' && <span className="max-w-32 shrink-0 truncate text-xs text-gris">{detalle}</span>}
          </div>
        )
      },
    },
    {
      id: 'codigo',
      titulo: 'Código',
      ancho: 9,
      ordena: true,
      texto: (p) => p.codigo ?? '',
      // El SKU al lado del código: así lo busca la distribuidora.
      ver: (p) => (
        <span className="font-mono text-xs tabular-nums text-gris">{[p.codigo, p.sku].filter(Boolean).join(' · ')}</span>
      ),
    },
    {
      id: 'categoria',
      titulo: 'Categoría',
      ancho: 9,
      ordena: true,
      texto: (p) => String(borrador.valor(p.id, 'categoria') ?? p.categoria ?? ''),
      ver: (p) => borrador.valor(p.id, 'categoria') ?? p.categoria,
      // La que ya existe se guarda escrita igual: "lacteos" no abre otro estante.
      leer: (texto, p) => {
        const escrita = categorias.find((c) => mismaCategoria(c, texto)) ?? texto.trim()
        return { valor: escrita === p.categoria ? null : escrita }
      },
      sugerencias: 'categorias-existentes',
      filtro: {
        tipo: 'lista',
        valor: categorias.find((c) => mismaCategoria(c, categoria)) ?? '',
        opciones: categorias,
        todas: 'Todas las categorías',
        alFiltrar: setCategoria,
      },
    },
    columnaDePlata('precio', 'Precio'),
    ...(conStock
      ? [
          {
            id: 'stock',
            titulo: 'Stock',
            ancho: 5.5,
            formato: 'cantidad' as const,
            numero: (p: Producto) => {
              const ficha = fichas.get(p.id)
              return ficha === undefined ? null : Math.max(0, ficha.cantidad)
            },
            ver: (p: Producto) => {
              const stock = stockDeLaFila(fichas.get(p.id), p.unidad)
              return (
                stock && (
                  <span className={stock.tono} title={stock.faltan !== null ? `Se vendió más de lo cargado: faltan ${stock.faltan}` : undefined}>
                    {stock.texto}
                  </span>
                )
              )
            },
          },
        ]
      : []),
    columnaDePlata('costo', 'Costo', 'sin IVA'),
    {
      id: 'margen',
      titulo: 'Margen',
      detalle: 'sin IVA',
      ancho: 7,
      formato: 'porcentaje',
      numero: (p) => margenSobreElCosto(comoQueda(p)),
      // Sin verde: un 11 % en verde se leía como "está bien". Ámbar el que deja
      // poco, rojo el que pierde o el del cero de más (ver `colorDelMargen`).
      ver: (p) => <span className={colorDelMargen(comoQueda(p))}>{margen(comoQueda(p))}</span>,
      ordena: true,
      filtro: { tipo: 'rango', rango: rangos.margen, alFiltrar: filtrarPor('margen') },
    },
  ]

  /** Lo que calza con lo que se mira, entero y no solo la página: se pide el catálogo y se filtra igual. */
  async function bajarAExcel() {
    setBajando(true)
    try {
      const todos = productosComoLaPantalla(await catalogo.traer(), { vista, categoria, buscar, orden, rangos })
      descargarCsv(
        'productos',
        [
          { encabezado: 'Código', valor: (p: Producto) => p.codigo ?? '' },
          // Con el mismo título que lee la carga desde planilla: bajar y
          // volver a subir el archivo no pierde el SKU.
          { encabezado: 'SKU', valor: (p: Producto) => p.sku ?? '' },
          { encabezado: 'Producto', valor: (p: Producto) => p.nombre },
          { encabezado: 'Precio', valor: (p: Producto) => p.precio },
          { encabezado: 'Costo', valor: (p: Producto) => p.costo ?? '' },
          { encabezado: 'IVA', valor: (p: Producto) => `${p.tasaIva}%` },
          { encabezado: 'Marca', valor: (p: Producto) => p.marca ?? '' },
          { encabezado: 'Categoría', valor: (p: Producto) => p.categoria ?? '' },
          { encabezado: 'Es alcohol', valor: (p: Producto) => (p.esAlcohol ? 'sí' : 'no') },
          // En palabras y no el código: así se lee, y la carga desde
          // planilla entiende las mismas palabras de vuelta.
          {
            encabezado: 'Impuesto a las bebidas',
            valor: (p: Producto) => (esCodigoIla(p.codigoIla) ? rotuloIla(p.codigoIla) : 'No paga'),
          },
          {
            encabezado: 'Códigos alternativos',
            valor: (p: Producto) => (p.codigosAlternativos ?? []).join(' | '),
          },
          { encabezado: 'Estado', valor: (p: Producto) => (p.activo ? 'activo' : 'inactivo') },
        ],
        todos,
      )
    } catch (e) {
      toast(e instanceof Error ? e.message : 'No se pudo bajar la lista', 'error')
    } finally {
      setBajando(false)
    }
  }

  return (
    <div>
      <PageHeader
        title={t.producto.plural}
        subtitle={`Escribe el precio en su celda, o toca un ${t.producto.min} para abrir su ficha.`}
        action={
          // Sin cortar el texto de cada botón: en el celular los tres se partían en
          // dos líneas cada uno. Ahora bajan enteros a otro renglón.
          <div className="flex flex-wrap gap-2 [&>button]:whitespace-nowrap">
            <Button variant="ghost" disabled={!data || data.total === 0 || bajando} onClick={() => void bajarAExcel()}>
              {bajando ? 'Preparando…' : 'Bajar a Excel'}
            </Button>
            {/* VINCULAR PRODUCTOS (25-10-2026): antes había que abrir la ficha de
                cada six pack, bajar al final y juntarla de a una. Acá se ven los
                grupos que parecen el mismo producto y se juntan varios a la vez. */}
            <Button
              variant="ghost"
              onClick={() => setVinculando(true)}
              className="border-2 border-acento font-semibold text-acento hover:border-acento"
              data-ph-capture-attribute-elemento="productos-vincular"
            >
              Vincular {t.producto.pluralMin}
            </Button>
            <Button variant="ghost" onClick={() => setImportando(true)} data-recorrido="productos-subir-lista" data-ph-capture-attribute-elemento="productos-subir-lista">
              Subir mi lista
            </Button>
            <Button onClick={() => setNuevo(true)} data-recorrido="productos-nuevo" data-ph-capture-attribute-elemento="productos-nuevo">
              + Nuevo {t.producto.min}
            </Button>
          </div>
        }
      />

      {loading && <EsqueletoDeTabla columnas={5} />}
      {error && <ErrorBox message={error} />}

      {data && (
        <>
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <div className="flex rounded-lg bg-white p-0.5 shadow-[0_0_0_1px_var(--color-linea)]">
              <button
                onClick={() => setVista('activos')}
                className={`rounded-lg px-3 py-1.5 text-sm transition ${
                  vista === 'activos' ? 'bg-bgsoft font-semibold text-tinta' : 'text-gris'
                }`}
              >
                Activos
              </button>
              <button
                onClick={() => setVista('inactivos')}
                className={`rounded-lg px-3 py-1.5 text-sm transition ${
                  vista === 'inactivos' ? 'bg-bgsoft font-semibold text-tinta' : 'text-gris'
                }`}
              >
                Inactivos{inactivos > 0 ? ` (${inactivos})` : ''}
              </button>
            </div>
            <div className="min-w-[220px] flex-1">
              <Input
                data-recorrido="productos-buscar"
                data-ph-capture-attribute-elemento="productos-buscar"
                placeholder="Buscar por nombre, código o categoría"
                value={q}
                onChange={(e) => setQ(e.target.value)}
              />
            </div>
            {/* LA CATEGORÍA como filtro: con dos mil productos, "Cervezas" es la
                forma natural de mirar la góndola de a una. */}
            {categorias.length > 0 && (
              <div className="min-w-[180px]">
                <Select
                  // La de la dirección puede venir escrita de otra forma ("lacteos"): se marca su estante.
                  value={categorias.find((c) => mismaCategoria(c, categoria)) ?? ''}
                  onChange={(e) => setCategoria(e.target.value)}
                  aria-label="Categoría"
                >
                  <option value="">Todas las categorías</option>
                  {categorias.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </Select>
              </div>
            )}
            <div className="hidden md:block">
              <GuardarCambios
                cuantos={borrador.celdas.length}
                guardando={guardando}
                onGuardar={guardarSiEstanBien}
                onDeshacer={borrador.deshacer}
              />
            </div>
          </div>

          <Card>
            {data.total === 0 && totalDeLaPestana > 0 ? (
              // Hay productos, pero la búsqueda o la categoría no dejó ninguno:
              // decirle "todavía no tienes productos" al que tiene dos mil lo
              // asusta. Es "no calza", y se dice qué probar.
              <EmptyState
                message={q.trim() !== '' ? nadaCalzaCon(q) : `No hay ${t.producto.pluralMin} con esos filtros.`}
                hint="Prueba con menos letras, con el código de barras o con Todas las categorías."
                accion={{
                  texto: 'Quitar los filtros',
                  onClick: () => {
                    setQ('')
                    mirar({ buscar: null, categoria: null, rangos: null, pagina: null })
                  },
                }}
              />
            ) : data.total === 0 ? (
              <EmptyState
                message={
                  vista === 'activos'
                    ? `Todavía no tienes ${t.producto.pluralMin}.`
                    : `No hay ${t.producto.pluralMin} desactivados.`
                }
                hint={
                  vista === 'activos'
                    ? 'Con el nombre y el precio alcanza para empezar a vender. Si tienes tu lista en Excel, súbela de una.'
                    : undefined
                }
                accion={
                  vista === 'activos'
                    ? { texto: `Agregar el primer ${t.producto.min}`, onClick: () => setNuevo(true) }
                    : undefined
                }
              />
            ) : (
              <div ref={lista} className="scroll-mt-4">
                <div className="hidden md:block">
                  <TablaExcel
                    nombre={t.producto.plural}
                    columnas={columnas}
                    filas={productos}
                    idDe={(p) => p.id}
                    cambiada={(p, campo) => borrador.valor(p.id, campo) !== undefined}
                    onCambios={borrador.anotar}
                    onDeshacer={borrador.deshacer}
                    orden={orden}
                    onOrden={ordenarPor}
                    cuenta={deCuantos ?? ''}
                    pagina={data.pagina}
                    paginas={data.paginas}
                    onIr={irALaPagina}
                    tenue={paginaQ.refrescando}
                  />
                </div>
                {/* EN EL CELULAR, NOMBRE Y PRECIO: la tabla entera no cabe y nadie se
                    entera de que hay que deslizarla. Lo demás va debajo del nombre,
                    y tocar el producto abre su ficha. */}
                <div
                  aria-busy={paginaQ.refrescando}
                  className={`transition-opacity md:hidden ${paginaQ.refrescando ? 'opacity-60' : ''}`}
                >
                  <p aria-live="polite" className="px-4 pb-2 pt-3 text-xs text-gris">
                    {deCuantos}
                  </p>
                  <ul className="divide-y divide-linea border-t border-linea text-sm">
                    {productos.map((p) => {
                      const stock = conStock ? stockDeLaFila(fichas.get(p.id), p.unidad) : null
                      return (
                        <li key={p.id}>
                          <button type="button" onClick={() => setSel(p)} className="flex w-full justify-between gap-3 px-4 py-2.5 text-left">
                            <span className="min-w-0">
                              <span className="font-medium">{p.nombre}</span>
                              {p.tasaIva === '0' && (
                                <span className="ml-2">
                                  <Badge>exento</Badge>
                                </span>
                              )}
                              {/* "Se vende desde" y no "mínimo": mínimo es el aviso de reponer del stock. */}
                              <span className="block text-xs text-gris empty:hidden">
                                {[p.categoria, p.ubicacion, p.minimoDeVenta != null ? `se vende desde ${p.minimoDeVenta}` : null]
                                  .filter(Boolean)
                                  .join(' · ')}
                              </span>
                              <span className="block text-xs text-gris empty:hidden">{costoYMargen(p)}</span>
                              {stock && (
                                <span className="block text-xs text-gris">
                                  Stock: <span className={stock.tono}>{stock.texto}</span>
                                  {stock.faltan !== null && <span className="text-error"> · faltan {stock.faltan}</span>}
                                </span>
                              )}
                            </span>
                            <span className="shrink-0 font-mono tabular-nums">{clp(p.precio)}</span>
                          </button>
                        </li>
                      )
                    })}
                  </ul>
                  <Paginas pagina={data.pagina} paginas={data.paginas} onIr={irALaPagina} />
                </div>
                {/* QUE LA PANTALLA DIGA LO QUE LA CUENTA HACE. Sin esta línea, el
                    que mira la columna Margen cree que es precio menos costo, y
                    el número le parece bajo o le parece que le cambiaron la plata. */}
                <p className="border-t border-linea px-4 py-3 text-xs text-gris md:hidden">{EL_MARGEN_ES_SIN_IVA}</p>
              </div>
            )}
          </Card>
          <p className="mt-2 hidden text-xs text-gris md:block">{EL_MARGEN_ES_SIN_IVA}</p>
        </>
      )}
      {losPrecios.pregunta}

      {vinculando && (
        <ConElCatalogoEntero catalogo={catalogo} onClose={() => setVinculando(false)}>
          {(todos) => (
            <VincularProductos
              productos={todos}
              // Mientras las fichas de Stock no llegan, no se dice el stock: un cero
              // ahí se leería como que no hay nada.
              stock={conStock && fichasQ.data != null ? fichas : null}
              onClose={() => setVinculando(false)}
              onVinculado={recargar}
              titulo={`Vincular ${t.producto.pluralMin}`}
            />
          )}
        </ConElCatalogoEntero>
      )}
      <NuevoProductoModal open={nuevo} onClose={() => setNuevo(false)} onSaved={recargar} categorias={categorias} />
      {/* Las categorías que ya existen, para sugerirlas al escribir en los formularios. */}
      <datalist id="categorias-existentes">
        {categorias.map((c) => (
          <option key={c} value={c} />
        ))}
      </datalist>

      {importando && <SubirMiLista onClose={() => setImportando(false)} onImportado={recargar} />}
      <EditarProductoModal
        key={sel?.id ?? 'nada'}
        producto={sel}
        catalogo={catalogo}
        onClose={() => setSel(null)}
        onChanged={() => {
          setSel(null)
          recargar()
        }}
      />
    </div>
  )
}

/**
 * Las unidades que se ofrecen al corregir un producto. El catálogo guarda texto
 * libre, así que esto es una ayuda, no una restricción: las de peso y medida
 * son las que hacen que el POS acepte cantidades con decimales.
 */
const UNIDADES_EDITABLES = [
  { valor: 'un', label: 'Unidad' },
  { valor: 'kg', label: 'Kilo' },
  { valor: 'g', label: 'Gramo' },
  { valor: 'lt', label: 'Litro' },
  { valor: 'ml', label: 'Mililitro' },
  { valor: 'mt', label: 'Metro' },
  { valor: 'caja', label: 'Caja' },
  { valor: 'pack', label: 'Pack' },
]

function EditarProductoModal({
  producto,
  catalogo,
  onClose,
  onChanged,
}: {
  producto: Producto | null
  /** El catálogo entero, para decir de cuál producto este es un pack o una caja. Se pide al usarlo. */
  catalogo: CatalogoEntero
  onClose: () => void
  onChanged: () => void
}) {
  const [nombre, setNombre] = useState(producto?.nombre ?? '')
  const [precio, setPrecio] = useState(producto ? String(producto.precio) : '')
  const [costo, setCosto] = useState(producto?.costo != null ? String(producto.costo) : '')
  const [codigo, setCodigo] = useState(producto?.codigo ?? '')
  const [unidad, setUnidad] = useState(producto?.unidad ?? 'un')
  /** La marca, para saber después cuál se mueve y cuál está parada. */
  const [marca, setMarca] = useState(producto?.marca ?? '')
  /** La categoría: la góndola ("Cervezas", "Confites"). */
  const [categoria, setCategoria] = useState(producto?.categoria ?? '')
  const [tasaIva, setTasaIva] = useState<'19' | '0'>(producto?.tasaIva ?? '19')
  /** Bebida alcohólica: es lo que el horario de venta de alcohol frena en Vender. */
  /** El impuesto a las bebidas que paga: la compra a mano lo suma al costo. '' = no paga. */
  const [codigoIla, setCodigoIla] = useState<CodigoIla | ''>(producto?.codigoIla ?? '')
  const [minimo, setMinimo] = useState(producto ? String(producto.stockMinimo) : '')
  const [confirmando, setConfirmando] = useState(false)
  const [viendoReceta, setViendoReceta] = useState(false)
  const { user, config } = useAuth()
  const [saving, setSaving] = useState(false)
  /** Los otros códigos que encuentran este mismo producto. */
  const [otros, setOtros] = useState<string[]>(producto?.codigosAlternativos ?? [])
  /** La segunda forma de venderlo: la palta por kilo Y de a una. */
  const [unidad2, setUnidad2] = useState(producto?.unidadAlternativa ?? '')
  const [precio2, setPrecio2] = useState(
    producto?.precioUnidadAlternativa != null ? String(producto.precioUnidadAlternativa) : '',
  )
  /** Lo mínimo que se puede llevar y dónde está guardado: lo de la bodega. */
  const [minimoVenta, setMinimoVenta] = useState(
    producto?.minimoDeVenta != null ? String(producto.minimoDeVenta) : '',
  )
  const [ubicacion, setUbicacion] = useState(producto?.ubicacion ?? '')
  /**
   * CÓMO SE COMPRA: el saco, la caja, y cuántas unidades trae.
   *
   * Sin esto declarado, la factura del proveedor —que viene en sacos y cajas
   * casi siempre— no se puede recibir en bultos, y "2 sacos de 25 kg" entran al
   * stock como 2 en vez de 50. El backend sabe hacer la conversión desde que
   * existe el módulo de comprar por bulto; lo que faltaba era dónde decírselo.
   */
  const [presentacion, setPresentacion] = useState(producto?.presentacion ?? '')
  const [unidadesPorBulto, setUnidadesPorBulto] = useState(
    producto?.unidadesPorBulto != null ? String(producto.unidadesPorBulto) : '',
  )
  /** La lista mayorista: desde tantas unidades, tanto el precio. */
  const [escalones, setEscalones] = useState<Array<{ desde: string; precio: string }>>(
    (producto?.escalonesDePrecio ?? []).map((e) => ({
      desde: String(e.desde),
      precio: String(e.precio),
    })),
  )
  const [equivalencia2, setEquivalencia2] = useState(
    producto?.equivalenciaUnidadAlternativa != null
      ? String(producto.equivalenciaUnidadAlternativa)
      : '',
  )
  const [codigoNuevo, setCodigoNuevo] = useState('')
  /** El código propio del negocio ("CR-470"), aparte del de barras. */
  const [sku, setSku] = useState(producto?.sku ?? '')
  /** Lo que se cobra por el casco (envase retornable). Vacío = no tiene. */
  const [casco, setCasco] = useState(producto?.depositoEnvase != null ? String(producto.depositoEnvase) : '')
  /**
   * LA LATA, EL SIX-PACK Y LA CAJA. Un servidor de antes no manda la lista
   * (`undefined`): ahí la ficha sigue con "Cómo lo compras" y "También se vende
   * de otra forma", que es lo que ese servidor entiende.
   */
  const conPresentaciones = producto?.presentaciones !== undefined
  const [filasPresentacion, setFilasPresentacion] = useState<FilaDePresentacion[]>(
    (producto?.presentaciones ?? []).map(filaDesdePresentacion),
  )
  const [juntando, setJuntando] = useState(false)
  /** "¿$229.002.290? Antes era $22.900.": el precio que se pregunta antes de guardar. */
  const [preguntaDelPrecio, setPreguntaDelPrecio] = useState<PrecioPorConfirmar | null>(null)
  const precioRef = useRef<HTMLInputElement>(null)

  if (!producto) return null

  /**
   * Sumar el código del envase nuevo a la misma ficha.
   *
   * Es lo que evita que la misma mercadería termine cargada dos veces con el
   * stock partido, que es lo que pasaba cuando la pistola no encontraba el
   * segundo código.
   */
  async function sumarCodigo() {
    if (!producto) return
    const c = codigoNuevo.trim()
    if (c === '') return
    try {
      await productosApi.agregarCodigo(producto.id, c)
      setOtros((prev) => [...prev, c])
      setCodigoNuevo('')
      toast('Ese código ahora encuentra este producto')
      onChanged()
    } catch (err) {
      toast(err instanceof Error ? err.message : 'No se pudo sumar el código', 'error')
    }
  }

  async function sacarCodigo(c: string) {
    if (!producto) return
    try {
      await productosApi.quitarCodigo(producto.id, c)
      setOtros((prev) => prev.filter((x) => x !== c))
      onChanged()
    } catch (err) {
      toast(err instanceof Error ? err.message : 'No se pudo sacar el código', 'error')
    }
  }

  function guardar(e: FormEvent) {
    e.preventDefault()
    void guardarFicha(false)
  }

  /** `confirmado`: ya se dijo "Sí, guardar" a un precio fuera de rango. */
  async function guardarFicha(confirmado: boolean) {
    if (!producto) return
    const costoNuevo = costo === '' ? null : Number(costo)
    // UN CERO DE MÁS SE PREGUNTA ANTES DE TOCAR NADA (ver
    // `lib/precio-fuera-de-rango`): más abajo hay llamadas sueltas que ya
    // guardarían su parte.
    const fuera = confirmado
      ? null
      : precioPorConfirmar({ precioNuevo: Number(precio), precioAnterior: producto.precio, costo: costoNuevo, tasaIva })
    setPreguntaDelPrecio(fuera)
    if (fuera) return
    setSaving(true)
    try {
      // Se manda solo lo que cambió, y todo en una sola llamada: el backend
      // corrige el producto entero o no corrige nada.
      const cambios: ActualizarProductoInput = {}
      if (nombre.trim() && nombre.trim() !== producto.nombre) cambios.nombre = nombre.trim()
      if (Number(precio) !== producto.precio) cambios.precio = Number(precio)
      if (costoNuevo !== producto.costo) cambios.costo = costoNuevo
      // Vacío significa "sin código", que es distinto de "no lo toques".
      const codigoNuevo = codigo.trim() === '' ? null : codigo.trim()
      if (codigoNuevo !== producto.codigo) cambios.codigo = codigoNuevo
      if (unidad.trim() && unidad.trim() !== producto.unidad) cambios.unidad = unidad.trim()
      // Vacío significa "sin marca", que es distinto de "no lo toques".
      const marcaNueva = marca.trim() === '' ? null : marca.trim()
      if (marcaNueva !== (producto.marca ?? null)) cambios.marca = marcaNueva
      const categoriaNueva = categoria.trim() === '' ? null : categoria.trim()
      if (categoriaNueva !== (producto.categoria ?? null)) cambios.categoria = categoriaNueva
      if (tasaIva !== producto.tasaIva) cambios.tasaIva = tasaIva
      // "No paga" se manda como null, que es sacárselo, y no como "no lo toques".
      const ilaNuevo = codigoIla === '' ? null : codigoIla
      if (ilaNuevo !== (producto.codigoIla ?? null)) cambios.codigoIla = ilaNuevo
      const minimoNuevo = minimo === '' ? 0 : Number(minimo)
      if (minimoNuevo !== producto.stockMinimo) cambios.stockMinimo = minimoNuevo

      // Lo mínimo que se puede llevar y dónde está guardado: vacío significa
      // "sin mínimo" y "sin ubicación", que es distinto de "no lo toques".
      const minimoNuevoVenta = minimoVenta.trim() === '' ? null : Number(minimoVenta)
      if (minimoNuevoVenta !== (producto.minimoDeVenta ?? null)) {
        cambios.minimoDeVenta = minimoNuevoVenta
      }
      const ubicacionNueva = ubicacion.trim() === '' ? null : ubicacion.trim()
      if (ubicacionNueva !== (producto.ubicacion ?? null)) cambios.ubicacion = ubicacionNueva
      // El SKU se guarda en mayúsculas: "cr-470" es el mismo que "CR-470".
      const skuNuevo = sku.trim() === '' ? null : sku.trim().toUpperCase()
      if (skuNuevo !== (producto.sku ?? null)) cambios.sku = skuNuevo

      // LAS PRESENTACIONES, la lista entera: lo que no va, se saca. Se revisa
      // antes de mandar nada, para decir el problema en palabras.
      if (conPresentaciones) {
        const lista = presentacionesParaGuardar(filasPresentacion)
        if (!lista.ok) {
          toast(lista.problema, 'error')
          return
        }
        if (cambiaronLasPresentaciones(producto.presentaciones ?? [], lista.presentaciones)) {
          await productosApi.definirPresentaciones(producto.id, lista.presentaciones)
        }
      }

      // EL CASCO va por su propio camino, como el pack de antes.
      const cascoNuevo = casco.trim() === '' || Number(casco) <= 0 ? null : Math.round(Number(casco))
      if (cascoNuevo !== (producto.depositoEnvase ?? null)) {
        await productosApi.definirEnvase(producto.id, cascoNuevo)
      }

      // LA LISTA MAYORISTA va por su propio camino: lo que se manda reemplaza
      // lo que había, y mandarla vacía la borra.
      const listaNueva = escalones
        .filter((e) => Number(e.desde) >= 2 && Number(e.precio) > 0)
        .map((e) => ({ desde: Math.round(Number(e.desde)), precio: Math.round(Number(e.precio)) }))
      const listaVieja = producto.escalonesDePrecio ?? []
      if (JSON.stringify(listaNueva) !== JSON.stringify(listaVieja)) {
        await productosApi.definirEscalones(producto.id, listaNueva)
      }

      // CÓMO SE COMPRA va por su propio camino, igual que la segunda unidad: es
      // una decisión aparte de corregir la ficha, y los dos valores viajan
      // juntos o se sacan juntos. Sin las dos cosas la conversión no se puede
      // hacer, así que media presentación es lo mismo que ninguna.
      const completaLaPresentacion =
        presentacion.trim() !== '' && Number(unidadesPorBulto.replace(',', '.')) > 0
      const teniaPresentacion = (producto.presentacion ?? null) !== null
      if (!conPresentaciones && (completaLaPresentacion || teniaPresentacion)) {
        await productosApi.fraccionamiento(producto.id, {
          presentacion: completaLaPresentacion ? presentacion.trim() : null,
          unidadesPorBulto: completaLaPresentacion
            ? Number(unidadesPorBulto.replace(',', '.'))
            : null,
        })
      }

      // La segunda unidad va por su propio camino: es una decisión aparte de
      // corregir la ficha, y los tres valores viajan juntos o se sacan juntos.
      const completaLaSegunda =
        unidad2.trim() !== '' && Number(precio2) > 0 && Number(equivalencia2.replace(',', '.')) > 0
      const teniaSegunda = (producto.unidadAlternativa ?? null) !== null
      if (!conPresentaciones && (completaLaSegunda || teniaSegunda)) {
        await productosApi.definirUnidadAlternativa(producto.id, {
          unidad: completaLaSegunda ? unidad2.trim() : null,
          precio: completaLaSegunda ? Math.round(Number(precio2)) : null,
          equivalencia: completaLaSegunda ? Number(equivalencia2.replace(',', '.')) : null,
        })
      }

      if (Object.keys(cambios).length === 0) {
        // Las presentaciones o el casco ya se guardaron por su camino: la
        // lista tiene que enterarse igual.
        onChanged()
        return
      }
      await productosApi.actualizar(producto.id, confirmado ? { ...cambios, confirmarPrecio: true } : cambios)
      toast('Producto actualizado')
      onChanged()
    } catch (err) {
      // El servidor tiene la misma regla: si igual pregunta, se pregunta acá
      // con SUS números, y el "Sí, guardar" reenvía con la confirmación.
      const delServidor = confirmado ? null : precioPorConfirmarDelServidor(err, tasaIva)
      if (delServidor) setPreguntaDelPrecio(delServidor)
      else toast(err instanceof Error ? err.message : 'No se pudo guardar', 'error')
    } finally {
      setSaving(false)
    }
  }

  async function toggleActivo() {
    if (!producto) return
    if (producto.activo && !confirmando) {
      setConfirmando(true)
      return
    }
    try {
      await (producto.activo
        ? productosApi.desactivar(producto.id)
        : productosApi.activar(producto.id))
      toast(producto.activo ? 'Producto desactivado' : 'Producto reactivado')
      onChanged()
    } catch (err) {
      toast(err instanceof Error ? err.message : 'No se pudo cambiar el estado', 'error')
    }
  }

  return (
    <Modal open onClose={onClose} title={producto.nombre}>
      <form onSubmit={guardar} className="space-y-4">
        <Field label="Nombre">
          <Input value={nombre} onChange={(e) => setNombre(e.target.value)} required />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Precio de venta ($)">
            <CampoPesos
              ref={precioRef}
              value={precio}
              onChange={(v) => {
                setPrecio(v)
                setPreguntaDelPrecio(null)
              }}
              required
            />
          </Field>
          <CampoCostoNeto
            value={costo}
            onChange={(v) => {
              setCosto(v)
              setPreguntaDelPrecio(null)
            }}
            placeholder="sin definir"
            codigoIla={codigoIla === '' ? null : codigoIla}
          />
        </div>
        {producto !== null && <DeDondeSalioElCosto productoId={producto.id} />}
        {preguntaDelPrecio && (
          <PreguntaDelPrecio
            pregunta={preguntaDelPrecio}
            guardando={saving}
            onCorregir={() => {
              setPreguntaDelPrecio(null)
              precioRef.current?.focus()
            }}
            onGuardar={() => void guardarFicha(true)}
          />
        )}
        {/* EL CÓDIGO DE BARRAS EN SU PROPIA FILA, SIEMPRE. En un tercio del
            formulario un EAN de 13 dígitos se veía cortado también en el
            computador, y un código que no se lee entero no se puede comparar
            con el del envase. Con letra de números parejos se lee de corrido. */}
        <Field label="Código de barras">
          <Input
            value={codigo}
            onChange={(e) => setCodigo(e.target.value)}
            placeholder="sin código"
            className="font-mono tabular-nums"
          />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Se vende por">
            <Select value={unidad} onChange={(e) => setUnidad(e.target.value)}>
              {UNIDADES_EDITABLES.map((u) => (
                <option key={u.valor} value={u.valor}>
                  {u.label}
                </option>
              ))}
              {/* La unidad es texto libre en el catálogo: si el producto tiene
                  una que no está en la lista, se conserva en vez de pisarla. */}
              {!UNIDADES_EDITABLES.some((u) => u.valor === unidad) && (
                <option value={unidad}>{unidad}</option>
              )}
            </Select>
          </Field>
          <Field label="IVA">
            <Select value={tasaIva} onChange={(e) => setTasaIva(e.target.value as '19' | '0')}>
              <option value="19">19%</option>
              <option value="0">Exento</option>
            </Select>
          </Field>
        </div>
        {/* EL IMPUESTO A LAS BEBIDAS, JUNTO AL IVA y no plegado: en la
            botillería casi todo lo paga, y es lo que hace que el costo de la
            compra a mano sea el de verdad. Solo donde se venden bebidas (o si
            el producto ya tiene uno puesto, para poder verlo y sacarlo). */}
        {(vendeBebidas(config) || producto.codigoIla != null) && (
          <Field label="Impuesto a las bebidas">
            <Select
              value={codigoIla}
              onChange={(e) => setCodigoIla(esCodigoIla(e.target.value) ? e.target.value : '')}
            >
              {OPCIONES_ILA.map((o) => (
                <option key={o.valor} value={o.valor}>
                  {o.texto}
                </option>
              ))}
            </Select>
            {codigoIla !== '' && (
              <span className="mt-1 block text-xs text-grisclaro">{EN_LAS_BEBIDAS_EL_COSTO_LLEVA_EL_ILA}</span>
            )}
          </Field>
        )}
        {/* "Mínimo", la misma palabra de la columna de Stock: con "Avisar
            cuando queden" acá y "Mínimo" allá parecían dos datos distintos. */}
        <Field label="Mínimo">
          <CampoCantidad
            porUnidad={!sePesaOMide(unidad)}
            value={minimo}
            onChange={setMinimo}
            placeholder={sePesaOMide(unidad) ? 'Ej.: 2' : 'Ej.: 6'}
          />
          {/* Lo que pasa en blanco, dicho en palabras y no con "0 = sin aviso":
              el signo igual es de planilla, no de mostrador. */}
          <span className="mt-1 block text-xs text-grisclaro">
            Cuando queden menos, te avisa en Stock. En blanco o en 0, no avisa.
          </span>
        </Field>
        {/* LO QUE CASI NADIE LLENA, PLEGADO. Arriba queda lo del día: nombre,
            precio, costo, código, unidad, IVA y el aviso de stock. Acá abajo la
            marca, la categoría, lo de la bodega, el precio por cantidad, la
            segunda unidad de venta y los otros códigos, que en el minimarket no
            los tiene cargados ni un producto de 386. Con todo desplegado el
            modal pasaba de una pantalla y el botón Guardar quedaba debajo del
            scroll justo para el que solo venía a corregir un precio. Se abre
            solo si el producto ya tiene algo cargado ahí (ver abreMasDatos). */}
        <details className="rounded-lg border border-linea" open={abreMasDatos(producto)}>
          <summary className="cursor-pointer select-none px-3 py-3 text-sm font-medium text-gris hover:text-tinta">
            Más datos: SKU, marca, categoría, bodega, precio por cantidad, pack o caja, casco y otros códigos
          </summary>
          <div className="space-y-4 px-3 pb-3">
        {/* LA MARCA Y LA GÓNDOLA. No son cosméticas: son lo que permite después
            ver cuál se mueve y cuál lleva un mes ocupando góndola sin venderse. */}
        {/* EL SKU: el código propio del negocio, el de su lista de precios y
            su Excel. Aparte del código de barras: hay productos sin código y
            productos con tres. */}
        <Field label="SKU (tu código interno)">
          <Input
            value={sku}
            onChange={(e) => setSku(e.target.value)}
            placeholder="opcional, ej.: CR-470"
            className="font-mono tabular-nums"
          />
        </Field>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Marca">
            <Input
              value={marca}
              onChange={(e) => setMarca(e.target.value)}
              placeholder="opcional"
            />
          </Field>
          <Field label="Categoría">
            <Input
              value={categoria}
              onChange={(e) => setCategoria(e.target.value)}
              placeholder="opcional"
              list="categorias-existentes"
            />
          </Field>
        </div>

        {/* LO DE LA BODEGA: lo mínimo que se lleva y dónde está guardado. */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Se vende desde">
            <CampoCantidad
              porUnidad={!sePesaOMide(unidad)}
              value={minimoVenta}
              onChange={setMinimoVenta}
              placeholder={sePesaOMide(unidad) ? 'Ej.: 0,5' : 'Ej.: 6'}
            />
            {/* El ejemplo decía "Vacío = se vende de a uno": un signo de
                planilla, no de mostrador. Un ejemplo normal arriba y lo que
                pasa en blanco, dicho en palabras, abajo. */}
            <span className="mt-1 block text-xs text-grisclaro">
              {sePesaOMide(unidad)
                ? 'En blanco, se vende cualquier cantidad.'
                : 'En blanco, se vende desde 1.'}
            </span>
          </Field>
          <Field label="Dónde está guardado">
            <Input
              value={ubicacion}
              onChange={(e) => setUbicacion(e.target.value)}
              placeholder="Ej.: Pasillo 3, rack B"
            />
          </Field>
        </div>

        {/* LA LISTA MAYORISTA. Así cotiza la bodega, y no se podía armar con lo
            que había: el precio por cliente es un acuerdo con una persona y la
            promo por cantidad es un umbral con descuento, no una lista. */}
        <div className="rounded-lg border border-linea p-3">
          <div className="mb-1 text-sm font-medium">Precio por cantidad</div>
          <p className="mb-2 text-xs text-grisclaro">
            Desde tantas unidades, este precio. Gana el escalón más alto que la cantidad alcanza.
          </p>
          {escalones.map((e, i) => (
            <div key={i} className="mb-2 grid grid-cols-12 items-end gap-2">
              <div className="col-span-5">
                <CampoCantidad
                  porUnidad
                  value={e.desde}
                  onChange={(desde) =>
                    setEscalones((prev) => prev.map((x, j) => (j === i ? { ...x, desde } : x)))
                  }
                  aria-label="Desde cuántas unidades"
                  placeholder="Desde, ej.: 10"
                />
              </div>
              <div className="col-span-5">
                <CampoPesos
                  value={e.precio}
                  onChange={(precio) =>
                    setEscalones((prev) => prev.map((x, j) => (j === i ? { ...x, precio } : x)))
                  }
                  aria-label="Precio por unidad"
                  placeholder="Precio"
                />
              </div>
              <div className="col-span-2 text-right">
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => setEscalones((prev) => prev.filter((_, j) => j !== i))}
                >
                  Quitar
                </Button>
              </div>
            </div>
          ))}
          <Button
            type="button"
            variant="ghost"
            onClick={() => setEscalones((prev) => [...prev, { desde: '', precio: '' }])}
          >
            + Otro escalón
          </Button>
        </div>

        {/* LAS PRESENTACIONES reemplazan a "Cómo lo compras" y "También se
            vende de otra forma": cada una era de un solo tamaño. */}
        {conPresentaciones && (
          <>
            <PresentacionesDelProducto
              filas={filasPresentacion}
              onChange={setFilasPresentacion}
              unidad={unidad}
              precioBase={Number(precio) || producto.precio}
            />
            {/* LA LATA, EL SIX-PACK Y LA CAJA CARGADOS COMO TRES PRODUCTOS: desde
                la ficha del six-pack se dice de cuál es, y queda uno solo. */}
            {producto.activo && (producto.presentaciones ?? []).length === 0 && (
              <div className="rounded-lg border border-dashed border-linea p-3">
                <div className="mb-1 text-sm font-medium">¿Este producto es un pack o una caja de otro?</div>
                <p className="mb-2 text-xs text-grisclaro">
                  Si lo tienes cargado aparte del producto suelto, júntalos: su stock pasa al suelto, sus
                  códigos también, y esta ficha queda desactivada.
                </p>
                <Button type="button" variant="ghost" onClick={() => setJuntando(true)}>
                  Juntar con el producto suelto
                </Button>
              </div>
            )}
          </>
        )}

        {/* EL CASCO: lo que se cobra por el envase retornable. En Vender va en
            su propia línea, una por botella, y se quita si el cliente trae los
            vacíos. Se pregunta en el negocio que encendió Envases (24-10-2026),
            y siempre en el producto que ya tiene uno, para poder sacárselo. */}
        {((config?.modulosActivos ?? []).includes('envases_retornables') || producto?.depositoEnvase != null) && (
          <Field label="Valor del casco (envase retornable)">
            <CampoPesos value={casco} onChange={setCasco} placeholder="sin envase retornable" />
            <span className="mt-1 block text-xs text-grisclaro">
              Al vender se cobra aparte, uno por cada {sePesaOMide(unidad) ? unidad : 'unidad'}: una caja de 24 son 24
              cascos. En blanco, no lleva casco.
            </span>
          </Field>
        )}

        {/* CÓMO SE COMPRA ESTE PRODUCTO. Sin esto declarado, la factura del
            proveedor no se puede recibir en bultos y "2 sacos de 25 kg" entran
            al stock como 2 en vez de 50. Que no entre nada se termina notando;
            que entre el número equivocado no se nota nunca. */}
        {!conPresentaciones && (
        <div className="rounded-lg border border-linea p-3">
          <div className="mb-1 text-sm font-medium">Cómo lo compras</div>
          <p className="mb-2 text-xs text-grisclaro">
            Si te llega por saco o por caja, dilo acá. Al anotar la compra al proveedor vas a
            poder poner la cantidad en sacos y el sistema hace la cuenta: el stock se sigue
            llevando en {unidad || 'la unidad de siempre'}.
          </p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Te llega por">
              <Input
                value={presentacion}
                onChange={(e) => setPresentacion(e.target.value)}
                placeholder="Ej.: Saco de 25 kg"
              />
            </Field>
            <Field label={`Cuántos ${unidad || 'unidades'} trae`}>
              <Input
                value={unidadesPorBulto}
                onChange={(e) => setUnidadesPorBulto(e.target.value)}
                inputMode="decimal"
                placeholder="Ej.: 25"
              />
            </Field>
          </div>
          <p className="mt-2 text-xs text-grisclaro">
            Deja los dos en blanco si lo compras suelto.
          </p>
        </div>
        )}

        {/* LA SEGUNDA FORMA DE VENDER LO MISMO. Sin esto, la palta había que
            cargarla dos veces y el stock quedaba partido en dos fichas que
            nunca cuadran. */}
        {!conPresentaciones && (
        <div className="rounded-lg border border-linea p-3">
          <div className="mb-1 text-sm font-medium">También se vende de otra forma</div>
          <p className="mb-2 text-xs text-grisclaro">
            Para lo que se lleva por kilo y también de a uno. El stock se sigue llevando en{' '}
            {unidad || 'la unidad de siempre'}: al vender de a uno se descuenta lo que pesa.
          </p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Field label="Se vende también por">
              <Input
                value={unidad2}
                onChange={(e) => setUnidad2(e.target.value)}
                placeholder="Ej.: unidad"
              />
            </Field>
            <Field label="Precio de una">
              <CampoPesos value={precio2} onChange={setPrecio2} placeholder="Ej.: 600" />
            </Field>
            <Field label={`Cuánto pesa una (${unidad || 'unidad base'})`}>
              <Input
                value={equivalencia2}
                onChange={(e) => setEquivalencia2(e.target.value)}
                inputMode="decimal"
                placeholder="Ej.: 0,25"
              />
            </Field>
          </div>
          <p className="mt-2 text-xs text-grisclaro">
            Deja los tres en blanco para que vuelva a venderse de una sola forma.
          </p>
        </div>
        )}

        {/* OTROS CÓDIGOS DE LA MISMA MERCADERÍA: el envase viejo y el nuevo, el
            importado y el nacional. Sin esto, el que la pistola no encontraba
            terminaba en una ficha nueva y el stock quedaba partido en dos. */}
        <div className="rounded-lg border border-linea p-3">
          <div className="mb-1 text-sm font-medium">Otros códigos de este mismo producto</div>
          <p className="mb-2 text-xs text-grisclaro">
            Para cuando la misma mercadería viene con más de un código de barras. La pistola lo
            encuentra por cualquiera de ellos y el stock sigue siendo uno solo.
          </p>
          {otros.length > 0 && (
            <div className="mb-2 flex flex-wrap gap-2">
              {otros.map((c) => (
                <span
                  key={c}
                  className="flex items-center gap-2 rounded-lg border border-linea px-2 py-1 font-mono tabular-nums text-xs"
                >
                  {c}
                  <button
                    type="button"
                    onClick={() => void sacarCodigo(c)}
                    aria-label={`Sacar el código ${c}`}
                    className="text-gris hover:text-error"
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
          )}
          <div className="flex gap-2">
            <Input
              value={codigoNuevo}
              onChange={(e) => setCodigoNuevo(e.target.value)}
              onKeyDown={(e) => {
                // La pistola manda Enter al terminar: sin esto, ese Enter
                // enviaba el formulario entero y el código se perdía.
                if (e.key === 'Enter') {
                  e.preventDefault()
                  void sumarCodigo()
                }
              }}
              placeholder="Escanea o escribe otro código"
              className="font-mono tabular-nums"
              aria-label="Otro código de barras"
            />
            <Button type="button" variant="ghost" onClick={() => void sumarCodigo()}>
              Sumar
            </Button>
          </div>
        </div>
          </div>
        </details>

        {/* LA RECETA, EN LA FICHA DEL PRODUCTO.
            Acá viven el stock, el costo y la unidad, que son las tres cosas con
            las que la receta hace sus cuentas: el panadero descuenta al
            producir, y lo que se arma en el momento descuenta al venderse. */}
        {puedeVer(user, 'recetas', config?.modulosActivos) && (
          <div className="rounded-lg border border-linea p-3">
            <div className="mb-1 text-sm font-medium">Receta</div>
            <p className="mb-2 text-xs text-grisclaro">
              Qué insumos lleva y cuánto te deja. El stock baja solo cuando anotas la producción, o
              al venderlo si se arma en el momento.
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <Button type="button" variant="ghost" onClick={() => setViendoReceta(true)}>
                {producto.sePrepara ? 'Ver la receta' : 'Escribir la receta'}
              </Button>
              {/* La otra mitad del ida y vuelta: del plato a la lista de todas
                  las recetas, que es donde se compara un plato con los demás. */}
              <Link to="/recetas" className="min-h-11 content-center text-sm text-acento underline">
                Ver todas las recetas
              </Link>
            </div>
          </div>
        )}

        <p className="text-xs text-grisclaro">
          Cambiar el IVA o el precio no toca las ventas ya emitidas: cada boleta guarda
          lo que se cobró ese día.
        </p>
        <div className="flex items-center justify-between pt-2">
          <button
            type="button"
            onClick={toggleActivo}
            className={`text-sm font-medium ${
              producto.activo
                ? confirmando
                  ? 'text-error'
                  : 'text-gris hover:text-error'
                : 'text-acento hover:underline'
            }`}
          >
            {producto.activo
              ? confirmando
                ? 'Confirmar desactivación'
                : 'Desactivar producto'
              : 'Reactivar producto'}
          </button>
          <div className="flex gap-2">
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancelar
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? 'Guardando' : 'Guardar'}
            </Button>
          </div>
        </div>
      </form>

      {/* En qué locales se vende (24-10-2026). Lo que arma la cocina no lleva ficha de stock. */}
      {!producto.sePrepara && <DondeSeVende productoId={producto.id} unidad={producto.unidad} />}

      {/* Quién le cambió el precio o el costo, ajustó el stock o anotó merma. */}
      <Historial entidad={ENTIDADES.producto} objetoId={producto.id} />

      {viendoReceta && (
        <RecetaDeProducto
          productoId={producto.id}
          nombre={producto.nombre}
          api={RECETA_POR_EL_PRODUCTO}
          onClose={() => {
            setViendoReceta(false)
            // La receta puede haber prendido "se arma en el momento", que cambia
            // cómo se cuenta el stock: la lista de atrás tiene que enterarse.
            onChanged()
          }}
        />
      )}
      {juntando && (
        <ConElCatalogoEntero catalogo={catalogo} onClose={() => setJuntando(false)}>
          {(todos) => (
            <JuntarComoPresentacion
              producto={producto}
              productos={todos}
              onClose={() => setJuntando(false)}
              onJuntado={() => {
                setJuntando(false)
                onChanged()
              }}
            />
          )}
        </ConElCatalogoEntero>
      )}
    </Modal>
  )
}

/**
 * Cinta de carga de productos: pensada para "llegó el camión". Escaneás el
 * código, llenás lo justo y Enter guarda y deja el formulario listo para el
 * siguiente (no se cierra). El stock inicial y el mínimo se cargan acá mismo
 * para no obligar un segundo viaje a la pantalla Stock.
 */
function NuevoProductoModal({
  open,
  onClose,
  onSaved,
  categorias,
}: {
  open: boolean
  onClose: () => void
  onSaved: () => void
  /** Las categorías que ya existen, para elegir una sin escribirla de nuevo. */
  categorias: string[]
}) {
  const codigoRef = useRef<HTMLInputElement>(null)
  const nombreRef = useRef<HTMLInputElement>(null)
  const precioRef = useRef<HTMLInputElement>(null)
  const [buscandoEan, setBuscandoEan] = useState(false)
  const [codigo, setCodigo] = useState('')
  const [nombre, setNombre] = useState('')
  const [precio, setPrecio] = useState('')
  const [costo, setCosto] = useState('')
  const [tasaIva, setTasaIva] = useState<'19' | '0'>('19')
  const [unidad, setUnidad] = useState('un')
  const [categoria, setCategoria] = useState('')
  const [stockInicial, setStockInicial] = useState('')
  const [minimo, setMinimo] = useState('')
  const [cargados, setCargados] = useState(0)
  const [saving, setSaving] = useState(false)
  /** El impuesto a las bebidas, solo en el negocio que vende bebidas. '' = no paga. */
  const [codigoIla, setCodigoIla] = useState<CodigoIla | ''>('')
  /** El precio que se pregunta antes de guardar, y con qué botón se iba a guardar. */
  const [preguntaDelPrecio, setPreguntaDelPrecio] = useState<{ pregunta: PrecioPorConfirmar; cerrar: boolean } | null>(
    null,
  )
  const { config } = useAuth()
  const t = useTerminos()

  const ganancia = useMemo(() => {
    const p = Number(precio)
    const c = Number(costo)
    if (!p || !c || c <= 0) return null
    // La cuenta la hace `lib/que-deja`, la misma que muestran Reportes, Precio
    // del día y Recetas: sobre el precio SIN IVA.
    const pesos = loQueDeja({ precio: p, costo: c, tasaIva })
    const pct = margenSobreElCosto({ precio: p, costo: c, tasaIva })
    return pesos === null || pct === null ? null : { pesos, pct }
  }, [precio, costo, tasaIva])

  /** `confirmado`: ya se dijo "Sí, guardar" a un precio fuera de rango. */
  async function guardar(cerrar: boolean, confirmado = false) {
    if (saving) return
    // "GUARDAR Y CERRAR" CON EL FORMULARIO VACÍO, CIERRA. Antes no hacía nada
    // ni decía nada: la persona terminaba de cargar, apretaba el botón para
    // salir y creía que el sistema se había pegado. Si hay algo a medias, se
    // dice qué falta en vez de quedarse callado.
    const vacio = !nombre.trim() && !precio && !codigo.trim() && !costo && !stockInicial && !minimo
    if (vacio) {
      if (cerrar) onClose()
      else toast('Escribe el nombre y el precio para guardar', 'error')
      return
    }
    if (!nombre.trim()) {
      toast('Falta el nombre del producto', 'error')
      return
    }
    if (!precio) {
      toast('Falta el precio de venta', 'error')
      return
    }
    // El pan a $22.900 en vez de $2.290: sin precio de antes, lo que delata el
    // cero de más es el margen (ver `lib/precio-fuera-de-rango`).
    const fuera = confirmado
      ? null
      : precioPorConfirmar({ precioNuevo: Number(precio), precioAnterior: null, costo: costo ? Number(costo) : null, tasaIva })
    setPreguntaDelPrecio(fuera ? { pregunta: fuera, cerrar } : null)
    if (fuera) return
    setSaving(true)
    try {
      const { id } = await productosApi.crear({
        ...productoNuevoParaCrear({ nombre, precio, tasaIva, codigo, costo, categoria, unidad, codigoIla }),
        ...(confirmado ? { confirmarPrecio: true } : {}),
      })
      // El backend abre la ficha de stock por evento al crear el producto
      // (asíncrono) → registramos entrada y mínimo con un reintento corto. Las
      // vueltas llevan UNA clave para este producto: si la entrada ya había
      // quedado, el servidor no la suma otra vez (antes 20 quedaba en 120).
      const { faltaEntrada, faltaMinimo } = await cargarStockDelProductoNuevo(inventarioApi, id, {
        stock: stockInicial !== '' ? Number(stockInicial) : null,
        minimo: minimo !== '' ? Number(minimo) : null,
      })
      if (faltaEntrada || faltaMinimo) {
        toast('El producto se guardó, pero el stock no alcanzó a quedar: anótalo en Stock', 'error')
      }
      // El nombre alimenta la base comunitaria (el próximo que escanee ya lo tiene).
      if (esEanValido(codigo.trim())) {
        codigosBarrasApi.registrar(codigo.trim(), nombre.trim()).catch(() => {})
      }
      toast(`${nombre.trim()} guardado`)
      setCargados((c) => c + 1)
      onSaved()
      setCodigo('')
      setNombre('')
      setPrecio('')
      setCosto('')
      setTasaIva('19')
      setUnidad('un')
      setStockInicial('')
      setMinimo('')
      if (cerrar) onClose()
      else codigoRef.current?.focus()
    } catch (err) {
      // El servidor tiene la misma regla: si igual pregunta, se pregunta acá
      // con SUS números, y el "Sí, guardar" reenvía con la confirmación.
      const delServidor = confirmado ? null : precioPorConfirmarDelServidor(err, tasaIva)
      if (delServidor) setPreguntaDelPrecio({ pregunta: delServidor, cerrar })
      else toast(err instanceof Error ? err.message : 'No se pudo guardar', 'error')
    } finally {
      setSaving(false)
    }
  }

  function submit(e: FormEvent) {
    e.preventDefault()
    guardar(false)
  }

  return (
    // El mismo nombre del botón que lo abre ("+ Nuevo producto").
    <Modal open={open} onClose={onClose} title={`Nuevo ${t.producto.min}`}>
      <form onSubmit={submit} className="space-y-4">
        <p className="text-sm text-gris">
          Escanea el código y llena lo justo. Enter guarda y sigue con el siguiente.
        </p>

        <div className="flex gap-3">
          <div className="flex-1">
            <Field label="Código de barras">
              <input
                ref={codigoRef}
                autoFocus
                value={codigo}
                onChange={(e) => setCodigo(e.target.value)}
                onKeyDown={(e) => {
                  // La pistola manda Enter después del código. Si el EAN existe
                  // en el diccionario, el nombre se llena solo y saltamos directo
                  // a Precio; si no, a Nombre como siempre.
                  if (e.key !== 'Enter') return
                  e.preventDefault()
                  const ean = codigo.trim()
                  if (!esEanValido(ean)) {
                    nombreRef.current?.focus()
                    return
                  }
                  setBuscandoEan(true)
                  codigosBarrasApi
                    .consultar(ean)
                    .then((hit) => {
                      if (hit) {
                        setNombre(hit.nombre)
                        precioRef.current?.focus()
                      } else {
                        nombreRef.current?.focus()
                      }
                    })
                    .finally(() => setBuscandoEan(false))
                }}
                placeholder="escanéalo aquí u omítelo"
                className="w-full rounded-lg border border-linea px-3 py-2 text-sm outline-none focus:border-acento"
              />
            </Field>
          </div>
          <div className="w-28">
            <Field label="IVA">
              <Select value={tasaIva} onChange={(e) => setTasaIva(e.target.value as '19' | '0')}>
                <option value="19">19%</option>
                <option value="0">Exento</option>
              </Select>
            </Field>
          </div>
        </div>

        <Field label="Nombre">
          <input
            ref={nombreRef}
            value={nombre}
            onChange={(e) => setNombre(e.target.value)}
            required
            placeholder={buscandoEan ? 'buscando el código…' : undefined}
            className="w-full rounded-lg border border-linea px-3 py-2 text-sm outline-none focus:border-acento"
          />
        </Field>

        <div className="grid grid-cols-2 gap-3">
          {/* El mismo campo de plata que el costo de al lado: al entrar marca
              el monto, y lo escrito lo reemplaza en vez de pegarse detrás. */}
          <Field label="Precio de venta ($)">
            <CampoPesos
              ref={precioRef}
              value={precio}
              onChange={(v) => {
                setPrecio(v)
                setPreguntaDelPrecio(null)
              }}
              required
            />
          </Field>
          <CampoCostoNeto
            value={costo}
            onChange={(v) => {
              setCosto(v)
              setPreguntaDelPrecio(null)
            }}
            placeholder="opcional"
            codigoIla={codigoIla === '' ? null : codigoIla}
          />
        </div>
        {preguntaDelPrecio && (
          <PreguntaDelPrecio
            pregunta={preguntaDelPrecio.pregunta}
            guardando={saving}
            onCorregir={() => {
              setPreguntaDelPrecio(null)
              precioRef.current?.focus()
            }}
            onGuardar={() => void guardar(preguntaDelPrecio.cerrar, true)}
          />
        )}
        <div className="grid grid-cols-2 gap-3">
          <Field label="Categoría">
            <Input
              value={categoria}
              onChange={(e) => setCategoria(e.target.value)}
              placeholder={categorias.length > 0 ? 'opcional, elige una o escribe otra' : 'opcional'}
              list="categorias-existentes"
            />
          </Field>
          {/* El jamón se vende por kilo desde que nace: si no, la caja no le
              acepta 0,350 hasta que alguien se acuerde de editarlo. */}
          <Field label="Se vende por">
            <Select value={unidad} onChange={(e) => setUnidad(e.target.value)}>
              {UNIDADES_EDITABLES.map((u) => (
                <option key={u.valor} value={u.valor}>
                  {u.label}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        {vendeBebidas(config) && (
          <Field label="Impuesto a las bebidas">
            <Select
              value={codigoIla}
              onChange={(e) => setCodigoIla(esCodigoIla(e.target.value) ? e.target.value : '')}
            >
              {OPCIONES_ILA.map((o) => (
                <option key={o.valor} value={o.valor}>
                  {o.texto}
                </option>
              ))}
            </Select>
          </Field>
        )}
        {/* Verde solo el margen que está bien: el 1183 % del pan a $22.900 iba
            en verde, como si fuera buen negocio, y era un cero de más. */}
        {ganancia && (
          <p
            className={`text-xs ${{ normal: 'text-ok', bajo: 'text-alerta', raro: 'text-error' }[tonoDelMargen(ganancia.pct)]}`}
          >
            Ganas {clp(ganancia.pesos)} por unidad ({ganancia.pct}% sobre el costo)
            {/* SIN ESTA LÍNEA EL NÚMERO SE LEE COMO OTRA COSA. El que pone el
                precio tiene que saber que el IVA ya está descontado, o cree que
                le cambiaron la plata.

                Y AL EXENTO NO SE LE DESCONTÓ NADA: el selector de IVA está tres
                campos más arriba, así que acá la tasa se sabe. Decirle a quien
                carga un exento que ese 19% se le debe al SII era mentirle, y con
                esa mentira iba a poner el precio más arriba de lo que corresponde. */}
            <span className="block text-gris">{elAvisoDelMargen(tasaIva)}</span>
          </p>
        )}

        <div className="grid grid-cols-2 gap-3">
          {/* Se cuenta en la unidad elegida arriba: de a una, "1.500" son mil
              quinientas; por kilo, "1,5" es un kilo y medio. */}
          <Field label="Stock que llegó">
            <CampoCantidad
              porUnidad={!sePesaOMide(unidad)}
              value={stockInicial}
              onChange={setStockInicial}
              placeholder="opcional"
            />
          </Field>
          <Field label="Mínimo">
            <CampoCantidad
              porUnidad={!sePesaOMide(unidad)}
              value={minimo}
              onChange={setMinimo}
              placeholder="opcional"
            />
          </Field>
        </div>

        <div className="flex items-center justify-between pt-2">
          <span className="text-xs text-grisclaro">
            {cargados > 0 ? `${cargados} ${cargados === 1 ? 'guardado' : 'guardados'}` : ''}
          </span>
          <div className="flex gap-2">
            <Button type="button" variant="ghost" onClick={() => guardar(true)} disabled={saving}>
              Guardar y cerrar
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? 'Guardando' : 'Guardar y seguir'}
            </Button>
          </div>
        </div>
      </form>
    </Modal>
  )
}

/**
 * SUBIR LA LISTA DE PRODUCTOS: el gancho de migración.
 *
 * Desde un Excel o un CSV, con la plantilla para bajar, la vista previa antes de
 * escribir nada y el stock con que parte cada producto. El recorrido vive en
 * `CargaDesdePlanilla`; acá va solo lo propio de los productos.
 */
function SubirMiLista({ onClose, onImportado }: { onClose: () => void; onImportado: () => void }) {
  const t = useTerminos()
  const { nombre: nombreDelLocal } = useSucursal()
  const consolidado = useEsConsolidado()

  return (
    <CargaDesdePlanilla
      titulo={`Subir mi lista de ${t.producto.pluralMin}`}
      cosas={{ singular: t.producto.min, plural: t.producto.pluralMin }}
      plantilla={PLANTILLA_DE_PRODUCTOS}
      columnasDelNombre={COLUMNAS_DEL_NOMBRE_DE_PRODUCTO}
      tituloDelNombre="Producto"
      instrucciones={
        <>
          <p>
            Con el producto y el precio alcanza para vender. Si pones el stock, queda cargado. Si ya
            tienes {t.producto.pluralMin} cargados, se reconocen por el código o por el nombre y se
            actualizan en vez de repetirse.
          </p>
          <p className="mt-1">
            También entiende Es alcohol (sí o no), Códigos alternativos (separados por |), Precio
            mayorista junto con Mayorista desde, e Impuesto a las bebidas (licores, vinos, cervezas,
            bebidas, bebidas con mucha azúcar o no paga).
          </p>
        </>
      }
      preparar={filaDeProducto}
      simular={productosApi.simularImportacion}
      importar={productosApi.importar}
      notaDeLaVistaPrevia={(filas) =>
        filas.some((f) => f.stockInicial !== undefined) ? (
          consolidado ? (
            <p className="rounded-lg border border-alertalinea bg-alertabg px-3 py-2 text-xs leading-relaxed text-alerta">
              El stock se carga en el local donde estás trabajando, y ahora estás mirando todos los
              locales. Elige un local arriba antes de subirla.
            </p>
          ) : (
            <p className="text-xs leading-relaxed text-gris">
              El stock queda en {nombreDelLocal || 'tu local'}, y solo en los {t.producto.pluralMin} que
              todavía no tenían: nunca cambia un stock que ya existe.
            </p>
          )
        ) : null
      }
      pantalla={`${t.producto.plural}, subir mi lista`}
      onClose={onClose}
      onImportado={onImportado}
    />
  )
}
