import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { nuevaClaveDeIntento } from '../api/clave-de-intento'
import { SinConexionError } from '../api/errores'
import { detalleDelError } from '../api/error-con-detalle'
import { Link, useNavigate } from 'react-router-dom'
import { productosApi, type Producto } from '../api/productos'
import { inventarioApi } from '../api/inventario'
import { avisoDeApagadoDelCodigo, sinLosApagados } from '../lib/donde-se-vende'
import { clientesApi, type Cliente } from '../api/clientes'
import { ventasApi, type LineaVenta, type Venta } from '../api/ventas'
import { cajaApi, cajaPreferida, type Cuenta, type DestinoPorMedio } from '../api/caja'
import { useFetch } from '../lib/useFetch'
import { useRefrescar } from '../lib/useRefrescar'
import { clp } from '../lib/format'
import { exentoVenta, ivaVenta, lineaTotal, netoVenta, totalVenta } from '../lib/precios'
import { receptorDelPapel } from '../lib/receptor-del-papel'
import { toast } from '../lib/toast'
import { esCodigoDeBarras, formasDelCodigo } from '../lib/codigo-barras'
import { diferenciaDeRedondeo, redondearAEfectivo, vueltoEnEfectivo } from '../lib/efectivo'
import { type EtiquetaDeBalanza, leerEtiquetaDeBalanza, renglonDeEtiqueta } from '../lib/balanza'
import { hayQuePreguntarElPeso, renglonEnUnidadAlternativa, sePesaOMide } from '../lib/unidades'
import { cuantasPresentaciones, presentacionDelCodigo, presentacionesParaVender, renglonDePresentacion } from '../lib/presentaciones'
import { conCascoSiHayEnvases, envaseAlCambiar, renglonDelEnvase, sinSuEnvase } from '../lib/envase-retornable'
import { EsUnaPresentacion } from '../components/EsUnaPresentacion'
import { PedirPeso } from '../components/PedirPeso'
import {
  loQueFalta,
  MEDIOS_DEL_PAGO_EN_PARTES,
  nombreDelMedio,
  pagoEnPartes,
  textoDelPagoEnPartes,
  efectivoDelPago,
  lasPartesSuman,
  repartirDeNuevo,
  totalParaRepartir,
  type ParteDelPago,
} from '../lib/pago-mixto'
import { PedirClaveDeAdmin } from '../components/PedirClaveDeAdmin'
import { autorizarVenderSinBoleta, CODIGO_INTERNO_SIN_AUTORIZAR, pideClaveParaVenderSinBoleta } from '../lib/vender-sin-boleta'
import { mostradorApi } from '../api/mostrador'
import {
  autorizacionParaLaVenta,
  descuentosSinAutorizar,
  marcarAutorizados,
  olvidarAutorizaciones,
  pasaElTope as pasaElTopeDelDescuento,
  porcentajeDelDescuento,
  resumenDelDescuento,
} from '../lib/rastro-del-cajero'
import {
  ESPERA_DEL_FOLIO_AL_COBRAR,
  ESPERA_DEL_FOLIO_A_PEDIDO,
  guardarImprimirAlCobrar,
  imprimirAlCobrarGuardado,
  papelConElFolio,
  salePapelAhora,
} from '../lib/imprimir-al-cobrar'
import { categoriasDe, productosDeCategoria } from '../lib/categorias'
import { avisoDeLosQueNoSeVen, buscadorDe, camposDeProducto } from '../lib/buscar'
import { precioPorCantidad } from '../lib/precios'
import { avisoDePreciosAlDia, preciosAlDia, RELEER_CATALOGO_ANTES_DE_COBRAR_MS } from '../lib/precios-al-dia'
import { ABRIR_LA_CAJA_DESDE_VENDER } from '../lib/volver-a-vender'
import {
  CODIGO_CAJA_CERRADA_AL_VENDER,
  hayQuePreguntarPorLaCajaCerrada,
  seCerroLaCajaAlCobrar,
} from '../lib/turno-al-cobrar'
import { CajaCerradaAlCobrar } from '../components/CajaCerradaAlCobrar'
import { promocionesApi, type Promocion } from '../api/promociones'
import { promosQueReemplazaElDescuento, rebajasDelCarrito } from '../lib/promociones'
import { revisarTotalDelServidor } from '../lib/total-del-servidor'
import { fiadoApi, type Deudores } from '../api/fiado'
import { preciosClienteApi } from '../api/precios-cliente'
import {
  precioAlCambiarDeCliente,
  precioParaElCliente,
  preciosEspeciales,
} from '../lib/precio-del-cliente'
import { avisoDeDatosDeFactura } from '../lib/datos-de-factura'
import { cabeceraDelTicket } from '../lib/datos-negocio'
import { useAuth } from '../lib/auth'
import { puedeVerLaRuta } from '../lib/permisos'
import { puedePreguntarElTurnoDeCaja } from '../lib/tarjetas-del-resumen'
import { grillaDeMedios, medioSinFiado, mediosQuePuedeUsar, puedeFiar } from '../lib/fiar-con-permiso'
import { RenglonDeCuenta } from '../components/cuenta/RenglonDeCuenta'
import { UltimasVentasDeHoy } from '../components/cuenta/UltimasVentasDeHoy'
import { enfocarBuscadorTrasAgregar } from '../lib/foco-tactil'
import { cobrosPendientes } from '../lib/cobros-pendientes'
import { pendientesAntesDeEmitir } from '../lib/pendiente-antes-de-emitir'
import { guardarCarrito, leerCarrito } from '../lib/carrito-guardado'
import { AVISO_CUENTA_VACIADA, avisoDeNoSePudo, deshacerVaciado, type CuentaVaciada } from '../lib/deshacer-vaciar'
import { esRechazoDelServidor, firmaDelCobro, guardarIntento, intentoParaCobrar, intentoTrasCambiarLaCuenta, leerIntento, olvidarIntento } from '../lib/intento-de-cobro'
import { Button, CampoCantidad, CampoPesos, Card, Field, Input, Loading, Modal, PageHeader, Select } from '../components/ui'
import { NuevoClienteModal } from '../components/NuevoClienteModal'
import { CobrosPendientes } from '../components/CobrosPendientes'
import { ConsultarPrecio } from '../components/ConsultarPrecio'
import { AvisoConsolidado } from '../components/SelectorSucursal'
import { Ticket, imprimirTicket, type DatosTicket } from '../components/Ticket'
import { folioDelPapel, lineaDelPapel, medioDelPapel } from '../lib/papel-tributario'
import { nombreSinCortes, nombreYFormato } from '../lib/nombre-de-producto'
import { aNombreDeQuien, avisosDeFolios, cobroQueSeOfrece, documentoAlCambiarLaEmision, documentoPorDefecto, ventaSinIva, type DocumentoDeVenta } from '../lib/documento-de-venta'
import { preparacionFiscalApi } from '../api/preparacion-fiscal'
import { COBRAR_SE_VE_ENTERO, barraDeLaCuenta, cobrarALaVista } from '../lib/barra-de-la-cuenta'
import { ATRIBUTO_PISTOLA_AL_BUSCADOR, usePistolaAlBuscador } from '../lib/usePistolaAlBuscador'
import { hayQueCompactar, renglonAbierto } from '../lib/renglones-compactos'
import { ofrecerVenderSinCodigo } from '../lib/mostrador-tactil'
import { emisorApi, type Emisor } from '../api/emisor'
import { dteApi, type DocumentoParaElPapel } from '../api/dte'
import { useTerminos } from '../lib/terminologia'
import { numeroSuelto } from '../lib/numero-de-documento'
import { pistaParaEmitirBoletas, QUEDA_ANOTADA_IGUAL } from '../lib/pista-de-boletas'
import { formatearRut } from '../lib/rut'
import type { CobroEnMaquina } from '../api/cobro-integrado'
import { useSucursal } from '../lib/sucursal'
import { emisorDelLocal, localParaElPapel } from '../lib/direccion-del-local'
import { hayQueElegirLocal, MENSAJE_ELEGIR_LOCAL } from '../lib/local-para-operar'
import { useCobroEnMaquina, type MotivoDeVolver } from '../lib/useCobroEnMaquina'
import { avisoConElMedioReal, textoDelPago } from '../lib/cobro-en-maquina'
import { detalleDelPagoDeLaVenta } from '../lib/ticket-de-venta'
import { medioAlCambiarLaMaquina, mediosDelMostrador, tarjetaCobraAlTocar, type FormaDeCobro } from '../lib/forma-de-cobro'
import { PantallaDeCobro } from '../components/PantallaDeCobro'
import { MaquinaDelEquipo } from '../components/MaquinaDelEquipo'
import { usePuedeVender } from '../lib/mi-plan'
import { VentaSinPlanVigente } from '../components/VentaSinPlanVigente'
import { OfertaDelRecorrido } from '../components/recorrido/OfertaDelRecorrido'
import { buscadorTrasCancelarAlta } from '../lib/cerrar-alta-del-mostrador'
import {
  capturar,
  capturarAgregado,
  capturarEmision,
  capturarNoEncontrado,
  medidorDeTecleo,
  useSeguimientoDeVenta,
  type ViaDeAgregado,
} from '../lib/analitica'

/**
 * Renglón del carrito. NO guarda el `Producto` entero a propósito: el mostrador
 * también tiene que poder cobrar algo que no está en el catálogo ("ponme esto
 * en $2.000"), y el backend ya lo acepta — `productoId` es opcional y null
 * significa renglón libre.
 */
interface Item {
  /** Id local del renglón: el del producto, o uno propio si es línea libre. */
  id: string
  /** null = no está en el catálogo. */
  productoId: string | null
  descripcion: string
  /** Precio de góndola, IVA incluido. */
  precio: number
  tasaIva: '19' | '0'
  cantidad: number
  /** Rebaja A MANO en pesos sobre la línea completa (con IVA incluido). */
  descuento: number
  /**
   * Lo que sobra del redondeo del precio: el six-pack de $5.990 son 6 a $999 y
   * sobran $4, la etiqueta de la balanza con precio, la palta de a una. Se
   * resta del renglón como el descuento, pero va aparte: no es una rebaja a
   * mano, así que no le quita la promo ni cuenta para el tope.
   */
  redondeo?: number
  /** 'un', 'kg', 'lt'... Lo que se vende por peso admite cantidad decimal. */
  unidad: string
  /** El mayor % de descuento a mano que un administrador ya autorizó (ver `lib/rastro-del-cajero`). */
  porcentajeAutorizado?: number
  /** La autorización del servidor que lo cubre, la que va con la venta. */
  autorizacionId?: string
  /**
   * El six-pack o la caja que se vendió (ver `lib/presentaciones`). La
   * cantidad sigue en unidades base; lo que no divide exacto va en `redondeo`.
   */
  presentacion?: { id: string; nombre: string; equivalencia: number; precioDeVenta: number }
  /** Solo el renglón del casco: el de la bebida que acompaña (ver `lib/envase-retornable`). */
  envaseDe?: string
}

let contadorLibre = 0

/** Una clave por intento de cobro. Ver `api/clave-de-intento`. */
const nuevaClaveDeCobro = () => nuevaClaveDeIntento('pos')

/** Cómo se llama cada tipo de documento en la pantalla y en los avisos. */
function nombreDocumento(tipo: 'boleta' | 'factura' | 'ticket'): string {
  if (tipo === 'factura') return 'Factura'
  // Nunca "Boleta": el comprobante interno no es un documento tributario, y
  // llamarlo así en el aviso de cobro es justo donde el comerciante se confunde.
  if (tipo === 'ticket') return 'Comprobante interno'
  return 'Boleta'
}

/**
 * Interpreta "6*cristal", "6 cristal", "1,5 queso" o "cristal" → cantidad +
 * término. Un código de barras puro (solo dígitos) NO se interpreta como
 * cantidad.
 *
 * Acepta coma decimal además de punto: en Chile se escribe "1,5 kg", y forzar
 * el punto era pedirle al cajero que escriba distinto a como habla.
 */
/**
 * Todos los códigos con los que se encuentra un producto, en minúscula.
 *
 * La misma mercadería convive en góndola con más de un envase, y cada uno trae
 * su código. Buscar solo por el principal dejaba al cajero sin encontrar algo
 * que el almacén sí vende, y la salida era cargarlo de nuevo: dos fichas para
 * lo mismo, con el stock partido.
 */
function codigosDe(p: Producto): string[] {
  // Con su gemelo: el UPC-A de 12 y su EAN-13 con cero adelante son el mismo
  // código, y la pistola manda uno u otro (ver `formasDelCodigo`).
  return [p.codigo ?? '', ...(p.codigosAlternativos ?? [])]
    .filter((c) => c !== '')
    .flatMap(formasDelCodigo)
}

/** `dicha`: si el cajero escribió la cantidad ("0,5 queso"); si no, lo que se pesa se pregunta. */
function parseEntrada(raw: string): { qty: number; term: string; dicha: boolean } {
  const t = raw.trim()
  const numero = '(\\d+(?:[.,]\\d+)?)'
  const m =
    t.match(new RegExp(`^${numero}\\s*\\*\\s*(.+)$`)) ??
    t.match(new RegExp(`^${numero}\\s+(\\D.*)$`))
  if (m) {
    const qty = parseFloat(m[1].replace(',', '.'))
    return { qty: qty > 0 ? qty : 1, term: m[2].trim(), dicha: qty > 0 }
  }
  return { qty: 1, term: t, dicha: false }
}

/**
 * La caja está cerrada pero se puede vender igual: frenar la fila del
 * mostrador por un trámite sería peor que un arqueo con hoyo. El aviso existe
 * para que el hoyo no sea una sorpresa a las nueve de la noche.
 */
function AvisoCajaCerrada({
  cuentas,
  abiertaQ,
}: {
  cuentas: Cuenta[]
  /** `hay-turno`, preguntado por Vender: lo usa también para avisar antes de cobrar. */
  abiertaQ: { loading: boolean; error: string | null; data: boolean | null }
}) {
  const { user, config } = useAuth()
  const cuentaCaja = cajaPreferida(cuentas)
  /**
   * El turno es del LOCAL: si hay uno abierto en otra caja, la caja NO está
   * cerrada y avisar que lo está manda al mostrador a abrir otra que el
   * servidor va a rechazar.
   *
   * SE PREGUNTA POR `hay-turno` Y NO POR EL TURNO ENTERO. El que atiende suele
   * tener Ventas y no Caja, así que el turno entero le contestaba 403, el aviso
   * no se enteraba y quedaba puesto todo el día aunque el dueño hubiera abierto
   * la caja a las ocho de la mañana. Un cartel que miente todos los días deja
   * de leerse, y el día que la caja de verdad está cerrada nadie lo mira.
   */
  // Mientras no se sepa, no se afirma nada: `error` incluye el caso del
  // servidor viejo, que todavía no conoce la ruta.
  if (!cuentaCaja || abiertaQ.loading || abiertaQ.error !== null || abiertaQ.data !== false) return null
  const puedeAbrirla = puedeVerLaRuta(user, '/caja', config?.modulosActivos)
  return (
    <div className="mb-4 flex items-center justify-between rounded-lg border border-alertalinea bg-alertabg px-4 py-1 text-sm text-alerta lg:[@media(max-height:720px)]:mb-2">
      <span>La caja está cerrada: puedes vender igual, pero lo que entre no va al cuadre.</span>
      {/* El atajo solo para el que puede entrar a Caja: al cajero le ofrecía
          una puerta que le contesta "no tienes acceso". */}
      {puedeAbrirla && (
        <Link to={ABRIR_LA_CAJA_DESDE_VENDER} className="ml-4 inline-flex min-h-11 shrink-0 items-center px-2 font-medium text-acento hover:underline">
          Abrir la caja
        </Link>
      )}
    </div>
  )
}

/**
 * EL PLAN MANDA ANTES QUE EL CARRO (PRD del onboarding, O2-RF10).
 *
 * Con la prueba vencida o el negocio suspendido el backend rechaza cada venta.
 * En vez de dejar armar una cuenta que va a chocar al cobrar, el mostrador
 * muestra el aviso. Mientras el plan no se sabe se vende como siempre: el que
 * bloquea de verdad es el backend.
 */
export function POS() {
  if (!usePuedeVender()) return <VentaSinPlanVigente />
  return <PuntoDeVenta />
}

