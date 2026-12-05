import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { ventasApi, totalLinea, type Venta, type PaginaVentas, type ResumenDeVentas } from '../api/ventas'
import { clientesApi, type Cliente } from '../api/clientes'
import { useFetch } from '../lib/useFetch'
import { useSucursal } from '../lib/sucursal'
import { emisorDelLocal, localParaElPapel } from '../lib/direccion-del-local'
import { cajaApi, type MedioPago } from '../api/caja'
import { cobrosPendientes } from '../lib/cobros-pendientes'
import { cobroAlEmitirAhora, MEDIOS_AL_EMITIR_AHORA, seCobraAlEmitir } from '../lib/cobro-al-emitir-ahora'
import { Historial } from '../components/Historial'
import { BoletaNoAceptada, ReenvioDeLaBoleta } from '../components/BoletaNoAceptada'
import { EnvioAlCliente } from '../components/EnvioAlCliente'
import { ENTIDADES } from '../lib/historial-de-cambios'
import { preguntaAntesDeEmitir } from '../lib/borrador-viejo'
import { cantidad, clp, esHoy, fechaCorta, fechaHora, hora } from '../lib/format'
import { useTerminos } from '../lib/terminologia'
import { toast } from '../lib/toast'
import { sinElPedido, ventaPedida } from '../lib/abrir-venta'
import { cabeceraDelTicket } from '../lib/datos-negocio'
import { useAuth } from '../lib/auth'
import { puedeBajarElExcelDeVentas } from '../lib/permisos'
import { avisoDeEmision, nombreDelDocumento, sePuedeAnular } from '../lib/estado-venta'
import { estadoDeLaVenta, queHacerConLaBoleta } from '../lib/boleta-ante-el-sii'
import { boletasApi } from '../api/boletas'
import { RevisarEnvioDeLaVenta } from '../components/RevisarConElSii'
import { avisoDeCifras, cifrasDeVentas, elServidorBusco, elServidorFiltro, estadosDelResumen, MEDIOS_DEL_FILTRO } from '../lib/cifras-de-ventas'
import { detalleDelPagoDeLaVenta } from '../lib/ticket-de-venta'
import { usuariosApi, type Usuario } from '../api/usuarios'
import { useEsperaEntreTeclas } from '../lib/espera-entre-teclas'
import { mensajeSinVentas } from '../lib/sin-ventas'
import { buscaPorNumero, numeroParaMostrar, numeroSuelto } from '../lib/numero-de-documento'
import { resumenLineas } from '../lib/resumen-de-venta'
import { diasDe, ventanaDe, type Rango } from '../lib/rangos'
import { informesApi } from '../api/informes'
import { Ticket, imprimirTicket, type DatosTicket } from '../components/Ticket'
import { emisorApi, type Emisor } from '../api/emisor'
import { dteApi } from '../api/dte'
import { folioDelPapel, lineaDelPapel, medioDelPapel } from '../lib/papel-tributario'
import { receptorDelPapel } from '../lib/receptor-del-papel'
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorBox,
  Input,
  EsqueletoDeTabla,
  Modal,
  PageHeader,
  Select,
} from '../components/ui'

const RANGOS: { id: Rango; label: string }[] = [
  { id: 'hoy', label: 'Hoy' },
  { id: 'ayer', label: 'Ayer' },
  { id: 'semana', label: 'Semana' },
  { id: 'mes', label: 'Mes' },
  { id: 'todo', label: 'Todo' },
]

/** Cuántas ventas se piden por tanda. Entran de sobra en una pantalla larga. */
const POR_PAGINA = 100

/** "14:32" si es de hoy; "24-07" si no. */
function cuando(iso: string): string {
  return esHoy(iso) ? hora(iso) : fechaCorta(iso)
}

// El criterio vive en lib/estado-venta.ts: 'congelada' (aceptada por el SII) cuenta igual.

function Metric({ label, value, className = '' }: { label: string; value: string; className?: string }) {
  return (
    <Card className={`p-4 ${className}`}>
      <div className="text-sm text-gris">{label}</div>
      <div className="mt-1 font-mono tabular-nums text-2xl font-medium">{value}</div>
    </Card>
  )
}

/**
 * El medio de pago con el nombre que usa el que atiende, no el código. Con
 * mayúscula inicial, igual que en Vender y en Caja: el mismo medio no puede
 * llamarse distinto según la pantalla.
 */
const MEDIOS_PAGO: Record<string, string> = {
  efectivo: 'Efectivo',
  debito: 'Débito',
  credito: 'Crédito',
  transferencia: 'Transferencia',
  cheque: 'Cheque',
}

function nombreMedioPago(codigo: string): string {
  return MEDIOS_PAGO[codigo] ?? codigo
}

