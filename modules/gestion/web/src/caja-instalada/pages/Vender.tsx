import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent as EventoDeTecla } from 'react'
import { Link } from 'react-router-dom'
import { cajaApi } from '../../api/caja'
import { cajaInstaladaApi, type VentaDeLaCaja } from '../../api/caja-instalada'
import { nuevaClaveDeIntento } from '../../api/clave-de-intento'
import { tokens } from '../../api/client'
import { clientesApi, type Cliente } from '../../api/clientes'
import { dteApi } from '../../api/dte'
import { emisorApi } from '../../api/emisor'
import { fiadoApi, type Deudores } from '../../api/fiado'
import { inventarioApi } from '../../api/inventario'
import { productosApi, type Producto } from '../../api/productos'
import { promocionesApi, type Promocion } from '../../api/promociones'
import { PedirClaveDeAdmin } from '../../components/PedirClaveDeAdmin'
import { PedirPeso } from '../../components/PedirPeso'
import { Ticket, imprimirTicket, type DatosTicket } from '../../components/Ticket'
import { Button, Modal } from '../../components/ui'
import { VentaSinPlanVigente } from '../../components/VentaSinPlanVigente'
import { mostradorApi } from '../../api/mostrador'
import { useAuth } from '../../lib/auth'
import { buscadorDe, camposDeProducto } from '../../lib/buscar'
import { cabeceraDelTicket } from '../../lib/datos-negocio'
import { emisorDelLocal, localParaElPapel } from '../../lib/direccion-del-local'
import { avisoDeApagadoDelCodigo, sinLosApagados } from '../../lib/donde-se-vende'
import { nombreDelDocumento } from '../../lib/estado-venta'
import { puedeFiar } from '../../lib/fiar-con-permiso'
import { clp, hora } from '../../lib/format'
import { ESPERA_DEL_FOLIO_AL_COBRAR, ESPERA_DEL_FOLIO_A_PEDIDO } from '../../lib/imprimir-al-cobrar'
import { usePuedeVender } from '../../lib/mi-plan'
import { puedeVerLaRuta } from '../../lib/permisos'
import { precioParaElCliente, SIN_PRECIOS_ESPECIALES } from '../../lib/precio-del-cliente'
import { exentoVenta, ivaVenta, lineaTotal, netoVenta } from '../../lib/precios'
import { rebajasDelCarrito } from '../../lib/promociones'
import {
  autorizacionParaLaVenta,
  descuentosSinAutorizar,
  marcarAutorizados,
  porcentajeDelDescuento,
  resumenDelDescuento,
} from '../../lib/rastro-del-cajero'
import { receptorDelPapel } from '../../lib/receptor-del-papel'
import { formatearRut } from '../../lib/rut'
import { useSucursal } from '../../lib/sucursal'
import { toast } from '../../lib/toast'
import { hayQuePreguntarElPeso } from '../../lib/unidades'
import { useFetch } from '../../lib/useFetch'
import { useRefrescar } from '../../lib/useRefrescar'
import { BuscadorDeCliente } from '../components/BuscadorDeCliente'
import { Cobrar, type LoQueSeCobra } from '../components/Cobrar'
import { ComprobanteProvisorio } from '../components/ComprobanteProvisorio'
import { Descuento } from '../components/Descuento'
import { Icono, TeclaDelAtajo } from '../components/iconos'
import { PromocionesActivas } from '../components/PromocionesActivas'
import { loQueFaltaParaLaPromo, rebajaPorPromo } from '../lib/promos-de-la-caja'
import {
  agregarPesado,
  agregarPresentacion,
  agregarProducto,
  apartar,
  cambiarCantidad,
  cantidadEnPalabras,
  conPromociones,
  esGranel,
  guardarCuenta,
  guardarEnEspera,
  leerCuenta,
  leerEnEspera,
  ponerDescuento,
  precioEnPantalla,
  unidadEnPantalla,
  quitar,
  resumenDeLaCuenta,
  retomar,
  type Renglon,
} from '../lib/carrito'
import {
  cambioTrasUnCorte,
  firmaDeLaVenta,
  guardarIntento,
  intentoParaCobrar,
  intentoTrasElError,
  leerIntento,
  lineasDeLaVenta,
  mensajeDelError,
  totalACobrar,
  ventaDeLaCaja,
  type DocumentoDeLaCaja,
  type IntentoDeCobro,
} from '../lib/cobro'
import { sinLaHoraDeMandar } from '../lib/cola'
import { colaDeVentas } from '../lib/cola-de-la-caja'
import { foliosDeLaCaja, useFoliosDeLaCaja } from '../lib/folios-de-la-caja'
import { avisoDeFoliosPropios, llevaFolioPropio, papelDeLaBoletaSinInternet, TIPO_DTE_BOLETA } from '../lib/folios-propios'
import type { FolioTomado } from '../lib/reserva-de-folios'
import { useContextoDeLaCaja } from '../lib/contexto'
import { parseEntrada, queEntro } from '../lib/escaneo'
import { loUltimo } from '../lib/lo-ultimo'
import { papelProvisorio, type RenglonDelPapel } from '../lib/papel-provisorio'
import { avisoDelDescuentoSinInternet, comoCobrar, trasElErrorAlMandar } from '../lib/sin-internet'
import { moverMarcado, TECLAS, teclaEnLaCuenta, type LoQueHaceEnLaCuenta } from '../lib/teclas'
import { alCobrar, vendeConLaCajaCerrada } from '../lib/turno'
import { preguntarAlServidor } from '../lib/en-linea'

let contador = 0
/** Un id para el renglón que no se junta con otro (una pesada, un six-pack). */
const idNuevo = () => `${Date.now().toString(36)}${(contador += 1)}`

/** La venta recién cobrada: lo que queda a la vista hasta pasar el producto siguiente. */
interface Cobrado {
  ventaId: string
  tipoDocumento: DocumentoDeLaCaja
  correlativo: number
  folio: number | null
  /** Se imprimió o no: sin folio la boleta no sale sola. */
  sinPapel: boolean
  vuelto: number | null
  /** Se cobró sin internet: está en la cola. Su papel es la boleta con folio propio o el comprobante provisorio. */
  porSubir: boolean
  /**
   * Se cobró sin internet y NO se pudo guardar en el computador (disco lleno):
   * vive solo en esta pestaña y se pierde si se cierra o se recarga (C5).
   */
  sinGuardar?: boolean
}

/**
 * Lo que se espera a que el servidor diga si la caja sigue abierta. Sin esto,
 * un servidor que no contesta dejaba el cobro en "Cobrando" para siempre; al
 * vencer se sigue como si no se hubiera podido preguntar.
 */
const ESPERA_DEL_TURNO_MS = 8_000

function conTope<T>(promesa: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolver, rechazar) => {
    const reloj = setTimeout(() => rechazar(new Error('sin respuesta')), ms)
    promesa.then(
      (v) => {
        clearTimeout(reloj)
        resolver(v)
      },
      (e) => {
        clearTimeout(reloj)
        rechazar(e)
      },
    )
  })
}

/**
 * VENDER (A1 del diseño): el buscador con el foco siempre puesto, la cuenta
 * al medio y el total con Cobrar a la derecha.
 *
 * El plan manda antes que la cuenta: con la prueba vencida el servidor
 * rechaza cada venta, así que se avisa antes de dejar armarla.
 */