function PuntoDeVenta() {
  // Arriba de todo porque decide QUÉ SE PIDE: la lista de deudores es del
  // módulo Fiado, y al que no lo tiene el servidor le contesta 403.
  const { user, config } = useAuth()
  const productosQ = useFetch<Producto[]>(() => productosApi.listar())
  /**
   * QUIÉN PUEDE FIAR, Y CUÁNTO DEBE CADA UNO (ver `lib/fiar-con-permiso`).
   *
   * La deuda se muestra AL FIAR y no a fin de mes: antes el selector mostraba
   * solo el nombre, así que el comerciante le seguía fiando a alguien que ya
   * debía un mes entero sin enterarse hasta que entraba a la pantalla de Fiado.
   *
   * Y fiar es prestar la plata del dueño, así que tiene su propio módulo. El
   * botón estaba igual para cualquiera que pudiera vender: el cajero sin el
   * permiso fiaba, la deuda quedaba anotada, y el aviso de al lado ("ya te debe
   * $84.000") le llegaba vacío porque la lista de deudores sí lo pide. Fiaba a
   * ciegas, que es lo que no puede pasar.
   */
  const fia = puedeFiar(user, config?.modulosActivos)
  const deudoresQ = useFetch<Deudores>(
    () => (fia ? fiadoApi.deudores() : Promise.resolve<Deudores>({ deudores: [], totalPorCobrar: 0 })),
    [fia],
  )
  const clientesQ = useFetch<Cliente[]>(() => clientesApi.listar())
  // Solo para los favoritos: las últimas 200 ventas alcanzan de sobra para
  // saber qué se vende más. Antes acá se descargaba el historial completo del
  // negocio cada vez que se abría la caja.
  const ventasQ = useFetch<Venta[]>(() =>
    ventasApi.listar({ estado: ['emitida', 'congelada'], limite: 200 }),
  )
  const cuentasQ = useFetch<Cuenta[]>(() => cajaApi.cuentas())

  const [q, setQ] = useState('')
  const [sel, setSel] = useState(0)
  const [items, setItems] = useState<Item[]>(() => leerCarrito<Item>())
  // El embudo de la venta para la medición de uso: sin montos ni productos (ver `lib/analitica`).
  const venta = useSeguimientoDeVenta(items.length)
  // Cuánto tardó en escribirse lo del buscador: así se sabe si llegó por la pistola.
  const [tecleo] = useState(() => medidorDeTecleo())
  const [clienteId, setClienteId] = useState('')
  /** El alta de un cliente para fiarle ahí mismo (#9): `null` cerrada; si no, el nombre ya escrito. */
  const [clienteNuevo, setClienteNuevo] = useState<string | null>(null)
  /** `ticket` es el comprobante interno: se registra la venta pero no se emite al SII. */
  const [tipoDoc, setTipoDoc] = useState<DocumentoDeVenta>('boleta')
  /** Si el comprobante interno de ESTA venta lo eligió la persona (y no quedó por descuido). */
  const internoAMano = useRef(false)
  const [medioPago, setMedioPago] = useState<FormaDeCobro>('efectivo')
  const [emitiendo, setEmitiendo] = useState(false)
  /**
   * Si "Fiado" quedó elegido de antes y esta persona no fía, se vuelve a
   * efectivo. Sin esto podía quedar seleccionado un medio sin botón en
   * pantalla, y la venta salía a crédito sin que nadie lo hubiera pedido: el
   * peor de los dos mundos.
   */
  useEffect(() => {
    setMedioPago((actual) => medioSinFiado(actual, fia, 'efectivo'))
  }, [fia])
  /**
   * EL COBRO CON LA MÁQUINA DE ESTE EQUIPO (PRD del cobro integrado, M1).
   *
   * Sin máquina elegida en este equipo no cambia nada: los mismos cinco medios y
   * el mismo cobro de siempre. Con máquina, "Tarjeta" manda la venta a la
   * máquina y el servidor la completa al aprobarse; la pantalla de espera y sus
   * reglas viven en `lib/cobro-en-maquina` y `lib/useCobroEnMaquina`.
   */
  const { local } = useSucursal()
  const cobroEnMaquina = useCobroEnMaquina({
    sucursalId: local?.alcance === 'una' ? local.sucursalId : null,
    alAprobarse: (cobro, ventaId) => cobradaConLaMaquina(cobro, ventaId),
    alAprobarseSinVenta: () => {
      // El cliente pagó: la cuenta se cierra aunque el documento no haya salido.
      // Cobrar de nuevo sería cobrarle dos veces; la venta queda para revisarla.
      venta.completada({ con_maquina: true, sin_documento: true })
      limpiarParaLaSiguiente()
      ventasQ.reload()
      toast('Cobro aprobado, pero el documento no salió todavía. Revísalo en Mis ventas antes de volver a cobrar.', 'error')
    },
    alVolverALaCuenta: (ventaId, motivo) => volverALaCuenta(ventaId, motivo),
    estadoDeLaVenta: async (ventaId) => (await ventasApi.consultar(ventaId)).estado,
  })
  /** Cobrando: mientras se emite, y mientras la pantalla de la máquina está abierta. */
  const emitting = emitiendo || cobroEnMaquina.abierta
  /**
   * LA ÚLTIMA CUENTA VACIADA, para el Deshacer del aviso (ver
   * `lib/deshacer-vaciar`). En refs y no en estado: el botón del aviso se toca
   * segundos después, y tiene que mirar la cuenta y el cobro de ESE momento, no
   * los del momento en que se vació.
   */
  const cuentaVaciada = useRef<CuentaVaciada<Item, DocumentoDeVenta, FormaDeCobro> | null>(null)
  const vecesVaciada = useRef(0)
  const cobrandoAhora = useRef(false)
  cobrandoAhora.current = emitting
  // El aviso vive en el marco de la app y sobrevive a salir de Vender: desde
  // otra pantalla, Deshacer no tiene dónde devolver la cuenta y lo dice.
  useEffect(
    () => () => {
      cuentaVaciada.current = null
    },
    [],
  )
  /** ¿Esta venta se cobra con la máquina? No sin máquina elegida, ni si falló y va a mano. */
  const conMaquina = cobroEnMaquina.maquina !== null && !cobroEnMaquina.aManoEstaVenta
  // Débito y Crédito pasan a "Tarjeta" cuando hay máquina, y vuelven cuando no.
  useEffect(() => {
    setMedioPago((actual) => medioAlCambiarLaMaquina(actual, conMaquina))
  }, [conMaquina])
  /** Tocar "Tarjeta" cobra (M1-RF2). Se cobra en el render siguiente, con el medio ya elegido. */
  const [cobrarAlTocarTarjeta, setCobrarAlTocarTarjeta] = useState(false)
  function elegirMedio(medio: FormaDeCobro) {
    setMedioPago(medio)
    // Fiar o pasar por la máquina es un solo medio: el pago en partes se deja.
    if (medio === 'fiado' || medio === 'tarjeta') setPartes(null)
    if (tarjetaCobraAlTocar({ medio, conMaquina, documento: tipoDoc, renglones: items.length, ocupado: emitting })) {
      setCobrarAlTocarTarjeta(true)
    }
  }
  /**
   * La clave del intento de cobro EN CURSO.
   *
   * Sale de `lib/intento-de-cobro`: se guarda junto con lo que se cobra y se
   * reusa solo si la cuenta es la misma (un reintento tras un corte, o volver a
   * Vender a mitad del cobro), así el servidor devuelve la venta que ya creó en
   * vez de crear otra. Se descarta cuando la venta sale, cuando el servidor la
   * rechaza y cuando la cuenta cambia.
   */
  const claveIntento = useRef<string | null>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  const terminos = useTerminos()
  /**
   * ¿El negocio emite al SII? Si no, lo que sale del mostrador es un
   * comprobante interno y el selector Boleta/Factura no tiene sentido (ni el
   * nombre: una "boleta" sin folio no es boleta y no se puede dar vuelta).
   */
  const emiteConSii = (config?.modulosActivos ?? []).includes('fiscal')
  /**
   * ¿QUEDAN FOLIOS? Se pregunta antes de cobrar: sin folios, cobrar "con
   * boleta" dejaba una venta que se veía emitida y un papel que no servía como
   * boleta, y el aviso llegaba después. Si no se puede saber (un servidor
   * anterior no deja que Vender lo lea), se vende como siempre.
   */
  const preparacionQ = useFetch(
    () => (emiteConSii ? preparacionFiscalApi.consultar() : Promise.resolve(null)),
    [emiteConSii],
  )
  const folios = preparacionQ.data?.folios ?? null
  /** Quien puede cargar folios los carga; al cajero se le dice a quién avisarle. */
  const puedeCargarFolios = puedeVerLaRuta(user, '/configuracion', config?.modulosActivos)
  const tipoDocPorDefecto = documentoPorDefecto(emiteConSii)
  /** Quien puede entrar a Configuración enciende las boletas; al resto se le dice a quién avisarle. */
  const puedeEntrarAConfiguracion = puedeCargarFolios
  // Hacia los dos lados: sin SII pasa a interno, y si la configuración llega
  // después vuelve a boleta. Los folios no cambian el documento: sin folios se
  // avisa y el cajero elige (ver `documentoPorDefecto`).
  useEffect(() => {
    setTipoDoc((actual) => documentoAlCambiarLaEmision(actual, emiteConSii, internoAMano.current))
  }, [emiteConSii])
  /** Elegir el documento a mano: lo único que puede dejar una venta en interno. */
  function elegirDocumento(documento: DocumentoDeVenta) {
    // VENDER SIN BOLETA, si el negocio emite, lo autoriza un administrador (ver `lib/vender-sin-boleta`).
    if (pideClaveParaVenderSinBoleta(documento, emiteConSii, autorizacionInterno.current)) {
      setPidiendoClaveInterno(true)
      return
    }
    internoAMano.current = documento === 'ticket'
    setTipoDoc(documento)
  }
  const conPromociones = (config?.modulosActivos ?? []).includes('promociones')
  /**
   * EL CASCO SE COBRA SOLO CON ENVASES ENCENDIDO (24-10-2026). La lista del
   * servidor ya viene sin lo que el plan no incluye, así que esto cubre las dos
   * cosas: apagado, o fuera del plan. Antes el mostrador agregaba el renglón
   * del envase igual, por el valor del casco que quedó en la ficha.
   */
  const conSuCasco = <P extends { depositoEnvase?: number | null }>(p: P): P => conCascoSiHayEnvases(p, config?.modulosActivos)
  /**
   * Qué trae adentro la etiqueta de la balanza de este negocio.
   *
   * `null` = no pesa nada, y las etiquetas se leen como códigos comunes. No se
   * puede adivinar cuál es: `01234` puede ser 1,234 kg o $1.234.
   */
  const formatoBalanza = config?.formatoBalanza ?? null
  /** Con cuántos dígitos fijos empieza la etiqueta (ver `lib/balanza`). */
  const prefijoBalanza = config?.prefijoBalanza === 1 ? 1 : 2
  /** Última venta cobrada, para poder imprimir su ticket sin frenar el mostrador. */
  const [ultima, setUltima] = useState<DatosTicket | null>(null)
  /** Si en este equipo el papel sale solo al cobrar (ver `lib/imprimir-al-cobrar`). */
  const [imprimirAlCobrar, setImprimirAlCobrar] = useState(imprimirAlCobrarGuardado)
  const imprimirAlCobrarRef = useRef(imprimirAlCobrar)
  imprimirAlCobrarRef.current = imprimirAlCobrar
  /** La última venta tal como está ahora, para saber si el folio que llega todavía es de ella. */
  const ultimaRef = useRef<DatosTicket | null>(null)
  ultimaRef.current = ultima
  /** "Paga con dos": las partes del pago, o `null` si paga con un solo medio (ver `lib/pago-mixto`). */
  const [partes, setPartes] = useState<ParteDelPago[] | null>(null)
  /**
   * El total que dijo el servidor cuando las promos lo cambiaron, y el de la
   * pantalla en ese momento: mientras la cuenta no cambie, las partes se
   * reparten sobre el del servidor (ver `totalParaRepartir`).
   */
  const [totalDelServidor, setTotalDelServidor] = useState<{ pantalla: number; servidor: number } | null>(null)
  /** Los descuentos sobre el tope que esperan la clave de un administrador para cobrar. */
  const [descuentosAAutorizar, setDescuentosAAutorizar] = useState<Item[] | null>(null)
  /** La autorización del administrador para vender sin boleta: sirve para UNA venta. */
  const autorizacionInterno = useRef<string | null>(null)
  const [pidiendoClaveInterno, setPidiendoClaveInterno] = useState(false)
  /** Autorizados, se cobra en el render siguiente (con los renglones ya marcados). */
  const [cobrarTrasAutorizar, setCobrarTrasAutorizar] = useState(false)
  /** Lo que se pesa y está esperando que digan cuánto lleva (ver `PedirPeso`). */
  const [pidiendoPeso, setPidiendoPeso] = useState<{ producto: Producto; via: ViaDeAgregado; lector: boolean } | null>(null)
  /** EN CELULAR LA CUENTA QUEDA DEBAJO DE TODO EL CATÁLOGO: ver `barraDeLaCuenta`. */
  // Con estado y no con useRef: el botón Cobrar no existe mientras la pantalla
  // carga, y un efecto que corre una sola vez al montar se quedaba mirando un
  // null para siempre.
  // Lo que se mira es el botón Cobrar entero, no la cuenta (ver `cobrarALaVista`).
  const [cobrarEl, setCobrarEl] = useState<HTMLDivElement | null>(null)
  // A dónde lleva la barra: el principio de la cuenta, con Cobrar pegado abajo.
  const cuentaRef = useRef<HTMLDivElement>(null)
  const [cuentaALaVista, setCuentaALaVista] = useState(true)
  useEffect(() => {
    if (!cobrarEl || typeof IntersectionObserver === 'undefined') return
    // Cobrar va pegado al borde de abajo mientras la cuenta está a la vista: si
    // se ve entero en la pantalla, la barra se va y deja verlo.
    const observador = new IntersectionObserver(([entrada]) => setCuentaALaVista(cobrarALaVista(entrada)), {
      threshold: [0, COBRAR_SE_VE_ENTERO],
    })
    observador.observe(cobrarEl)
    return () => observador.disconnect()
  }, [cobrarEl])
  /**
   * La venta cuyo folio se está trayendo para el papel. Mientras tanto no se
   * imprime: saldría "Folio del SII pendiente" en vez de la boleta.
   */
  const [papelPendienteDe, setPapelPendienteDe] = useState<string | null>(null)
  /** La venta recién cobrada cuyo folio no llegó a tiempo: se ofrece imprimirla cuando llegue. */
  const [folioQueNoLlego, setFolioQueNoLlego] = useState<{ ventaId: string; tipo: 'boleta' | 'factura' } | null>(null)
  // El timbre llega como URL de objeto: se suelta cuando el papel cambia, o el
  // mostrador acumula imágenes durante todo el día.
  useEffect(() => {
    const timbre = ultima?.timbrePng
    return () => {
      if (timbre) URL.revokeObjectURL(timbre)
    }
  }, [ultima?.timbrePng])
  /**
   * ¿HAY RENGLONES ESCONDIDOS ABAJO? La lista de la cuenta scrollea adentro de
   * la tarjeta, y en un notebook entran dos o tres renglones. Sin una señal, el
   * cajero cree que la cuenta tiene solo los que ve. Cuando hay más, aparece
   * "Ver los que siguen" sobre el borde de abajo, que además baja la lista.
   */
  const listaRef = useRef<HTMLDivElement>(null)
  const [hayMasAbajo, setHayMasAbajo] = useState(false)
  /**
   * El alto que tiene la lista cuando la cuenta ocupa la pantalla (desde lg:
   * en el celular la página crece y no hace falta). Con él se decide si los
   * renglones van en una línea (ver `lib/renglones-compactos`).
   */
  const [altoDeLaLista, setAltoDeLaLista] = useState(0)
  /** El renglón que se tocó para cambiarlo; si no, va abierto el último agregado. */
  const [renglonElegido, setRenglonElegido] = useState<string | null>(null)
  const revisarDesborde = useCallback(() => {
    const el = listaRef.current
    if (!el) return
    setHayMasAbajo(el.scrollHeight - el.scrollTop - el.clientHeight > 8)
    setAltoDeLaLista(window.matchMedia('(min-width: 1024px)').matches ? el.clientHeight : 0)
  }, [])
  // Un producto nuevo queda abierto: es el que se va a tocar.
  useEffect(() => {
    setRenglonElegido(null)
  }, [items.length])
  useEffect(() => {
    revisarDesborde()
    window.addEventListener('resize', revisarDesborde)
    return () => window.removeEventListener('resize', revisarDesborde)
  }, [items, ultima, revisarDesborde])
  /**
   * LO RECIÉN AGREGADO SE VE. Los renglones nuevos van al final, y si la lista
   * ya no cabe, el final está escondido: el cajero escanea y no ve aparecer
   * nada. Cuando entra un renglón, la lista baja sola hasta él.
   */
  const cantidadAnterior = useRef(0)
  const [renglonTocado, setRenglonTocado] = useState<string | null>(null)
  useEffect(() => {
    const el = listaRef.current
    if (!el) return
    if (items.length > cantidadAnterior.current) {
      // Sin animación: la animada se cortaba con el foco que vuelve al buscador.
      el.scrollTop = el.scrollHeight
    } else if (renglonTocado) {
      // Sumó a uno que ya estaba: que se vea ese renglón, con su cantidad nueva.
      el.querySelector(`[data-renglon="${renglonTocado}"]`)?.scrollIntoView({ block: 'nearest' })
    }
    cantidadAnterior.current = items.length
    // Se usa una vez: si después toca +/− en otro renglón, este no tiene que
    // volver a saltar a la vista.
    if (renglonTocado) setRenglonTocado(null)
  }, [items, renglonTocado])
  const emisorQ = useFetch<Emisor | null>(() => emisorApi.get())
  /** Texto con el que se abre el modal de precio manual (lo tipeado en el buscador). */
  const [libre, setLibre] = useState<string | null>(null)
  /** "Ver un precio" abierto: la cuenta no se toca mientras tanto. */
  const [consultando, setConsultando] = useState(false)
  /** Los atajos de teclado solo tienen sentido donde hay teclado: en tablet y celular estorban. */
  const conTeclado = useMemo(() => !window.matchMedia('(pointer: coarse)').matches, [])
  /** Con cuánto paga el cliente, para calcular el vuelto. Solo en efectivo. */
  const [paga, setPaga] = useState('')

  const clientes = clientesQ.data ?? []
  const consumidorFinal = clientes.find((c) => c.esConsumidorFinal)
  /** La cuenta donde entra la plata del mostrador: la caja PRINCIPAL si el
   * dueño marcó una, y si no la primera caja activa (o lo que haya). */
  // La cuenta de EFECTIVO del local, para el redondeo del cajón. Desde C1 sale
  // de la configuración de cuenta por medio; `cajaPreferida` queda de respaldo
  // para un negocio viejo que todavía no configuró nada. El COBRO ya no la usa:
  // manda el medio y el backend resuelve la cuenta (débito va a "Transbank por
  // cobrar", no al cajón).
  const destinosQ = useFetch<DestinoPorMedio[]>(() => cajaApi.destinoPorMedio())
  const cuentaCaja = useMemo(() => {
    const activas = (cuentasQ.data ?? []).filter((c) => c.activa)
    const configurada = (destinosQ.data ?? []).find((d) => d.medio === 'efectivo')
    if (configurada) return activas.find((c) => c.id === configurada.cuentaId) ?? cajaPreferida(activas) ?? null
    return cajaPreferida(activas) ?? activas[0] ?? null
  }, [cuentasQ.data, destinosQ.data])
  /** Desde cuándo está abierto el turno del local (para la línea del día); null si está cerrado. */
  // Esa ruta es de Caja: sin Caja (apagada, o no otorgada) no se pregunta, y la línea no sale.
  const veElTurno = puedePreguntarElTurnoDeCaja(user, config?.modulosActivos)
  const cajaAbiertaQ = useFetch(
    () => (veElTurno ? cajaApi.turnoDelLocal() : Promise.resolve(null)),
    [cuentaCaja?.id, veElTurno],
  )
  /** Si hay turno abierto en el local, para el aviso de caja cerrada y para revisarlo antes de cobrar. */
  /** Si el local abrió la caja alguna vez: solo ahí se pregunta antes de cobrar con la caja cerrada. */
  const [usaCaja, setUsaCaja] = useState<boolean | null>(null)
  const hayTurnoQ = useFetch(async () => {
    const turno = await cajaApi.turnoParaVender()
    setUsaCaja(turno.usaCaja)
    return turno.abierto
  }, [cuentaCaja?.id])
  /** "La caja está cerrada: ¿la abres?" (ver `CajaCerradaAlCobrar`). */
  const [preguntaCajaCerrada, setPreguntaCajaCerrada] = useState(false)
  /** Dijo que cobra sin abrir: no se le vuelve a preguntar hasta que la caja se abra. */
  const cobraSinAbrir = useRef(false)
  /** La caja se abrió desde la pregunta: se cobra en el render siguiente, ya con el turno abierto. */
  const [cobrarTrasLaCaja, setCobrarTrasLaCaja] = useState(false)
  useEffect(() => {
    if (hayTurnoQ.data === true) cobraSinAbrir.current = false
  }, [hayTurnoQ.data])
  // Si la caja se abre o se cierra en otro equipo, Vender se entera sin recargar.
  useRefrescar(
    () => {
      hayTurnoQ.reload()
      cajaAbiertaQ.reload()
    },
    { activo: !emitting },
  )
  const navigate = useNavigate()
  /**
   * REIMPRIMIR una de las últimas ventas, sin salir del mostrador. Se pide el
   * detalle (trae el medio de pago, que el listado no) y se manda al mismo
   * ticket de siempre. Mientras se imprime, la tarjeta de "recién cobrado"
   * sigue siendo la que era: la reimpresión es aparte.
   */
  const [reimpresion, setReimpresion] = useState<DatosTicket | null>(null)
  /**
   * EL FOLIO AL PAPEL DE LA VENTA RECIÉN COBRADA.
   *
   * Antes el POS imprimía siempre sin folio, y lo que se llevaba el cliente
   * decía "Folio del SII pendiente": no era una boleta. El folio existe desde que
   * se emite la venta, así que se le pide a fiscal en ese momento.
   */
  async function completarElPapel(ventaId: string, ticket: DatosTicket, tipo: 'boleta' | 'factura') {
    setPapelPendienteDe(ventaId)
    setFolioQueNoLlego(null)
    const papel = await dteApi.paraElPapel(ventaId, ESPERA_DEL_FOLIO_AL_COBRAR)
    capturarEmision(tipo, papel.folio)
    const sigueSiendoLaMisma = ultimaRef.current === ticket
    // Solo si sigue siendo la misma venta: si ya se cobró otra, este papel es viejo.
    setUltima((actual) => (actual === ticket ? { ...ticket, ...papel } : actual))
    setPapelPendienteDe((actual) => (actual === ventaId ? null : actual))
    // Con "imprimir al cobrar", la boleta sale sola apenas tiene su folio. Sin
    // folio no sale sola (no es una boleta): se ofrece imprimirla cuando llegue.
    const queHacer = papelConElFolio(salePapelAhora(imprimirAlCobrarRef.current, tipo, 'con_folio'), papel.folio)
    if (sigueSiendoLaMisma && queHacer === 'imprimir') imprimirTicket()
    if (sigueSiendoLaMisma && queHacer === 'esperar_folio') {
      setFolioQueNoLlego({ ventaId, tipo })
      toast(
        `El folio de la ${nombreDocumento(tipo).toLowerCase()} está tardando. Toca "Imprimir cuando llegue el folio" y el papel sale apenas llegue.`,
        'error',
      )
    }
  }

  /**
   * "IMPRIMIR CUANDO LLEGUE EL FOLIO": se sigue preguntando hasta medio
   * minuto, y el papel sale apenas llega. Si no llega, se dice qué revisar.
   */
  async function imprimirCuandoLlegueElFolio() {
    const pendiente = folioQueNoLlego
    const ticket = ultimaRef.current
    if (pendiente === null || ticket === null) return
    const { ventaId, tipo } = pendiente
    setPapelPendienteDe(ventaId)
    const papel = await dteApi.paraElPapel(ventaId, ESPERA_DEL_FOLIO_A_PEDIDO)
    setPapelPendienteDe((actual) => (actual === ventaId ? null : actual))
    if (ultimaRef.current !== ticket) return
    setFolioQueNoLlego(null)
    if (papel.folio != null) {
      setUltima((actual) => (actual === ticket ? { ...ticket, ...papel } : actual))
      // Un render después, para que el ticket ya tenga el folio.
      setImprimirConFolio(true)
      return
    }
    // No llegó: puede que se hayan acabado justo con esta. Se vuelve a
    // preguntar, y la venta que sigue ya arranca sabiéndolo.
    preparacionQ.reload()
    toast(
      `La ${nombreDocumento(tipo).toLowerCase()} quedó sin folio del SII, así que su papel no sirve como ${nombreDocumento(tipo).toLowerCase()}. ${
        puedeCargarFolios ? 'Revisa los folios en Configuración, pestaña SII.' : 'Avísale al administrador para que revise los folios.'
      }`,
      'error',
    )
  }
  /**
   * El papel de una venta que ya está en el servidor: la que se reimprime, y la
   * que cobró la máquina, que el servidor emitió solo.
   */
  function papelDeLaVenta(
    detalle: Venta,
    papel: DocumentoParaElPapel | null,
    detalleDelPago: string | null = null,
  ): DatosTicket {
    return {
      ...cabeceraDelTicket(config),
      emisor: emisorDelLocal(emisorQ.data ?? null, localParaElPapel(local)),
      tipoDocumento: detalle.tipoDocumento,
      correlativo: detalle.correlativo,
      // El folio que la venta ya trae si fiscal no contestó: sin esto, una
      // reimpresión con la consulta caída imprimía "No válido como boleta".
      folio: folioDelPapel(papel?.folio, detalle),
      tipoDte: papel?.tipoDte ?? null,
      timbrePng: papel?.timbrePng ?? null,
      fecha: detalle.fecha,
      lineas: detalle.lineas.map(lineaDelPapel),
      neto: detalle.totales.netoGravado,
      exento: detalle.totales.exento,
      iva: detalle.totales.iva,
      total: detalle.totales.total,
      medioPago: medioDelPapel(detalle),
      detalleDelPago,
      clienteNombre: detalle.clienteId
        ? ((clientesQ.data ?? []).find((c) => c.id === detalle.clienteId)?.nombre ?? null)
        : null,
      // El QR de la consulta pública y, en la factura, a quién va.
      qrPng: papel?.qrPng ?? null,
      urlConsulta: papel?.urlConsulta ?? null,
      receptor: receptorDelPapel(
        detalle.tipoDocumento,
        detalle.receptor,
        (clientesQ.data ?? []).find((c) => c.id === detalle.clienteId),
      ),
    }
  }
  async function reimprimir(v: Venta) {
    let detalle = v
    try {
      detalle = await ventasApi.consultar(v.id)
    } catch {
      /* con el resumen alcanza para reimprimir */
    }
    // El folio se le pregunta a fiscal y no a la venta: la venta recién lo
    // recibe cuando el SII acepta el documento.
    const papel = detalle.tipoDocumento !== 'ticket' ? await dteApi.paraElPapel(v.id, { intentos: 1 }) : null
    // Es una reimpresión: dice COPIA, y con qué tarjeta se pagó como el original.
    setReimpresion({ ...papelDeLaVenta(detalle, papel, detalleDelPagoDeLaVenta(detalle)), copia: true })
    imprimirTicket()
    // Terminada la impresión, el ticket vuelve a ser el de la venta recién cobrada.
    setTimeout(() => {
      setReimpresion(null)
      if (papel?.timbrePng) URL.revokeObjectURL(papel.timbrePng)
      if (papel?.qrPng) URL.revokeObjectURL(papel.qrPng)
    }, 3000)
  }
  /** La factura exige receptor fiscal: el Consumidor Final no aplica. */
  const clientesFactura = clientes.filter((c) => !c.esConsumidorFinal && c.activo)
  /**
   * La boleta y el comprobante interno van SIEMPRE al Consumidor Final, nunca
   * al primer cliente de la lista: con ese respaldo, todas las ventas de
   * mostrador se le anotaban a una persona real que después veía su ficha llena
   * de compras que no hizo. Si no existe, se avisa y no se vende (el sistema lo
   * abre solo al crear la empresa, ver `on-tenant-creado.handler.ts`).
   */
  // Fiado exige saber A QUIÉN se le fía: la deuda va a su cuenta corriente, y
  // anotarla en el Consumidor Final la dejaría en una cuenta anónima que nadie
  // puede cobrar. La factura tampoco elige sola: antes tomaba al primer cliente
  // que se podía facturar ("pedrito"), y una factura a nombre de otro es un
  // error tributario. Parte vacía y el botón de cobrar pide elegir.
  const effectiveClienteId = aNombreDeQuien({
    documento: tipoDoc,
    fiado: medioPago === 'fiado',
    elegidoId: clienteId,
    consumidorFinalId: consumidorFinal?.id || undefined,
  })

  /** Para el aviso de "anotado en la cuenta de X". */
  const nombreDelCliente = clientes.find((c) => c.id === effectiveClienteId)?.nombre ?? ''

  /** Qué le falta al elegido para facturarle, dicho con nombre. `null` si está listo. */
  /**
   * Sin folios del documento elegido no se cobra con él: se dice antes, no después.
   * La venta sin nada con IVA sale exenta (41 o 34) y gasta esos folios, no los de 39.
   */
  const ventaExenta = ventaSinIva(items)
  // Sin folios de boleta se vende con boleta pendiente (H7): frena solo la factura.
  const foliosAlCobrar = avisosDeFolios({ documento: tipoDoc, emiteConSii, folios, exenta: ventaExenta, puedeCargarFolios })
  const avisoDeFolios = foliosAlCobrar.frena
  const clienteDeLaFactura = tipoDoc === 'factura' ? clientes.find((c) => c.id === effectiveClienteId) : undefined
  const avisoDeFactura = clienteDeLaFactura
    ? avisoDeDatosDeFactura(clienteDeLaFactura.nombre, clienteDeLaFactura, terminos.cliente.plural)
    : null

  // Lo apagado en este local no se vende acá (24-10-2026).
  const apagadosQ = useFetch<string[]>(() => inventarioApi.apagadosAqui())
  const apagados = apagadosQ.data ?? []
  const activos = useMemo(
    () => sinLosApagados((productosQ.data ?? []).filter((p) => p.activo), apagadosQ.data ?? []),
    [productosQ.data, apagadosQ.data],
  )

  /**
   * LOS PRECIOS AL DÍA (ver `lib/precios-al-dia`). El catálogo se vuelve a
   * pedir solo, y lo que ya está en la cuenta se revisa contra el nuevo: el
   * precio de lista que cambió se corrige y se dice.
   */
  useRefrescar(productosQ.reload, { activo: !emitting })
  /** El catálogo contra el que está armada la cuenta, y desde cuándo. */
  const catalogoVisto = useRef<Producto[] | null>(null)
  const catalogoLeidoEl = useRef(Date.now())
  /** La cuenta de este render, para revisarla cuando llega el catálogo sin volver a correr por cada renglón. */
  const itemsAhora = useRef(items)
  itemsAhora.current = items
  useEffect(() => {
    const nuevo = productosQ.data
    if (nuevo === null) return
    const antes = catalogoVisto.current
    catalogoVisto.current = nuevo
    catalogoLeidoEl.current = Date.now()
    if (antes === null || antes === nuevo) return
    const r = preciosAlDia(antes, nuevo, itemsAhora.current)
    if (r.cambios.length > 0) setItems(r.renglones)
    const aviso = avisoDePreciosAlDia(r, false)
    if (aviso) toast(aviso, 'error')
  }, [productosQ.data])
  /**
   * Antes de cobrar: si el catálogo tiene más de un minuto se vuelve a pedir, y
   * si un precio cambió o algo ya no se vende, se frena ESTE cobro para que el
   * cajero vea el total nuevo antes de pedir la plata. Sin conexión se cobra con
   * lo que hay: la venta no puede depender de esta pregunta.
   */
  async function preciosAlDiaParaCobrar(): Promise<boolean> {
    let actual = productosQ.data
    const conCatalogo = items.some((it) => it.productoId !== null)
    if (conCatalogo && Date.now() - catalogoLeidoEl.current >= RELEER_CATALOGO_ANTES_DE_COBRAR_MS) {
      const frescos = await productosApi.listar().catch(() => null)
      if (frescos !== null) actual = frescos
    }
    // Sin catálogo no hay contra qué revisar (y una lista vacía diría que nada se vende).
    if (actual === null) return true
    const r = preciosAlDia(catalogoVisto.current ?? actual, actual, items)
    if (actual !== productosQ.data) {
      // Ya revisado acá: el efecto de arriba no tiene que volver a avisarlo.
      catalogoVisto.current = actual
      catalogoLeidoEl.current = Date.now()
      productosQ.setData(actual)
    }
    if (r.cambios.length > 0) setItems(r.renglones)
    const aviso = avisoDePreciosAlDia(r, true)
    if (aviso === null) return true
    toast(aviso, 'error')
    return false
  }

  /**
   * Las promociones cargadas, para MOSTRAR la rebaja antes de cobrar.
   *
   * Quien de verdad la aplica es el servidor al armar el documento. Acá se
   * calcula lo mismo para que el cajero y el cliente vean el precio con la promo
   * en pantalla: sin esto, el mostrador diría $1.200, el sistema cobraría $1.000
   * y ninguno de los dos entendería nada.
   */
  // LAS VIGENTES, que las lee también el cajero sin el permiso de Promociones:
  // con la lista completa ese cajero se comía un 403, cobraba el precio lleno y
  // la boleta salía con la promo. Un servidor que todavía no conoce la ruta
  // contesta con la lista de siempre.
  const promosQ = useFetch<Promocion[]>(
    () =>
      conPromociones
        ? promocionesApi.vigentes().catch(() => promocionesApi.listar())
        : Promise.resolve([]),
    [conPromociones],
  )
  // La promo que se prende o se apaga en otro equipo llega sin recargar.
  useRefrescar(promosQ.reload, { activo: !emitting })
  /** El total del servidor que ya se le avisó al cajero en este intento (ver `lib/total-del-servidor`). */
  const totalAvisado = useRef<number | null>(null)
  const promociones = useMemo(
    () => (promosQ.data ?? []).filter((p) => p.vigente),
    [promosQ.data],
  )

  /**
   * LOS PRECIOS ESPECIALES DEL CLIENTE ELEGIDO (ver `lib/precio-del-cliente`).
   * Se aplican a lo que se agrega y, al elegirlo con la cuenta ya armada, a lo
   * que estaba a precio de lista. Si no se pueden leer, se vende a lista.
   */
  const especialesQ = useFetch(
    () => (clienteId ? preciosClienteApi.listar(clienteId) : Promise.resolve([])),
    [clienteId],
  )
  const especiales = useMemo(() => preciosEspeciales(especialesQ.data ?? []), [especialesQ.data])
  // Y SE DICE cuando no se pudieron leer. Que la venta no se caiga por esto está
  // bien, pero callarlo devuelve el problema del que trata este arreglo: al
  // cliente con precio pactado se le cobra la lista y nadie se entera.
  useEffect(() => {
    if (clienteId && especialesQ.error !== null) {
      toast('No pudimos leer sus precios especiales: se está cobrando el precio de lista.', 'error')
    }
  }, [clienteId, especialesQ.error])
  const especialesAplicados = useRef(especiales)
  const renglonesDeLaCuenta = useRef(items)
  renglonesDeLaCuenta.current = items
  useEffect(() => {
    const antes = especialesAplicados.current
    if (antes === especiales) return
    especialesAplicados.current = especiales
    const porId = new Map(activos.map((p) => [p.id, p]))
    let cambiaron = 0
    const nuevos = renglonesDeLaCuenta.current.map((it) => {
      const producto = it.productoId === null ? undefined : porId.get(it.productoId)
      if (producto === undefined) return it
      const precio = precioAlCambiarDeCliente(it.precio, producto, it.cantidad, antes, especiales)
      if (precio === it.precio) return it
      cambiaron += 1
      return { ...it, precio, descuento: Math.min(it.descuento, precio * it.cantidad - (it.redondeo ?? 0)) }
    })
    if (cambiaron === 0) return
    setItems(nuevos)
    if (especiales.size > 0) toast('Se aplicaron sus precios especiales')
  }, [especiales, activos])

  /**
   * La rebaja de cada renglón, calculada sobre el CARRITO ENTERO.
   *
   * Entero y no línea por línea porque un combo cruza productos distintos: "6
   * cervezas y el hielo" no se puede armar mirando de a una.
   */
  /** De qué categoría es cada producto: las promos de "cualquier lata" la necesitan. */
  const categoriaDe = useMemo(() => {
    const mapa = new Map((productosQ.data ?? []).map((p) => [p.id, p.categoria ?? null]))
    return (id: string) => mapa.get(id)
  }, [productosQ.data])
  const promoDeItem = useMemo(() => {
    const mapa = new Map<string, { nombre: string; descuento: number }>()
    if (promociones.length === 0) return mapa
    const rebajas = rebajasDelCarrito(
      promociones,
      items.map((it) => ({
        id: it.id,
        productoId: it.productoId,
        cantidad: it.cantidad,
        precio: it.precio,
        descuento: it.descuento,
        redondeo: it.redondeo,
      })),
      categoriaDe,
    )
    for (const rebaja of rebajas) {
      const previa = mapa.get(rebaja.lineaId)
      mapa.set(rebaja.lineaId, {
        nombre: rebaja.nombre,
        descuento: (previa?.descuento ?? 0) + rebaja.descuento,
      })
    }
    return mapa
  }, [promociones, items, categoriaDe])

  /** La promo que cada descuento a mano dejó sin efecto, para avisarlo en el renglón. */
  const promoReemplazadaDe = useMemo(
    () =>
      promosQueReemplazaElDescuento(
        promociones,
        items.map((it) => ({
          id: it.id,
          productoId: it.productoId,
          cantidad: it.cantidad,
          precio: it.precio,
          descuento: it.descuento,
          redondeo: it.redondeo,
        })),
        categoriaDe,
      ),
    [promociones, items, categoriaDe],
  )

  const entrada = useMemo(() => parseEntrada(q), [q])

  /**
   * SIN TILDES, EN CUALQUIER ORDEN Y LO MÁS PROBABLE PRIMERO: "azucar" encuentra
   * "Azúcar" y "fideos 400" encuentra "Fideos spaghetti 400 g". El catálogo se
   * prepara una vez al llegar; por tecla solo se compara (ver `lib/buscar`).
   */
  const buscador = useMemo(() => buscadorDe(activos, camposDeProducto), [activos])
  const encontrados = useMemo(() => buscador.buscar(entrada.term, 6), [buscador, entrada.term])
  const matches = encontrados.primeros
  const losQueNoSeVen = avisoDeLosQueNoSeVen(encontrados.total, matches.length)

  /** Los más vendidos: la frecuencia elige CUÁLES entran; el orden alfabético
   *  mantiene las posiciones estables (memoria muscular del cajero). */
  const favoritos = useMemo(() => {
    const freq = new Map<string, number>()
    for (const v of ventasQ.data ?? []) {
      for (const l of v.lineas) {
        if (l.productoId) freq.set(l.productoId, (freq.get(l.productoId) ?? 0) + 1)
      }
    }
    // Veinte y no ocho: la grilla ahora llena el alto de la pantalla y los
    // que no quepan quedan detrás del scroll, a un dedo de distancia.
    return [...activos]
      .sort((a, b) => (freq.get(b.id) ?? 0) - (freq.get(a.id) ?? 0))
      .slice(0, 20)
      .sort((a, b) => a.nombre.localeCompare(b.nombre))
  }, [activos, ventasQ.data])

  /**
   * EL ESTANTE QUE SE ESTÁ MIRANDO. Vacío = ninguno, y la grilla muestra los
   * más vendidos como siempre.
   *
   * Solo cambia la GRILLA. El buscador y la pistola siguen siendo de todo el
   * catálogo a propósito: el cajero parado en "Cervezas" tiene que poder
   * escanear un whisky sin que el sistema le diga que no existe.
   */
  const [categoria, setCategoria] = useState('')
  const categorias = useMemo(() => categoriasDe(activos), [activos])
  const enElEstante = useMemo(
    () => (categoria ? productosDeCategoria(activos, categoria) : []),
    [activos, categoria],
  )
  // Si el estante elegido dejó de existir (se desactivó su último producto), se vuelve a los más vendidos.
  useEffect(() => {
    if (categoria && !categorias.includes(categoria)) setCategoria('')
  }, [categoria, categorias])
  const enGrilla = categoria ? enElEstante : favoritos

  function add(
    p: Producto,
    cantidad = 1,
    via: ViaDeAgregado = 'busqueda',
    lector = false,
    /** Si alguien dijo cuánto. Lo que se pesa y nadie dijo cuánto, se pregunta. */
    cantidadDicha = false,
  ) {
    // Mientras se está cobrando NO entra nada al carrito. El cobro tarda unos
    // segundos y el cajero sigue pasando productos por el lector, que es lo que
    // hace cuando hay fila: al terminar, `setItems([])` borraba el carrito
    // entero y esos productos se iban sin cobrarse, sin dejar rastro.
    if (emitting) return
    const unidad = (p.unidad ?? '').trim() || 'un'
    // LO QUE SE PESA ENTRABA COMO 1 KG SIN PREGUNTAR: el queso salía por el
    // precio del kilo aunque llevara un cuarto. Se pide el peso (o la plata) y
    // recién ahí entra. La etiqueta de la balanza no pasa por acá.
    if (hayQuePreguntarElPeso(unidad, cantidadDicha)) {
      setPidiendoPeso({ producto: p, via, lector })
      setQ('')
      setSel(0)
      return
    }
    capturarAgregado(via, lector)
    // Si el producto ya estaba en la cuenta, es su renglón el que cambia: se
    // lleva a la vista, que puede estar arriba, escondido por el scroll.
    setRenglonTocado(sePesaOMide(unidad) ? null : p.id)
    setItems((prev) => {
      // Lo que se vende por peso NO se fusiona: dos pesadas de queso son dos
      // renglones distintos, y sumarlas escondería lo que marcó la balanza.
      const i = sePesaOMide(unidad) ? -1 : prev.findIndex((x) => x.id === p.id)
      if (i >= 0) {
        const copy = [...prev]
        const sumada = copy[i].cantidad + cantidad
        // LA LISTA MAYORISTA, al sumar: llegando al escalón el precio del
        // renglón baja solo. Si no, el que pidió "diez más" seguía pagando el
        // precio de uno y el cajero tenía que acordarse de corregirlo a mano.
        copy[i] = {
          ...copy[i],
          cantidad: sumada,
          precio: precioParaElCliente(p, sumada, especiales),
        }
        // Una botella más, un casco más.
        return envaseAlCambiar(copy, copy[i].id, conSuCasco(p), cantidad)
      }
      contadorLibre += 1
      // Por peso el id tiene que ser único por renglón, si no dos pesadas
      // del mismo producto comparten key y se pisan.
      const id = sePesaOMide(unidad) ? `${p.id}-${contadorLibre}` : p.id
      const envase = renglonDelEnvase(conSuCasco(p), id, cantidad)
      return [
        ...prev,
        {
          id,
          productoId: p.id,
          descripcion: p.nombre,
          precio: precioParaElCliente(p, cantidad, especiales),
          tasaIva: p.tasaIva,
          cantidad,
          descuento: 0,
          unidad,
        },
        ...(envase !== null ? [envase] : []),
      ]
    })
    // En la tablet, tocar un azulejo no abre el teclado ni sube la lista.
    if (enfocarBuscadorTrasAgregar({ conTeclado, buscando: q })) searchRef.current?.focus()
    setQ('')
    setSel(0)
  }

  /**
   * Deja el producto CARGADO de verdad y lo mete al carrito como cualquier otro.
   *
   * Es la diferencia entre vender y que el sistema se entere: el renglón suelto
   * cobra bien pero deja al producto sin existir, así que el stock nunca cuadra,
   * la merma miente y lo que más se vende no aparece en ningún reporte. Y la vez
   * siguiente la pistola vuelve a no encontrar nada.
   */
  async function cargarYAgregar(input: {
    nombre: string
    precio: number
    tasaIva: '19' | '0'
    codigo: string | null
    cantidad: number
  }) {
    if (emitting) return
    const { id } = await productosApi.crear({
      nombre: input.nombre,
      precio: input.precio,
      tasaIva: input.tasaIva,
      ...(input.codigo !== null ? { codigo: input.codigo } : {}),
    })
    // El producto recién creado NO está en la lista que tiene el POS en memoria,
    // así que se arma acá y se recarga el catálogo aparte: esperar la recarga
    // para poder agregarlo dejaría al cajero mirando la pantalla con la fila.
    const recienCargado: Producto = {
      id,
      nombre: input.nombre,
      codigo: input.codigo,
      precio: input.precio,
      costo: null,
      tasaIva: input.tasaIva,
      unidad: 'un',
      stockMinimo: 0,
      activo: true,
    }
    add(recienCargado, input.cantidad, 'alta_en_el_mostrador', false, true)
    // Y entra al catálogo que el POS tiene en memoria, sin esperar la recarga:
    // si no, la revisión de antes de cobrar no lo encuentra y lo trata como
    // "ya no está a la venta", así que el cajero no podía cobrar lo que acababa
    // de cargar hasta que la recarga llegara (y si fallaba, nunca).
    productosQ.setData([...(productosQ.data ?? []), recienCargado])
    productosQ.reload()
  }

  /**
   * EL RENGLÓN QUE VIENE DE LA BALANZA.
   *
   * Con el peso, la cantidad es el peso y el precio es el de góndola por kilo.
   * Con el precio, la balanza ya hizo la cuenta: se cobra ESE total exacto, el
   * que el cliente tiene en la mano, pero en kilos, para que el stock baje lo
   * que salió y no un kilo por bolsa (ver `renglonDeEtiqueta`).
   */
  function agregarPesado(producto: Producto, etiqueta: EtiquetaDeBalanza) {
    if (emitting) return
    capturarAgregado('balanza')
    // Por peso, el precio por kilo es el especial del cliente si tiene uno.
    const precioPorKilo = especiales.get(producto.id) ?? producto.precio
    const renglon = renglonDeEtiqueta(etiqueta, precioPorKilo, sePesaOMide(producto.unidad))
    contadorLibre += 1
    setItems((prev) => [
      ...prev,
      {
        // Id propio por renglón: dos pesadas del mismo producto son dos cosas
        // distintas y agruparlas perdería una de las dos.
        id: `${producto.id}-${contadorLibre}`,
        productoId: producto.id,
        descripcion: producto.nombre,
        precio: renglon.precio,
        tasaIva: producto.tasaIva,
        cantidad: renglon.cantidad,
        // Lo que no divide exacto es redondeo, no rebaja (ver `Item.redondeo`).
        descuento: 0,
        redondeo: renglon.descuento,
        unidad: renglon.porPeso ? producto.unidad || 'kg' : 'un',
      },
    ])
  }

  /**
   * "TRES PALTAS", cuando la palta se lleva por kilo.
   *
   * El renglón se guarda en la unidad BASE, igual que en el backend: así el
   * stock descuenta los kilos que salieron de la góndola y el documento declara
   * la cantidad real. Lo que el cliente ve dice las paltas, que es como pidió.
   */
  function agregarEnUnidadAlternativa(producto: Producto, cuantas: number) {
    if (emitting) return
    const unidad = producto.unidadAlternativa
    const precioUno = producto.precioUnidadAlternativa
    const equivalencia = producto.equivalenciaUnidadAlternativa
    if (!unidad || precioUno == null || equivalencia == null) return
    capturarAgregado('unidad_alternativa')
    const renglon = renglonEnUnidadAlternativa(cuantas, precioUno, equivalencia)
    contadorLibre += 1
    setItems((prev) => [
      ...prev,
      {
        // Id propio: dos pedidos de paltas son dos renglones, igual que dos
        // pesadas, y sumarlos escondería lo que se cobró en cada uno.
        id: `${producto.id}-${contadorLibre}`,
        productoId: producto.id,
        descripcion: `${producto.nombre} (${cuantas} ${unidad})`,
        precio: renglon.precio,
        tasaIva: producto.tasaIva,
        cantidad: renglon.cantidad,
        descuento: 0,
        redondeo: renglon.descuento,
        unidad: (producto.unidad ?? '').trim() || 'un',
      },
    ])
    setQ('')
    setSel(0)
    searchRef.current?.focus()
  }

  /**
   * EL SIX-PACK O LA CAJA: la pistola leyó su código, o el cajero lo eligió en
   * la lista. Entra en unidades base (seis latas) al precio de la presentación,
   * con lo que no divide exacto al descuento, igual que la segunda unidad. Lo
   * que el cliente ve dice "Six-pack".
   */
  function agregarPresentacion(
    producto: Producto,
    presentacion: { id: string; nombre: string; equivalencia: number; precioDeVenta: number },
    cuantas: number,
    via: ViaDeAgregado = 'presentacion',
    lector = false,
  ) {
    if (emitting) return
    capturarAgregado(via, lector)
    const renglon = renglonDePresentacion(producto.nombre, presentacion, cuantas)
    contadorLibre += 1
    const id = `${producto.id}-${presentacion.id}-${contadorLibre}`
    const envase = renglonDelEnvase(conSuCasco(producto), id, renglon.cantidad)
    setItems((prev) => [
      ...prev,
      {
        // Id propio, como la segunda unidad: dos six-packs pedidos en dos
        // momentos son dos renglones.
        id,
        productoId: producto.id,
        descripcion: renglon.descripcion,
        precio: renglon.precio,
        tasaIva: producto.tasaIva,
        cantidad: renglon.cantidad,
        descuento: 0,
        redondeo: renglon.descuento,
        unidad: (producto.unidad ?? '').trim() || 'un',
        presentacion,
      },
      ...(envase !== null ? [envase] : []),
    ])
    setQ('')
    setSel(0)
    searchRef.current?.focus()
  }

  /** Renglón que no está en el catálogo: descripción y precio a mano. */
  function agregarLibre(descripcion: string, precio: number, tasaIva: '19' | '0', cantidad: number) {
    if (emitting) return
    capturarAgregado('sin_codigo')
    // Nunca se agrupa con otro: dos renglones libres iguales pueden ser cosas
    // distintas, y el cajero espera verlos separados.
    contadorLibre += 1
    setItems((prev) => [
      ...prev,
      { id: `libre-${contadorLibre}`, productoId: null, descripcion, precio, tasaIva, cantidad, descuento: 0, unidad: 'un' },
    ])
    setQ('')
    setSel(0)
    searchRef.current?.focus()
  }

  /** Lo que ya debe el cliente elegido, para decidir si fiarle o no. */
  const deudaDelElegido = deudaDe(effectiveClienteId)

  /** Cuánto debe un cliente hoy. 0 si no debe nada o tiene saldo a favor. */
  function deudaDe(clienteId: string): number {
    const fila = (deudoresQ.data?.deudores ?? []).find((d) => d.clienteId === clienteId)
    return Math.max(fila?.saldoDeudor ?? 0, 0)
  }


  function onSearchKey(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setSel((s) => Math.min(s + 1, Math.max(matches.length - 1, 0)))
      return
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault()
      setSel((s) => Math.max(s - 1, 0))
      return
    }
    if (e.key !== 'Enter') return
    e.preventDefault()
    const t = entrada.term.toLowerCase()
    if (!t) return
    const lector = tecleo.esLector(entrada.term.length)
    // LA ETIQUETA DE LA BALANZA, antes que nada: trae el producto Y el peso
    // adentro, así que resolverla como un código común no encontraría nada y
    // mandaría al cajero a tipear el peso a mano, que es justo lo que evita.
    const etiqueta = leerEtiquetaDeBalanza(entrada.term, formatoBalanza, prefijoBalanza)
    if (etiqueta !== null) {
      const pesado = activos.find((p) => codigosDe(p).includes(etiqueta.codigoProducto))
      if (pesado === undefined) {
        const apagadoPesado = avisoDeApagadoDelCodigo(productosQ.data ?? [], apagados, etiqueta.codigoProducto)
        if (apagadoPesado !== null) {
          toast(apagadoPesado, 'error')
          setQ('')
          return
        }
        capturarNoEncontrado('balanza', etiqueta.codigoProducto, lector)
        toast(`La balanza dice ${etiqueta.codigoProducto} y no hay ningún producto con ese código`, 'error')
        setQ('')
        return
      }
      agregarPesado(pesado, etiqueta)
      setQ('')
      return
    }

    // Por CUALQUIERA de sus códigos: la misma mercadería convive en góndola con
    // el envase viejo y el nuevo, y cada uno trae el suyo.
    const exacto = activos.find((p) => codigosDe(p).includes(t))
    // EL CÓDIGO DEL SIX-PACK O DE LA CAJA: entra esa presentación, no una lata.
    const deUnaPresentacion = exacto === undefined ? presentacionDelCodigo(activos, t) : null
    if (deUnaPresentacion !== null) {
      agregarPresentacion(deUnaPresentacion.producto, deUnaPresentacion.presentacion, entrada.qty, 'codigo', lector)
      return
    }
    const pick = exacto ?? matches[sel] ?? matches[0]
    if (!pick) {
      const apagado = avisoDeApagadoDelCodigo(productosQ.data ?? [], apagados, t)
      if (apagado !== null) {
        toast(apagado, 'error')
        setQ('')
        return
      }
      // SIN CONEXIÓN NO ES "NO EXISTE". Si el catálogo no se pudo cargar, no
      // sabemos si el producto está o no: abrir el alta acá haría que el cajero
      // lo cargue de nuevo y quede duplicado. Se avisa y se reintenta.
      if (productosQ.error) {
        toast('No hay conexión con el sistema: no podemos buscar el producto todavía. Reintentando…', 'error')
        productosQ.reload()
        return
      }
      // No está en el catálogo: en vez de dejar al cajero sin salida con el
      // cliente esperando, se abre el renglón libre con lo que ya tipeó.
      capturarNoEncontrado('enter', entrada.term, lector)
      setLibre(entrada.term)
      return
    }
    add(pick, entrada.qty, exacto ? 'codigo' : 'busqueda', lector, entrada.dicha)
  }

  /** Rebaja en pesos sobre la línea; nunca más de lo que vale. */
  function setDescuento(id: string, descuento: number) {
    setItems((prev) =>
      prev.map((x) =>
        x.id === id
          ? { ...x, descuento: Math.max(0, Math.min(x.precio * x.cantidad - (x.redondeo ?? 0), Math.round(descuento) || 0)) }
          : x,
      ),
    )
  }

  /**
   * LA CUENTA SE CAMBIÓ A MANO: si quedó vacía, el intento de cobro se cierra.
   *
   * Vaciarla es abandonar el cobro, y el cliente siguiente puede comprar
   * exactamente lo mismo (una leche, un pan): con el intento en pie, la clave
   * volvía a coincidir y el servidor le devolvía la venta del cliente anterior.
   */
  function cuentaCambiadaAMano(renglonesQueQuedan: number) {
    if (intentoTrasCambiarLaCuenta(leerIntento(), renglonesQueQuedan) === null) {
      olvidarIntento()
      claveIntento.current = null
    }
  }

  /**
   * EL DESHACER DEL AVISO "Cuenta vaciada": la cuenta vuelve como estaba.
   *
   * La clave del intento de cobro NO vuelve: vaciar la olvidó y el cobro
   * siguiente arma una nueva. Esa clave pudo viajar ya en un cobro, y con ella
   * el servidor podía devolver esa venta en vez de cobrar esta.
   */
  function devolverCuentaVaciada(vez: number) {
    const r = deshacerVaciado(cuentaVaciada.current, vez, {
      renglones: itemsRef.current.length,
      cobrando: cobrandoAhora.current,
    })
    if (!r.ok) {
      toast(avisoDeNoSePudo(r.motivo), 'error')
      return
    }
    cuentaVaciada.current = null
    const { cuenta } = r
    setItems(cuenta.renglones)
    setClienteId(cuenta.clienteId)
    internoAMano.current = cuenta.internoAMano
    setTipoDoc(cuenta.tipoDoc)
    setMedioPago(cuenta.medioPago)
    setPaga(cuenta.paga)
  }

  /** Saca el renglón del carrito. Es la vía explícita, ahora que escribir 0 ya no lo borra. */
  function quitar(id: string) {
    if (emitting) return
    venta.anotar('quitar')
    // A la bitácora, sin esperar: es lo que el dueño mira cuando le sobra plata.
    const quitado = items.find((x) => x.id === id)
    if (quitado !== undefined) {
      void mostradorApi
        .renglonQuitado({
          descripcion: quitado.descripcion,
          cantidad: quitado.cantidad,
          total: lineaTotal(quitado),
          clave: nuevaClaveDeIntento('quitado'),
        })
        .catch(() => {})
    }
    // Con la bebida se va su casco (ver `lib/envase-retornable`).
    cuentaCambiadaAMano(sinSuEnvase(items.filter((x) => x.id !== id), id).length)
    setItems((prev) => sinSuEnvase(prev.filter((x) => x.id !== id), id))
  }

  function setQty(id: string, cantidad: number) {
    // 3 decimales: es lo que aguanta la columna `numeric(14,3)`. Redondear acá
    // evita que la base lo haga en silencio y el ticket muestre otra cosa.
    const cant = Math.round(cantidad * 1000) / 1000
    setItems((prev) => {
      const antes = prev.find((x) => x.id === id)
      const cambiados = prev.map((x) => {
        if (x.id !== id) return x
        // EL SIX-PACK SE CUENTA DE A SIX-PACK: el − y el + suman uno entero, y
        // el precio se vuelve a repartir para que el total siga exacto.
        if (x.presentacion !== undefined && cant > 0) {
          const cuantas = cuantasPresentaciones(cant, x.presentacion.equivalencia)
          const nombre = activos.find((p) => p.id === x.productoId)?.nombre ?? x.descripcion
          const r = renglonDePresentacion(nombre, x.presentacion, cuantas)
          return {
            ...x,
            cantidad: r.cantidad,
            precio: r.precio,
            descripcion: r.descripcion,
            descuento: Math.min(x.descuento, r.precio * r.cantidad - r.descuento),
            redondeo: r.descuento,
          }
        }
        // NO se borra el renglón al llegar a cero. El cajero que selecciona la
        // cantidad y escribe pasa por 0 en el camino, y el renglón desaparecía
        // sin aviso: había que volver a escanear con el cliente esperando. Para
        // sacarlo está el botón de quitar.
        const nueva = cant > 0 ? cant : x.cantidad
        // EL ESCALÓN SE RECALCULA al cambiar la cantidad, para arriba y para
        // abajo: bajar de 50 a 5 tiene que volver al precio de lista, o el
        // negocio regala el precio mayorista por una unidad.
        // Solo si el producto TIENE lista mayorista: sin ella el precio del
        // renglón no se toca, y así el que vino de la balanza o de una etiqueta
        // sigue siendo el que el cliente tiene en la mano.
        const producto = activos.find((p) => p.id === x.productoId)
        const conLista = (producto?.escalonesDePrecio ?? []).length > 0
        // Con precio especial del cliente tampoco: el especial no depende de cuántos lleve.
        const precio =
          producto === undefined || !conLista || especiales.has(producto.id)
            ? x.precio
            : (precioPorCantidad(producto.escalonesDePrecio, nueva) ?? producto.precio)
        // La rebaja se vuelve a topear: si bajás la cantidad y el descuento
        // quedaba más grande que la línea, el cobro se caía con un error que ni
        // decía qué renglón era.
        const redondeo = Math.min(x.redondeo ?? 0, Math.round(precio * nueva))
        return {
          ...x,
          cantidad: nueva,
          precio,
          descuento: Math.min(x.descuento, Math.round(precio * nueva) - redondeo),
          ...(x.redondeo !== undefined ? { redondeo } : {}),
        }
      })
      // La bebida cambió de cantidad: su casco también (ver `lib/envase-retornable`).
      const despues = cambiados.find((x) => x.id === id)
      const bebida = activos.find((p) => p.id === despues?.productoId)
      return antes === undefined || despues === undefined
        ? cambiados
        : envaseAlCambiar(cambiados, id, bebida === undefined ? undefined : conSuCasco(bebida), despues.cantidad - antes.cantidad)
    })
  }

  /** Cuánto suma o resta cada botón: por unidad de a 1, por peso de a 100 g, por six-pack de a six-pack. */
  const paso = (it: Item) => (it.presentacion !== undefined ? it.presentacion.equivalencia : sePesaOMide(it.unidad) ? 0.1 : 1)

  // El cálculo vive en `lib/precios.ts`, no acá: es el espejo del backend
  // (`LineaVenta.subtotal()`) y adentro del componente no había forma de
  // testear esa paridad. Ver el porqué en el encabezado de ese archivo.
  /**
   * Los renglones CON la promo ya adentro, para todo lo que muestre plata.
   *
   * La promo se suma al descuento solo para el cálculo de pantalla; lo que se
   * manda al servidor sigue siendo el descuento a mano, porque la promo la
   * aplica él. Así el total que ve el cliente es el mismo que se cobra.
   */
  const itemsConPromo = useMemo(
    () =>
      items.map((it) => {
        const promo = promoDeItem.get(it.id)
        return promo === undefined ? it : { ...it, descuento: it.descuento + promo.descuento }
      }),
    [items, promoDeItem],
  )
  const ahorro = itemsConPromo.reduce(
    (suma, it, i) => suma + (it.descuento - items[i].descuento),
    0,
  )
  const total = totalVenta(itemsConPromo)
  const ivaTotal = ivaVenta(itemsConPromo)
  /**
   * EL TOPE DE FIADO DEL ELEGIDO.
   *
   * El servidor lo hace valer al emitir; acá se avisa ANTES de cobrar. Sin esto
   * el cajero arma el carrito entero, toca cobrar y recién ahí se entera de que
   * no se le puede fiar, con el cliente adelante.
   */
  const topeDelElegido =
    (clientesQ.data ?? []).find((c) => c.id === effectiveClienteId)?.topeFiado ?? null
  const pasaElTope =
    medioPago === 'fiado' && topeDelElegido !== null && deudaDelElegido + total > topeDelElegido

  /**
   * El vuelto. `null` mientras no haya un monto escrito o no alcance: así el
   * cajero ve el número recién cuando sirve, en vez de un "-$3.210" en rojo
   * mientras todavía está tipeando.
   */
  const pagaCon = paga.trim() === '' ? null : Number(paga.replace(/[^\d]/g, ''))
  /**
   * LO QUE SE COBRA EN EFECTIVO, redondeado a $10.
   *
   * En Chile no circulan monedas de $1 ni $5: un total de $1.234 no se puede
   * pagar en efectivo. La ley redondea al múltiplo de diez más cercano y el
   * empate va a favor del cliente. El DOCUMENTO mantiene el total exacto, que
   * es lo que recibe el SII; lo que se redondea es la plata del cajón.
   */
  const aCobrarEnEfectivo = medioPago === 'efectivo' ? redondearAEfectivo(total) : total
  const redondeo = medioPago === 'efectivo' ? diferenciaDeRedondeo(total) : 0
  const vuelto =
    pagaCon != null && pagaCon >= aCobrarEnEfectivo ? pagaCon - aCobrarEnEfectivo : null
  /** PAGA CON DOS: la parte en efectivo, con su redondeo y su vuelto (ver `lib/pago-mixto`). */
  /** Lo que se reparte entre los dos medios: el total del servidor si las promos lo cambiaron. */
  const totalARepartir = totalParaRepartir(total, totalDelServidor)
  const revisionDePartes = partes !== null && medioPago !== 'fiado' && medioPago !== 'tarjeta' ? pagoEnPartes(partes, totalARepartir) : null
  const efectivoEnPartes = revisionDePartes?.ok ? efectivoDelPago(revisionDePartes.cobros, pagaCon) : null
  /** Billetes con los que es probable que pague, siempre por encima del total. */
  const sugerencias = useMemo(() => {
    if (total <= 0) return []
    const billetes = [1000, 2000, 5000, 10000, 20000]
    const redondos = billetes.filter((b) => b > aCobrarEnEfectivo)
    // El siguiente múltiplo de mil sirve cuando el total ya pasó los $20.000.
    const arriba = Math.ceil(aCobrarEnEfectivo / 1000) * 1000
    const opciones = [
      aCobrarEnEfectivo,
      ...(arriba > aCobrarEnEfectivo ? [arriba] : []),
      ...redondos,
    ]
    // Tres alcanzan ("Justo" y dos billetes) y caben en una sola fila: cada
    // fila de más acá abajo es un renglón menos de la cuenta a la vista.
    return [...new Set(opciones)].slice(0, 3)
  }, [total, aCobrarEnEfectivo])

  /** Qué dice el botón grande de cobrar, y si se puede apretar (ver `cobroQueSeOfrece`). */
  const cobroOfrecido = cobroQueSeOfrece({
    documento: tipoDoc,
    emiteConSii,
    fiado: medioPago === 'fiado',
    monto: clp(total),
    sinFolios: foliosAlCobrar.sinFolios,
    faltaElegirAQuienSeFactura: tipoDoc === 'factura' && !effectiveClienteId,
    exenta: ventaExenta,
  })

  async function emitir() {
    if (emitting || items.length === 0) return
    if (hayQueElegirLocal(local)) {
      venta.noSalio('FALTA_ELEGIR_LOCAL')
      toast(MENSAJE_ELEGIR_LOCAL, 'error')
      return
    }
    if (!effectiveClienteId) {
      venta.noSalio(medioPago === 'fiado' ? 'FIADO_SIN_CLIENTE' : tipoDoc === 'factura' ? 'FACTURA_SIN_CLIENTE' : 'FALTA_CONSUMIDOR_FINAL')
      // Tres causas distintas y el mensaje viejo contaba una sola: al vender una
      // boleta sin Consumidor Final decía "necesitas un cliente con RUT", que no
      // tiene nada que ver y manda al comerciante a cargar datos al vicio.
      toast(
        medioPago === 'fiado'
          ? `Para fiar elige a quién: la deuda queda en su fiado`
          : tipoDoc === 'factura'
            ? clientesFactura.length > 0
              ? 'Elige a quién le facturas'
              : `Para facturar necesitas un ${terminos.cliente.min} con RUT`
            : `Falta el ${terminos.cliente.min} "Consumidor final". Créalo en ${terminos.cliente.plural}.`,
        'error',
      )
      return
    }
    // Antes de crear nada: si al cliente le falta un dato de la factura, el
    // backend la rechaza y el intento queda como borrador.
    if (avisoDeFactura) {
      venta.noSalio('FACTURA_SIN_DATOS')
      toast(avisoDeFactura, 'error')
      return
    }
    if (avisoDeFolios) {
      venta.noSalio('SIN_FOLIOS')
      toast(avisoDeFolios, 'error')
      return
    }
    // "Tarjeta" existe solo con máquina: si la máquina se fue justo ahora, se dice en vez de cobrar.
    if (medioPago === 'tarjeta' && !conMaquina) {
      venta.noSalio('TARJETA_SIN_MAQUINA')
      toast('Este equipo ya no tiene máquina para cobrar. Elige Débito o Crédito y cobra a mano.', 'error')
      return
    }
    // PAGA CON DOS: las partes tienen que sumar exacto, antes de crear nada.
    const enPartes = partes !== null && medioPago !== 'fiado' && medioPago !== 'tarjeta' ? pagoEnPartes(partes, totalARepartir) : null
    if (enPartes !== null && !enPartes.ok) {
      venta.noSalio('PAGO_EN_PARTES_NO_CUADRA')
      toast(enPartes.motivo, 'error')
      return
    }
    // EL DESCUENTO A MANO SOBRE EL TOPE pide la clave de un administrador
    // antes de cobrar, y queda en la bitácora quién lo autorizó.
    const sinAutorizar = descuentosSinAutorizar(items, config?.topeDescuentoManual)
    if (sinAutorizar.length > 0) {
      venta.noSalio('DESCUENTO_SIN_AUTORIZAR')
      setDescuentosAAutorizar(sinAutorizar)
      return
    }
    venta.cobrar({ medio_de_pago: medioPago, documento: tipoDoc, cantidad_items: items.length })
    setEmitiendo(true)
    const tipo = tipoDoc
    let monto = total
    const aFiado = medioPago === 'fiado'
    /** La venta que este intento alcanzó a crear, por si el servidor la rechaza al emitir. */
    let borradorDelIntento: string | null = null
    try {
      if (!(await preciosAlDiaParaCobrar())) {
        venta.noSalio('PRECIOS_CAMBIARON')
        return
      }
      const lineas: LineaVenta[] = items.map((it) => ({
        productoId: it.productoId,
        descripcion: it.descripcion,
        cantidad: it.cantidad,
        precioUnitarioBruto: it.precio,
        tasaIva: it.tasaIva,
        // El redondeo va DENTRO del descuento (un servidor de antes cobra lo
        // mismo) y además dicho aparte: el servidor no lo cuenta para el tope
        // ni le saca la promo al renglón.
        descuento: it.descuento + (it.redondeo ?? 0),
        ...((it.redondeo ?? 0) > 0 ? { redondeo: it.redondeo } : {}),
        unidadMedida: it.unidad,
        // El casco va como garantía del envase, sin IVA (ver `lib/envase-retornable`).
        ...(it.envaseDe !== undefined ? { garantiaEnvase: true } : {}),
      }))
      // LA CAJA QUE SE CERRÓ EN OTRO EQUIPO (ver `lib/turno-al-cobrar`): solo
      // se pregunta si la pantalla la cree abierta, y se dice una vez.
      const hayTurnoAhora = hayTurnoQ.data === true ? await cajaApi.hayTurnoAbierto().catch(() => null) : null
      if (seCerroLaCajaAlCobrar(hayTurnoQ.data, hayTurnoAhora)) {
        hayTurnoQ.setData(false)
        setUsaCaja(true)
        cajaAbiertaQ.reload()
        venta.noSalio('CAJA_CERRADA_EN_OTRO_EQUIPO')
        setPreguntaCajaCerrada(true)
        return
      }
      // CON LA CAJA CERRADA SE PREGUNTA ANTES DE COBRAR (auditoría del 03-11-2026).
      if (
        hayQuePreguntarPorLaCajaCerrada({
          hayTurno: hayTurnoQ.data,
          usaCaja,
          fiado: aFiado,
          yaDijoQueCobraSinAbrir: cobraSinAbrir.current,
        })
      ) {
        venta.noSalio('CAJA_CERRADA')
        setPreguntaCajaCerrada(true)
        return
      }
      // Fiado es una venta a crédito también para el SII: el documento sale
      // igual, lo que no ocurre es el pago.
      const formaPago = aFiado ? 'credito' : 'contado'
      const intento = intentoParaCobrar(
        leerIntento(),
        firmaDelCobro({ tipoDocumento: tipo, clienteId: effectiveClienteId, formaPago, lineas }),
        nuevaClaveDeCobro,
      )
      guardarIntento(intento)
      claveIntento.current = intento.clave
      const { id } = await ventasApi.crearBorrador({
        tipoDocumento: tipo,
        clienteId: effectiveClienteId,
        fecha: new Date().toISOString(),
        formaPago,
        lineas,
        claveIdempotencia: intento.clave,
        autorizacionDescuentoId: autorizacionParaLaVenta(items, config?.topeDescuentoManual),
        ...(tipo === 'ticket' && autorizacionInterno.current ? { autorizacionInternoId: autorizacionInterno.current } : {}),
        ...(cobraSinAbrir.current ? { conCajaCerrada: true } : {}),
      })
      borradorDelIntento = id
      // LO QUE SE COBRA CALZA CON LA BOLETA: con promociones, el total lo decide
      // el servidor. Si no se pudo preguntar, se sigue con el de la pantalla.
      if (conPromociones) {
        const delServidor = await ventasApi
          .consultar(id)
          .then((v) => v.totales.total)
          .catch(() => null)
        const revision = delServidor === null ? null : revisarTotalDelServidor(monto, delServidor, totalAvisado.current)
        if (revision?.tipo === 'avisar') {
          totalAvisado.current = delServidor
          // El cobro que sigue es otro intento, con la cuenta que se vea
          // entonces: con la misma clave recuperaría ESTE borrador y volvería a
          // emitir lo de antes. Y este se anula, igual que cuando la máquina no
          // cobra (`volverALaCuenta`): nunca gastó folio ni movió plata, y
          // dejarlo ahí llenaba Mis ventas de "borradores pendientes" que el
          // comerciante no sabe de dónde salieron.
          void ventasApi.anular(id).catch(() => {})
          olvidarIntento()
          claveIntento.current = null
          borradorDelIntento = null
          promosQ.reload()
          venta.noSalio('TOTAL_CAMBIO_POR_PROMOCION')
          // PAGA CON DOS: las partes se vuelven a pedir sobre el total nuevo.
          // Repartidas sobre el de antes, la segunda imputaba de más y el
          // servidor la rechazaba para siempre.
          setTotalDelServidor({ pantalla: total, servidor: delServidor as number })
          if (enPartes !== null) {
            setPartes((prev) => (prev === null ? prev : repartirDeNuevo(prev, delServidor as number)))
            toast(`${revision.mensaje} Vuelve a repartir los ${clp(delServidor as number)} entre los dos medios.`, 'error')
          } else {
            toast(revision.mensaje, 'error')
          }
          return
        }
        totalAvisado.current = null
        if (delServidor !== null) monto = delServidor
      }
      // Y nunca se cobra con dos medios algo que no suma exacto lo de la boleta.
      if (enPartes?.ok && !lasPartesSuman(enPartes.cobros, monto)) {
        void ventasApi.anular(id).catch(() => {})
        olvidarIntento()
        claveIntento.current = null
        borradorDelIntento = null
        setTotalDelServidor({ pantalla: total, servidor: monto })
        setPartes((prev) => (prev === null ? prev : repartirDeNuevo(prev, monto)))
        venta.noSalio('PAGO_EN_PARTES_NO_CUADRA')
        toast(`La venta queda en ${clp(monto)}. Vuelve a repartir ese total entre los dos medios.`, 'error')
        return
      }
      // CON LA MÁQUINA, la pantalla llega hasta el borrador (D5 del PRD). El monto
      // lo lee el servidor de este borrador, y la boleta y el cobro en la caja los
      // hace él cuando la máquina aprueba: acá no se emite ni se registra nada.
      if (medioPago === 'tarjeta') {
        if (!cobroEnMaquina.cobrar({ ventaId: id, monto, documento: tipo })) {
          venta.noSalio('MAQUINA_NO_RECIBIO')
          toast('No pudimos mandar el cobro a la máquina. Prueba de nuevo o cobra a mano.', 'error')
        }
        return
      }
      // EL PENDIENTE VA ANTES DE EMITIR (ver `lib/pendiente-antes-de-emitir`):
      // si la boleta sale y la respuesta se pierde, la venta igual queda en
      // Cobros pendientes. El cobro de abajo lo reemplaza y lo borra al entrar.
      if (!aFiado) {
        pendientesAntesDeEmitir({
          ventaId: id,
          clienteId: effectiveClienteId,
          clave: intento.clave,
          detalle: `${nombreDocumento(tipo)} de ${clp(monto)}`,
          fecha: new Date().toISOString(),
          cobros: enPartes?.ok ? enPartes.cobros : [{ medioPago, monto }],
        }).forEach((p) => cobrosPendientes.anotar(p))
      }
      const { correlativo } = await ventasApi.emitir(id)
      // Foto de la venta para el ticket: el carrito se vacía enseguida (abajo)
      // para que el mostrador siga, así que si no se guarda acá se pierde.
      const ticket: DatosTicket = {
        ...cabeceraDelTicket(config),
        emisor: emisorDelLocal(emisorQ.data ?? null, localParaElPapel(local)),
        tipoDocumento: tipo,
        correlativo: correlativo ?? null,
        // El folio lo completa `completarElPapel`, apenas fiscal lo confirma.
        folio: null,
        boletaPendiente: tipo === 'boleta' && foliosAlCobrar.boletaPendiente !== null,
        fecha: new Date().toISOString(),
        // Con la promo adentro, igual que el IVA y el total de abajo: el
        // servidor la aplica a las líneas del documento, y el papel tiene que
        // decir lo mismo que el documento.
        lineas: itemsConPromo.map((it) => ({
          descripcion: it.descripcion,
          cantidad: it.cantidad,
          unidad: it.unidad,
          precioUnitario: it.precio,
          // En el papel, como antes: lo que se restó del renglón, redondeo incluido.
          descuento: it.descuento + (it.redondeo ?? 0),
          total: lineaTotal(it),
        })),
        // El neto es SOLO lo gravado: lo exento va en su propio renglón y
        // sumarlo acá lo imprimía dos veces (regla y test en lib/precios).
        neto: netoVenta(itemsConPromo),
        exento: exentoVenta(itemsConPromo),
        iva: ivaTotal,
        total: monto,
        // Con dos medios el papel dice cuánto con cada uno, y la parte en
        // efectivo con su redondeo y su vuelto.
        medioPago: enPartes?.ok ? undefined : medioPago,
        detalleDelPago: enPartes?.ok ? textoDelPagoEnPartes(enPartes.cobros, pagaCon) : undefined,
        vuelto: enPartes?.ok ? (efectivoDelPago(enPartes.cobros, pagaCon)?.vuelto ?? null) : undefined,
        // El ticket ya sabía imprimir "Paga con" y "Vuelto"; lo que faltaba era
        // el dato. Solo en efectivo: con tarjeta no hay vuelto.
        paga: medioPago === 'efectivo' && !enPartes?.ok ? pagaCon : null,
        clienteNombre:
          effectiveClienteId !== ''
            ? ((clientesQ.data ?? []).find((c) => c.id === effectiveClienteId)?.nombre ?? null)
            : null,
        // La factura lleva a quién va: RUT, razón social, giro y dirección.
        receptor: receptorDelPapel(tipo, null, (clientesQ.data ?? []).find((c) => c.id === effectiveClienteId)),
      }
      // Fiado: no entra plata. La deuda ya quedó anotada en la cuenta
      // corriente del cliente al emitirse la venta (lo hace tesorería al
      // escuchar `comprobante.emitido`), así que acá no hay cobro que
      // registrar y meterlo a la caja sería declarar plata que no está.
      //
      // Si no, la plata entra sola a la caja, pero en OTRA llamada: si esta
      // falla la venta ya está emitida. Se anota antes de intentarla y se borra
      // al confirmarse, así un fallo (o un cierre del navegador) queda
      // registrado y se puede reintentar desde Caja en vez de perderse.
      if (aFiado) {
        toast(`Anotado en el fiado de ${nombreDelCliente || 'el cliente'}`)
      } else if (enPartes?.ok) {
        // PAGA CON DOS: un cobro por medio contra la misma venta, cada uno a
        // la caja de su medio y con su propia clave (la del intento con el
        // número de la parte), así el reintento no cobra dos veces ninguna.
        const fechaCobro = new Date().toISOString()
        let fallo = false
        for (const [i, c] of enPartes.cobros.entries()) {
          const parte = i + 1
          const claveDeLaParte = `${intento.clave}:cobro:${parte}`
          cobrosPendientes.anotar({
            ventaId: id,
            clienteId: effectiveClienteId,
            monto: c.monto,
            medioPago: c.medioPago,
            fecha: fechaCobro,
            detalle: `${nombreDocumento(tipo)} de ${clp(monto)} (${nombreDelMedio(c.medioPago)} ${clp(c.monto)})`,
            claveIdempotencia: claveDeLaParte,
            parte,
          })
          try {
            await cajaApi.registrarCobro({
              claveIdempotencia: claveDeLaParte,
              clienteId: effectiveClienteId,
              fecha: fechaCobro,
              medioPago: c.medioPago,
              imputaciones: [{ ventaId: id, monto: c.monto, saldoPendiente: c.monto }],
            })
            cobrosPendientes.resolver(id, parte)
          } catch {
            // Queda anotada como pendiente y se resuelve desde Caja; la otra
            // parte se intenta igual, que es plata que ya está en la mano.
            fallo = true
          }
        }
        if (fallo) toast('Venta emitida, pero una parte del cobro no entró a la caja. Resuélvelo en Caja.', 'error')
        // EL REDONDEO DE LA PARTE EN EFECTIVO, aparte del cobro, igual que
        // cuando paga todo en efectivo: el cobro imputa lo exacto y la
        // diferencia de monedas entra como movimiento propio de la caja.
        const redondeoDeLaParte = efectivoDelPago(enPartes.cobros, null)?.redondeo ?? 0
        if (redondeoDeLaParte !== 0 && cuentaCaja) {
          try {
            await cajaApi.redondeo(
              cuentaCaja.id,
              redondeoDeLaParte,
              `Redondeo en efectivo (${nombreDocumento(tipo)} ${correlativo ?? ''})`.trim(),
              `redondeo:${id}`,
            )
          } catch {
            toast('El redondeo no quedó anotado en la caja: avísale al administrador al cerrar', 'error')
          }
        }
      } else {
        // El cobro manda solo el MEDIO: la cuenta la resuelve el backend desde
        // la configuración del local (C1). Así el débito entra a "Transbank por
        // cobrar" y el efectivo al cajón, sin que el cajero elija nada.
        const fechaCobro = new Date().toISOString()
        cobrosPendientes.anotar({
          ventaId: id,
          clienteId: effectiveClienteId,
          monto,
          medioPago,
          fecha: fechaCobro,
          detalle: `${nombreDocumento(tipo)} de ${clp(monto)}`,
          claveIdempotencia: `${intento.clave}:cobro`,
        })
        try {
          await cajaApi.registrarCobro({
            // La MISMA clave del intento de venta, con sufijo: el cobro es la
            // otra mitad de ese intento, asi que un reintento del mostrador
            // no puede cobrar dos veces la misma venta. Sale de `intento`, que
            // es de ESTE cobro, y no de `claveIntento.current`: tocar "Vaciar"
            // o quitar el último renglón mientras se emitía la borraba, y el
            // cobro viajaba como "null:cobro" (auditoría del 12-11-2026, C1).
            claveIdempotencia: `${intento.clave}:cobro`,
            clienteId: effectiveClienteId,
            fecha: fechaCobro,
            medioPago,
            imputaciones: [{ ventaId: id, monto, saldoPendiente: monto }],
          })
          cobrosPendientes.resolver(id)
          // EL REDONDEO DEL EFECTIVO, aparte del cobro.
          //
          // El cobro imputa el total EXACTO de la venta, que es lo que dice el
          // documento; la diferencia de hasta $5 que se le perdona (o se le
          // cobra) al cliente entra como movimiento propio de la caja. Así el
          // cajón cuadra al arquear y esa diferencia es un número que se puede
          // mirar, en vez de un descuadre de monedas que nadie sabía explicar.
          if (redondeo !== 0 && cuentaCaja) {
            try {
              await cajaApi.redondeo(
                cuentaCaja.id,
                redondeo,
                `Redondeo en efectivo (${nombreDocumento(tipo)} ${correlativo ?? ''})`.trim(),
                `redondeo:${id}`,
              )
            } catch {
              // No frena la venta: es una diferencia de monedas y el cobro ya
              // entró. Pero SE DICE, que es lo que faltaba: el `catch` vacío se
              // comía el 403 que se comía el cajero por no tener Caja, así que
              // el descuadre aparecía recién al arquear y nadie sabía de dónde
              // salía. Ahora la ruta es suya (`/cuentas/:id/redondeos`) y lo
              // que quede sin anotar se avisa en el momento.
              toast('El redondeo no quedó anotado en la caja: avísale al administrador al cerrar', 'error')
            }
          }
        } catch {
          // Incluye el 422 de "medio sin cuenta configurada" (C1): el cobro
          // queda anotado como pendiente y se resuelve desde Caja.
          toast('Venta emitida, pero el cobro no entró a la caja. Resuélvelo en Caja.', 'error')
        }
      }
      venta.completada()
      limpiarParaLaSiguiente()
      setUltima(ticket)
      ultimaRef.current = ticket
      if (tipo !== 'ticket') void completarElPapel(id, ticket, tipo)
      else if (salePapelAhora(imprimirAlCobrar, tipo, 'cobrada')) imprimirTicket()
      // Que las últimas ventas y los más vendidos vean esta venta.
      ventasQ.reload()
      searchRef.current?.focus()
      toast(`${nombreDocumento(tipo)} ${tipo === 'ticket' ? 'registrado' : 'emitida'} · ${clp(monto)}`)
    } catch (err) {
      venta.noSalio(err, borradorDelIntento !== null)
      if (esRechazoDelServidor(err)) {
        // EL SERVIDOR DIJO QUE NO (factura sin datos, tope de fiado): no se
        // hizo nada, y el cobro que sigue es un intento nuevo. Con la misma
        // clave recuperaba esta venta rechazada y repetía el error hasta
        // recargar. El borrador que alcanzó a quedar se anula: no tomó folio.
        olvidarIntento()
        claveIntento.current = null
        if (borradorDelIntento !== null) {
          // No salió: el pendiente anotado antes de emitir no tiene venta detrás.
          cobrosPendientes.resolver(borradorDelIntento)
          void ventasApi.anular(borradorDelIntento).catch(() => undefined)
        }
        if (detalleDelError(err).codigo === 'DESCUENTO_SIN_AUTORIZAR') {
          // La autorización venció, ya se usó o no alcanza: se pide de nuevo la clave ahí mismo.
          const sinAutorizacion = olvidarAutorizaciones(items)
          setItems(sinAutorizacion)
          const aPedir = descuentosSinAutorizar(sinAutorizacion, config?.topeDescuentoManual)
          if (aPedir.length > 0) setDescuentosAAutorizar(aPedir)
        }
        if (detalleDelError(err).codigo === CODIGO_INTERNO_SIN_AUTORIZAR) {
          // Venció o ya se usó: se pide la clave de nuevo ahí mismo.
          autorizacionInterno.current = null
          setPidiendoClaveInterno(true)
        }
        if (detalleDelError(err).codigo === CODIGO_CAJA_CERRADA_AL_VENDER) {
          // El servidor sabe que la caja está cerrada aunque la pantalla no:
          // se pregunta lo mismo, en vez de mostrar el error.
          hayTurnoQ.setData(false)
          setUsaCaja(true)
          setPreguntaCajaCerrada(true)
        } else {
          toast(err instanceof Error ? err.message : 'No se pudo emitir', 'error')
        }
      } else if (err instanceof SinConexionError) {
        // Sin respuesta no se sabe si entró: la clave queda, y el reintento
        // con la misma cuenta devuelve la venta que ya estaba.
        toast('No supimos si el cobro entró. Vuelve a cobrar sin cambiar la cuenta: si ya había entrado, no se cobra dos veces.', 'error')
      } else {
        toast(err instanceof Error ? err.message : 'No se pudo emitir', 'error')
      }
    } finally {
      setEmitiendo(false)
    }
  }

  /**
   * El mostrador queda listo para la venta que sigue. Lo usan el cobro de
   * siempre y el de la máquina, que termina en otro momento: si cada uno limpiara
   * por su cuenta, lo próximo que haya que limpiar se olvidaría en uno de los dos.
   */
  function limpiarParaLaSiguiente() {
    // Cobro terminado: la venta que venga es un intento nuevo.
    claveIntento.current = null
    // El folio que esperaba la venta anterior ya no es de esta.
    setFolioQueNoLlego(null)
    olvidarIntento()
    // Reset instantáneo: el mostrador sigue, el aviso no bloquea. El carrito
    // guardado se borra acá y no solo en el efecto: si el cajero salió de
    // Vender a mitad del cobro, el efecto ya no corre y al volver aparecía la
    // cuenta ya cobrada, lista para cobrarla de nuevo.
    guardarCarrito([])
    setItems([])
    setPaga('')
    setPartes(null)
    setTotalDelServidor(null)
    // La venta que sigue vuelve a boleta, aunque esta haya salido sin boleta.
    internoAMano.current = false
    autorizacionInterno.current = null
    setTipoDoc(tipoDocPorDefecto)
    setMedioPago('efectivo')
    // El cliente elegido también se limpia: si quedaba uno con la ficha
    // completa, la venta siguiente le salía facturada a esa persona.
    setClienteId('')
    // Si esta se cobró a mano porque la máquina falló, la que sigue vuelve a la máquina.
    cobroEnMaquina.volverALaMaquina()
    // Cada venta gasta un folio: la que sigue tiene que saber si queda alguno.
    if (emiteConSii) preparacionQ.reload()
  }

  /**
   * LA MÁQUINA APROBÓ, y el servidor ya emitió la venta y registró el cobro en la
   * caja (§13.4 del PRD). Acá no se emite ni se cobra nada: queda el papel listo,
   * como en el cobro de siempre, y la cuenta limpia.
   *
   * El papel sale de la venta del servidor y no del carro: si la página se
   * recargó a mitad del cobro, el carro ya no sabe qué documento se eligió.
   */
  async function cobradaConLaMaquina(cobro: CobroEnMaquina, ventaId: string) {
    venta.completada({ con_maquina: true })
    limpiarParaLaSiguiente()
    ventasQ.reload()
    let detalle: Venta | null = null
    try {
      detalle = await ventasApi.consultar(ventaId)
    } catch {
      /* sin el detalle no hay papel: la venta ya está emitida y se reimprime desde las últimas ventas */
    }
    const tipo = detalle?.tipoDocumento ?? cobro.venta?.tipoDocumento
    const documento = tipo === 'factura' || tipo === 'ticket' ? tipo : 'boleta'
    // Con el medio REAL: si el cliente eligió efectivo en la máquina, el aviso
    // lo dice, porque hay plata que recibir y el cajón que cuadrar.
    toast(
      avisoConElMedioReal(
        `${nombreDocumento(documento)} ${documento === 'ticket' ? 'registrado' : 'emitida'} · ${clp(detalle?.totales.total ?? cobro.monto)}`,
        cobro,
      ),
    )
    if (detalle === null) return
    const ticket = papelDeLaVenta(detalle, null, textoDelPago(cobro))
    setUltima(ticket)
    ultimaRef.current = ticket
    if (documento !== 'ticket') void completarElPapel(ventaId, ticket, documento)
    else if (salePapelAhora(imprimirAlCobrarRef.current, documento, 'cobrada')) imprimirTicket()
  }

  /**
   * EL COBRO CON LA MÁQUINA NO SE HIZO y la cuenta vuelve a la pantalla.
   *
   * El borrador se anula sin gastar folio, porque nunca se emitió (M1-RF1). Y la
   * clave de la venta se renueva: con la misma, el cobro siguiente recuperaría
   * este borrador anulado en vez de armar uno con lo que haya en la cuenta.
   */
  async function volverALaCuenta(ventaId: string, motivo: MotivoDeVolver) {
    venta.noSalio(`MAQUINA_${motivo.toUpperCase()}`)
    try {
      await ventasApi.anular(ventaId)
    } catch {
      // Queda un borrador suelto, sin folio ni plata: no frena el mostrador.
    }
    claveIntento.current = null
    olvidarIntento()
    if (motivo === 'cancelado') toast('Cobro cancelado')
  }

  // El folio llegó a pedido: el ticket ya lo tiene en este render, sale el papel.
  const [imprimirConFolio, setImprimirConFolio] = useState(false)
  useEffect(() => {
    if (!imprimirConFolio) return
    setImprimirConFolio(false)
    imprimirTicket()
  }, [imprimirConFolio])

  const itemsRef = useRef<Item[]>([])
  const emitirRef = useRef(emitir)
  emitirRef.current = emitir
  const consultandoRef = useRef(consultando)
  consultandoRef.current = consultando

  // El carrito sobrevive a cambiar de pantalla y a un F5 sin querer, que está
  // pegado a los atajos que el cajero usa todo el día.
  useEffect(() => {
    guardarCarrito(items)
    itemsRef.current = items
  }, [items])

  // El toque en "Tarjeta" cobra acá, un render después: así `emitir` ya ve la
  // tarjeta elegida y el cliente que corresponde a ese medio.
  useEffect(() => {
    if (!cobrarAlTocarTarjeta) return
    setCobrarAlTocarTarjeta(false)
    void emitirRef.current()
  }, [cobrarAlTocarTarjeta])

  // Cuenta vacía, pago en partes olvidado: la cuenta que siga parte de un solo medio.
  useEffect(() => {
    if (items.length === 0) setPartes(null)
  }, [items.length])

  // Abierta la caja desde la pregunta, se cobra con el turno ya abierto.
  useEffect(() => {
    if (!cobrarTrasLaCaja) return
    setCobrarTrasLaCaja(false)
    void emitirRef.current()
  }, [cobrarTrasLaCaja])

  // Autorizado el descuento, se cobra con los renglones ya marcados.
  useEffect(() => {
    if (!cobrarTrasAutorizar) return
    setCobrarTrasAutorizar(false)
    void emitirRef.current()
  }, [cobrarTrasAutorizar])

  // Cuando se cierra la pantalla de la máquina, el foco vuelve al buscador, como después de cualquier venta.
  useEffect(() => {
    if (!cobroEnMaquina.abierta) searchRef.current?.focus()
  }, [cobroEnMaquina.abierta])

  // EL CURSOR VUELVE AL BUSCADOR CUANDO EL BUSCADOR SE DESBLOQUEA (auditoría
  // del 03-11-2026). Al terminar el cobro se le pedía el foco mientras todavía
  // estaba bloqueado por el cobro, y el navegador no se lo daba: la primera
  // pasada del cliente siguiente se perdía, sin sonido ni aviso.
  useEffect(() => {
    if (emitting) return
    const enfocado = document.activeElement
    const enUnCampo =
      enfocado instanceof HTMLInputElement || enfocado instanceof HTMLTextAreaElement || enfocado instanceof HTMLSelectElement
    // Si el cajero ya está escribiendo en otro campo, o hay una ventana encima, no se le quita.
    if (!enUnCampo && document.querySelector('[role="dialog"]') === null) searchRef.current?.focus()
  }, [emitting])

  // LA PISTOLA SIEMPRE ESCRIBE EN EL BUSCADOR, esté donde esté el cursor (ver `lib/pistola-fuera-del-buscador`).
  usePistolaAlBuscador({
    buscador: searchRef,
    activo: true,
    // Lo mismo que el Enter del buscador, con el código ya escrito ahí.
    alLeer: () =>
      searchRef.current?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })),
  })

  // Atajos del cajero: F2 cobra, F3 ve un precio, F4 alterna boleta/factura, Esc limpia.
  useEffect(() => {
    function onKey(e: globalThis.KeyboardEvent) {
      // Viendo un precio, F2 no cobra ni F4 cambia el documento: la cuenta
      // que quedó atrás no es lo que el cajero tiene en la mano.
      if (consultandoRef.current) {
        if (e.key === 'F2' || e.key === 'F3' || e.key === 'F4') e.preventDefault()
        return
      }
      if (e.key === 'F3') {
        e.preventDefault()
        setConsultando(true)
      } else if (e.key === 'F2') {
        e.preventDefault()
        emitirRef.current()
      } else if (e.key === 'F4') {
        e.preventDefault()
        // Con carrito armado se pregunta: cambiar de boleta a factura con una
        // sola tecla, sin querer, cambia el documento que se le entrega al
        // cliente. Se lee por ref y no dentro de un updater, porque el updater
        // corre dos veces en desarrollo y preguntaba dos veces.
        if (itemsRef.current.length > 0 && !window.confirm('¿Cambiar el tipo de documento de esta venta?')) {
          return
        }
        internoAMano.current = false
        setTipoDoc((t) => (t === 'boleta' ? 'factura' : 'boleta'))
      } else if (e.key === 'Escape') {
        e.preventDefault()
        setQ('')
        searchRef.current?.focus()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  if (productosQ.loading || clientesQ.loading) return <Loading />

  const textoBarraCuenta = barraDeLaCuenta(items.length, cuentaALaVista)
  const compactar = hayQueCompactar(items.length, altoDeLaLista)
  const abierto = renglonAbierto(
    items.map((it) => it.id),
    renglonElegido,
  )
  /**
   * Sin máquina, los cinco de siempre; con máquina, Débito y Crédito son
   * "Tarjeta". Y de esos, solo los que esta persona puede usar: el que no fía
   * no ve el botón Fiado (ver `lib/fiar-con-permiso`).
   */
  const mediosOfrecidos = mediosQuePuedeUsar(mediosDelMostrador(conMaquina), fia)

  return (
    // EL MOSTRADOR OCUPA LA PANTALLA ENTERA (en pantallas grandes). Los
    // productos scrollean a la izquierda, la cuenta a la derecha, y el total con
    // Cobrar quedan siempre abajo a la vista. En una sola columna que crecía, o
    // Cobrar se iba debajo del borde, o el bloque pegado abajo tapaba los
    // renglones de la cuenta.
    <div className="lg:flex lg:h-full lg:min-h-0 lg:flex-col">
      {/* En una pantalla grande pero baja (un notebook chico, o zoom 125 %),
          el título y su bajada se esconden: el menú ya dice "Vender", y esos
          80 px son un renglón más de la cuenta y el botón de cobrar a la vista. */}
      <div className="lg:[@media(max-height:950px)]:hidden">
        <PageHeader
          title="Vender"
          subtitle="Escanea, busca o toca un producto. Cobra y listo."
        />
      </div>

      <AvisoConsolidado accion="vender" />

      <AvisoCajaCerrada cuentas={cuentasQ.data ?? []} abiertaQ={hayTurnoQ} />

      <CobrosPendientes />

      {/* En tablet la cuenta tiene que verse sin scrollear: dos columnas ya desde md. */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-[1fr_300px] lg:min-h-0 lg:flex-1 lg:grid-cols-[1fr_340px] lg:grid-rows-[minmax(0,1fr)] lg:gap-6 xl:grid-cols-[1fr_380px]">
        <div className="lg:flex lg:min-h-0 lg:flex-col lg:pr-1">
          {/* La primera vez, el tutorial se ofrece acá en una línea y no en una
              ventana: en el mostrador puede haber alguien atendiendo. */}
          <OfertaDelRecorrido />
          <div className="relative mb-2">
            <input
              ref={searchRef}
              data-recorrido="pos-buscar"
              data-ph-capture-attribute-elemento="pos-buscar"
              autoFocus
              value={q}
              onChange={(e) => {
                tecleo.cambio(q, e.target.value)
                setQ(e.target.value)
                setSel(0)
              }}
              onKeyDown={onSearchKey}
              disabled={emitting}
              placeholder={
                emitting
                  ? 'Cobrando… espera a que termine'
                  : `Busca un ${terminos.producto.min} o escanea el código`
              }
              // EL CAMPO MÁS USADO DEL SISTEMA: más alto que cualquier otro,
              // borde que responde al pasar el mouse y foco visible. El cajero
              // vuelve acá después de cada producto.
              className="w-full rounded-xl border border-linea bg-white py-3.5 pl-4 pr-28 text-base transition-colors placeholder:text-grisclaro hover:border-grisclaro focus:border-acento disabled:bg-bgsoft disabled:text-grisclaro"
            />
            {/* VER UN PRECIO sin armar una venta: antes se agregaba a la cuenta y
                se vaciaba (ver `lib/consultar-precio`). */}
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => setConsultando(true)}
              disabled={emitting}
              data-ph-capture-attribute-elemento="pos-ver-precio"
              className="absolute right-1.5 top-1.5 min-h-11 rounded-lg px-3 text-sm font-medium text-acento hover:bg-bgsoft disabled:text-grisclaro"
            >
              Ver precio
            </button>
            {matches.length > 0 && (
              <div className="anim-flotante absolute z-10 mt-1.5 w-full overflow-hidden rounded-xl border border-linea bg-white shadow-[0_12px_32px_rgba(26,34,49,.10)]">
                {matches.map((p, i) => (
                  <div key={p.id}>
                    <button
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => add(p, entrada.qty, 'busqueda', false, entrada.dicha)}
                      data-ph-capture-attribute-elemento="pos-resultado"
                      className={`flex w-full items-center justify-between border-l-2 px-4 py-3 text-left text-sm transition-colors hover:bg-bgsoft ${
                        // El elegido con las flechas se marca con un filo del
                        // color de la marca: solo con el fondo gris no se
                        // distingue del que está bajo el mouse.
                        i === sel ? 'border-acento bg-bgsoft' : 'border-transparent'
                      }`}
                    >
                      <span>
                        {entrada.qty > 1 && (
                          <span className="mr-2 font-mono tabular-nums text-xs text-acento">
                            {entrada.qty} ×
                          </span>
                        )}
                        {p.nombre}
                        {p.codigo && (
                          <span className="ml-2 font-mono tabular-nums text-xs text-grisclaro">{p.codigo}</span>
                        )}
                      </span>
                      <span className="font-mono tabular-nums">{clp(p.precio)}</span>
                    </button>
                    {/* LAS PRESENTACIONES: el six-pack, la caja, la palta de a una.
                        El cliente pide "un six-pack" y el cajero no hace la cuenta. */}
                    {presentacionesParaVender(p).map((pr) => (
                      <button
                        key={pr.id}
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => agregarPresentacion(p, pr, entrada.qty)}
                        className="flex min-h-11 w-full items-center justify-between border-t border-linea px-4 py-2 text-left text-xs text-gris hover:bg-bgsoft"
                      >
                        <span>
                          {entrada.qty > 1 ? `${entrada.qty} × ` : ''}
                          {pr.nombre}
                        </span>
                        <span className="font-mono tabular-nums">{clp(pr.precioDeVenta * entrada.qty)}</span>
                      </button>
                    ))}
                    {/* LA SEGUNDA FORMA DE PEDIRLO, de un servidor de antes que
                        todavía no manda presentaciones. */}
                    {p.presentaciones === undefined && p.unidadAlternativa && p.precioUnidadAlternativa != null && (
                      <button
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => agregarEnUnidadAlternativa(p, entrada.qty)}
                        className="flex min-h-11 w-full items-center justify-between border-t border-linea px-4 py-2 text-left text-xs text-gris hover:bg-bgsoft"
                      >
                        <span>
                          {entrada.qty > 1 ? `${entrada.qty} ` : ''}
                          por {p.unidadAlternativa}
                        </span>
                        <span className="font-mono tabular-nums">
                          {clp(p.precioUnidadAlternativa * entrada.qty)}
                        </span>
                      </button>
                    )}
                  </div>
                ))}
                {/* Los que no caben no desaparecen en silencio: sin este
                    aviso, el que no estaba entre los primeros parecía no
                    existir y terminaba cargado de nuevo. */}
                {losQueNoSeVen && (
                  <div className="border-t border-linea px-4 py-2.5 text-sm text-gris">{losQueNoSeVen}</div>
                )}
              </div>
            )}
            {/* NO ESTÁ EN EL CATÁLOGO: se dice y se ofrece venderlo igual. Antes
                solo servía apretar Enter, y en la tablet nada lo decía. */}
            {ofrecerVenderSinCodigo({
              escrito: entrada.term,
              coincidencias: matches.length,
              sinConexion: !!productosQ.error,
              esEtiquetaDeBalanza: leerEtiquetaDeBalanza(entrada.term, formatoBalanza, prefijoBalanza) !== null,
            }) && (
              <div className="anim-flotante absolute z-10 mt-1.5 w-full overflow-hidden rounded-xl border border-linea bg-white shadow-[0_12px_32px_rgba(26,34,49,.10)]">
                <button
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    capturarNoEncontrado('boton', entrada.term)
                    setLibre(entrada.term)
                  }}
                  data-ph-capture-attribute-elemento="pos-vender-sin-codigo"
                  className="flex min-h-11 w-full items-center justify-between gap-3 px-4 py-3 text-left text-sm hover:bg-bgsoft"
                >
                  <span className="text-gris">No está en el catálogo</span>
                  <span className="font-medium text-acento">Vender sin código</span>
                </button>
              </div>
            )}
          </div>

          {/* LOS ATAJOS, dibujados como teclas. En una sola línea corrida el
              cajero nuevo no distingue qué se aprieta y qué se lee. */}
          {/* Plegados detrás de "Atajos de teclado": el cajero que los usa los
              abre una vez y quedan; para quien no usa el teclado eran una fila
              de siglas (F2, F4, 6*) al lado del buscador. */}
          <details data-recorrido="pos-atajos" data-ph-capture-attribute-elemento="pos-atajos" className={`mb-4 ${conTeclado ? 'hidden lg:block' : 'hidden'}`}>
            <summary className="cursor-pointer select-none text-xs text-grisclaro hover:text-tinta">Atajos de teclado</summary>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-grisclaro">
            {[
              { tecla: 'Enter', que: 'agrega' },
              { tecla: '6*', que: 'cantidad' },
              { tecla: 'F2', que: 'cobra' },
              { tecla: 'F3', que: 've un precio' },
              { tecla: 'F4', que: 'boleta o factura' },
              { tecla: 'Esc', que: 'borra' },
            ].map((a) => (
              <span key={a.tecla} className="flex items-center gap-1.5">
                <kbd className="rounded-md border border-linea bg-white px-1.5 py-0.5 font-mono tabular-nums text-xs text-gris">
                  {a.tecla}
                </kbd>
                {a.que}
              </span>
            ))}
            <button
              onClick={() => setLibre('')}
              className="min-h-11 px-1 font-medium text-acento hover:underline"
            >
              Vender sin código
            </button>
          </div>
          </details>

          {/* LOS ESTANTES. Una fila de categorías sobre la grilla: el cajero toca
              "Vinos" cuando el cliente señala una botella que no sabe nombrar.
              No roban el foco (onMouseDown) para que la pistola siga entrando
              por el buscador. */}
          {categorias.length > 0 && (
            // En celular, UNA fila que se desliza: envueltos ocupaban tres renglones
            // enteros de pantalla antes del primer producto.
            <div className="-mx-1 mb-3 flex gap-1.5 overflow-x-auto px-1 pb-1 md:mx-0 md:flex-wrap md:overflow-visible md:px-0 md:pb-0" role="tablist" aria-label="Estantes">
              {['', ...categorias].map((c) => {
                const activo = c === categoria
                return (
                  <button
                    key={c || '__todos'}
                    type="button"
                    role="tab"
                    aria-selected={activo}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => setCategoria(c)}
                    className={`min-h-11 min-w-11 shrink-0 whitespace-nowrap rounded-full border px-3 py-1.5 text-sm transition-colors ${
                      activo
                        ? 'border-acento bg-acento text-white'
                        : 'border-linea bg-white text-gris hover:border-grisclaro hover:text-tinta'
                    }`}
                  >
                    {c || 'Lo más vendido'}
                  </button>
                )
              })}
            </div>
          )}

          {/* Con estantes, el elegido ya es el título; se repite solo el
              conteo cuando hay un estante abierto (sirve para saber cuánto hay
              que scrollear). Sin estantes, el título de siempre. */}
          {(categoria || categorias.length === 0) && (
            <div className="mb-2 text-sm font-medium text-gris">
              {categoria
                ? `${categoria} · ${enElEstante.length}`
                : (ventasQ.data ?? []).length === 0
                  ? `Tus ${terminos.producto.pluralMin}`
                  : 'Lo más vendido'}
            </div>
          )}
          {/* LA GRILLA LLENA EL ALTO. Es lo que scrollea en la columna: los
              azulejos que quepan, y los demás detrás del scroll. Debajo, fijo,
              cómo viene el día y las últimas ventas. */}
          <div data-recorrido="pos-mas-vendidos" data-ph-capture-attribute-elemento="pos-mas-vendidos" className="lg:min-h-0 lg:flex-1 lg:overflow-y-auto">
          {productosQ.error ? (
            // El catálogo NO se pudo cargar: es el servidor, no el negocio.
            // Decir "carga productos" acá manda a la persona a cargar lo que ya
            // tiene, y a duplicarlo.
            <Card className="border-errorlinea bg-errorbg p-6 text-center text-[0.9375rem] text-error">
              No hay conexión con el sistema, así que no vemos tus {terminos.producto.pluralMin}.{' '}
              <button type="button" onClick={() => productosQ.reload()} className="font-semibold underline">
                Reintentar
              </button>
            </Card>
          ) : enGrilla.length === 0 ? (
            <Card className="p-8 text-center text-sm text-gris">
              Carga {terminos.producto.pluralMin} en el catálogo para empezar a vender.
            </Card>
          ) : (
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
              {enGrilla.map((p) => (
                <button
                  key={p.id}
                  onClick={() => add(p, 1, categoria ? 'estante' : 'mas_vendidos')}
                  disabled={emitting}
                  // El nombre y el precio van en spans, así que sin esto el
                  // botón queda sin nombre accesible (lector de pantalla y
                  // automatización lo ven vacío).
                  aria-label={`Agregar ${p.nombre}, ${clp(p.precio)}`}
                  // Más alto y con respuesta al tocar: es un botón de mostrador,
                  // se aprieta con el dedo y con el cliente esperando.
                  title={p.nombre}
                  // En un notebook bajo (768 px) cabían dos filas: más bajos, entra una tercera.
                  className="flex min-h-[5rem] flex-col justify-between rounded-xl border border-linea bg-white px-3.5 py-3 text-left transition-colors hover:border-acento hover:bg-acento/[0.03] active:bg-acento/[0.06] disabled:cursor-not-allowed disabled:opacity-50 lg:[@media(max-height:820px)]:min-h-[4rem] lg:[@media(max-height:820px)]:py-2"
                >
                  {/* Tres líneas de nombre y basta: un nombre de cinco líneas estiraba
                      la fila entera de azulejos. El formato (400 g, 1,5 L) va aparte,
                      junto al precio: era lo que se perdía en el corte. */}
                  <span className="line-clamp-3 text-sm font-medium leading-snug">{nombreSinCortes(nombreYFormato(p.nombre).nombre)}</span>
                  <span className="mt-1.5 flex flex-wrap items-baseline justify-between gap-x-2 text-sm text-gris">
                    <span className="font-mono tabular-nums">{clp(p.precio)}</span>
                    {nombreYFormato(p.nombre).formato && (
                      <span className="whitespace-nowrap text-xs text-grisclaro">{nombreYFormato(p.nombre).formato}</span>
                    )}
                  </span>
                </button>
              ))}
            </div>
          )}
          </div>

          <UltimasVentasDeHoy
            ventas={ventasQ.data ?? []}
            nombreDeCliente={(id) => {
              // El Consumidor Final no es nadie: se muestra solo el cliente de verdad.
              const c = (clientesQ.data ?? []).find((c) => c.id === id)
              return c && !c.esConsumidorFinal ? c.nombre : null
            }}
            cajaAbiertaDesde={cajaAbiertaQ.data?.fecha ?? null}
            onReimprimir={(v) => void reimprimir(v)}
            onAnular={(v) => navigate(`/notas-credito?venta=${v.id}`)}
          />
        </div>

        {/* LA CUENTA COMO UNA COLUMNA CON TRES PARTES. Arriba lo que se elige
            (documento, forma de pago, cliente); en el medio los renglones, con
            SU PROPIO scroll; abajo, siempre a la vista, el total, el "paga con"
            y el botón de cobrar. Antes todo era una sola columna que crecía con
            cada producto y Cobrar terminaba debajo del borde de la pantalla en
            cualquier notebook: había que scrollear para encontrar el botón más
            importante del sistema. */}
        {/* Sus campos (Descuento, "Paga con", las partes) le pasan la pistola al buscador. */}
        <div ref={cuentaRef} {...{ [ATRIBUTO_PISTOLA_AL_BUSCADOR]: '' }} className="lg:flex lg:min-h-0 lg:flex-col">
        {/* La tarjeta ocupa el alto de la columna: si la cuenta se llena, los
            renglones scrollean adentro y el total con Cobrar se quedan abajo, a
            la vista. Si ni así cabe (pantalla muy baja), la tarjeta entera
            scrollea y el bloque de cobrar se queda pegado a su borde de abajo. */}
        <Card className="@container flex flex-col p-4 lg:min-h-0 lg:flex-1 lg:overflow-y-auto">
          <div className="mb-1 flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
            <div className="text-sm font-semibold">
              Cuenta
              {/* El conteo entre paréntesis y no "· 4 renglones": con "Vaciar" al
                  lado, la palabra partía la cabecera en dos líneas y se comía un
                  renglón de la cuenta. */}
              {items.length > 0 && <span className="ml-1 font-normal text-gris">({items.length})</span>}
            </div>
            <div className="flex items-center gap-1">
              {/* PAGA CON DOS MEDIOS, arriba en la cabecera y no en su propia fila
                  (03-11-2026): esa fila era un renglón menos de la cuenta a la vista. */}
              {items.length > 0 && medioPago !== 'fiado' && medioPago !== 'tarjeta' && partes === null && (
                <button
                  type="button"
                  onClick={() =>
                    setPartes([
                      { monto: '', medioPago: 'efectivo' },
                      { monto: String(totalARepartir), medioPago: medioPago === 'efectivo' ? 'debito' : (medioPago as ParteDelPago['medioPago']) },
                    ])
                  }
                  disabled={emitting}
                  className="min-h-9 rounded-lg px-2 text-xs text-acento hover:underline disabled:opacity-50"
                >
                  Dos medios
                </button>
              )}
              {/* VACIAR va arriba, lejos de Cobrar: los dos botones de "terminar
                  con esta cuenta" no pueden ser vecinos. Ya no pregunta: vacía
                  al tiro y el aviso ofrece Deshacer (ver `lib/deshacer-vaciar`).
                  La pregunta se contestaba sin leerla, y el renglón pesado en la
                  balanza o el que no tenía código se perdía igual. */}
              {items.length > 0 && (
                <button
                  type="button"
                  // Mientras cobra no se vacía: la venta ya va camino al
                  // servidor, y vaciar ahí dejaba la venta hecha con la plata
                  // fuera de la caja (auditoría del 12-11-2026, C1).
                  disabled={emitting}
                  onClick={() => {
                    if (cobrandoAhora.current) return
                    const vez = ++vecesVaciada.current
                    cuentaVaciada.current = {
                      vez,
                      renglones: items,
                      clienteId,
                      tipoDoc,
                      internoAMano: internoAMano.current,
                      medioPago,
                      paga,
                    }
                    cuentaCambiadaAMano(0)
                    venta.anotar('vaciar')
                    // A la bitácora, sin esperar: una cuenta vaciada sin cobrar
                    // es lo primero que el dueño busca cuando le sobra plata.
                    void mostradorApi
                      .cuentaVaciada({
                        renglones: items.map((it) => ({
                          descripcion: it.descripcion,
                          cantidad: it.cantidad,
                          total: lineaTotal(it),
                        })),
                        total,
                        clave: nuevaClaveDeIntento('vaciada'),
                      })
                      .catch(() => {})
                    setItems([])
                    setPaga('')
                    // Cuenta nueva, documento de siempre: el interno era de la cuenta que se vació.
                    internoAMano.current = false
                    setTipoDoc(tipoDocPorDefecto)
                    // Y si la vaciada iba a mano porque falló la máquina, la nueva vuelve a la máquina.
                    cobroEnMaquina.volverALaMaquina()
                    toast(AVISO_CUENTA_VACIADA, 'ok', { texto: 'Deshacer', alTocar: () => devolverCuentaVaciada(vez) })
                  }}
                  data-ph-capture-attribute-elemento="pos-vaciar"
                  className="min-h-9 rounded-lg border border-linea px-3 text-xs text-gris transition-colors hover:bg-bgsoft hover:text-tinta disabled:opacity-50 disabled:hover:bg-transparent"
                >
                  Vaciar
                </button>
              )}
            </div>
          </div>

          {emiteConSii ? (
            <>
              {/* LA BOLETA SE VE ELEGIDA. Antes el documento elegido era una pastilla
                  blanca sobre gris, igual a la de la otra opción, y lo que más se
                  leía arriba de la cuenta era el botón "Comprobante interno": había
                  quien entendía que las ventas salían internas. Ahora el elegido va
                  en el color de la marca y dice que va al SII. */}
              {/* LAS TRES A LA VISTA (24-10-2026): el comprobante interno era un enlace
                  chico debajo y, sin folios, la venta pasaba sola a interno. Danilo
                  pidió que sea una opción directa y que nunca cambie sola. */}
              <div data-recorrido="pos-documento" data-ph-capture-attribute-elemento="pos-documento" className="grid grid-cols-3 gap-1 rounded-lg bg-bgsoft p-1" role="group" aria-label="Documento de esta venta">
                {(['boleta', 'factura', 'ticket'] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => elegirDocumento(t)}
                    aria-pressed={tipoDoc === t}
                    // EN UNA SOLA LÍNEA (auditoría del 03-11-2026): con la bajada
                    // "electrónica al SII" debajo, el documento, los medios y "dos
                    // medios" se comían 230 px antes del primer renglón, y en la
                    // tablet se veía uno de cuatro productos. Lo que dice si va al
                    // SII queda en el nombre accesible y, para el interno, en el
                    // aviso de abajo.
                    aria-label={t === 'boleta' ? 'Boleta electrónica al SII' : t === 'factura' ? 'Factura electrónica al SII' : 'Comprobante interno, no va al SII'}
                    className={`flex min-h-11 items-center justify-center rounded-lg px-1 text-sm leading-tight transition-colors ${
                      tipoDoc === t
                        ? 'bg-acento font-semibold text-white shadow-sm'
                        : 'text-gris hover:bg-white hover:text-tinta'
                    }`}
                  >
                    {t === 'boleta' ? 'Boleta' : t === 'factura' ? 'Factura' : 'Interno'}
                  </button>
                ))}
              </div>
              {avisoDeFolios !== null ? (
                /* ELIGIÓ UN DOCUMENTO SIN FOLIOS: se dice antes de cobrar, con la salida al lado. */
                /* Es la ÚNICA salida: el botón grande de abajo dice que no quedan
                   folios y no se aprieta. El botón dice lo que hace (cambia el
                   documento, no cobra): el cobro lo hace después el grande. */
                <div className="mt-2 rounded-lg border border-errorlinea bg-errorbg px-3 py-2.5 text-error">
                  <p className="text-sm leading-relaxed">{avisoDeFolios}</p>
                  <Button className="mt-2 w-full" onClick={() => elegirDocumento('ticket')}>
                    Cambiar a comprobante interno
                  </Button>
                </div>
              ) : foliosAlCobrar.boletaPendiente !== null ? (
                /* SIN FOLIOS DE BOLETA SE VENDE IGUAL (H7): avisa, no frena. */
                <div className="mt-2 rounded-lg border border-alertalinea bg-alertabg px-3 py-2.5 text-sm leading-relaxed text-alerta">
                  {foliosAlCobrar.boletaPendiente}
                </div>
              ) : tipoDoc === 'ticket' ? (
                /* COMPROBANTE INTERNO, DICHO FUERTE Y CON LA SALIDA AL LADO: es la excepción
                   (para el que emite en otro sistema), y quien la eligió sin querer
                   tiene que poder volver con un toque. */
                <div className="mt-2 rounded-lg border border-alertalinea bg-alertabg px-3 py-2.5 text-alerta">
                  <div className="text-sm font-semibold">Esta venta sale con comprobante interno</div>
                  <p className="mt-0.5 text-xs leading-relaxed">
                    Queda como comprobante interno y no se informa al SII: el documento tributario lo
                    emites en otro sistema.
                  </p>
                  <Button className="mt-2 w-full" onClick={() => elegirDocumento('boleta')}>
                    Volver a boleta
                  </Button>
                </div>
              ) : null}
            </>
          ) : (
            /* SIN DOCUMENTOS ELECTRÓNICOS, lo que sale del mostrador es un
               comprobante interno, y se dice así. Llamarlo "boleta" engañaba
               dos veces: no va al SII, y una "boleta" sin folio no se podía
               dar vuelta con una nota de crédito (quedaba para siempre). */
            /* La pista va ESCRITA y no en un `title`: al pasar el mouse no
               existe en tablet ni en celular, que es donde más se vende. */
            <div className="rounded-lg bg-bgsoft px-3 py-2 text-xs leading-relaxed text-gris">
              <span className="font-medium text-tinta">Comprobante interno</span> · queda anotada igual
              <p className="mt-0.5">
                {QUEDA_ANOTADA_IGUAL} {pistaParaEmitirBoletas(puedeEntrarAConfiguracion)}
              </p>
            </div>
          )}

          {/* El ancho lo decide CUÁNTOS BOTONES QUEDARON, no un caso a mano: sin
              Fiado son cuatro, y en el equipo con máquina —donde débito y
              crédito son un solo botón— pueden ser tres. Las clases van
              enteras: Tailwind lee el código fuente, y una clase construida en
              tiempo de ejecución no entra al CSS. */}
          <div data-recorrido="pos-medios-de-pago" data-ph-capture-attribute-elemento="pos-medios-de-pago" className={`mt-2 grid gap-1 rounded-lg bg-bgsoft p-0.5 ${grillaDeMedios(mediosOfrecidos.length)}`}>
            {mediosOfrecidos.map((m) => (
              <button
                key={m.id}
                onClick={() => elegirMedio(m.id)}
                aria-label={m.label}
                title={m.label}
                className={`min-h-11 rounded-lg px-0.5 py-2 text-[0.8125rem] transition-colors @[21.25rem]:text-sm ${
                  medioPago === m.id
                    ? 'bg-white font-semibold text-tinta shadow-sm ring-1 ring-linea'
                    : 'text-gris hover:text-tinta'
                }`}
              >
                {/* En una columna angosta (tablet) las palabras largas se
                    abrevian para que los cinco medios quepan en una fila. */}
                <span className="@[21.25rem]:hidden">{m.corto}</span>
                <span className="hidden @[21.25rem]:inline">{m.boton}</span>
              </button>
            ))}
          </div>

          {/* PAGA CON DOS: parte en efectivo y parte con tarjeta, cada parte a la
              caja de su medio (ver `lib/pago-mixto`). Como en el salón. */}
          {items.length > 0 && medioPago !== 'fiado' && medioPago !== 'tarjeta' && (
            partes === null ? null : (
              <div className="mt-2 space-y-2 rounded-lg border border-linea p-2">
                {partes.map((parte, i) => (
                  <div key={i} className="flex items-center gap-2">
                    <CampoPesos
                      estiloPropio
                      value={parte.monto}
                      onChange={(digitos) =>
                        setPartes((prev) =>
                          (prev ?? []).map((p, j) =>
                            j === i
                              ? { ...p, monto: digitos }
                              : // Lo que falta va solo a la otra parte, cuando son dos.
                                i === 0 && j === 1 && (prev ?? []).length === 2
                                ? { ...p, monto: loQueFalta(digitos, totalARepartir) }
                                : p,
                          ),
                        )
                      }
                      disabled={emitting}
                      placeholder="0"
                      aria-label={`Cuánto paga con la parte ${i + 1}`}
                      className="h-11 w-28 rounded-lg border border-linea px-2 text-right font-mono tabular-nums focus:border-acento focus:outline-none"
                    />
                    <select
                      value={parte.medioPago}
                      onChange={(e) =>
                        setPartes((prev) =>
                          (prev ?? []).map((p, j) =>
                            j === i ? { ...p, medioPago: e.target.value as ParteDelPago['medioPago'] } : p,
                          ),
                        )
                      }
                      disabled={emitting}
                      aria-label={`Con qué paga la parte ${i + 1}`}
                      className="h-11 min-w-0 flex-1 rounded-lg border border-linea bg-white px-2 text-sm focus:border-acento focus:outline-none"
                    >
                      {MEDIOS_DEL_PAGO_EN_PARTES.map((m) => (
                        <option key={m} value={m}>
                          {nombreDelMedio(m)}
                        </option>
                      ))}
                    </select>
                  </div>
                ))}
                {(() => {
                  const revision = pagoEnPartes(partes, totalARepartir)
                  return (
                    <p className={`text-xs ${revision.ok ? 'text-gris' : 'text-alerta'}`}>
                      {totalARepartir !== total && `Con las promociones la venta queda en ${clp(totalARepartir)}. `}
                      {revision.ok ? 'Las partes suman el total.' : revision.motivo}
                    </p>
                  )
                })()}
                {/* La parte en efectivo: redondeada a $10 y con su vuelto, como cuando paga todo en efectivo. */}
                {efectivoEnPartes !== null && (
                  <div className="border-t border-linea pt-2">
                    {efectivoEnPartes.redondeo !== 0 && (
                      <div className="mb-2 flex items-baseline justify-between">
                        <span className="text-sm text-gris">
                          Cobra en efectivo
                          <span className="ml-1 text-xs text-grisclaro">(redondeado)</span>
                        </span>
                        <span className="font-mono text-base font-semibold tabular-nums">{clp(efectivoEnPartes.aCobrar)}</span>
                      </div>
                    )}
                    <CampoPesos
                      estiloPropio
                      value={paga}
                      onChange={setPaga}
                      disabled={emitting}
                      placeholder="Paga con…"
                      aria-label="Con cuánto paga la parte en efectivo"
                      className="h-11 w-full rounded-lg border border-linea px-2 text-right font-mono tabular-nums placeholder:text-left placeholder:font-sans placeholder:text-sm focus:border-acento focus:outline-none"
                    />
                    {efectivoEnPartes.vuelto !== null && (
                      <div className="mt-2 flex items-baseline justify-between">
                        <span className="text-sm text-gris">Vuelto</span>
                        <span className="font-mono text-2xl font-semibold tabular-nums text-ok">{clp(efectivoEnPartes.vuelto)}</span>
                      </div>
                    )}
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => setPartes(null)}
                  disabled={emitting}
                  className="min-h-9 text-xs text-gris hover:text-tinta hover:underline"
                >
                  Volver a un solo medio
                </button>
              </div>
            )
          )}

          {/* CON QUÉ MÁQUINA COBRA ESTE EQUIPO. Solo aparece si el local tiene máquinas conectadas. */}
          <MaquinaDelEquipo
            maquinas={cobroEnMaquina.maquinas}
            elegidaId={cobroEnMaquina.maquina?.id ?? null}
            aManoEstaVenta={cobroEnMaquina.aManoEstaVenta}
            monto={total}
            deshabilitado={emitting}
            onElegir={cobroEnMaquina.elegirMaquina}
            onVolverALaMaquina={cobroEnMaquina.volverALaMaquina}
          />

          {/* El selector también aparece al fiar, aunque sea una boleta: la
              deuda va a la cuenta de alguien y hay que decir de quién. */}
          {(tipoDoc === 'factura' || medioPago === 'fiado') &&
            (clientesFactura.length === 0 ? (
              <p className="mt-3 rounded-lg bg-bgsoft px-3 py-2 text-xs text-gris">
                {medioPago === 'fiado'
                  ? `Para fiar, elige a quién: agrégalo aquí abajo.`
                  : `Para facturar necesitas un ${terminos.cliente.min} con RUT. Cárgalo en ${terminos.cliente.plural}.`}
              </p>
            ) : clientesFactura.length > 8 || medioPago === 'fiado' ? (
              // CON MUCHOS CLIENTES, UN BUSCADOR. Un select de cien nombres se
              // recorre con la rueda del mouse mientras el cliente espera; acá
              // se escribe el nombre, el RUT o el teléfono y salen los que calzan.
              <BuscadorDeCliente
                clientes={clientesFactura}
                elegidoId={effectiveClienteId}
                onElegir={setClienteId}
                deudaDe={deudaDe}
                pregunta={medioPago === 'fiado' ? '¿A quién le fías?' : 'Elige a quién le facturas'}
                onNuevo={medioPago === 'fiado' ? setClienteNuevo : undefined}
              />
            ) : (
              <Select
                value={effectiveClienteId}
                onChange={(e) => setClienteId(e.target.value)}
                className="mt-2"
                aria-label="A nombre de quién va la factura"
              >
                {/* Solo la factura: al fiar va el buscador (#9). Nadie elegido
                    hasta que el cajero diga a quién. */}
                <option value="">Elige a quién le facturas</option>
                {clientesFactura.map((c) => {
                  const debe = deudaDe(c.id)
                  return (
                    <option key={c.id} value={c.id}>
                      {c.nombre}
                      {debe > 0 ? ` · debe ${clp(debe)}` : ''}
                    </option>
                  )
                })}
              </Select>
            ))}

          {/* FIARLE A UN VECINO NUEVO SIN DEJAR EL MOSTRADOR (#9): nombre y teléfono, y queda elegido. */}
          {medioPago === 'fiado' && (
            <button
              type="button"
              onClick={() => setClienteNuevo('')}
              className="mt-2 min-h-9 text-sm font-medium text-acento hover:underline"
            >
              + Nuevo {terminos.cliente.min}
            </button>
          )}
          {clienteNuevo !== null && (
            <NuevoClienteModal
              open
              paraFiar
              nombreInicial={clienteNuevo}
              onClose={() => setClienteNuevo(null)}
              onCreated={(c) => {
                setClienteNuevo(null)
                setClienteId(c.id)
                clientesQ.reload()
              }}
            />
          )}

          {avisoDeFactura && (
            <p className="mt-2 rounded-lg bg-errorbg px-3 py-2 text-xs text-error">{avisoDeFactura}</p>
          )}

          {/* La deuda del elegido, afuera del selector: adentro se ve solo
              mientras está desplegado, y la decisión de fiarle o no se toma
              justo acá. */}
          {medioPago === 'fiado' && deudaDelElegido > 0 && !pasaElTope && (
            <p className="mt-2 rounded-lg bg-alertabg px-3 py-2 text-xs text-alerta">
              Ya te debe <span className="font-medium">{clp(deudaDelElegido)}</span>. Con esta venta
              va a deber {clp(deudaDelElegido + total)}
              {topeDelElegido !== null && ` de un tope de ${clp(topeDelElegido)}`}.
            </p>
          )}
          {/* PASADO EL TOPE. El servidor va a rechazar la venta igual: avisarlo
              acá evita armar el carrito entero para enterarse al final. */}
          {pasaElTope && (
            <p className="mt-2 rounded-lg bg-errorbg px-3 py-2 text-xs text-error">
              Se pasa del tope: debe {clp(deudaDelElegido)} y su tope es {clp(topeDelElegido ?? 0)}.
              Cóbrale algo de la cuenta, o súbele el tope en su ficha si igual le quieres fiar.
            </p>
          )}

          {/* EL MEDIO DE LA TARJETA: los renglones, o lo que acaba de pasar, o
              "la cuenta está vacía". Es lo único que se achica y scrollea: así el
              total y Cobrar quedan siempre abajo, a la vista, y en una pantalla
              baja el hueco se come lo que sobra en vez de empujar el botón. */}
          <div data-recorrido="pos-cuenta" data-ph-capture-attribute-elemento="pos-cuenta" className="relative mt-2 flex min-h-[8.5rem] flex-1 flex-col">
          <div ref={listaRef} onScroll={revisarDesborde} className="min-h-0 flex-1 overflow-y-auto">
          {items.length === 0 && ultima ? (
            /* LO QUE ACABA DE PASAR, donde estaban los renglones: "Cobrado $X", el
               vuelto grande y "Listo". Antes iba debajo del botón de cobrar y en
               una pantalla chica empujaba "Listo" fuera de la vista. */
            <div className="rounded-xl border border-linea bg-bgsoft p-3">
              <div className="text-base font-semibold">
                {/* Un fiado no se cobró: se anotó. Decir "Cobrado" acá hacía creer
                    que la plata había entrado. */}
                {ultima.medioPago === 'fiado'
                  ? `Fiado${ultima.clienteNombre ? ` a ${ultima.clienteNombre}` : ''} ${clp(ultima.total)}`
                  : `Cobrado ${clp(ultima.total)}`}
                {ultima.correlativo != null && (
                  <span className="font-normal text-gris">
                    {' · '}
                    {numeroSuelto(ultima)}
                  </span>
                )}
              </div>
              {/* EL VUELTO SE QUEDA. Antes se veía solo ANTES de apretar Cobrar y
                  desaparecía justo cuando el cajero está contando las monedas. */}
              {(ultima.vuelto ?? vueltoEnEfectivo(ultima.paga, ultima.total) ?? 0) > 0 && (
                <div className="mt-2 flex items-baseline justify-between rounded-lg bg-white px-3 py-2">
                  <span className="text-[0.9375rem] text-gris">Vuelto</span>
                  <span className="font-mono text-2xl font-semibold tabular-nums text-ok">
                    {clp(ultima.vuelto ?? vueltoEnEfectivo(ultima.paga, ultima.total) ?? 0)}
                  </span>
                </div>
              )}
              <div className="mt-2 flex gap-2">
                {folioQueNoLlego !== null ? (
                  <Button className="flex-1" onClick={() => void imprimirCuandoLlegueElFolio()} disabled={papelPendienteDe !== null}>
                    {papelPendienteDe === null ? 'Imprimir cuando llegue el folio' : 'Esperando el folio'}
                  </Button>
                ) : (
                  <Button className="flex-1" onClick={imprimirTicket} disabled={papelPendienteDe !== null}>
                    {papelPendienteDe === null
                      ? 'Imprimir ticket'
                      : ultima.tipoDocumento === 'factura'
                        ? 'Preparando la factura'
                        : 'Preparando la boleta'}
                  </Button>
                )}
                <Button
                  variant="ghost"
                  onClick={() => {
                    setUltima(null)
                    // Listo es "siguiente cliente": el cursor, al buscador.
                    searchRef.current?.focus()
                  }}
                >
                  Listo
                </Button>
              </div>
              {/* Del EQUIPO, como el modo estación de la Cocina: esta caja con
                  su térmica al lado. */}
              <label className="mt-2 flex min-h-11 cursor-pointer items-center gap-2 text-sm text-gris">
                <input
                  type="checkbox"
                  checked={imprimirAlCobrar}
                  onChange={(e) => {
                    setImprimirAlCobrar(e.target.checked)
                    guardarImprimirAlCobrar(e.target.checked)
                  }}
                  className="h-5 w-5 accent-acento"
                />
                Imprimir solo al cobrar, en este equipo
              </label>
            </div>
          ) : items.length === 0 ? (
            <div className="rounded-xl border border-dashed border-linea py-8 text-center">
              <p className="text-sm font-medium text-gris">La cuenta está vacía</p>
              <p className="mt-1 text-sm text-grisclaro">
                Toca o escanea un {terminos.producto.min}.
              </p>
            </div>
          ) : (
            <div className="@container divide-y divide-linea">
              {items.map((it) => (
                <RenglonDeCuenta
                  key={it.id}
                  compacto={compactar && it.id !== abierto}
                  onAbrir={() => setRenglonElegido(it.id)}
                  item={it}
                  promo={promoDeItem.get(it.id) ?? null}
                  promoReemplazada={promoReemplazadaDe.get(it.id) ?? null}
                  topeDelDescuento={pasaElTopeDelDescuento(it, config?.topeDescuentoManual) ? (config?.topeDescuentoManual ?? null) : null}
                  sePesa={sePesaOMide(it.unidad)}
                  paso={paso(it)}
                  onCantidad={(c) => setQty(it.id, c)}
                  onQuitar={() => quitar(it.id)}
                  onRebaja={(pesos) => setDescuento(it.id, pesos)}
                />
              ))}
            </div>
          )}
          </div>
          {hayMasAbajo && (
            <div className="pointer-events-none absolute inset-x-0 bottom-0 flex justify-center bg-gradient-to-t from-white via-white/90 to-transparent pb-0.5 pt-6">
              <button
                type="button"
                onClick={() => listaRef.current?.scrollBy({ top: 140, behavior: 'smooth' })}
                className="pointer-events-auto min-h-9 rounded-full border border-linea bg-white px-3 text-xs font-medium text-acento shadow-sm hover:bg-bgsoft"
              >
                Ver los que siguen ↓
              </button>
            </div>
          )}
          </div>

          {/* PEGADO ABAJO. En teléfono y tablet la columna es larga y esto deja
              Total y Cobrar en el borde de abajo mientras la cuenta esté a la
              vista. En pantalla grande la tarjeta ya cabe entera y los renglones
              tienen su alto mínimo garantizado, así que esto solo actúa si algo
              se pasa por unos píxeles: mejor tapar el borde de un renglón que
              esconder el botón de cobrar. */}
          <div data-recorrido="pos-paga-con" data-ph-capture-attribute-elemento="pos-paga-con" className="sticky bottom-0 -mx-4 -mb-4 mt-2 shrink-0 rounded-b-2xl bg-white px-4 pb-4 pt-1 shadow-[0_-8px_16px_-12px_rgba(26,34,49,.25)]">
          <div className="mb-1 mt-1 flex items-end justify-between border-t border-linea pt-2">
            <span className="font-medium">Total</span>
            <div className="text-right">
              <div className="font-mono text-3xl font-semibold tabular-nums leading-none tracking-tight">{clp(total)}</div>
              {/* Con la cuenta vacía no hay IVA que decir: "$0 sin IVA" se leía
                  como que el negocio vende sin IVA. El renglón queda con su
                  alto para que el total no salte al pasar el primer producto. */}
              <div className="mt-0.5 min-h-4 text-xs text-grisclaro">
                {items.length === 0 ? '' : ivaTotal > 0 ? `incluye IVA ${clp(ivaTotal)}` : 'sin IVA'}
              </div>
            </div>
          </div>
          {/* EL DESCUENTO DE LAS PROMOCIONES, en una línea. Es lo que el cajero le
              dice al cliente, y es la mitad de para qué sirve tener promociones. */}
          {ahorro > 0 && (
            <div className="mb-3 rounded-lg bg-acento/5 px-3 py-2 text-center text-sm text-acento">
              Descuento de {clp(ahorro)} con las promociones
            </div>
          )}

          {/* Paga con y vuelto. Solo en efectivo: con tarjeta o transferencia no
              hay vuelto que calcular, y el campo estorbaría. Es la operación
              más común del mostrador y hasta ahora el cajero la sacaba de
              cabeza con gente esperando. */}
          {medioPago === 'efectivo' && items.length > 0 && partes === null && (
            <div className="mb-2" data-paga-con>
              {/* EL REDONDEO, a la vista. No circulan monedas de $1 ni de $5:
                  el cajero necesita saber cuánto cobrar de verdad, y el cliente
                  tiene que poder ver por qué la boleta dice otra cosa. */}
              {redondeo !== 0 && (
                <div className="mb-2 flex items-baseline justify-between border-b border-linea pb-2">
                  <span className="text-sm text-gris">
                    Cobra en efectivo
                    <span className="ml-1 text-xs text-grisclaro">
                      (redondeado, la boleta dice {clp(total)})
                    </span>
                  </span>
                  <span className="font-mono tabular-nums text-lg font-semibold">
                    {clp(aCobrarEnEfectivo)}
                  </span>
                </div>
              )}
              {/* EN UNA FILA (03-11-2026): en la tablet los billetes bajaban a una
                  segunda fila y la cuenta perdía un renglón. En una columna
                  angosta el billete va sin el signo, que es lo que no cabía. */}
              <div className="flex flex-nowrap items-center gap-x-1.5">
                {/* "Paga con" va adentro del campo: la etiqueta suelta obligaba a
                    una segunda fila de botones, y esa fila era un renglón menos
                    de la cuenta a la vista. */}
                {/* NUNCA MÁS ANGOSTO QUE UN BILLETE DE $20.000 ESCRITO. Con
                    `flex-1` y `min-w-0` el campo partía de ancho cero y los
                    botones de monto se quedaban con la fila: en la tablet
                    parada y con letra grande medía 23 px y de "20000" se veía
                    un dígito. Ahora parte de 7,5rem (crece con la letra) y, si
                    no caben, los botones bajan a la fila de abajo. */}
                <CampoPesos
                  estiloPropio
                  value={paga}
                  onChange={setPaga}
                  disabled={emitting}
                  placeholder="Paga con…"
                  aria-label="Con cuánto paga el cliente"
                  className="h-11 min-w-[5.5rem] flex-1 rounded-lg border border-linea px-2 text-right font-mono text-[0.9375rem] tabular-nums placeholder:text-left placeholder:font-sans placeholder:text-sm focus:border-acento focus:outline-none"
                />
                {sugerencias.map((monto) => (
                  <button
                    key={monto}
                    onClick={() => setPaga(String(monto))}
                    disabled={emitting}
                    aria-label={monto === aCobrarEnEfectivo ? `Paga justo, ${clp(monto)}` : `Paga con ${clp(monto)}`}
                    className="h-11 min-w-11 shrink-0 rounded-lg border border-linea px-1.5 font-mono text-[0.8125rem] tabular-nums text-gris transition hover:border-acento hover:text-tinta disabled:opacity-50 @[20rem]:px-2 @[20rem]:text-sm"
                  >
                    {monto === aCobrarEnEfectivo ? (
                      'Justo'
                    ) : (
                      <>
                        <span className="@[20rem]:hidden">{clp(monto).replace('$', '')}</span>
                        <span className="hidden @[20rem]:inline">{clp(monto)}</span>
                      </>
                    )}
                  </button>
                ))}
              </div>
              {vuelto != null && (
                // El número que el cajero lee en voz alta: grande, en verde y aparte.
                <div className="mt-2 flex items-baseline justify-between">
                  <span className="text-sm text-gris">Vuelto</span>
                  <span className="font-mono tabular-nums text-2xl font-semibold text-ok">
                    {clp(vuelto)}
                  </span>
                </div>
              )}
              {pagaCon != null && pagaCon > 0 && pagaCon < aCobrarEnEfectivo && (
                <div className="mt-2 text-xs text-gris">
                  Faltan {clp(aCobrarEnEfectivo - pagaCon)}
                </div>
              )}
            </div>
          )}

          {/* EL BOTÓN DICE CON QUÉ DOCUMENTO SALE: "Cobrar con boleta", o en ámbar
              "Cobrar sin boleta". Es lo último que se mira antes de cobrar. */}
          {/* Si el documento no puede salir (sin folios, o factura sin a quién),
              el botón lo dice y no se aprieta: ofrecer "Cobrar con factura" que
              después solo mostraba un error contradecía al aviso de arriba. */}
          <div ref={setCobrarEl}>
          <Button
            data-recorrido="pos-cobrar"
            data-ph-capture-attribute-elemento="pos-cobrar"
            variant={emiteConSii && tipoDoc === 'ticket' ? 'aviso' : 'primary'}
            className="mt-1 w-full py-3 text-base font-semibold tabular-nums"
            onClick={() => void emitir()}
            disabled={emitting || items.length === 0 || !cobroOfrecido.habilitado}
          >
            {emitting ? (medioPago === 'fiado' ? 'Anotando' : 'Cobrando') : cobroOfrecido.texto}
          </Button>
          </div>

          {/* Queda después de cobrar y NO bloquea: el carrito ya se vació y se
              puede seguir vendiendo con el aviso puesto. */}
          {/* Ya no se esconde al escanear el producto del cliente siguiente: el
              cajero suele imprimir el ticket DESPUÉS de empezar la venta que
              sigue, y el botón le desaparecía justo cuando lo iba a apretar. */}
          </div>
        </Card>
        {/* En tablet y celular, la última venta con su Reimprimir, debajo de la cuenta. */}
        <div className="lg:hidden">
          <UltimasVentasDeHoy
            compacto
            ventas={ventasQ.data ?? []}
            nombreDeCliente={() => null}
            cajaAbiertaDesde={cajaAbiertaQ.data?.fecha ?? null}
            onReimprimir={(v) => void reimprimir(v)}
            onAnular={(v) => navigate(`/notas-credito?venta=${v.id}`)}
          />
        </div>
        </div>
      </div>

      {textoBarraCuenta && (
        <div className="fixed inset-x-0 bottom-0 z-30 flex items-center justify-between gap-3 border-t border-linea bg-white px-4 py-3 shadow-[0_-8px_16px_-12px_rgba(26,34,49,.25)] lg:hidden">
          <div className="min-w-0">
            <div className="text-xs text-gris">{textoBarraCuenta}</div>
            <div className="font-mono text-lg font-semibold tabular-nums">{clp(total)}</div>
          </div>
          {/* Lleva al principio de la cuenta: los productos arriba y Cobrar pegado abajo. */}
          <Button onClick={() => cuentaRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })}>
            Ver cuenta y cobrar
          </Button>
        </div>
      )}
      {preguntaCajaCerrada && (
        <CajaCerradaAlCobrar
          cuenta={cuentaCaja}
          puedeAbrirla={puedeVerLaRuta(user, '/caja', config?.modulosActivos)}
          onAbierta={() => {
            setPreguntaCajaCerrada(false)
            hayTurnoQ.setData(true)
            cajaAbiertaQ.reload()
            setCobrarTrasLaCaja(true)
          }}
          onCobrarSinAbrir={() => {
            cobraSinAbrir.current = true
            setPreguntaCajaCerrada(false)
            setCobrarTrasLaCaja(true)
          }}
          onClose={() => {
            setPreguntaCajaCerrada(false)
            searchRef.current?.focus()
          }}
        />
      )}
      {descuentosAAutorizar !== null && (
        <PedirClaveDeAdmin
          titulo="Este descuento pide la clave de un administrador"
          verbo="Autorizar y cobrar"
          onClose={() => setDescuentosAAutorizar(null)}
          onConfirmar={async (clave) => {
            // Se autoriza el mayor % de la cuenta entera: el servidor revisa la
            // venta contra una sola autorización.
            const resumen = resumenDelDescuento(descuentosAAutorizar, items)
            const { autorizacionId } = await mostradorApi.autorizarDescuento({ clave, ...resumen })
            setItems((prev) => marcarAutorizados(prev, config?.topeDescuentoManual, resumen.porcentaje, autorizacionId))
            setDescuentosAAutorizar(null)
            toast('Descuento autorizado')
            setCobrarTrasAutorizar(true)
          }}
        >
          <p>
            El descuento a mano pasa del {config?.topeDescuentoManual ?? 0}% que el cajero da solo. Pídele a
            quien administra que escriba su clave; queda anotado en la bitácora.
          </p>
          <ul className="mt-2 space-y-1">
            {descuentosAAutorizar.map((x) => (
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
      {pidiendoClaveInterno && (
        <PedirClaveDeAdmin
          titulo="Vender sin boleta"
          verbo="Autorizar"
          onClose={() => setPidiendoClaveInterno(false)}
          onConfirmar={async (clave) => {
            autorizacionInterno.current = await autorizarVenderSinBoleta(clave)
            setPidiendoClaveInterno(false)
            internoAMano.current = true
            setTipoDoc('ticket')
          }}
        >
          <p>
            Este negocio emite sus boletas con el SII. Vender con comprobante interno, sin boleta, lo autoriza quien
            administra con su clave, para esta venta; queda anotado en la bitácora.
          </p>
        </PedirClaveDeAdmin>
      )}
      {pidiendoPeso !== null && (
        <PedirPeso
          nombre={pidiendoPeso.producto.nombre}
          unidad={(pidiendoPeso.producto.unidad ?? '').trim() || 'kg'}
          precio={precioParaElCliente(pidiendoPeso.producto, 1, especiales)}
          onClose={() => {
            setPidiendoPeso(null)
            searchRef.current?.focus()
          }}
          onAgregar={(cantidad) => {
            const { producto, via, lector } = pidiendoPeso
            setPidiendoPeso(null)
            add(producto, cantidad, via, lector, true)
          }}
        />
      )}
      <Ticket datos={reimpresion ?? ultima} />

      <PantallaDeCobro estado={cobroEnMaquina.estado} onAccion={cobroEnMaquina.hacer} />

      {consultando && (
        <ConsultarPrecio
          productos={activos}
          onAgregar={(producto, lector) => {
            add(producto, 1, 'consulta_de_precio', lector)
            setConsultando(false)
          }}
          onClose={() => setConsultando(false)}
        />
      )}

      <PrecioManualModal
        abierto={libre !== null}
        textoInicial={libre ?? ''}
        productos={activos}
        onSumarCodigo={async (producto, codigo, cantidad) => {
          await productosApi.agregarCodigo(producto.id, codigo)
          productosQ.reload()
          add(producto, cantidad, 'codigo_sumado', false, true)
          setLibre(null)
        }}
        onSumarPresentacion={async (producto, presentacion, cantidad) => {
          // El six-pack de algo que ya se vende suelto: se le suma esa
          // presentación con este código, y entra a la cuenta como six-pack.
          const nueva = await productosApi.agregarPresentacion(producto.id, presentacion)
          productosQ.reload()
          agregarPresentacion(producto, nueva, cantidad, 'presentacion_sumada')
          setLibre(null)
        }}
        onClose={() => {
          // Cancelar deja al mostrador listo para la próxima lectura: sin el
          // código que no existía en el buscador y con el foco de vuelta ahí.
          setQ((actual) => buscadorTrasCancelarAlta(actual, libre))
          capturar('alta_en_el_mostrador_cerrada')
          setLibre(null)
          searchRef.current?.focus()
        }}
        onAgregar={(descripcion, precio, tasaIva, cantidad) => {
          agregarLibre(descripcion, precio, tasaIva, cantidad)
          setLibre(null)
        }}
        onCargar={async (input) => {
          await cargarYAgregar(input)
          setLibre(null)
        }}
      />
    </div>
  )
}

/**
 * Lo que no estaba en el catálogo, con dos salidas distintas.
 *
 * "Guardar producto" lo crea como producto de verdad y es lo que casi siempre
 * corresponde: mientras se cobre como renglón suelto, ese producto no existe
 * para el stock, ni para la merma, ni para lo que más se vende, y la vez
 * siguiente la pistola vuelve a no encontrar nada.
 *
 * "Solo esta vez" queda para lo que de verdad no es un producto: un envase que
 * se cobra aparte, un "varios", un servicio.
 */
function PrecioManualModal({
  abierto,
  textoInicial,
  productos,
  onSumarCodigo,
  onSumarPresentacion,
  onClose,
  onAgregar,
  onCargar,
}: {
  abierto: boolean
  textoInicial: string
  /** Para ofrecer sumarle el código escaneado a algo que el negocio YA vende. */
  productos: Producto[]
  onSumarCodigo: (producto: Producto, codigo: string, cantidad: number) => Promise<void>
  /** Es el six-pack o la caja de algo que ya vende: se le suma esa presentación. */
  onSumarPresentacion: (
    producto: Producto,
    presentacion: { nombre: string; equivalencia: number; precio: number | null; codigo: string; paraVender: boolean; paraComprar: boolean },
    cantidad: number,
  ) => Promise<void>
  onClose: () => void
  onAgregar: (descripcion: string, precio: number, tasaIva: '19' | '0', cantidad: number) => void
  onCargar: (input: {
    nombre: string
    precio: number
    tasaIva: '19' | '0'
    codigo: string | null
    cantidad: number
  }) => Promise<void>
}) {
  const [descripcion, setDescripcion] = useState('')
  const [codigo, setCodigo] = useState('')
  const [precio, setPrecio] = useState('')
  const [cantidad, setCantidad] = useState('1')
  const [exento, setExento] = useState(false)
  const [cargando, setCargando] = useState(false)
  /** Lo que el cajero escribe para encontrar el producto que YA vende. */
  const [buscado, setBuscado] = useState('')
  /** El producto del que el código escaneado es un pack o una caja. */
  const [presentacionDe, setPresentacionDe] = useState<Producto | null>(null)

  // Lo que ya tipeó el cajero se reparte según qué sea: un código escaneado va
  // al campo del código y el nombre queda esperando; un texto va al nombre.
  useEffect(() => {
    if (abierto) {
      const escaneado = esCodigoDeBarras(textoInicial)
      setDescripcion(escaneado ? '' : textoInicial)
      setCodigo(escaneado ? textoInicial.trim() : '')
      setPrecio('')
      setCantidad('1')
      setExento(false)
      setCargando(false)
      setBuscado('')
      setPresentacionDe(null)
    }
  }, [abierto, textoInicial])

  /**
   * ES EL MISMO PRODUCTO, CON OTRO CÓDIGO.
   *
   * El caso de todos los días: llegó el envase nuevo de algo que el almacén ya
   * vende. Sin esta salida, la única opción era cargarlo de nuevo, y ahí la
   * misma mercadería quedaba en dos fichas con el stock partido en dos.
   *
   * Solo aparece cuando lo que entró es un código escaneado: si el cajero
   * tipeó un nombre, no hay ningún código que sumarle a nada.
   */
  const escaneado = codigo.trim() !== '' && esCodigoDeBarras(codigo)
  // Con las mismas reglas del buscador de arriba: si "azucar" no encontrara acá
  // el "Azúcar" que ya se vende, la única salida sería cargarlo otra vez.
  const buscador = useMemo(() => buscadorDe(productos, camposDeProducto), [productos])
  const encontrados = buscador.buscar(buscado, 5)
  const candidatos = encontrados.primeros
  // Y acá también se dice cuántos quedaron fuera. Este cuadro existe para NO
  // cargar dos veces lo mismo: si el producto que ya se vende es el sexto y la
  // lista lo corta en silencio, el cajero cree que no está y lo carga de nuevo,
  // con el stock partido en dos fichas. Es la misma trampa que arriba.
  const losQueNoSeVen = avisoDeLosQueNoSeVen(encontrados.total, candidatos.length)

  async function sumarleElCodigo(p: Producto) {
    const c = Number(cantidad)
    setCargando(true)
    try {
      await onSumarCodigo(p, codigo.trim(), Number.isFinite(c) && c > 0 ? c : 1)
      toast(`${p.nombre} ahora también se encuentra con ese código`)
    } catch (err) {
      toast(err instanceof Error ? err.message : 'No se pudo sumar el código', 'error')
      setCargando(false)
    }
  }

  /** Valida lo común a las dos salidas. `null` si algo no cierra. */
  function datos(): { nombre: string; precio: number; tasaIva: '19' | '0'; cantidad: number } | null {
    const p = Math.round(Number(precio))
    const c = Number(cantidad)
    if (!descripcion.trim()) {
      toast('Ponle un nombre para que salga en el ticket', 'error')
      return null
    }
    if (!Number.isFinite(p) || p <= 0) {
      toast('El precio tiene que ser mayor que cero', 'error')
      return null
    }
    if (!Number.isFinite(c) || c <= 0) {
      toast('La cantidad tiene que ser mayor que cero', 'error')
      return null
    }
    return { nombre: descripcion.trim(), precio: p, tasaIva: exento ? '0' : '19', cantidad: c }
  }

  async function confirmar(e: FormEvent) {
    e.preventDefault()
    const d = datos()
    if (d === null) return
    setCargando(true)
    try {
      await onCargar({ ...d, codigo: codigo.trim() || null })
      toast(`${d.nombre} quedó guardado`)
    } catch (err) {
      // El caso típico es el código repetido. Se avisa y NO se cierra el modal:
      // el cajero corrige el código sin perder lo que ya escribió.
      toast(err instanceof Error ? err.message : 'No se pudo guardar', 'error')
      setCargando(false)
    }
  }

  function soloEstaVez() {
    const d = datos()
    if (d === null) return
    onAgregar(d.nombre, d.precio, d.tasaIva, d.cantidad)
  }

  return (
    <Modal open={abierto} onClose={onClose} title="Esto todavía no está en el catálogo">
      {escaneado && (
        <div className="mb-4 rounded-lg border border-linea p-3">
          <div className="mb-1 text-sm font-medium">¿Es algo que ya vendes?</div>
          <p className="mb-2 text-xs text-grisclaro">
            Si es el envase nuevo de algo que ya está en el catálogo, búscalo y súmale este código. Si
            es un pack o una caja de algo que ya vendes suelto, dilo ahí mismo. Así queda una sola ficha
            y el stock no se parte en dos.
          </p>
          <Input
            value={buscado}
            onChange={(e) => setBuscado(e.target.value)}
            placeholder="Busca por nombre"
            aria-label="Buscar un producto que ya vendes"
          />
          {candidatos.length > 0 && (
            <div className="mt-2 space-y-1">
              {candidatos.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  disabled={cargando}
                  onClick={() => void sumarleElCodigo(p)}
                  className="flex w-full items-center justify-between rounded-lg border border-linea px-3 py-2 text-left text-sm hover:border-acento disabled:opacity-50"
                >
                  <span>
                    {p.nombre}
                    {p.codigo && (
                      <span className="ml-2 font-mono tabular-nums text-xs text-grisclaro">{p.codigo}</span>
                    )}
                  </span>
                  <span className="text-xs text-gris">Sumarle el código</span>
                </button>
              ))}
              {/* ES UN PACK O UNA CAJA DE ALGO QUE YA VENDES: la lata se vende
                  suelta y esto es su six-pack. Se le suma la presentación con
                  este código, en vez de cargar una ficha nueva con su propio stock. */}
              {candidatos.map((p) => (
                <button
                  key={`${p.id}-presentacion`}
                  type="button"
                  disabled={cargando}
                  onClick={() => setPresentacionDe(p)}
                  className="flex w-full items-center justify-between rounded-lg border border-dashed border-linea px-3 py-2 text-left text-sm hover:border-acento disabled:opacity-50"
                >
                  <span className="text-gris">Es un pack o una caja de {p.nombre}</span>
                  <span className="text-xs text-acento">Decir cuántas trae</span>
                </button>
              ))}
              {losQueNoSeVen && <div className="px-3 pt-1 text-xs text-gris">{losQueNoSeVen}</div>}
            </div>
          )}
          {presentacionDe !== null && (
            <EsUnaPresentacion
              producto={presentacionDe}
              codigo={codigo.trim()}
              ocupado={cargando}
              onCancelar={() => setPresentacionDe(null)}
              onGuardar={async (presentacion) => {
                const c = Number(cantidad)
                setCargando(true)
                try {
                  await onSumarPresentacion(presentacionDe, presentacion, Number.isFinite(c) && c > 0 ? c : 1)
                  toast(`${presentacion.nombre} de ${presentacionDe.nombre} quedó guardado con ese código`)
                } catch (err) {
                  toast(err instanceof Error ? err.message : 'No se pudo guardar', 'error')
                  setCargando(false)
                }
              }}
            />
          )}
        </div>
      )}
      <form onSubmit={confirmar} className="space-y-4">
        <Field label="Qué es">
          <Input
            autoFocus
            value={descripcion}
            onChange={(e) => setDescripcion(e.target.value)}
            placeholder="Coca Cola 1.5L"
          />
        </Field>
        <div className="grid grid-cols-3 gap-3">
          <Field label="Precio (lo que cobras)">
            {/* "1.500" son mil quinientos: el campo numérico lo leía 1,5 y
                el producto entraba a $2. */}
            <CampoPesos value={precio} onChange={setPrecio} placeholder="2.000" />
          </Field>
          <Field label="Cantidad">
            <CampoCantidad porUnidad value={cantidad} onChange={setCantidad} />
          </Field>
          <Field label="Código de barras">
            <Input
              value={codigo}
              onChange={(e) => setCodigo(e.target.value)}
              placeholder="opcional"
            />
          </Field>
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" className="h-5 w-5" checked={exento} onChange={(e) => setExento(e.target.checked)} />
          Exento de IVA
        </label>
        <p className="text-xs text-grisclaro">
          El precio es el final, con IVA incluido, igual que el de góndola. Si lo guardas, la
          próxima vez la pistola lo encuentra y va a aparecer en Stock para que lo cuentes.
        </p>
        <div className="flex justify-end gap-2 pt-1">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="button" variant="ghost" onClick={soloEstaVez} disabled={cargando}>
            Solo esta vez
          </Button>
          <Button type="submit" disabled={cargando}>
            {cargando ? 'Guardando...' : 'Guardar producto'}
          </Button>
        </div>
      </form>
    </Modal>
  )
}


/**
 * Buscador de clientes para fiar o facturar: se escribe el nombre, el RUT o el
 * teléfono y se elige de la lista corta. El elegido queda como una ficha con
 * "cambiar", para que se vea claro a quién se le está fiando.
 */
function BuscadorDeCliente({
  clientes,
  elegidoId,
  onElegir,
  deudaDe,
  pregunta,
  onNuevo,
}: {
  clientes: Cliente[]
  elegidoId: string
  onElegir: (id: string) => void
  deudaDe: (id: string) => number
  pregunta: string
  /** Al fiar: el que no está se agrega ahí mismo, con lo que ya se escribió (#9). */
  onNuevo?: (nombre: string) => void
}) {
  const [texto, setTexto] = useState('')
  const [abierto, setAbierto] = useState(false)
  const elegido = clientes.find((c) => c.id === elegidoId) ?? null
  const t = texto.trim().toLowerCase()
  // El nombre, sin tildes y en cualquier orden: "jose perez" encuentra a "Pérez José".
  const porNombre = useMemo(() => buscadorDe(clientes, (c) => ({ nombre: c.nombre })), [clientes])
  const calzaElNombre = porNombre.filtro(texto)
  const candidatos = (t === ''
    ? clientes
    : clientes.filter(
        (c) =>
          calzaElNombre(c) ||
          (c.rut ?? '').toLowerCase().replace(/\./g, '').includes(t.replace(/\./g, '')) ||
          (c.telefono ?? '').replace(/\s/g, '').includes(t.replace(/\s/g, '')),
      )
  ).slice(0, 8)

  if (elegido !== null && !abierto) {
    const debe = deudaDe(elegido.id)
    return (
      <div className="mt-3 flex items-center justify-between gap-2 rounded-lg border border-linea bg-bgsoft px-3 py-2">
        <div className="min-w-0">
          <div className="truncate text-[0.9375rem] font-medium">{elegido.nombre}</div>
          <div className="text-xs text-gris">
            {elegido.rut ? formatearRut(elegido.rut) : 'sin RUT'}
            {debe > 0 ? ` · debe ${clp(debe)}` : ''}
          </div>
        </div>
        <button
          type="button"
          onClick={() => {
            setAbierto(true)
            setTexto('')
          }}
          className="shrink-0 text-sm text-acento hover:underline"
        >
          Cambiar
        </button>
      </div>
    )
  }

  return (
    <div className="relative mt-3">
      <input
        autoFocus={abierto}
        value={texto}
        onChange={(e) => {
          setTexto(e.target.value)
          setAbierto(true)
        }}
        onFocus={() => setAbierto(true)}
        placeholder={pregunta}
        aria-label={pregunta}
        className="w-full rounded-lg border border-linea px-3 py-2.5 text-[0.9375rem] focus:border-acento focus:outline-none"
      />
      {abierto && (
        <div className="absolute left-0 right-0 z-20 mt-1 max-h-72 overflow-y-auto rounded-lg border border-linea bg-white shadow-lg">
          {candidatos.length === 0 ? (
            onNuevo ? (
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  onNuevo(texto.trim())
                  setAbierto(false)
                }}
                className="w-full px-3 py-3 text-left text-sm text-acento hover:bg-bgsoft"
              >
                Nadie calza con "{texto}". Agregarlo como nuevo
              </button>
            ) : (
              <div className="px-3 py-3 text-sm text-gris">Nadie calza con "{texto}". Cárgalo en Clientes.</div>
            )
          ) : (
            candidatos.map((c) => {
              const debe = deudaDe(c.id)
              return (
                <button
                  key={c.id}
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    onElegir(c.id)
                    setAbierto(false)
                    setTexto('')
                  }}
                  className="flex w-full items-center justify-between gap-2 px-3 py-2.5 text-left hover:bg-bgsoft"
                >
                  <span className="min-w-0">
                    <span className="block truncate text-[0.9375rem]">{c.nombre}</span>
                    <span className="block text-xs text-gris">
                      {c.rut ? formatearRut(c.rut) : ''}
                      {c.telefono ? ` · ${c.telefono}` : ''}
                    </span>
                  </span>
                  {debe > 0 && <span className="shrink-0 text-xs text-alerta">debe {clp(debe)}</span>}
                </button>
              )
            })
          )}
        </div>
      )}
    </div>
  )
}