export function Ventas() {
  // "Hoy" es el día del negocio: con el día terminando a las 05:00, a la 01:30 sigue siendo ayer.
  const finDelDia = useAuth().config?.horaFinDelDia
  const [rango, setRango] = useState<Rango>('hoy')
  const [bajando, setBajando] = useState(false)
  const [estado, setEstado] = useState('todas')
  /**
   * EL BUSCADOR, QUE AHORA PREGUNTA EN LA BASE Y NO FILTRA LO QUE HAY EN
   * PANTALLA.
   *
   * Filtrando acá se miraban las 100 filas de la primera tanda: con 209 ventas
   * en el mes, buscar la boleta 17 o "Jamón" contestaba "No hay ventas en este
   * período" sobre ventas que estaban en la base, y lo contestaba con cara de
   * certeza, así que el que lo leía cerraba la pantalla convencido de que esa
   * venta no existía.
   *
   * `q` es lo que se ve escrito, al instante. `buscado` es lo que viaja: espera
   * a que se deje de escribir, para no mandar una consulta por letra.
   */
  const [q, setQ] = useState('')
  const buscado = useEsperaEntreTeclas(q)
  /**
   * CON QUÉ SE PAGÓ Y QUIÉN ATENDIÓ. "¿Cuánto entró por débito hoy?" y "¿cuánto
   * vendió la Rosa?" no tenían respuesta en pantalla. Van al servidor, como el
   * buscador: el medio no viene en el listado. Vacío = todos.
   */
  const [medio, setMedio] = useState('')
  const [vendedorId, setVendedorId] = useState('')
  /** Las personas del negocio, para el filtro. Quien no puede verlas no ve el filtro. */
  const personasQ = useFetch<Usuario[]>(() => usuariosApi.listar().catch(() => [] as Usuario[]))
  const filtrosExtra = { medioPago: medio || undefined, vendedorId: vendedorId || undefined }
  /**
   * Las tandas siguientes a la primera. Se vacía cuando cambian los filtros,
   * porque ahí lo cargado es de OTRA consulta y mezclarlo mostraría ventas que
   * no corresponden al rango elegido.
   */
  const [siguientes, setSiguientes] = useState<Venta[]>([])
  const [cargandoMas, setCargandoMas] = useState(false)

  const {
    data: pagina,
    loading,
    error,
    reload,
  } = useFetch<PaginaVentas>(
    () =>
      ventasApi.pagina({
        ...ventanaDe(rango, new Date(), finDelDia),
        estado: estado === 'todas' ? undefined : [estado],
        busca: buscado,
        ...filtrosExtra,
        limite: POR_PAGINA,
      }),
    [rango, estado, buscado, medio, vendedorId, finDelDia],
  )

  /**
   * LOS NÚMEROS DE ARRIBA, DEL FILTRO ENTERO Y NO DE LA TANDA CARGADA.
   *
   * El listado baja de a 100, así que sumar las filas de la pantalla era sumar
   * la primera tanda: con "Mes", don Claudio veía 100 documentos y $294.601
   * cuando eran 109 y $324.251. `GET /ventas/resumen` cuenta y suma TODO lo que
   * cae en el filtro sin traer ninguna venta.
   *
   * Si el servidor todavía no tiene el endpoint, `null`: la pantalla vuelve a
   * sumar lo cargado y AVISA que es parcial, en vez de mostrar una cifra
   * incompleta como si fuera la buena.
   */
  const resumenQ = useFetch<ResumenDeVentas | null>(() => {
    const estados = estadosDelResumen(estado)
    // Con "Borradores" o "Anuladas" no hay nada vendido que contar, y sin
    // `?estado` el servidor contaría todo: no se pregunta.
    if (estados.length === 0)
      return Promise.resolve({ cantidad: 0, monto: 0, busca: buscado.trim() || null, ...filtrosExtra })
    return ventasApi.resumen({ ...ventanaDe(rango, new Date(), finDelDia), estado: estados, busca: buscado, ...filtrosExtra }).catch(() => null)
  }, [rango, estado, buscado, medio, vendedorId, finDelDia])

  useEffect(() => {
    setSiguientes([])
  }, [rango, estado, buscado, medio, vendedorId])

  /** Un servidor anterior no entiende estos dos filtros: se dice, en vez de mostrar todo como si fuera lo filtrado. */
  const filtroSinEntender = resumenQ.data != null && !elServidorFiltro(resumenQ.data, filtrosExtra)

  const data = useMemo(() => {
    // Sin id repetido: emitir o anular recarga SOLO la primera página, y si
    // entró una venta nueva mientras tanto todo se corre un lugar y la última
    // de esa página vuelve a aparecer en la tanda siguiente.
    const vistas = new Set<string>()
    return [...(pagina?.items ?? []), ...siguientes].filter((v) =>
      vistas.has(v.id) ? false : (vistas.add(v.id), true),
    )
  }, [pagina, siguientes])
  /** Cuántas quedan sin traer con el filtro puesto. */
  const faltan = Math.max(0, (pagina?.total ?? 0) - data.length)

  async function cargarMas() {
    if (cargandoMas || faltan === 0) return
    setCargandoMas(true)
    try {
      const r = await ventasApi.pagina({
        ...ventanaDe(rango, new Date(), finDelDia),
        estado: estado === 'todas' ? undefined : [estado],
        // La tanda siguiente es de la MISMA búsqueda: sin esto, "Ver más"
        // traía las ventas del período y las mezclaba con las que coinciden.
        busca: buscado,
        ...filtrosExtra,
        limite: POR_PAGINA,
        offset: data.length,
      })
      setSiguientes((previas) => [...previas, ...r.items])
    } catch (e) {
      toast(e instanceof Error ? e.message : 'No se pudieron traer más', 'error')
    } finally {
      setCargandoMas(false)
    }
  }

  const clientesQ = useFetch<Cliente[]>(() => clientesApi.listar())
  const navigate = useNavigate()
  const [sel, setSel] = useState<Venta | null>(null)
  const t = useTerminos()
  const { user, config } = useAuth()
  const puedeBajarElExcel = puedeBajarElExcelDeVentas(user, config?.modulosActivos)
  const [confirmando, setConfirmando] = useState(false)
  /** Mientras se manda a emitir la boleta de la venta que quedó sin boleta. */
  const [emitiendoBoleta, setEmitiendoBoleta] = useState(false)
  /** Si ya se mostró la pregunta de emitir un borrador de otro día. */
  const [confirmandoEmision, setConfirmandoEmision] = useState(false)
  /** Con qué se cobra el borrador que se emite desde acá. */
  const [medioAlEmitir, setMedioAlEmitir] = useState<MedioPago>('efectivo')
  const [ticket, setTicket] = useState<DatosTicket | null>(null)
  const emisorQ = useFetch<Emisor | null>(() => emisorApi.get())
  const { local } = useSucursal()

  const nombreCliente = useMemo(() => {
    const map = new Map((clientesQ.data ?? []).map((c) => [c.id, c.nombre]))
    return (id: string) => map.get(id) ?? ''
  }, [clientesQ.data])

  /**
   * ¿CONTESTÓ EL SERVIDOR LA BÚSQUEDA? De esto cuelgan las dos cosas de abajo.
   *
   * Un servidor anterior a este cambio descarta `?busca=` en silencio: trae el
   * período entero y resume el período entero. Ahí la pantalla tiene que seguir
   * filtrando y sumando como antes, avisando que es parcial, en vez de mostrar
   * el mes completo como si fuera el resultado de la búsqueda.
   */
  const servidorBusco = elServidorBusco(resumenQ.data, buscado)

  // El rango y el estado los resolvió la consulta. La búsqueda TAMBIÉN, cuando
  // el servidor la entiende: ahí las filas que llegaron ya son las que
  // coinciden y volver a filtrarlas acá escondería ventas, porque el servidor
  // busca además por RUT y razón social del receptor y este filtro no.
  const ventas = useMemo(() => {
    let list = [...data]
    const t = servidorBusco ? '' : q.trim().toLowerCase()
    if (t) {
      list = list.filter(
        (v) =>
          // Por el folio del papel y por el número interno, con o sin prefijo.
          buscaPorNumero(v, t) ||
          nombreCliente(v.clienteId).toLowerCase().includes(t) ||
          v.lineas.some((l) => l.descripcion.toLowerCase().includes(t)),
      )
    }
    return list.sort((a, b) => new Date(b.fecha).getTime() - new Date(a.fecha).getTime())
  }, [data, q, servidorBusco, nombreCliente])

  const resumen = useMemo(
    () =>
      cifrasDeVentas({
        resumen: resumenQ.data,
        cargadas: ventas,
        faltan,
        // El servidor busca con el mismo criterio, así que su resumen es el de
        // TODAS las que coinciden y ese es el número bueno. Solo si no entendió
        // la búsqueda se vuelve a sumar lo que se ve, avisando.
        busca: buscado,
      }),
    [resumenQ.data, ventas, faltan, buscado],
  )

  /** El aviso de abajo de las tarjetas, cuando los números no son del período. */
  const aviso = avisoDeCifras(resumen, data.length)

  const borradores = useMemo(() => data.filter((v) => v.estado === 'borrador').length, [data])

  /**
   * Muestra la fila al instante y después completa con el detalle real. El
   * listado no trae todo: `medioPago` sale de una consulta a tesorería y por eso
   * solo viene en `GET /ventas/:id`. Sin este refresco, el detalle mostraba la
   * fila del listado y el medio de pago nunca aparecía.
   */
  async function abrir(v: Venta) {
    setSel(v)
    setConfirmando(false)
    setConfirmandoEmision(false)
    try {
      const completa = await ventasApi.consultar(v.id)
      // Solo si el usuario sigue en la misma venta: si ya cerró o abrió otra,
      // pisarle el estado con una respuesta vieja es peor que no completar.
      setSel((actual) => (actual?.id === v.id ? completa : actual))
    } catch {
      /* el detalle ya está mostrando la fila del listado */
    }
  }

  /**
   * LA VENTA QUE PIDE OTRA PANTALLA (`/ventas?abrir=<id>`, ver
   * `lib/abrir-venta`). Se trae por su id y no se busca en el listado: el
   * fiado de un cliente apunta a boletas de cualquier mes, y el período que se
   * ve es "Hoy". El parámetro se saca al tiro, por eso la respuesta no se
   * descarta al limpiarlo; solo no pisa otra venta que se haya abierto entre
   * medio.
   */
  const [params, setParams] = useSearchParams()
  const pedida = ventaPedida(params)
  useEffect(() => {
    if (pedida === null) return
    setParams(sinElPedido(params), { replace: true })
    setConfirmando(false)
    setConfirmandoEmision(false)
    ventasApi
      .consultar(pedida)
      .then((v) => setSel((actual) => (actual === null || actual.id === v.id ? v : actual)))
      .catch(() => toast('No encontramos esa venta', 'error'))
    // Solo cuando cambia lo pedido: `params` cambia también al limpiarlo.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pedida])

  /** El listado y sus números de arriba salen de dos consultas: van juntas. */
  /**
   * EMITIR LA BOLETA DE UNA VENTA QUE QUEDÓ SIN BOLETA, con el reintento que ya
   * existía en el servidor. Si todavía no hay folios, el servidor lo dice con
   * qué cargar, y eso es lo que se muestra.
   */
  async function emitirLaBoleta(v: Venta) {
    setEmitiendoBoleta(true)
    try {
      await boletasApi.emitirSinBoleta([v.id])
      toast('Listo: la boleta sale en el próximo minuto.')
      setSel({ ...v, estadoSii: 'esperando', boletaSePuedeEmitir: false })
      recargar()
    } catch (e) {
      toast(e instanceof Error ? e.message : 'No se pudo emitir. Vuelve a intentarlo en un rato.', 'error')
    } finally {
      setEmitiendoBoleta(false)
    }
  }

  /**
   * EL PAPEL DE UNA VENTA YA HECHA. `copia` (lo normal) dice COPIA: es una
   * reimpresión. Sin copia, cuando el papel que tiene el cliente ya no sirve,
   * como después de volver a mandarla al SII con folio nuevo.
   */
  async function imprimirLaVenta(v: Venta, copia = true) {
    // El folio y el timbre se le preguntan a fiscal y no a la
    // venta: la venta recién recibe el folio cuando el SII
    // acepta el documento, y el documento lo tiene desde que se
    // emitió. `paraElPapel` espera a que cargue la imagen, que
    // si no sale en blanco.
    const papel =
      v.tipoDocumento !== 'ticket' ? await dteApi.paraElPapel(v.id, { intentos: 1 }) : null
    setTicket({
      ...cabeceraDelTicket(config),
      // La dirección del local donde se hizo la venta, aunque se reimprima desde otro.
      emisor: emisorDelLocal(emisorQ.data ?? null, localParaElPapel(local, v.sucursalId)),
      tipoDocumento: v.tipoDocumento,
      correlativo: v.correlativo,
      // El que la venta ya trae si fiscal no contestó: sin esto, el
      // papel decía "No válido como boleta" sobre una boleta con folio.
      folio: folioDelPapel(papel?.folio, v),
      tipoDte: papel?.tipoDte ?? null,
      fecha: v.fecha,
      lineas: v.lineas.map(lineaDelPapel),
      neto: v.totales.netoGravado,
      exento: v.totales.exento,
      iva: v.totales.iva,
      total: v.totales.total,
      // El ticket ya sabía imprimirlo; lo que faltaba era el dato.
      medioPago: medioDelPapel(v),
      // A quién se le fió: sin esto el fiado reimpreso no decía de quién es la deuda.
      clienteNombre: nombreCliente(v.clienteId) || null,
      timbrePng: papel?.timbrePng ?? null,
      // Es una reimpresión: dice COPIA, y con qué tarjeta se pagó
      // como el papel original.
      copia,
      detalleDelPago: detalleDelPagoDeLaVenta(v),
      // El QR de la consulta pública y, en la factura, a quién va.
      qrPng: papel?.qrPng ?? null,
      urlConsulta: papel?.urlConsulta ?? null,
      receptor: receptorDelPapel(
        v.tipoDocumento,
        v.receptor,
        (clientesQ.data ?? []).find((c) => c.id === v.clienteId),
      ),
    })
    imprimirTicket()
  }

  function recargar() {
    reload()
    resumenQ.reload()
  }

  async function emitirBorrador(v: Venta) {
    try {
      await ventasApi.emitir(v.id)
    } catch (e) {
      toast(e instanceof Error ? e.message : 'No se pudo emitir', 'error')
      return
    }
    // EMITIR ES COBRAR, igual que en Vender: antes la venta quedaba emitida y la
    // plata no entraba a ningún lado, sin aviso. Se anota como pendiente antes
    // de intentarlo, así un fallo queda a la vista en Caja y no se pierde.
    const cobro = cobroAlEmitirAhora(v, medioAlEmitir, new Date().toISOString())
    if (cobro === null) {
      toast(avisoDeEmision(v.tipoDocumento))
    } else {
      cobrosPendientes.anotar({
        ventaId: v.id,
        clienteId: v.clienteId,
        monto: v.totales.total,
        medioPago: cobro.medioPago,
        fecha: cobro.fecha,
        detalle: `${nombreDelDocumento(v.tipoDocumento)} de ${clp(v.totales.total)}`,
        claveIdempotencia: cobro.claveIdempotencia,
      })
      try {
        await cajaApi.registrarCobro(cobro)
        cobrosPendientes.resolver(v.id)
        toast(`${avisoDeEmision(v.tipoDocumento)} · ${clp(v.totales.total)} entraron a la caja`)
      } catch {
        toast('Venta emitida, pero el cobro no entró a la caja. Resuélvelo en Caja.', 'error')
      }
    }
    setSel(null)
    recargar()
  }

  async function anularBorrador(v: Venta) {
    if (!confirmando) {
      setConfirmando(true)
      return
    }
    try {
      await ventasApi.anular(v.id)
      toast('Borrador descartado')
      setSel(null)
      recargar()
    } catch (e) {
      toast(e instanceof Error ? e.message : 'No se pudo descartar', 'error')
    }
  }

  return (
    <div>
      <PageHeader
        title={`Mis ${t.venta.pluralMin}`}
        subtitle="Lo que vendiste, al día."
        action={
          // Un año de ventas en Excel es de quien ve el Resumen o Reportes, no
          // del perfil "Vender y cobrar" (el servidor lo exige, 19-10-2026).
          puedeBajarElExcel && <Button
            variant="ghost"
            disabled={ventas.length === 0 || bajando}
            onClick={async () => {
              // EL EXCEL CON GRÁFICOS (19-10-2026): lo arma el servidor con
              // TODAS las ventas de los días elegidos (no solo las cargadas en
              // pantalla): el resumen contra antes, por día, los medios de pago
              // y cada venta, con su gráfico al lado.
              setBajando(true)
              try {
                const { desde, hasta } = diasDe(rango, new Date(), finDelDia)
                await informesApi.ventasEnExcel(desde, hasta)
              } catch (e) {
                toast(e instanceof Error ? e.message : 'No se pudo bajar el Excel', 'error')
              } finally {
                setBajando(false)
              }
            }}
          >
            {bajando ? 'Armando el Excel...' : 'Bajar a Excel'}
          </Button>
        }
      />

      {loading && <EsqueletoDeTabla columnas={6} />}
      {error && <ErrorBox message={error} />}

      {data && (
        <>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div data-recorrido="ventas-filtros" data-ph-capture-attribute-elemento="ventas-filtros" className="flex rounded-lg bg-white p-0.5 shadow-[0_0_0_1px_var(--color-linea)]">
              {RANGOS.map((r) => (
                <button
                  key={r.id}
                  onClick={() => setRango(r.id)}
                  className={`rounded-lg px-3 py-1.5 text-sm transition ${
                    rango === r.id ? 'bg-bgsoft font-semibold text-tinta' : 'text-gris'
                  }`}
                >
                  {r.label}
                </button>
              ))}
            </div>
            {borradores > 0 && estado !== 'borrador' && (
              <button
                onClick={() => {
                  setEstado('borrador')
                  setRango('todo')
                }}
                // Con un acento apagado, un link de texto acá se leía como
                // texto muerto: se le da forma de chip para que se vea que
                // filtra al tocarlo.
                title="Ventas que se empezaron y no se cobraron"
                className="min-h-11 rounded-full border border-alertalinea bg-alertabg px-3 py-1 text-sm font-medium text-alerta transition hover:bg-alertabg"
              >
                Ver {borradores} {borradores === 1 ? 'borrador pendiente' : 'borradores pendientes'}
              </button>
            )}
          </div>

          {/* QUÉ ES UN BORRADOR, dicho al mirarlos. "Borrador" es palabra del
              sistema: el comerciante no sabía si eran ventas hechas, a medias o
              perdidas, ni qué tenía que hacer con ellas. */}
          {estado === 'borrador' && (
            <p className="mb-4 text-sm text-gris">
              Son ventas que se empezaron y no se cobraron. Abre una para cobrarla o descartarla.
            </p>
          )}

          {/* En el celular, tres columnas cortaban el monto ("$108.27"): lo vendido
              va a lo ancho y los otros dos, abajo. */}
          <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-3">
            <Metric label="Vendido" value={clp(resumen.monto)} className="col-span-2 md:col-span-1" />
            <Metric label="Documentos" value={String(resumen.cantidad)} />
            <Metric label="Venta promedio" value={clp(resumen.promedio)} />
          </div>
          {aviso !== null && (
            // Un número incompleto sin avisar es peor que no tenerlo: el que
            // cuadra el mes se lo lleva anotado y no cuadra nunca. Y el aviso
            // cuenta las CARGADAS, no las que coinciden con la búsqueda.
            <p className="-mt-2 mb-4 text-sm text-gris">{aviso}</p>
          )}

          <div data-recorrido="ventas-filtros" data-ph-capture-attribute-elemento="ventas-filtros" className="mb-3 flex flex-wrap items-center gap-2">
            <div className="min-w-[220px] flex-1">
              <Input
                placeholder="Buscar por N°, producto, cliente o RUT"
                value={q}
                onChange={(e) => setQ(e.target.value)}
              />
            </div>
            {/* El ancho va en un envoltorio: `Select` trae `w-full` y un `w-44` pasado
                por className perdía contra él, así que el filtro ocupaba un renglón
                entero también en pantalla grande. */}
            <div className="w-full sm:w-48">
              <Select value={estado} onChange={(e) => setEstado(e.target.value)}>
                <option value="todas">Todos los estados</option>
                <option value="emitida">Emitidas</option>
                <option value="borrador">Borradores</option>
                <option value="congelada">Aceptadas en el SII</option>
                <option value="anulada">Anuladas</option>
                <option value="rechazada">No aceptadas por el SII</option>
              </Select>
            </div>
            <div className="w-full sm:w-44">
              <Select value={medio} onChange={(e) => setMedio(e.target.value)} aria-label="Con qué se pagó">
                <option value="">Todos los pagos</option>
                {MEDIOS_DEL_FILTRO.map((m) => (
                  <option key={m.valor} value={m.valor}>
                    {m.nombre}
                  </option>
                ))}
              </Select>
            </div>
            {(personasQ.data ?? []).length > 1 && (
              <div className="w-full sm:w-48">
                <Select value={vendedorId} onChange={(e) => setVendedorId(e.target.value)} aria-label="Quién atendió">
                  <option value="">Todas las personas</option>
                  {(personasQ.data ?? []).map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.nombre?.trim() || u.username}
                    </option>
                  ))}
                </Select>
              </div>
            )}
          </div>
          {filtroSinEntender && (
            <p className="-mt-1 mb-3 text-sm text-alerta">
              Este filtro todavía no se aplicó: estás viendo todas las ventas del período. Recarga la página en un rato.
            </p>
          )}

          <Card>
            {ventas.length === 0 ? (
              <EmptyState message={mensajeSinVentas(buscado, t.venta.pluralMin, t.venta.min)} />
            ) : (
              <>
              {/* EN EL CELULAR, UNA TARJETA POR VENTA. La tabla se salía por la
                  derecha: el total y el estado quedaban fuera de la pantalla, que
                  es justo lo que se viene a mirar. */}
              <ul data-recorrido="ventas-lista" data-ph-capture-attribute-elemento="ventas-lista" className="divide-y divide-linea md:hidden">
                {ventas.map((v) => (
                  <li key={v.id}>
                    <button
                      type="button"
                      onClick={() => abrir(v)}
                      aria-label={`Ver el detalle de ${nombreDelDocumento(v.tipoDocumento)} ${numeroParaMostrar(v) || (v.estado === 'borrador' ? 'en borrador' : 'sin número')}`}
                      className="flex w-full items-start justify-between gap-3 px-4 py-3 text-left hover:bg-bgsoft focus-visible:bg-bgsoft focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-acento"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-baseline gap-x-2 text-xs text-gris">
                          <NumeroDeLaVenta venta={v} />
                          <span className="font-mono tabular-nums">{cuando(v.fecha)}</span>
                          {v.vendedor && <span>{v.vendedor}</span>}
                        </div>
                        <div className="mt-0.5 line-clamp-2 text-sm">{resumenLineas(v)}</div>
                        {v.tipoDocumento === 'factura' && (
                          <div className="truncate text-xs text-grisclaro">Factura · {nombreCliente(v.clienteId)}</div>
                        )}
                      </div>
                      <div className="flex shrink-0 flex-col items-end gap-1">
                        <span className="font-mono text-base font-medium tabular-nums">{clp(v.totales.total)}</span>
                        {(v.acreditado ?? 0) > 0 && (
                          <span className="text-xs text-error">devuelto {clp(v.acreditado ?? 0)}</span>
                        )}
                        <EstadoDeLaVenta venta={v} />
                      </div>
                    </button>
                  </li>
                ))}
              </ul>
              <div data-recorrido="ventas-lista" data-ph-capture-attribute-elemento="ventas-lista" className="hidden overflow-x-auto md:block">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-linea text-left text-xs font-medium text-gris">
                      <th className="px-4 py-2.5">N°</th>
                      <th className="px-4 py-2.5">Cuándo</th>
                      <th className="px-4 py-2.5">Qué llevó</th>
                      {/* Quién cobró se esconde bajo 1280 px: en la tablet, parada o acostada con el menú abierto, con él Estado quedaba fuera de la vista. */}
                      <th className="hidden px-4 py-2.5 xl:table-cell">Quién</th>
                      <th className="px-4 py-2.5 text-right">Total</th>
                      <th className="px-4 py-2.5">Estado</th>
                    </tr>
                  </thead>
                  <tbody>
                    {ventas.map((v) => (
                      <tr
                        key={v.id}
                        onClick={() => abrir(v)}
                        // La fila abre el detalle: con tabIndex y Enter/Espacio
                        // también se llega sin mouse.
                        tabIndex={0}
                        role="button"
                        aria-label={`Ver el detalle de ${nombreDelDocumento(v.tipoDocumento)} ${numeroParaMostrar(v) || (v.estado === 'borrador' ? 'en borrador' : 'sin número')}`}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault()
                            abrir(v)
                          }
                        }}
                        className="cursor-pointer border-b border-linea last:border-0 hover:bg-bgsoft focus:bg-bgsoft focus:outline-2 focus:outline-offset-[-2px] focus:outline-acento"
                      >
                        <td className="whitespace-nowrap px-4 py-2.5 text-gris">
                          <NumeroDeLaVenta venta={v} />
                        </td>
                        <td className="px-4 py-2.5 font-mono tabular-nums text-gris">{cuando(v.fecha)}</td>
                        <td className="max-w-[320px] px-4 py-2.5">
                          <div className="truncate">{resumenLineas(v)}</div>
                          {v.tipoDocumento === 'factura' && (
                            <div className="truncate text-xs text-grisclaro">
                              Factura · {nombreCliente(v.clienteId)}
                            </div>
                          )}
                        </td>
                        <td className="hidden px-4 py-2.5 text-gris xl:table-cell">{v.vendedor ?? ''}</td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                          {clp(v.totales.total)}
                          {(v.acreditado ?? 0) > 0 && (
                            // Sin esta marca, sumabas la columna y te daba de
                            // más: la venta figuraba entera aunque se hubiera
                            // devuelto.
                            <div className="text-xs font-normal text-error">
                              devuelto {clp(v.acreditado ?? 0)}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-2.5">
                          <EstadoDeLaVenta venta={v} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              </>
            )}
            {faltan > 0 && (
              // El listado ya no baja el historial entero: se trae de a tandas.
              // Sin este aviso, "no aparece mi venta de marzo" se lee como que
              // la venta se perdió.
              <div className="border-t border-linea px-4 py-3 text-center">
                <p className="mb-2 text-sm text-gris">
                  Se muestran {ventas.length} de {(pagina?.total ?? 0).toLocaleString('es-CL')}.
                </p>
                <Button variant="ghost" onClick={cargarMas} disabled={cargandoMas}>
                  {cargandoMas ? 'Trayendo...' : `Ver ${Math.min(faltan, POR_PAGINA)} más`}
                </Button>
              </div>
            )}
          </Card>
        </>
      )}

      <Modal
        open={!!sel}
        onClose={() => setSel(null)}
        title={
          sel
            ? `${nombreDelDocumento(sel.tipoDocumento)} ${numeroParaMostrar(sel) || (sel.estado === 'borrador' ? 'en borrador' : 'sin número')}`
            : ''
        }
      >
        {sel && (
          <div>
            <div className="mb-4 flex items-start justify-between">
              <div>
                <div className="font-medium">{nombreCliente(sel.clienteId) || 'Consumidor final'}</div>
                <div className="text-sm text-gris">
                  {fechaHora(sel.fecha)}
                  {sel.vendedor && ` · Atendió ${sel.vendedor}`}
                  {(sel.acreditado ?? 0) > 0 && ` · Devuelto ${clp(sel.acreditado ?? 0)}`}
                  {sel.medioPago && ` · Pagado con ${nombreMedioPago(sel.medioPago)}`}
                  {sel.formaPago === 'credito' && !sel.medioPago && ' · Fiado'}
                </div>
              </div>
              <EstadoDeLaVenta venta={sel} />
            </div>

            {(() => {
              const que = queHacerConLaBoleta(sel, user?.esAdmin ?? false)
              if (que === null) return null
              return (
                <div role="status" className="mb-4 rounded-lg border border-alertalinea bg-alertabg p-3">
                  <p className="text-sm text-tinta">{que.texto}</p>
                  {que.conBoton && (
                    <div className="mt-3 flex justify-end">
                      <Button onClick={() => void emitirLaBoleta(sel)} disabled={emitiendoBoleta}>
                        {emitiendoBoleta ? 'Emitiendo...' : 'Emitir la boleta ahora'}
                      </Button>
                    </div>
                  )}
                  {/* Trabada porque el SII no contestó el envío: el administrador lo revisa acá. */}
                  {sel.estadoSii === 'trabada' && user?.esAdmin && <RevisarEnvioDeLaVenta ventaId={sel.id} onResuelto={recargar} />}
                </div>
              )
            })()}

            {/* LA QUE EL SII NO ACEPTÓ: qué dijo y los tres caminos (punto 2). */}
            {sel.estado === 'rechazada' && (
              <BoletaNoAceptada
                key={sel.id}
                venta={sel}
                esAdmin={user?.esAdmin ?? false}
                alTerminar={() => {
                  setSel(null)
                  recargar()
                }}
                // Con folio nuevo, el papel que tiene el cliente ya no sirve: se ofrece el nuevo.
                alImprimir={async () => imprimirLaVenta(await ventasApi.consultar(sel.id).catch(() => sel), false)}
              />
            )}
            {sel.tipoDocumento !== 'ticket' && sePuedeAnular(sel.estado) && <ReenvioDeLaBoleta ventaId={sel.id} />}
            {/* LA FACTURA QUE SE LE MANDA AL CLIENTE: si le llegó, o qué falta. */}
            {sel.tipoDocumento === 'factura' && sel.estado !== 'borrador' && sel.estado !== 'rechazada' && (
              <EnvioAlCliente key={sel.id} ventaId={sel.id} aceptada={sel.estado === 'congelada'} esFactura />
            )}

            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-linea text-left text-xs font-medium text-gris">
                  <th className="py-2">Cant</th>
                  <th className="py-2">Detalle</th>
                  <th className="py-2 text-right">Subtotal</th>
                </tr>
              </thead>
              <tbody>
                {sel.lineas.map((l) => (
                  <tr key={l.id} className="border-b border-linea last:border-0">
                    <td className="whitespace-nowrap py-2 pr-2 font-mono tabular-nums text-gris">
                      {cantidad(l.cantidad, l.unidadMedida)}
                    </td>
                    <td className="py-2 pr-2">{l.descripcion}</td>
                    <td className="py-2 text-right font-mono tabular-nums">
                      {clp(totalLinea(l))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            <div className="mt-4 space-y-1 border-t border-linea pt-3 text-sm">
              <div className="flex justify-between text-gris">
                <span>Neto</span>
                <span className="font-mono tabular-nums">{clp(sel.totales.netoGravado)}</span>
              </div>
              <div className="flex justify-between text-gris">
                <span>IVA</span>
                <span className="font-mono tabular-nums">{clp(sel.totales.iva)}</span>
              </div>
              <div className="flex justify-between font-medium">
                <span>Total</span>
                <span className="font-mono tabular-nums">{clp(sel.totales.total)}</span>
              </div>
            </div>

            {sel.estado === 'borrador' && (
              <div className="mt-5 space-y-3">
                {/* Emitir ahora también cobra: se elige con qué pagó. El fiado no, que no mueve plata.
                    En su propia fila: pegado a "Descartar borrador" se leía como parte del mismo control. */}
                {seCobraAlEmitir(sel) && (
                  <label className="flex items-center justify-end gap-2 text-sm text-gris">
                    Pagó con
                    <Select
                      className="w-auto"
                      value={medioAlEmitir}
                      onChange={(e) => setMedioAlEmitir(e.target.value as MedioPago)}
                    >
                      {MEDIOS_AL_EMITIR_AHORA.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.label}
                        </option>
                      ))}
                    </Select>
                  </label>
                )}
                {(() => {
                  /* LA PREGUNTA VA ACÁ ADENTRO y no en un cuadro encima: dos
                     ventanas una sobre otra se cierran juntas con Esc. Es la misma
                     forma que ya usa Descartar, que pregunta en el mismo lugar. */
                  const pregunta = preguntaAntesDeEmitir(sel)
                  if (confirmandoEmision && pregunta !== null) {
                    return (
                      <div role="alert" className="rounded-lg border border-alertalinea bg-alertabg p-3">
                        <p className="text-sm font-medium text-tinta">{pregunta.titulo}</p>
                        <p className="mt-1 text-sm text-tinta">{pregunta.texto}</p>
                        <div className="mt-3 flex flex-wrap justify-end gap-2">
                          <Button variant="ghost" onClick={() => setConfirmandoEmision(false)}>
                            No, vuelvo
                          </Button>
                          <Button onClick={() => emitirBorrador(sel)}>{pregunta.boton}</Button>
                        </div>
                      </div>
                    )
                  }
                  if (confirmando) {
                    return (
                      <div role="alert" className="rounded-lg border border-errorlinea bg-errorbg p-3">
                        <p className="text-sm text-tinta">
                          ¿Descartar el borrador? Se borra y no se emite ni se cobra nada.
                        </p>
                        <div className="mt-3 flex flex-wrap justify-end gap-2">
                          <Button variant="ghost" onClick={() => setConfirmando(false)}>
                            No, vuelvo
                          </Button>
                          <Button variant="danger" onClick={() => anularBorrador(sel)}>
                            Sí, descartar
                          </Button>
                        </div>
                      </div>
                    )
                  }
                  return (
                    /* Descartar a un lado y Emitir al otro, con aire entre medio:
                       juntos, un dedo apurado tocaba el que no era. */
                    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-linea pt-3">
                      <Button variant="danger" onClick={() => anularBorrador(sel)}>
                        Descartar borrador
                      </Button>
                      <Button
                        onClick={() => {
                          // El de otro día se pregunta antes: sale con fecha de hoy.
                          if (pregunta !== null) setConfirmandoEmision(true)
                          else void emitirBorrador(sel)
                        }}
                      >
                        Emitir ahora
                      </Button>
                    </div>
                  )
                })()}
              </div>
            )}
            {sePuedeAnular(sel.estado) && (
              <div className="mt-5 flex justify-end">
                <Button variant="ghost" onClick={() => void imprimirLaVenta(sel)}>
                  Imprimir ticket
                </Button>
                {/* El PDF sirve para lo que el ticket térmico no: mandarlo por
                    WhatsApp o guardarlo. Lo genera Gestio, así que también sale
                    para el comprobante interno, que nunca va a tener DTE. */}
                <Button
                  variant="ghost"
                  onClick={async () => {
                    try {
                      await ventasApi.abrirComprobantePdf(sel.id)
                    } catch (e) {
                      toast(e instanceof Error ? e.message : 'No se pudo abrir el PDF', 'error')
                    }
                  }}
                >
                  Descargar PDF
                </Button>
              </div>
            )}
            {sePuedeAnular(sel.estado) && (
              <div className="mt-5 flex justify-end">
                <Button variant="ghost" onClick={() => navigate(`/notas-credito?venta=${sel.id}`)}>
                  Anular con nota de crédito
                </Button>
              </div>
            )}

            {/* QUIÉN TOCÓ ESTA VENTA. La bitácora se consulta por objeto, así
                que vive acá y no en una pantalla suelta: nadie entra a mirar la
                auditoría, se la mira cuando un documento no cuadra.

                Solo con el módulo, y eso lo decide el propio `Historial`. */}
            <Historial entidad={ENTIDADES.venta} objetoId={sel.id} />
          </div>
        )}
      </Modal>

      <Ticket datos={ticket} />
    </div>
  )
}

/** La pastilla del estado: si la boleta salió, espera, se trabó o quedó sin boleta (ver `lib/boleta-ante-el-sii`). */
function EstadoDeLaVenta({ venta }: { venta: Venta }) {
  const { texto, tono } = estadoDeLaVenta(venta)
  return <Badge tone={tono}>{texto}</Badge>
}

/**
 * EL NÚMERO DE LA VENTA, O QUE NO TIENE. Las anuladas y los borradores salían
 * con la columna vacía, y sin número no había cómo nombrarlas ("la de arriba
 * de la de las 12"). Un hueco además se lee como un dato que no cargó.
 */
function NumeroDeLaVenta({ venta }: { venta: Venta }) {
  // Suelto, sin el nombre del documento al lado: el interno dice "Interno N° 2".
  const numero = numeroSuelto(venta)
  if (numero) return <span className="font-mono tabular-nums">{numero}</span>
  return <span className="text-grisclaro">sin número</span>
}