export function Vender() {
  if (!usePuedeVender()) {
    return (
      <main className="min-h-0 flex-1 overflow-auto bg-bgsoft px-7 py-5">
        <VentaSinPlanVigente />
      </main>
    )
  }
  return <PuntoDeVenta />
}

function PuntoDeVenta() {
  const { user, config } = useAuth()
  const { enLinea } = useContextoDeLaCaja()
  const { local } = useSucursal()
  const negocio = tokens.tenant ?? ''
  const tope = config?.topeDescuentoManual ?? null
  const emiteConSii = (config?.modulosActivos ?? []).includes('fiscal')
  const conPromos = (config?.modulosActivos ?? []).includes('promociones')
  const fia = puedeFiar(user, config?.modulosActivos)

  // TODO LO QUE HACE FALTA PARA VENDER QUEDA EN EL COMPUTADOR (`lib/lo-ultimo`):
  // con internet se trae y se guarda; sin internet se vende con lo guardado.
  const productosQ = useFetch<Producto[]>(() => loUltimo('productos', () => productosApi.listar()))
  const apagadosQ = useFetch<string[]>(() => loUltimo('apagados', () => inventarioApi.apagadosAqui()))
  const promosQ = useFetch<Promocion[]>(
    () =>
      conPromos
        ? loUltimo('promociones', () => promocionesApi.vigentes().catch(() => promocionesApi.listar()))
        : Promise.resolve([]),
    [conPromos],
  )
  const clientesQ = useFetch<Cliente[]>(() => loUltimo('clientes', () => clientesApi.listar()))
  const deudoresQ = useFetch<Deudores>(
    () => (fia ? loUltimo('deudores', () => fiadoApi.deudores()) : Promise.resolve<Deudores>({ deudores: [], totalPorCobrar: 0 })),
    [fia],
  )
  const emisorQ = useFetch(() => loUltimo('emisor', () => emisorApi.get()).catch(() => null))
  // Si hay turno abierto en el local: sin él no se vende (ver `lib/turno`).
  // Sí o no, sin los datos del turno: el cajero sin el permiso de Caja también lo puede preguntar.
  // Sin internet vale lo último que se supo: si la caja estaba abierta al cortarse, se sigue vendiendo.
  const hayTurnoQ = useFetch<boolean | null>(() => loUltimo('hay-turno', () => cajaApi.hayTurnoAbierto()).catch(() => null))
  const cajaCerrada = vendeConLaCajaCerrada(hayTurnoQ.data)
  // Las boletas que esta caja puede imprimir sin internet (`lib/folios-propios`).
  const folios = useFoliosDeLaCaja()

  const [cuenta, setCuenta] = useState<Renglon[]>(() => leerCuenta(negocio))
  const cuentaRef = useRef(cuenta)
  cuentaRef.current = cuenta
  const [marcado, setMarcado] = useState<string | null>(() => cuenta[cuenta.length - 1]?.id ?? null)
  const [q, setQ] = useState('')
  const [sel, setSel] = useState(0)
  const [clienteId, setClienteId] = useState('')
  const [enEspera, setEnEspera] = useState(() => leerEnEspera(negocio))
  const [pidiendoPeso, setPidiendoPeso] = useState<Producto | null>(null)
  const [cobrando, setCobrando] = useState(false)
  const [enviando, setEnviando] = useState(false)
  const [errorDelCobro, setErrorDelCobro] = useState<string | null>(null)
  const [aAutorizar, setAAutorizar] = useState<Renglon[] | null>(null)
  const [descontando, setDescontando] = useState<string | null>(null)
  const [eligiendoCliente, setEligiendoCliente] = useState(false)
  const [viendoEspera, setViendoEspera] = useState(false)
  // El desplegable de promociones activas (17-11-2026).
  const [viendoPromos, setViendoPromos] = useState(false)
  const cerrarPromos = useCallback(() => setViendoPromos(false), [])
  const [cobrado, setCobrado] = useState<Cobrado | null>(null)
  const [ticket, setTicket] = useState<DatosTicket | null>(null)
  const ticketRef = useRef<DatosTicket | null>(null)
  // El papel de la venta sin internet. Va en lugar del ticket: los dos son `#ticket` para imprimir.
  const [provisorio, setProvisorio] = useState<RenglonDelPapel[] | null>(null)
  const provisorioRef = useRef<RenglonDelPapel[] | null>(null)
  const intentoRef = useRef<IntentoDeCobro | null>(null)
  const buscadorRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    intentoRef.current = leerIntento(negocio)
  }, [negocio])
  useEffect(() => guardarCuenta(negocio, cuenta), [negocio, cuenta])
  useEffect(() => guardarEnEspera(negocio, enEspera), [negocio, enEspera])

  // Los precios y las promos al día, sin recargar; mientras se cobra no se toca nada.
  useRefrescar(
    () => {
      productosQ.reload()
      promosQ.reload()
      // Si la abren o la cierran en otro equipo, Vender se entera sin recargar.
      hayTurnoQ.reload()
    },
    { activo: !cobrando },
  )

  // Lo apagado en este local no se vende acá.
  const activos = useMemo(
    () => sinLosApagados((productosQ.data ?? []).filter((p) => p.activo), apagadosQ.data ?? []),
    [productosQ.data, apagadosQ.data],
  )
  const porId = useMemo(() => new Map(activos.map((p) => [p.id, p])), [activos])
  const buscador = useMemo(() => buscadorDe(activos, camposDeProducto), [activos])
  const entrada = useMemo(() => parseEntrada(q), [q])
  const encontrados = useMemo(() => buscador.buscar(entrada.term, 6), [buscador, entrada.term])
  // La lista corta bajo el buscador solo con palabras: un código a medio pasar
  // por la pistola no tiene por qué abrir nada.
  const mostrarLista = entrada.term !== '' && !/^\d+$/.test(entrada.term) && encontrados.primeros.length > 0

  const categoriaDe = useMemo(() => {
    const mapa = new Map((productosQ.data ?? []).map((p) => [p.id, p.categoria ?? null]))
    return (id: string) => mapa.get(id)
  }, [productosQ.data])
  const promociones = useMemo(() => (promosQ.data ?? []).filter((p) => p.vigente), [promosQ.data])
  const rebajas = useMemo(
    () => (promociones.length === 0 ? [] : rebajasDelCarrito(promociones, cuenta, categoriaDe)),
    [cuenta, promociones, categoriaDe],
  )
  const cuentaConPromos = useMemo(() => conPromociones(cuenta, rebajas), [cuenta, rebajas])
  // Cuánto va rebajando cada promo, para marcar en el desplegable las que ya están en la cuenta.
  const rebajaPorNombre = useMemo(() => rebajaPorPromo(rebajas), [rebajas])
  const resumen = resumenDeLaCuenta(cuentaConPromos)
  const total = resumen.total

  const clientes = clientesQ.data ?? []
  const cliente = clientes.find((c) => c.id === clienteId && !c.esConsumidorFinal) ?? null
  const deudaDe = useCallback(
    (id: string) => Math.max((deudoresQ.data?.deudores ?? []).find((d) => d.clienteId === id)?.saldoDeudor ?? 0, 0),
    [deudoresQ.data],
  )

  const hayVentana =
    cobrando || aAutorizar !== null || descontando !== null || eligiendoCliente || viendoEspera || viendoPromos || pidiendoPeso !== null

  // EL BUSCADOR CON EL FOCO SIEMPRE: al cerrar cualquier ventana vuelve ahí, y
  // la pistola nunca escribe en el aire.
  useEffect(() => {
    if (!hayVentana) buscadorRef.current?.focus()
  }, [hayVentana])

  const precioPara = useCallback(
    (p: Producto, cantidad: number) => precioParaElCliente(p, cantidad, SIN_PRECIOS_ESPECIALES),
    [],
  )

  function sumar(r: { cuenta: Renglon[]; id: string }) {
    setCuenta(r.cuenta)
    setMarcado(r.id)
    setCobrado(null)
  }

  function procesarEntrada() {
    if (enviando) return
    const r = queEntro(
      q,
      activos,
      { formato: config?.formatoBalanza ?? null, prefijo: config?.prefijoBalanza === 1 ? 1 : 2 },
      encontrados.primeros,
      sel,
    )
    const ahora = cuentaRef.current
    setQ('')
    setSel(0)
    switch (r.tipo) {
      case 'nada':
        return
      case 'balanza':
        sumar(agregarPesado(ahora, r.producto, r.etiqueta, idNuevo))
        return
      case 'balanza-sin-producto':
        toast(
          avisoDeApagadoDelCodigo(productosQ.data ?? [], apagadosQ.data ?? [], r.codigo) ??
            `La balanza dice ${r.codigo} y no hay ningún producto con ese código.`,
          'error',
        )
        return
      case 'presentacion':
        sumar(
          agregarPresentacion(
            ahora,
            r.producto,
            {
              id: r.presentacion.id,
              nombre: r.presentacion.nombre,
              equivalencia: r.presentacion.equivalencia,
              precioDeVenta: r.presentacion.precioDeVenta,
            },
            r.cuantas,
            idNuevo,
          ),
        )
        return
      case 'producto':
        if (hayQuePreguntarElPeso(r.producto.unidad, r.dicha)) {
          setPidiendoPeso(r.producto)
          return
        }
        sumar(agregarProducto(ahora, r.producto, r.cantidad, (c) => precioPara(r.producto, c), idNuevo))
        return
      case 'no-encontrado': {
        // Sin el catálogo no se sabe si existe: decir "no está" haría que lo carguen de nuevo.
        if (productosQ.error) {
          toast('No hay conexión con el sistema: todavía no podemos buscar productos. Reintentando.', 'error')
          productosQ.reload()
          return
        }
        const apagado = avisoDeApagadoDelCodigo(productosQ.data ?? [], apagadosQ.data ?? [], r.termino)
        // Un código que no existe se puede crear ahí mismo, en Stock, si la persona tiene Stock.
        const crearlo =
          apagado === null && /^\d{4,}$/.test(r.termino) && puedeVerLaRuta(user, '/inventario', config?.modulosActivos)
            ? { texto: 'Crearlo en Stock', a: `/caja-instalada/stock?codigo=${encodeURIComponent(r.termino)}` }
            : undefined
        toast(apagado ?? `No encontramos «${r.termino}». Revisa el código o búscalo por su nombre.`, 'error', crearlo)
      }
    }
  }

  function alApretarEnElBuscador(e: EventoDeTecla<HTMLInputElement>) {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setSel((s) => Math.min(s + 1, Math.max(encontrados.primeros.length - 1, 0)))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setSel((s) => Math.max(s - 1, 0))
    } else if (e.key === 'Enter') {
      e.preventDefault()
      procesarEntrada()
    } else if (e.key === 'Escape') {
      setQ('')
      setSel(0)
    }
  }

  /**
   * COBRAR. El descuento a mano sobre el tope pide antes la clave de un
   * administrador, como en el mostrador; después se abre el cuadro.
   */
  function abrirCobro() {
    if (cuentaRef.current.length === 0 || enviando || cajaCerrada) return
    if (total <= 0) {
      toast('La cuenta quedó en $0: revisa los descuentos antes de cobrar.', 'error')
      return
    }
    const sinAutorizar = descuentosSinAutorizar(cuentaRef.current, tope)
    if (sinAutorizar.length > 0) {
      // La clave del administrador la revisa el servidor: sin internet no hay a quién preguntarle.
      if (!navigator.onLine) {
        toast(avisoDelDescuentoSinInternet(tope), 'error')
        return
      }
      setAAutorizar(sinAutorizar)
      return
    }
    setErrorDelCobro(null)
    setCobrando(true)
  }

  function cambiar(id: string, delta: 1 | -1) {
    setCuenta(
      cambiarCantidad(cuentaRef.current, id, delta, (productoId, cantidad) => {
        const p = porId.get(productoId)
        return p ? precioPara(p, cantidad) : null
      }),
    )
  }

  /** Las flechas, + y - y Supr sobre la línea marcada (`lib/teclas`). */
  function enLaCuenta(accion: Exclude<LoQueHaceEnLaCuenta, null>) {
    const marcadoAhora = ultimo
    if (accion === 'arriba' || accion === 'abajo') {
      setMarcado(moverMarcado(cuentaConPromos.map((r) => r.id), marcadoAhora?.id ?? null, accion))
      return
    }
    if (marcadoAhora === null) return
    if (accion === 'quitar') {
      setCuenta(quitar(cuentaRef.current, marcadoAhora.id))
      return
    }
    // Lo pesado no sube de a uno: su cantidad es la de la balanza.
    if (!esGranel(marcadoAhora)) cambiar(marcadoAhora.id, accion === 'uno-mas' ? 1 : -1)
  }

  function elegirDescuento() {
    if (ultimo === null) toast('Primero pasa un producto: el descuento va sobre el renglón marcado.', 'error')
    else setDescontando(ultimo.id)
  }

  /**
   * LA PROMO ELEGIDA EN EL DESPLEGABLE: entra a la cuenta lo que falta para
   * completarla (`loQueFaltaParaLaPromo`), al precio de siempre; la rebaja la
   * pone la cuenta sola, como si los hubieran pasado con la pistola.
   */
  function agregarLaPromo(promo: Promocion) {
    if (cajaCerrada) {
      toast('La caja está cerrada: ábrela para vender.', 'error')
      return
    }
    let c = cuentaRef.current
    let ultimoId: string | null = null
    for (const falta of loQueFaltaParaLaPromo(promo, c)) {
      const p = porId.get(falta.productoId)
      if (!p) {
        toast(`«${promo.nombre}» lleva un producto que no se vende en este local.`, 'error')
        return
      }
      const r = agregarProducto(c, p, falta.cantidad, (cant) => precioPara(p, cant), idNuevo)
      c = r.cuenta
      ultimoId = r.id
    }
    if (ultimoId !== null) sumar({ cuenta: c, id: ultimoId })
    setViendoPromos(false)
    toast(`«${promo.nombre}» quedó en la cuenta.`)
  }

  /** Un producto elegido de una promo de categoría ("cualquier lata, 3 por $3.000"). */
  function agregarDeLaPromo(productoId: string) {
    const p = porId.get(productoId)
    if (!p) return
    if (cajaCerrada) {
      toast('La caja está cerrada: ábrela para vender.', 'error')
      return
    }
    // Lo que se pesa pide el peso, igual que al pasarlo por el buscador.
    if (hayQuePreguntarElPeso(p.unidad, false)) {
      setViendoPromos(false)
      setPidiendoPeso(p)
      return
    }
    sumar(agregarProducto(cuentaRef.current, p, 1, (cant) => precioPara(p, cant), idNuevo))
  }

  // LAS TECLAS DE VENDER (`lib/teclas`): F12 cobra, F2 a F6 son los botones de
  // al lado, y con el buscador vacío las flechas, + y - y Supr van a la cuenta.
  // Lo que se teclee fuera de un campo va al buscador.
  const atajosRef = useRef({ abrirCobro, elegirDescuento, apretarEnEspera, reimprimir, enLaCuenta, q, hayCobrado: cobrado !== null, conPromos })
  atajosRef.current = { abrirCobro, elegirDescuento, apretarEnEspera, reimprimir, enLaCuenta, q, hayCobrado: cobrado !== null, conPromos }
  useEffect(() => {
    const alApretar = (e: KeyboardEvent) => {
      if (hayVentana) return
      const a = atajosRef.current
      const boton: Record<string, () => void> = {
        [TECLAS.cobrar]: a.abrirCobro,
        [TECLAS.cliente]: () => setEligiendoCliente(true),
        [TECLAS.descuento]: a.elegirDescuento,
        [TECLAS.enEspera]: a.apretarEnEspera,
        [TECLAS.promociones]: () => {
          if (a.conPromos) setViendoPromos(true)
        },
        [TECLAS.reimprimir]: () => {
          if (a.hayCobrado) a.reimprimir()
        },
      }
      if (boton[e.key] !== undefined) {
        e.preventDefault()
        boton[e.key]()
        return
      }
      const enUnCampo = e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement
      if (!enUnCampo || e.target === buscadorRef.current) {
        const accion = teclaEnLaCuenta(e.key, a.q === '')
        if (accion !== null) {
          e.preventDefault()
          a.enLaCuenta(accion)
          return
        }
      }
      if (!enUnCampo && e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) buscadorRef.current?.focus()
    }
    window.addEventListener('keydown', alApretar)
    return () => window.removeEventListener('keydown', alApretar)
  }, [hayVentana])

  /** El papel de la venta, con la foto de la cuenta: la cuenta se vacía enseguida. */
  function papelDeLaVenta(tipo: DocumentoDeLaCaja, correlativo: number | null, fecha: string, medio: LoQueSeCobra['medio'], paga: number | null): DatosTicket {
    return {
      ...cabeceraDelTicket(config),
      emisor: emisorDelLocal(emisorQ.data ?? null, localParaElPapel(local)),
      tipoDocumento: tipo,
      correlativo,
      folio: null,
      fecha,
      // Con la promo adentro: el servidor la aplica al documento, y el papel dice lo mismo.
      lineas: cuentaConPromos.map((r) => ({
        descripcion: r.descripcion,
        cantidad: r.cantidad,
        unidad: r.unidad,
        precioUnitario: r.precio,
        descuento: r.descuento + (r.redondeo ?? 0),
        total: lineaTotal(r),
      })),
      neto: netoVenta(cuentaConPromos),
      exento: exentoVenta(cuentaConPromos),
      iva: ivaVenta(cuentaConPromos),
      total,
      medioPago: medio,
      paga: medio === 'efectivo' ? (paga ?? totalACobrar(total, 'efectivo')) : null,
      clienteNombre: cliente?.nombre ?? null,
      receptor: receptorDelPapel(tipo, null, cliente),
    }
  }

  /**
   * EL PAPEL SALE CON SU FOLIO. El comprobante interno sale al tiro; la boleta
   * y la factura esperan el folio del SII unos segundos, porque sin folio el
   * papel no sirve como boleta. Si no llega, se ofrece imprimirla después.
   */
  async function imprimir(
    ventaId: string,
    tipo: DocumentoDeLaCaja,
    papel: DatosTicket,
    espera: { intentos: number; esperaMs: number } = ESPERA_DEL_FOLIO_AL_COBRAR,
  ) {
    if (tipo === 'ticket') {
      ticketRef.current = papel
      setProvisorio(null)
      setTicket(papel)
      imprimirTicket()
      return
    }
    const delSii = await dteApi.paraElPapel(ventaId, espera)
    if (delSii.folio == null) {
      ticketRef.current = papel
      setCobrado((c) => (c?.ventaId === ventaId ? { ...c, sinPapel: true } : c))
      toast(`El folio del SII está tardando. Imprime la ${nombreDelDocumento(tipo).toLowerCase()} con el botón cuando llegue.`, 'error')
      return
    }
    const conFolio = { ...papel, ...delSii }
    ticketRef.current = conFolio
    setProvisorio(null)
    setTicket(conFolio)
    setCobrado((c) => (c?.ventaId === ventaId ? { ...c, folio: delSii.folio, sinPapel: false } : c))
    imprimirTicket()
  }

  function reimprimir() {
    if (cobrado?.porSubir) {
      // La de sin internet se reimprime igual que salió: la boleta con su folio propio, o el provisorio.
      if (provisorioRef.current !== null) {
        setTicket(null)
        setProvisorio(provisorioRef.current)
      } else if (ticketRef.current !== null) {
        setProvisorio(null)
        setTicket(ticketRef.current)
      } else return
      imprimirTicket()
      return
    }
    const papel = ticketRef.current
    if (cobrado === null || papel === null) return
    if (cobrado.tipoDocumento === 'ticket' || papel.folio != null) {
      setProvisorio(null)
      setTicket(papel)
      imprimirTicket()
      return
    }
    void imprimir(cobrado.ventaId, cobrado.tipoDocumento, papel, ESPERA_DEL_FOLIO_A_PEDIDO)
  }

  /**
   * LA VENTA SIN INTERNET (30-10-2026): entera, con su clave y su hora, a la
   * cola del computador (`lib/cola`), y la caja sigue. Sube sola al volver la
   * conexión.
   *
   * EL PAPEL: si es boleta y a la caja le quedan folios propios, la boleta de
   * verdad con el siguiente folio, sin timbre (Res. Ex. 207) y con "Verifique
   * en www.sii.cl"; la venta sube con ese folio y el documento sale con él. El
   * folio queda anotado como usado ANTES de imprimir (`foliosDeLaCaja.tomar`),
   * para no repetirlo aunque se caiga el programa. Sin folios propios, el
   * comprobante provisorio de siempre.
   *
   * `puedeConFolio` es falso cuando la venta ya salió al servidor y no se supo
   * si llegó: allá pudo quedar con su propio folio.
   */
  async function guardarSinInternet(c: LoQueSeCobra, venta: VentaDeLaCaja, puedeConFolio: boolean) {
    // La misma venta guardada dos veces (el reintento) no gasta otro folio: sigue con el que tenía.
    const ya = colaDeVentas.guardada(venta.claveIdempotencia)
    let folio: FolioTomado | null = null
    if (ya !== undefined) {
      if (ya.venta.folio != null && ya.venta.dispositivoId) {
        folio = { folio: ya.venta.folio, tipoDte: TIPO_DTE_BOLETA, dispositivoId: ya.venta.dispositivoId }
      }
    } else if (
      puedeConFolio &&
      llevaFolioPropio({
        tipoDocumento: c.tipoDocumento,
        emiteConSii,
        afecta: cuentaRef.current.some((r) => r.tasaIva === '19'),
        conEmisor: Boolean(emisorQ.data?.rut && emisorQ.data.razonSocial),
        yaSeMando: false,
      })
    ) {
      // Si la base del computador falla, sin folio: el provisorio es seguro, un folio sin anotar no.
      folio = await foliosDeLaCaja.tomar().catch(() => null)
    }
    const conFolio: VentaDeLaCaja = folio ? { ...venta, folio: folio.folio, dispositivoId: folio.dispositivoId } : venta
    const aCobrar = totalACobrar(total, c.medio)
    const lineas = cuentaConPromos.map((r) => ({
      descripcion: r.descripcion,
      cantidad: r.cantidad,
      unidad: r.unidad,
      precioUnitario: r.precio,
      total: lineaTotal(r),
    }))
    await colaDeVentas.agregar({
      venta: sinLaHoraDeMandar(conFolio),
      vista: {
        total,
        aCobrar,
        medio: c.medio,
        tipoDocumento: c.tipoDocumento,
        cliente: cliente?.nombre ?? null,
        paga: c.paga,
        lineas,
        folio: folio?.folio ?? null,
      },
      negocio,
      sucursal: tokens.sucursal,
    })
    // La clave ya es de la cola: la próxima cuenta es otra venta, con la suya.
    intentoRef.current = null
    guardarIntento(negocio, null)
    const vuelto = c.medio === 'efectivo' && c.paga !== null && c.paga > aCobrar ? c.paga - aCobrar : null
    if (folio !== null) {
      const boleta = papelDeLaBoletaSinInternet(papelDeLaVenta('boleta', null, venta.hechaEn, c.medio, c.paga), folio.folio, folio.tipoDte)
      setCobrado({
        ventaId: venta.claveIdempotencia,
        tipoDocumento: 'boleta',
        correlativo: 0,
        folio: folio.folio,
        sinPapel: false,
        vuelto,
        porSubir: true,
        sinGuardar: !colaDeVentas.quedoEnElComputador(venta.claveIdempotencia),
      })
      setCuenta([])
      setMarcado(null)
      setClienteId('')
      setCobrando(false)
      setErrorDelCobro(null)
      provisorioRef.current = null
      ticketRef.current = boleta
      setProvisorio(null)
      setTicket(boleta)
      imprimirTicket()
      return
    }
    const cabecera = cabeceraDelTicket(config)
    const emisor = emisorQ.data ?? null
    const papel = papelProvisorio({
      negocio: {
        nombre: cabecera.negocio,
        razonSocial: emisor?.razonSocial ?? null,
        rut: emisor ? formatearRut(emisor.rut) : null,
        giro: emisor?.giro ?? null,
        direccion: emisor ? [emisor.direccionOrigen, emisor.comunaOrigen].filter(Boolean).join(', ') : cabecera.direccionNegocio,
        telefono: cabecera.telefonoNegocio,
      },
      emiteConSii,
      tipoDocumento: c.tipoDocumento,
      cuando: venta.hechaEn,
      lineas,
      total,
      medio: c.medio,
      aCobrar,
      paga: c.paga,
      cliente: cliente?.nombre ?? null,
    })
    setCobrado({
      ventaId: venta.claveIdempotencia,
      tipoDocumento: c.tipoDocumento,
      correlativo: 0,
      folio: null,
      sinPapel: false,
      vuelto,
      porSubir: true,
      sinGuardar: !colaDeVentas.quedoEnElComputador(venta.claveIdempotencia),
    })
    setCuenta([])
    setMarcado(null)
    setClienteId('')
    setCobrando(false)
    setErrorDelCobro(null)
    provisorioRef.current = papel
    setTicket(null)
    setProvisorio(papel)
    imprimirTicket()
  }

  /**
   * MANDA LA VENTA ENTERA. La clave es de la venta y no del intento: si se
   * corta, apretar de nuevo manda la misma y el servidor devuelve la que ya
   * hizo, sin otra boleta ni otro cobro. Sin internet, o si no se supo si
   * llegó, va a la cola con esa misma clave (ver `lib/sin-internet`).
   */
  async function cobrar(c: LoQueSeCobra) {
    if (enviando) return
    const ahora = cuentaRef.current
    const clienteDeLaVenta = cliente?.id ?? ''
    const firma = firmaDeLaVenta({
      tipoDocumento: c.tipoDocumento,
      clienteId: clienteDeLaVenta,
      fiado: c.medio === 'fiado',
      lineas: lineasDeLaVenta(ahora),
    })
    // Tras un corte sin respuesta, la misma cuenta va igual que se mandó: con otra clave sería otra venta (A13).
    const cambio = cambioTrasUnCorte(intentoRef.current, firma)
    if (cambio !== null) {
      setErrorDelCobro(cambio)
      return
    }
    const intento = intentoParaCobrar(intentoRef.current, firma, new Date(), () => nuevaClaveDeIntento('caja'))
    intentoRef.current = intento
    guardarIntento(negocio, intento)
    const laVenta = (): VentaDeLaCaja =>
      ventaDeLaCaja({
        intento,
        enviadaEn: new Date(),
        tipoDocumento: c.tipoDocumento,
        clienteId: clienteDeLaVenta,
        cuenta: ahora,
        total,
        medio: c.medio,
        autorizacionDescuentoId: autorizacionParaLaVenta(ahora, tope),
      })
    // #19: con red, antes de decidir se le pregunta al servidor con un pedido
    // corto y con tiempo límite. Si no contesta, se trabaja sin internet en vez
    // de mandar la venta y quedarse esperando.
    // Ya está enviando mientras pregunta: un segundo toque no arma otro cobro.
    setEnviando(true)
    const turnoAhora = navigator.onLine ? await preguntarAlServidor(() => cajaApi.hayTurnoAbierto()) : null
    const enLineaDeVerdad = turnoAhora !== null && turnoAhora.contesto
    const como = comoCobrar({ enLinea: enLineaDeVerdad, medio: c.medio, tipoDocumento: c.tipoDocumento })
    if (como.tipo === 'no') {
      setEnviando(false)
      setErrorDelCobro(como.aviso)
      return
    }
    setErrorDelCobro(null)
    try {
      if (como.tipo === 'guardar') {
        // Nunca salió al servidor si ningún intento anterior de esta venta se mandó: puede llevar folio propio.
        await guardarSinInternet(c, laVenta(), !intento.seMando)
        return
      }
      // La caja pudo cerrarse en otro equipo mientras se armaba la cuenta.
      // Lo que contestó recién, si contestó; si no, se pregunta de nuevo como antes.
      const turnoDelServidor =
        turnoAhora !== null && turnoAhora.contesto && turnoAhora.valor !== null
          ? turnoAhora.valor
          : await conTope(cajaApi.hayTurnoAbierto(), ESPERA_DEL_TURNO_MS).catch(() => null)
      const decision = alCobrar(hayTurnoQ.data, turnoDelServidor)
      if (!decision.sigue) {
        hayTurnoQ.setData(false)
        setCobrando(false)
        toast(decision.aviso, 'error')
        return
      }
      // Desde aquí no se sabe si llega: si se corta, esta venta ya no lleva folio propio.
      const mandado: IntentoDeCobro = { ...intento, seMando: true }
      intentoRef.current = mandado
      guardarIntento(negocio, mandado)
      const r = await cajaInstaladaApi.registrarVenta(laVenta())
      intentoRef.current = null
      guardarIntento(negocio, null)
      const aCobrar = totalACobrar(total, c.medio)
      const papel = papelDeLaVenta(c.tipoDocumento, r.correlativo, intento.hechaEn, c.medio, c.paga)
      setCobrado({
        ventaId: r.ventaId,
        tipoDocumento: c.tipoDocumento,
        correlativo: r.correlativo,
        folio: null,
        sinPapel: false,
        vuelto: c.medio === 'efectivo' && c.paga !== null && c.paga > aCobrar ? c.paga - aCobrar : null,
        porSubir: false,
      })
      setCuenta([])
      setMarcado(null)
      setClienteId('')
      setCobrando(false)
      if (r.yaExistia) toast('Esta venta ya estaba registrada: no se cobró dos veces.')
      void imprimir(r.ventaId, c.tipoDocumento, papel)
    } catch (e) {
      // No se supo si llegó: a la cola, con la misma clave. Si alcanzó a
      // quedar hecha, la subida la encuentra y no la duplica.
      if (trasElErrorAlMandar(e, c) === 'guardar') {
        await guardarSinInternet(c, laVenta(), false)
        return
      }
      if (intentoTrasElError(e) === 'olvidar') {
        intentoRef.current = null
        guardarIntento(negocio, null)
      }
      setErrorDelCobro(mensajeDelError(e, navigator.onLine))
    } finally {
      setEnviando(false)
    }
  }

  function apretarEnEspera() {
    if (enEspera.length > 0) {
      setViendoEspera(true)
      return
    }
    if (cuenta.length === 0) {
      toast('No hay nada que dejar en espera.', 'error')
      return
    }
    setEnEspera(apartar(enEspera, cuenta, idNuevo(), Date.now()))
    setCuenta([])
    setMarcado(null)
    toast('La cuenta quedó en espera. Atiende al siguiente.')
  }

  // Sin internet y con pocos folios propios, se avisa antes de que el papel cambie a provisorio.
  const avisoDeFolios = avisoDeFoliosPropios({ enLinea, emiteConSii, libres: folios.libres })

  const ultimo = cuentaConPromos.find((r) => r.id === marcado) ?? cuentaConPromos[cuentaConPromos.length - 1] ?? null
  const renglonADescontar = cuenta.find((r) => r.id === descontando) ?? null

  return (
    <main className="flex min-h-0 flex-1 gap-5 bg-bgsoft px-7 py-5">
      <div className="flex min-w-0 flex-1 flex-col gap-3">
        <div className="relative">
          <div className="flex h-[60px] shrink-0 items-center gap-3 rounded-xl border border-linea bg-white px-[18px] focus-within:border-acento">
            <span className="text-grisclaro">
              <Icono nombre="buscar" tam={22} />
            </span>
            <input
              ref={buscadorRef}
              value={q}
              onChange={(e) => {
                setQ(e.target.value)
                setSel(0)
              }}
              onKeyDown={alApretarEnElBuscador}
              // Con la caja cerrada no entra nada a la cuenta: la pistola no carga lo que no se puede cobrar.
              disabled={cajaCerrada}
              placeholder="Escanea o escribe el producto"
              aria-label="Escanea o escribe el producto"
              autoComplete="off"
              className="min-w-0 flex-1 bg-transparent text-[19px] placeholder:text-grisclaro outline-none!"
            />
            <span className="shrink-0 text-[13px] text-grisclaro">Cantidad delante: 3*</span>
          </div>
          {mostrarLista && (
            <ul className="absolute inset-x-0 z-20 mt-1 overflow-hidden rounded-xl border border-linea bg-white shadow-lg" role="listbox">
              {encontrados.primeros.map((p, i) => (
                <li key={p.id} role="option" aria-selected={i === sel}>
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onMouseEnter={() => setSel(i)}
                    onClick={() => {
                      setSel(i)
                      // Por clic entra el que se tocó, con la cantidad que se haya escrito delante.
                      const r = queEntro(q, [], { formato: null, prefijo: 2 }, [p], 0)
                      if (r.tipo === 'producto') {
                        setQ('')
                        if (hayQuePreguntarElPeso(p.unidad, r.dicha)) setPidiendoPeso(p)
                        else sumar(agregarProducto(cuentaRef.current, p, r.cantidad, (c) => precioPara(p, c), idNuevo))
                        buscadorRef.current?.focus()
                      }
                    }}
                    className={`flex w-full items-center justify-between gap-3 px-[18px] py-2.5 text-left ${i === sel ? 'bg-acento/10' : 'hover:bg-bgsoft'}`}
                  >
                    <span className="min-w-0">
                      <span className="block truncate text-[15px] font-semibold">{p.nombre}</span>
                      <span className="block truncate text-[13px] text-grisclaro">{p.categoria ?? p.codigo ?? ''}</span>
                    </span>
                    <span className="shrink-0 font-mono text-sm text-gris">{precioEnPantalla(clp(p.precio), p.unidad)}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        {cajaCerrada ? (
          <CajaCerrada puedeAbrirla={puedeVerLaRuta(user, '/caja', config?.modulosActivos)} lineas={cuenta.length} />
        ) : (
          <ListaDeLaCuenta
            cuenta={cuentaConPromos}
            marcado={ultimo?.id ?? null}
            cargando={productosQ.loading}
            errorDelCatalogo={productosQ.error}
            onReintentar={productosQ.reload}
            onMarcar={setMarcado}
            onCambiar={cambiar}
            onQuitar={(id) => {
              setCuenta(quitar(cuenta, id))
              buscadorRef.current?.focus()
            }}
          />
        )}
      </div>

      <aside className="flex w-[360px] shrink-0 flex-col gap-3">
        <div className="rounded-xl border border-linea bg-white px-6 py-[22px]">
          <div className="text-[15px] font-semibold text-gris">Total</div>
          <div className="mt-1.5 font-mono text-[52px] font-semibold leading-none tracking-[-0.03em]">{clp(total)}</div>
          <div className="mt-2 text-sm text-gris">
            {resumen.lineas === 1 ? '1 línea' : `${resumen.lineas} líneas`}
            {resumen.descuentos > 0 && ` · descuentos -${clp(resumen.descuentos)}`}
          </div>
        </div>
        <button
          type="button"
          onClick={abrirCobro}
          disabled={cuenta.length === 0 || enviando || cajaCerrada}
          className="inline-flex h-[68px] w-full items-center justify-center gap-2 rounded-[10px] bg-acento text-xl font-semibold text-white hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:brightness-100"
        >
          Cobrar <TeclaDelAtajo>{TECLAS.cobrar}</TeclaDelAtajo>
        </button>
        <div className="grid grid-cols-3 gap-2">
          <BotonDeAlLado onClick={() => setEligiendoCliente(true)} tecla={TECLAS.cliente} titulo={cliente ? `Cliente: ${cliente.nombre}` : undefined}>
            {cliente ? cliente.nombre.split(' ')[0] : 'Cliente'}
          </BotonDeAlLado>
          <BotonDeAlLado onClick={elegirDescuento} tecla={TECLAS.descuento}>
            Descuento
          </BotonDeAlLado>
          <BotonDeAlLado onClick={apretarEnEspera} tecla={TECLAS.enEspera}>
            {enEspera.length > 0 ? `En espera (${enEspera.length})` : 'En espera'}
          </BotonDeAlLado>
        </div>
        {/* Solo en el negocio que usa promociones (el módulo prendido). */}
        {conPromos && (
          <PromocionesActivas
            promos={promociones}
            productos={activos}
            cuenta={cuenta}
            rebajaPorNombre={rebajaPorNombre}
            abierto={viendoPromos}
            onAbrir={() => setViendoPromos(true)}
            onCerrar={cerrarPromos}
            onAgregarPromo={agregarLaPromo}
            onAgregarProducto={agregarDeLaPromo}
          />
        )}
        {avisoDeFolios !== null && <p className="text-[13px] leading-normal text-alerta">{avisoDeFolios}</p>}
        <div className="flex-1" />
        {cobrado !== null ? (
          <div className={`rounded-xl border px-5 py-4 ${cobrado.porSubir ? 'border-alertalinea bg-alertabg' : 'border-oklinea bg-okbg'}`}>
            {cobrado.porSubir ? (
              <div className="text-sm font-semibold text-alerta">
                {cobrado.folio !== null
                  ? `Cobrado sin internet · Boleta ${cobrado.folio}`
                  : `Cobrado sin internet · ${nombreDelDocumento(cobrado.tipoDocumento)} por emitir`}
                {cobrado.sinGuardar ? (
                  <span className="mt-0.5 block font-normal text-error">
                    No se pudo guardar en este computador (¿el disco está lleno?). No cierres ni recargues el programa
                    hasta que vuelva internet: si lo cierras, esta venta se pierde.
                  </span>
                ) : (
                  <span className="mt-0.5 block font-normal">Se sube sola al volver la conexión.</span>
                )}
              </div>
            ) : (
              <div className="text-sm font-semibold text-ok">
                Cobrado · {nombreDelDocumento(cobrado.tipoDocumento)} {cobrado.folio ?? cobrado.correlativo}
              </div>
            )}
            {cobrado.vuelto !== null && (
              <div className="mt-1 flex items-baseline justify-between">
                <span className={`text-[15px] font-semibold ${cobrado.porSubir ? 'text-alerta' : 'text-ok'}`}>Vuelto</span>
                <span className={`font-mono text-[28px] font-semibold ${cobrado.porSubir ? 'text-alerta' : 'text-ok'}`}>{clp(cobrado.vuelto)}</span>
              </div>
            )}
            <button type="button" onClick={reimprimir} className="mt-2 inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-acento">
              <Icono nombre="imprimir" tam={16} />
              {cobrado.sinPapel ? 'Imprimir cuando llegue el folio' : 'Imprimir de nuevo'}
              <span className="font-mono text-xs font-medium text-grisclaro">{TECLAS.reimprimir}</span>
            </button>
          </div>
        ) : (
          ultimo !== null && (
            <div className="text-[13px] leading-normal text-grisclaro">
              Última: {ultimo.descripcion} · {clp(lineaTotal(ultimo))}
            </div>
          )
        )}
      </aside>

      {cobrando && (
        <Cobrar
          total={total}
          enLinea={enLinea}
          emiteConSii={emiteConSii}
          boletasSinInternet={
            llevaFolioPropio({
              tipoDocumento: 'boleta',
              emiteConSii,
              afecta: cuenta.some((r) => r.tasaIva === '19'),
              conEmisor: Boolean(emisorQ.data?.rut && emisorQ.data.razonSocial),
              yaSeMando: false,
            })
              ? folios.libres
              : 0
          }
          puedeFiar={fia}
          clientes={clientes}
          clienteId={clienteId}
          onElegirCliente={setClienteId}
          deudaDe={deudaDe}
          enviando={enviando}
          error={errorDelCobro}
          onVolver={() => setCobrando(false)}
          onCobrar={(c) => void cobrar(c)}
        />
      )}

      {aAutorizar !== null && (
        <PedirClaveDeAdmin
          titulo="Este descuento pide la clave de un administrador"
          verbo="Autorizar y cobrar"
          onClose={() => setAAutorizar(null)}
          onConfirmar={async (clave) => {
            // Se autoriza el mayor % de la cuenta entera: el servidor revisa la venta contra una sola autorización.
            const r = resumenDelDescuento(aAutorizar, cuentaRef.current)
            const { autorizacionId } = await mostradorApi.autorizarDescuento({ clave, ...r })
            setCuenta((prev) => marcarAutorizados(prev, tope, r.porcentaje, autorizacionId))
            setAAutorizar(null)
            toast('Descuento autorizado')
            setErrorDelCobro(null)
            setCobrando(true)
          }}
        >
          <p>
            El descuento a mano pasa del {tope ?? 0}% que el cajero da solo. Pídele a quien administra que escriba su clave;
            queda anotado en la bitácora.
          </p>
          <ul className="mt-2 space-y-1">
            {aAutorizar.map((x) => (
              <li key={x.id} className="flex justify-between gap-3 text-tinta">
                <span className="min-w-0 truncate">{x.descripcion}</span>
                <span className="shrink-0 font-mono tabular-nums">
                  {clp(x.descuento)} ({porcentajeDelDescuento(x).toLocaleString('es-CL')}%)
                </span>
              </li>
            ))}
          </ul>
        </PedirClaveDeAdmin>
      )}

      {renglonADescontar !== null && (
        <Descuento
          renglon={renglonADescontar}
          tope={tope}
          onClose={() => setDescontando(null)}
          onAplicar={(pesos) => {
            setCuenta(ponerDescuento(cuenta, renglonADescontar.id, pesos))
            setDescontando(null)
          }}
        />
      )}

      {eligiendoCliente && (
        <Modal open onClose={() => setEligiendoCliente(false)} title="¿A quién le vendes?" sinPreguntarAlCerrar>
          <div className="space-y-4">
            <BuscadorDeCliente
              clientes={clientes}
              elegidoId={cliente?.id ?? ''}
              onElegir={(id) => {
                setClienteId(id)
                setEligiendoCliente(false)
              }}
              deudaDe={deudaDe}
              pregunta="Nombre, RUT o teléfono"
              autoFocus
            />
            <p className="text-sm text-gris">Sin cliente, la boleta va al Consumidor final. Para fiar o facturar hay que elegir uno.</p>
            <div className="flex justify-end gap-2">
              {cliente !== null && (
                <Button
                  variant="ghost"
                  onClick={() => {
                    setClienteId('')
                    setEligiendoCliente(false)
                  }}
                >
                  Vender sin cliente
                </Button>
              )}
              <Button variant="ghost" onClick={() => setEligiendoCliente(false)}>
                Volver
              </Button>
            </div>
          </div>
        </Modal>
      )}

      {viendoEspera && (
        <Modal open onClose={() => setViendoEspera(false)} title="Cuentas en espera" sinPreguntarAlCerrar>
          <div className="space-y-3">
            <ul className="divide-y divide-linea rounded-[10px] border border-linea">
              {enEspera.map((c) => (
                <li key={c.id} className="flex items-center justify-between gap-3 px-4 py-3">
                  <span className="min-w-0">
                    <span className="block text-[15px] font-semibold">
                      {c.renglones.length === 1 ? '1 línea' : `${c.renglones.length} líneas`} · {clp(resumenDeLaCuenta(c.renglones).total)}
                    </span>
                    <span className="block truncate text-[13px] text-grisclaro">
                      {hora(new Date(c.apartadaEn).toISOString())} · {c.renglones.map((r) => r.descripcion).join(', ')}
                    </span>
                  </span>
                  <Button
                    variant="ghost"
                    onClick={() => {
                      const r = retomar(enEspera, c.id, cuenta, idNuevo(), Date.now())
                      setEnEspera(r.enEspera)
                      setCuenta(r.cuenta)
                      setMarcado(r.cuenta[r.cuenta.length - 1]?.id ?? null)
                      setCobrado(null)
                      setViendoEspera(false)
                    }}
                  >
                    Retomar
                  </Button>
                </li>
              ))}
            </ul>
            {cuenta.length > 0 && <p className="text-sm text-gris">Al retomar, la cuenta que tienes ahora queda en espera en su lugar.</p>}
            <div className="flex justify-end gap-2">
              {cuenta.length > 0 && (
                <Button
                  variant="ghost"
                  onClick={() => {
                    setEnEspera(apartar(enEspera, cuenta, idNuevo(), Date.now()))
                    setCuenta([])
                    setMarcado(null)
                    setViendoEspera(false)
                  }}
                >
                  Dejar esta también en espera
                </Button>
              )}
              <Button variant="ghost" onClick={() => setViendoEspera(false)}>
                Volver
              </Button>
            </div>
          </div>
        </Modal>
      )}

      {pidiendoPeso !== null && (
        <PedirPeso
          nombre={pidiendoPeso.nombre}
          unidad={unidadEnPantalla(pidiendoPeso.unidad) || 'kg'}
          precio={precioPara(pidiendoPeso, 1)}
          onClose={() => setPidiendoPeso(null)}
          onAgregar={(cantidad) => {
            const p = pidiendoPeso
            setPidiendoPeso(null)
            sumar(agregarProducto(cuentaRef.current, p, cantidad, (c) => precioPara(p, c), idNuevo))
          }}
        />
      )}

      <Ticket datos={ticket} />
      <ComprobanteProvisorio renglones={provisorio} />
    </main>
  )
}

/** En vez de la cuenta, mientras no haya turno: primero se abre la caja. */
function CajaCerrada({ puedeAbrirla, lineas }: { puedeAbrirla: boolean; lineas: number }) {
  return (
    <div className="grid min-h-0 flex-1 place-items-center rounded-xl border border-linea bg-white px-6">
      <div className="max-w-sm text-center">
        <div className="text-xl font-semibold">La caja está cerrada</div>
        <p className="mt-1.5 text-[15px] leading-relaxed text-gris">
          {puedeAbrirla ? 'Ábrela para empezar a vender.' : 'Pídele a quien administra que la abra para empezar a vender.'}
          {lineas > 0 && ' La cuenta que tenías queda guardada.'}
        </p>
        {puedeAbrirla && (
          <Link
            to="/caja-instalada/caja"
            className="mt-5 inline-flex h-[52px] items-center rounded-[10px] bg-acento px-6 text-base font-semibold text-white hover:brightness-110"
          >
            Abrir la caja
          </Link>
        )}
      </div>
    </div>
  )
}

function BotonDeAlLado({ children, onClick, tecla, titulo }: { children: string; onClick: () => void; tecla: string; titulo?: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={titulo}
      className="flex h-[52px] min-w-0 flex-col items-center justify-center rounded-[10px] border border-linea bg-white px-2 text-sm font-semibold leading-tight text-tinta hover:bg-bgsoft"
    >
      <span className="max-w-full truncate">{children}</span>
      <span className="font-mono text-[11px] font-medium text-grisclaro">{tecla}</span>
    </button>
  )
}

const COLUMNAS = 'grid grid-cols-[minmax(0,1fr)_150px_96px_110px_40px] items-center gap-3 px-[18px]'

/** La cuenta (la lista de A1): producto, cantidad con − y +, precio, total y quitar. */
function ListaDeLaCuenta({
  cuenta,
  marcado,
  cargando,
  errorDelCatalogo,
  onReintentar,
  onMarcar,
  onCambiar,
  onQuitar,
}: {
  cuenta: Renglon[]
  marcado: string | null
  cargando: boolean
  errorDelCatalogo: string | null
  onReintentar: () => void
  onMarcar: (id: string) => void
  onCambiar: (id: string, delta: 1 | -1) => void
  onQuitar: (id: string) => void
}) {
  const marcadoRef = useRef<HTMLDivElement>(null)
  // El renglón que se acaba de tocar se trae a la vista: puede estar escondido abajo.
  useEffect(() => {
    marcadoRef.current?.scrollIntoView({ block: 'nearest' })
  }, [marcado, cuenta.length])

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-linea bg-white">
      <div className={`${COLUMNAS} h-10 shrink-0 border-b border-linea text-[13px] font-semibold text-grisclaro`}>
        <span>Producto</span>
        <span className="text-center">Cantidad</span>
        <span className="text-right">Precio</span>
        <span className="text-right">Total</span>
        <span />
      </div>
      {errorDelCatalogo && (
        <div className="flex items-center justify-between gap-3 border-b border-alertalinea bg-alertabg px-[18px] py-2 text-sm text-alerta">
          <span>No pudimos traer los productos: {errorDelCatalogo}</span>
          <button type="button" onClick={onReintentar} className="min-h-11 shrink-0 font-semibold">
            Reintentar
          </button>
        </div>
      )}
      <div className="min-h-0 flex-1 overflow-y-auto">
        {cuenta.length === 0 ? (
          <div className="grid h-full place-items-center px-6 text-center text-[15px] text-grisclaro">
            {cargando ? 'Trayendo los productos' : 'Escanea el primer producto o escribe su nombre.'}
          </div>
        ) : (
          cuenta.map((r) => {
            const esMarcado = r.id === marcado
            return (
              <div
                key={r.id}
                ref={esMarcado ? marcadoRef : undefined}
                onClick={() => onMarcar(r.id)}
                className={`${COLUMNAS} min-h-[54px] cursor-default border-b border-linea py-1.5 ${esMarcado ? 'bg-acento/10' : ''}`}
              >
                <div className="flex min-w-0 flex-col gap-px">
                  <span className="truncate text-[15px] font-semibold">{r.descripcion}</span>
                  {r.descuento > 0 ? (
                    <span className="text-[13px] font-semibold text-ok">Descuento -{clp(r.descuento)}</span>
                  ) : (
                    r.categoria && <span className="truncate text-[13px] text-grisclaro">{r.categoria}</span>
                  )}
                </div>
                <div className="flex justify-center">
                  {esGranel(r) ? (
                    <span className="font-mono text-[15px] font-medium">{cantidadEnPalabras(r)}</span>
                  ) : (
                    <div className="inline-flex items-center gap-2.5">
                      <BotonChico etiqueta="Uno menos" onClick={() => onCambiar(r.id, -1)} icono="menos" />
                      <span className="min-w-[14px] text-center font-mono text-[15px] font-medium">{cantidadEnPalabras(r)}</span>
                      <BotonChico etiqueta="Uno más" onClick={() => onCambiar(r.id, 1)} icono="mas" />
                    </div>
                  )}
                </div>
                <span className="text-right font-mono text-sm text-gris">{precioEnPantalla(clp(r.precio), r.unidad)}</span>
                <span className="text-right font-mono text-[15px] font-semibold">{clp(lineaTotal(r))}</span>
                <button
                  type="button"
                  aria-label={`Quitar ${r.descripcion}`}
                  onClick={(e) => {
                    e.stopPropagation()
                    onQuitar(r.id)
                  }}
                  className="grid h-8 w-8 place-items-center rounded-lg text-grisclaro hover:bg-bgsoft hover:text-tinta"
                >
                  <Icono nombre="quitar" tam={16} />
                </button>
              </div>
            )
          })
        )}
      </div>
    </div>
  )
}

function BotonChico({ etiqueta, onClick, icono }: { etiqueta: string; onClick: () => void; icono: 'menos' | 'mas' }) {
  return (
    <button
      type="button"
      aria-label={etiqueta}
      onClick={(e) => {
        e.stopPropagation()
        onClick()
      }}
      className="grid h-8 w-8 place-items-center rounded-lg border border-linea bg-white text-gris hover:bg-bgsoft"
    >
      <Icono nombre={icono} tam={14} />
    </button>
  )
}
