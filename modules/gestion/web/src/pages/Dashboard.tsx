import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { ventasApi } from '../api/ventas'
import { garantiaDeLaVenta, vendidoSinGarantia } from '../lib/garantia-de-la-venta'
import { ventanaDe, type Rango } from '../lib/rangos'
import { inventarioApi, type LotePorVencer, type Stock } from '../api/inventario'
import { cajaApi, type CajaAbierta, type Cuenta } from '../api/caja'
import { fiadoApi, type Deudores } from '../api/fiado'
import { gastosApi, type Gasto } from '../api/gastos'
import { clientesApi, type Cliente } from '../api/clientes'
import { productosApi, type Producto } from '../api/productos'
import { emisorApi, type Emisor } from '../api/emisor'
import { preparacionFiscalApi, type PreparacionFiscal } from '../api/preparacion-fiscal'
import { boletasApi, type EstadoDeLasBoletas } from '../api/boletas'
import { AvisoDeBoletas } from '../components/AvisoDeBoletas'
import { EnviosSinRespuesta } from '../components/EnviosSinRespuesta'
import { saludoDelResumen } from '../lib/saludo'
import { CarruselDeAlertas } from '../components/CarruselDeAlertas'
import { alertasDelNegocio } from '../lib/alertas-del-negocio'
import { useAuth } from '../lib/auth'
import { veLoQueDeberiaHaber } from '../lib/caja-a-ciegas'
import {
  fichasDelResumen,
  grillaDelResumen,
  puedePreguntarElEmisor,
  puedePreguntarElTurnoDeCaja,
  puedeVerElTableroAvanzado,
  SIN_GASTOS_NO_SE_RESTAN,
} from '../lib/tarjetas-del-resumen'
import { puedeVer, puedeVerLaRuta } from '../lib/permisos'
import { PrimerosPasos } from '../components/PrimerosPasos'
import { cuantosSiSeSabe } from '../lib/primeros-pasos'
import { EstadoDeLaEmision } from '../components/EstadoDeLaEmision'
import { FichaDelResumen } from '../components/FichaDelResumen'
import { DatosParaEntrar } from '../components/DatosParaEntrar'
import { AvisoDeCorreoSinConfirmar } from '../components/AvisoDeCorreoSinConfirmar'
import { useFetch } from '../lib/useFetch'
import { ventasDelPeriodoElegido, type VentasDelPeriodo } from '../lib/ventas-del-periodo'
import { useRefrescar } from '../lib/useRefrescar'
import { cifrasDeBoletas } from '../lib/boletas-del-resumen'
import { diasDelMes, inicioDelPeriodo, mesesDeEneroADiciembre, mesesDelSemestre, semanaDeLunesADomingo } from '../lib/periodos-del-resumen'
import { BarraDeRanking, GraficoDeBarras, GraficoDeLinea, GraficoDeRueda, SelectorDeVista, type BarraDePeriodo } from '../components/graficos'
import { VISTAS_DE_REPARTO, VISTAS_DE_VENTAS, type VistaDeReparto, type VistaDeVentas } from '../lib/vistas-de-graficos'
import { clp, hoyLocal, montoCorto } from '../lib/format'
import { primerDiaDelMes } from '../lib/lo-que-quedo'
import { LoQueQuedo } from '../components/LoQueQuedo'
import { lecturaParaReponer } from '../lib/para-reponer'
import { esVentaVigente, nombreDelDocumento } from '../lib/estado-venta'
import { numeroParaMostrar } from '../lib/numero-de-documento'
import { Badge, Card, Loading } from '../components/ui'
import { useTerminos } from '../lib/terminologia'
import { DashboardAvanzado } from '../components/DashboardAvanzado'
import { fichaDeCaja } from '../lib/diferencia-al-abrir'
import { turnoParaLaFicha, type TurnoParaLaFicha } from '../lib/turno-para-el-resumen'
import { useEsConsolidado } from '../lib/sucursal'
import { partirGastos } from '../lib/gastos-y-notas-por-local'
import { alDiaDelNegocio, minutosDelCorte } from '../lib/dia-del-negocio'
import { loQueRestaElGasto } from '../lib/iva-del-gasto'

function mismoDia(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate()
  )
}


type Periodo = 'semana' | 'mes' | 'semestre' | 'anual'

/** Cuántos de "Para reponer" se ven en el Resumen; el resto, en Stock. */
const TOPE_PARA_REPONER = 8

/** El período del selector, dicho en el vocabulario de `lib/rangos`. */
const PERIODO_A_RANGO: Record<Periodo, Rango> = {
  semana: 'semana',
  mes: 'mes',
  semestre: 'semestre',
  anual: 'anio',
}

const PERIODOS: { id: Periodo; label: string; en: string }[] = [
  { id: 'semana', label: 'Semana', en: 'la semana' },
  { id: 'mes', label: 'Mes', en: 'el mes' },
  { id: 'semestre', label: 'Semestre', en: 'el semestre' },
  { id: 'anual', label: 'Año', en: 'el año' },
]

export function Dashboard() {
  const [periodo, setPeriodo] = useState<Periodo>('semana')
  // Cómo se ven los gráficos: siempre parten en la de siempre (la primera de cada lista) y no se guardan.
  const [vistaDeVentas, setVistaDeVentas] = useState<VistaDeVentas>(VISTAS_DE_VENTAS[0].id)
  const [vistaDeLoMasVendido, setVistaDeLoMasVendido] = useState<VistaDeReparto>(VISTAS_DE_REPARTO[0].id)
  const { user, config } = useAuth()
  /**
   * EL DÍA DEL NEGOCIO (24-10-2026): con el día terminando a las 05:00, lo
   * vendido a la 01:30 del sábado es del viernes en "hoy", en el gráfico y en
   * el mes. Cada instante se corre con `alDia` y se compara por fecha.
   */
  const finDelDia = config?.horaFinDelDia
  const alDia = (d: Date) => alDiaDelNegocio(d, finDelDia)
  /**
   * QUÉ FICHAS PUEDE MOSTRAR ESTA PERSONA (ver `lib/tarjetas-del-resumen`).
   *
   * El Resumen se lo da el dueño a gente que no tiene el negocio entero, y las
   * fichas que pedían datos sin permiso NO quedaban vacías: quedaban en CERO.
   * "Todo con stock. Nada que reponer" con el depósito vacío, "Gastos del mes
   * $0" el día que el negocio gastó dos millones. Un cero inventado se lee como
   * un dato y se decide con él.
   *
   * Va arriba de todo porque además APAGA LOS PEDIDOS que no corresponden: sin
   * esto la pantalla salía igual a preguntar y se comía un 403 por ficha,
   * llenando la consola del cliente de errores que no son errores.
   */
  const fichas = fichasDelResumen(user, config?.modulosActivos)

  /**
   * Solo las ventas que el resumen realmente grafica.
   *
   * La ventana cubre el período elegido Y el mes en curso a la vez, porque la
   * ficha "este mes" no depende del selector: con Semana elegida se pedían 7
   * días y el resultado del mes salía cortado. Se piden TODAS las del rango
   * (paginando por dentro): un tope acá le mostraría al dueño menos ventas de
   * las que hizo.
   *
   * Al cambiar de período, lo de antes se queda mientras llega lo nuevo y la
   * pantalla no vuelve entera a "Cargando": solo esperan el gráfico y Lo más
   * vendido (ver `lib/ventas-del-periodo`).
   */
  const ventasQ = useFetch<VentasDelPeriodo<Periodo>>(
    () => {
      if (!fichas.ventas) return Promise.resolve({ periodo, ventas: [] })
      const inicioDelMes = alDia(new Date())
      inicioDelMes.setDate(1)
      inicioDelMes.setHours(0, 0, 0, 0)
      inicioDelMes.setTime(inicioDelMes.getTime() + minutosDelCorte(finDelDia) * 60_000)
      const delPeriodo = ventanaDe(PERIODO_A_RANGO[periodo], new Date(), finDelDia)
      const desde = new Date(delPeriodo.desde!)
      return ventasApi
        .todas({ desde: (desde < inicioDelMes ? desde : inicioDelMes).toISOString() })
        .then((ventas) => ({ periodo, ventas }))
    },
    [periodo, fichas.ventas, finDelDia],
    { mantenerAlCambiar: true },
  )
  const ventas = ventasQ.data?.ventas ?? null
  /** `null` mientras llegan las del período recién elegido. */
  const ventasDelGrafico = ventasDelPeriodoElegido(ventasQ.data, periodo)
  // Todas las fichas, no solo /bajo-minimo: con mínimo 0 el dominio apaga la
  // alerta (RN-07) y un stock negativo quedaba invisible acá.
  const bajoQ = useFetch<Stock[]>(
    () => (fichas.stock ? inventarioApi.listarStocks() : Promise.resolve([])),
    [fichas.stock],
  )
  const cuentasQ = useFetch<Cuenta[]>(
    () => (fichas.caja ? cajaApi.cuentas() : Promise.resolve([])),
    [fichas.caja],
  )
  // En "Todos los locales" no hay un turno que mirar: la ficha suma las cajas.
  const consolidado = useEsConsolidado()
  // Y el turno se pregunta solo con el permiso que pide esa ruta: la ficha la ve
  // también el cajero (`/cuentas` deja entrar con Ventas), pero el turno y su
  // arqueo son de Caja y le contestarían 403 en cada carga.
  const puedeMirarElTurno = puedePreguntarElTurnoDeCaja(user, config?.modulosActivos)
  const turnoCajaQ = useFetch<TurnoParaLaFicha | null>(
    () =>
      fichas.caja && puedeMirarElTurno && !consolidado && cuentasQ.data
        ? turnoParaLaFicha(cuentasQ.data)
        : Promise.resolve(null),
    [fichas.caja, puedeMirarElTurno, consolidado, cuentasQ.data],
  )
  const gastosQ = useFetch<Gasto[]>(
    // Solo los del mes: es lo único que mira el Resumen.
    () => (fichas.gastos ? gastosApi.listar({ desde: primerDiaDelMes(), hasta: hoyLocal() }) : Promise.resolve([])),
    [fichas.gastos],
  )
  // El nombre del cliente en "Últimas ventas". Va con `fichas.clientes` y no
  // con la clave `clientes` a secas: `/clientes` deja entrar también con
  // `ventas`, y pedir de más le dejaba la columna en blanco al cajero que hoy
  // la ve llena.
  const clientesQ = useFetch<Cliente[]>(
    () => (fichas.clientes ? clientesApi.listar() : Promise.resolve([])),
    [fichas.clientes],
  )
  // El catálogo lo miran las dos fichas que nombran productos (lo que hay que
  // reponer y lo que se vende más), así que alcanza con cualquiera de las dos.
  const productosQ = useFetch<Producto[]>(
    () => (fichas.stock || fichas.ventas ? productosApi.listar() : Promise.resolve([])),
    [fichas.stock, fichas.ventas],
  )
  /**
   * Solo por el RUT: si ya está en los datos del SII, no se pide otra vez. Y
   * solo al que puede preguntarlo: sin permiso queda en `null`, que para los
   * primeros pasos es "no se sabe".
   */
  const preguntaElEmisor = puedePreguntarElEmisor(user, config?.modulosActivos)
  const emisorQ = useFetch<Emisor | null>(
    () => (preguntaElEmisor ? emisorApi.get() : Promise.resolve(null)),
    [preguntaElEmisor],
  )
  /**
   * Qué le falta para emitir. Si no se puede preguntar (un usuario sin permiso,
   * un servidor que todavía no lo sabe contestar), queda en `null` y el Resumen
   * no afirma nada sobre el SII.
   */
  const preparacionQ = useFetch<PreparacionFiscal | null>(() =>
    preparacionFiscalApi.consultar().catch(() => null),
  )
  /**
   * EN QUÉ VAN LAS BOLETAS: cuántas están trabadas y cuántas ventas quedaron
   * sin boleta. Con todo cargado el Resumen decía "al día" aunque hubiera
   * boletas sin salir; eso vivía solo en el log del servidor. Solo si el
   * negocio emite y la persona ve ventas. Un servidor anterior no lo sabe
   * contestar: queda en `null` y se dice lo de antes.
   */
  const emiteConSii = config?.modulos.emiteConSii ?? false
  const boletasQ = useFetch<EstadoDeLasBoletas | null>(
    () => (emiteConSii && fichas.ventas ? boletasApi.estado().catch(() => null) : Promise.resolve(null)),
    [emiteConSii, fichas.ventas],
  )
  const t = useTerminos()
  const avanzado = puedeVerElTableroAvanzado(user, config?.modulosActivos)
  const conVencimientos = (config?.modulosActivos ?? []).includes('vencimientos')
  /**
   * Lo que se está por perder, con 7 días de aviso.
   *
   * Menos ventana que la pantalla de Stock a propósito: acá es un recordatorio
   * al abrir el día, no la lista de trabajo. Con dos semanas se llena de cosas
   * que todavía no hay que mirar y deja de leerse.
   */
  const porVencerQ = useFetch<LotePorVencer[]>(
    () => (conVencimientos ? inventarioApi.porVencer(7) : Promise.resolve([])),
    [conVencimientos],
  )
  const porVencer = porVencerQ.data ?? []
  /**
   * LO QUE FALTA PARA LAS ALERTAS (ver `lib/alertas-del-negocio`): quién debe
   * fiado y desde cuándo está abierta la caja. Cada uno con el permiso que pide
   * su ruta, como las fichas: sin permiso queda en `null` y esa alerta no sale.
   */
  const veElFiado = puedeVer(user, 'cuenta_corriente', config?.modulosActivos)
  const deudoresQ = useFetch<Deudores | null>(
    () => (veElFiado ? fiadoApi.deudores().catch(() => null) : Promise.resolve(null)),
    [veElFiado],
  )
  const cajaAbiertaQ = useFetch<CajaAbierta | null>(
    () => (fichas.caja && puedeMirarElTurno && !consolidado ? cajaApi.turnoDelLocal().catch(() => null) : Promise.resolve(null)),
    [fichas.caja, puedeMirarElTurno, consolidado],
  )
  const alertas = useMemo(
    () =>
      alertasDelNegocio({
        ahora: new Date(),
        finDelDia,
        stocks: fichas.stock ? bajoQ.data : null,
        nombres: productosQ.data ? new Map(productosQ.data.map((p) => [p.id, p.nombre])) : null,
        porVencer: conVencimientos ? porVencerQ.data : null,
        cajaAbierta: cajaAbiertaQ.data,
        emiteConSii,
        preparacion: preparacionQ.data,
        ventas,
        deudores: deudoresQ.data,
        clientes: clientesQ.data,
      }),
    [
      finDelDia,
      fichas.stock,
      bajoQ.data,
      productosQ.data,
      conVencimientos,
      porVencerQ.data,
      cajaAbiertaQ.data,
      emiteConSii,
      preparacionQ.data,
      ventas,
      deudoresQ.data,
      clientesQ.data,
    ],
  )
  // El Resumen queda abierto todo el día: lo que se vende en el mostrador y la
  // plata de la caja se ponen al día solos. Cada cinco minutos y no menos, porque
  // las ventas se piden enteras desde el inicio del mes.
  useRefrescar(
    () => {
      ventasQ.reload()
      cuentasQ.reload()
      gastosQ.reload()
      bajoQ.reload()
      cajaAbiertaQ.reload()
      deudoresQ.reload()
    },
    { cadaMs: 5 * 60_000 },
  )
  /** La misma ventana que muestra el resumen: los paneles de abajo no pueden hablar de otro período. */
  const ventana = useMemo(() => {
    const v = ventanaDe(PERIODO_A_RANGO[periodo], new Date(), finDelDia)
    return { desde: new Date(v.desde!), hasta: new Date() }
  }, [periodo, finDelDia])

  const nombreCliente = useMemo(() => {
    const map = new Map((clientesQ.data ?? []).map((c) => [c.id, c.nombre]))
    return (id: string) => map.get(id) ?? ''
  }, [clientesQ.data])

  const nombreProducto = useMemo(() => {
    const map = new Map((productosQ.data ?? []).map((p) => [p.id, p.nombre]))
    return (id: string) => map.get(id) ?? 'Producto'
  }, [productosQ.data])
  const unidadProducto = useMemo(() => {
    const map = new Map((productosQ.data ?? []).map((p) => [p.id, p.unidad]))
    return (id: string) => map.get(id)
  }, [productosQ.data])

  const emitidas = useMemo(
    () => (ventas ?? []).filter((v) => esVentaVigente(v.estado)),
    [ventas],
  )

  const hoy = alDia(new Date())
  const deHoy = useMemo(
    () => emitidas.filter((v) => mismoDia(alDiaDelNegocio(new Date(v.fecha), finDelDia), hoy)),
    [emitidas, finDelDia],
  )
  // Neto de devoluciones: una venta devuelta no puede seguir contando entera.
  // Y sin la garantía de los cascos, que no es venta (#30): va en su línea.
  const ventasHoy = deHoy.reduce((s, v) => s + vendidoSinGarantia(v), 0)
  const usaEnvases = (config?.modulosActivos ?? []).includes('envases_retornables')
  const enGarantiaHoy = usaEnvases ? deHoy.reduce((s, v) => s + garantiaDeLaVenta(v), 0) : 0
  // Solo las cuentas de tipo caja: sumarle el banco y la billetera hacía que
  // "saldo en caja" dijera una plata que no está en el cajón. Hoy calza porque
  // suele haber una sola cuenta, pero la app ya deja crear la del banco.
  const cuentasCaja = (cuentasQ.data ?? []).filter((c) => c.tipo === 'caja')
  // Con la caja cerrada, lo contado al cerrar y no el saldo: el saldo trae lo
  // que entró de noche sin que nadie lo contara.
  const ficha = fichaDeCaja({
    cajas: cuentasCaja,
    turno:
      consolidado || !puedeMirarElTurno || turnoCajaQ.error
        ? null
        : cuentasQ.loading || turnoCajaQ.loading
          ? 'consultando'
          : turnoCajaQ.data,
  })
  // A dónde lleva cada ficha de arriba al tocarla (ver `FichaDelResumen`), con el
  // mismo permiso que pide esa pantalla en el menú: sin permiso, no lleva a nada.
  const aLaPantalla = (ruta: string) => (puedeVerLaRuta(user, ruta, config?.modulosActivos) ? ruta : null)
  const aMisVentas = aLaPantalla('/ventas')
  const aCaja = aLaPantalla('/caja')
  const aGastos = aLaPantalla('/gastos')

  /** Desglose de boletas: afecta (con IVA) vs exenta (sin IVA), como las ve el SII. */
  const boletas = useMemo(() => {
    const todas = emitidas.filter((v) => v.tipoDocumento === 'boleta')
    const exentas = todas.filter((v) => v.totales.iva === 0).length
    return { total: todas.length, exentas, afectas: todas.length - exentas }
  }, [emitidas])
  // Solo las facturas de verdad: el comprobante interno (`ticket`) no lo es, y
  // restarlo del total lo contaba como si lo fuera.
  const facturas = emitidas.filter((v) => v.tipoDocumento === 'factura').length
  const comprobantesInternos = emitidas.filter((v) => v.tipoDocumento === 'ticket').length

  /** Ventas − gastos del mes: la pregunta de fondo ("¿gané o perdí?"). */
  const mes = useMemo(() => {
    const n = alDiaDelNegocio(new Date(), finDelDia)
    const delMes = (iso: string) => {
      // Fechas date-only ("2026-07-25") se construyen en hora local para no
      // retroceder un día en Chile (UTC-4). Las de una venta, con el corte del día.
      const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/)
      const f = m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : alDiaDelNegocio(new Date(iso), finDelDia)
      return f.getFullYear() === n.getFullYear() && f.getMonth() === n.getMonth()
    }
    // SIN el IVA: la plata del IVA no es del negocio, se le debe al SII.
    // Sumar el total (IVA incluido) inflaba el resultado del mes.
    const delMesEmitidas = emitidas.filter((v) => delMes(v.fecha))
    const vendido = delMesEmitidas.reduce((s, v) => s + vendidoSinGarantia(v) - v.totales.iva, 0)
    // Parado en un local, lo que gastó ESE local. Los gastos generales del
    // negocio (el contador, la patente) se dicen aparte y no se le restan: no
    // son de ningún local y no se reparten. En "Todos los locales", todo.
    const { propios, generales } = partirGastos(
      (gastosQ.data ?? []).filter((g) => g.estado === 'registrado' && delMes(g.fecha)),
      consolidado,
    )
    // Los que traen factura, sin su IVA (24-10-2026): se recupera, como en Lo que quedó.
    const gastado = propios.reduce((s, g) => s + loQueRestaElGasto(g), 0)
    const generalesDelMes = generales.reduce((s, g) => s + loQueRestaElGasto(g), 0)
    return { vendido, gastado, generales: generalesDelMes, quedaron: vendido - gastado }
  }, [emitidas, gastosQ.data, consolidado, finDelDia])

  /** Serie del gráfico según el período: diaria (semana/mes) o mensual (semestre/año). */
  const serie = useMemo(() => {
    const out: { label: string; total: number; esActual: boolean; conLabel: boolean; sinDato?: boolean }[] = []
    const ahora = alDiaDelNegocio(new Date(), finDelDia)
    const vendidoEl = (d: Date) =>
      emitidas
        .filter((v) => mismoDia(alDiaDelNegocio(new Date(v.fecha), finDelDia), d))
        .reduce((s, v) => s + vendidoSinGarantia(v), 0)
    // CADA PERÍODO, EL QUE ESTÁ EN CURSO Y EN EL ORDEN DEL CALENDARIO (04-11-2026,
    // ver `lib/periodos-del-resumen`): la semana de lunes a domingo, el mes del 1
    // al último día, el semestre de enero a junio o de julio a diciembre y el año
    // de enero a diciembre. Eran los últimos 7 o 30 días y 6 o 12 meses corridos,
    // y el gráfico empezaba en cualquier parte. Lo que todavía no llega va sin dato.
    if (periodo === 'semana') {
      for (const dia of semanaDeLunesADomingo(ahora)) {
        out.push({
          label: dia.label,
          total: dia.futuro ? 0 : vendidoEl(dia.fecha),
          esActual: dia.esHoy,
          conLabel: true,
          sinDato: dia.futuro,
        })
      }
    } else if (periodo === 'mes') {
      for (const dia of diasDelMes(ahora)) {
        out.push({
          label: dia.label,
          total: dia.futuro ? 0 : vendidoEl(dia.fecha),
          esActual: dia.esHoy,
          conLabel: dia.conLabel,
          sinDato: dia.futuro,
        })
      }
    } else {
      const vendidoEnElMes = (d: Date) =>
        emitidas
          .filter((v) => {
            const f = alDiaDelNegocio(new Date(v.fecha), finDelDia)
            return f.getFullYear() === d.getFullYear() && f.getMonth() === d.getMonth()
          })
          .reduce((s, v) => s + vendidoSinGarantia(v), 0)
      const meses = periodo === 'anual' ? mesesDeEneroADiciembre(ahora) : mesesDelSemestre(ahora)
      for (const mes of meses) {
        out.push({
          label: mes.label,
          total: mes.futuro ? 0 : vendidoEnElMes(mes.fecha),
          esActual: mes.esEste,
          conLabel: true,
          sinDato: mes.futuro,
        })
      }
    }
    return out
  }, [emitidas, periodo, finDelDia])
  const totalPeriodo = serie.reduce((s, d) => s + d.total, 0)

  /**
   * La semana en curso, de lunes a domingo, para la línea de la ficha de hoy
   * (ver `lib/periodos-del-resumen`). Los días que todavía no llegan van sin dato.
   *
   * NO depende del selector de período a propósito: la ficha dice "hoy", y su
   * línea está para contestar "¿hoy viene bien o mal comparado con la semana?".
   * Con el selector en Año, esa línea pasaría a comparar hoy contra meses y la
   * pregunta dejaría de tener sentido.
   */
  const estaSemana = useMemo(
    (): BarraDePeriodo[] =>
      semanaDeLunesADomingo(alDiaDelNegocio(new Date(), finDelDia)).map((dia) => ({
        label: dia.label,
        valor: dia.futuro
          ? 0
          : emitidas
              .filter((v) => mismoDia(alDiaDelNegocio(new Date(v.fecha), finDelDia), dia.fecha))
              .reduce((s, v) => s + vendidoSinGarantia(v), 0),
        esActual: dia.esHoy,
        sinDato: dia.futuro,
      })),
    [emitidas, finDelDia],
  )

  /** Ranking de productos por monto vendido (top 4 + Otros), en % del total. */
  /**
   * Lo más vendido DEL PERÍODO elegido, no de toda la historia. Antes no tenía
   * `periodo` en las dependencias ni filtro de fecha, así que tocar Semana, Mes
   * o Año no cambiaba nada y el anillo mostraba siempre el negocio entero.
   */
  const masVendidos = useMemo(() => {
    // Desde el inicio del período en curso, como el gráfico (04-11-2026): el lunes,
    // el 1 del mes, el 1 de enero o de julio. Eran los últimos 7 o 30 días y 6 o 12
    // meses corridos, y el ranking no miraba lo mismo que el gráfico de al lado.
    const desde = inicioDelPeriodo(periodo, alDiaDelNegocio(new Date(), finDelDia))

    const acc = new Map<string, { nombre: string; monto: number }>()
    for (const v of emitidas.filter((x) => alDiaDelNegocio(new Date(x.fecha), finDelDia) >= desde)) {
      for (const l of v.lineas) {
        // Se agrupa por descripción (el snapshot del nombre): une la misma
        // mercadería aunque una línea venga sin productoId (renglón libre).
        const key = l.descripcion.trim().toLowerCase()
        const monto =
          l.precioUnitarioBruto != null ? Math.round(l.precioUnitarioBruto * l.cantidad) : l.subtotal
        const actual = acc.get(key)
        if (actual) actual.monto += monto
        else acc.set(key, { nombre: l.descripcion, monto })
      }
    }
    const lista = [...acc.values()].sort((a, b) => b.monto - a.monto)
    const top: { nombre: string; monto: number; esResto?: boolean }[] = lista.slice(0, 4)
    const resto = lista.slice(4).reduce((s, x) => s + x.monto, 0)
    if (resto > 0) top.push({ nombre: 'Otros', monto: resto, esResto: true })
    const total = top.reduce((s, x) => s + x.monto, 0) || 1
    return top.map((x) => ({ ...x, pct: x.monto / total }))
  }, [emitidas, periodo, finDelDia])

  const ultimas = useMemo(
    () =>
      [...(ventas ?? [])]
        .filter((v) => v.correlativo != null)
        // Por FECHA, no por correlativo: cada tipo de documento numera por su
        // cuenta, así que ordenar por número mezcla dos secuencias distintas y
        // "lo último que vendiste" deja de ser lo último.
        .sort((a, b) => new Date(b.fecha).getTime() - new Date(a.fecha).getTime())
        .slice(0, 6),
    [ventas],
  )

  if (ventasQ.loading || productosQ.loading) return <Loading />

  const reponer = (bajoQ.data ?? [])
    .filter((s) => s.bajoMinimo || s.cantidad < 0)
    .sort((a, b) => a.cantidad - b.cantidad)
  /**
   * LOS MÁS URGENTES Y NO TODOS. Una botillería con el mínimo puesto en todo
   * tenía ochenta productos bajo el mínimo y el Resumen medía cinco pantallas:
   * lo de abajo (las últimas ventas) no lo veía nadie. Acá van los primeros, que
   * ya vienen ordenados de lo que más falta a lo que menos, y el resto se ve en
   * Stock, en su pestaña, donde además se puede ajustar.
   */
  const reponerALaVista = reponer.slice(0, TOPE_PARA_REPONER)
  const reponerQueFaltan = reponer.length - reponerALaVista.length
  const grillaDeArriba = grillaDelResumen(fichas)
  const siiActivo = config?.modulos.emiteConSii ?? false

  return (
    <div>
      <AvisoDeCorreoSinConfirmar />
      <div className="mb-5 flex items-start justify-between gap-4">
        <div>
          <h1 className="text-xl font-medium">{saludoDelResumen(new Date().getHours(), user?.nombre)}</h1>
          {/* Sin el nombre del negocio: ya está arriba, en la barra. */}
          <p className="mt-1 text-sm text-gris">
            {(() => {
              // "domingo, 16 de agosto" con la primera en mayúscula y nada más:
              // con `capitalize` salía "Domingo, 16 De Agosto".
              const f = hoy.toLocaleDateString('es-CL', { weekday: 'long', day: 'numeric', month: 'long' })
              return f.charAt(0).toUpperCase() + f.slice(1)
            })()}
          </p>
        </div>
        <div className="flex gap-2">
          {/* Abre directo la ficha nueva (ver `?nuevo=1` en Productos): con
              "+ Nuevo" en el botón, caer en la lista era otro paso más. */}
          {/* Solo si puede entrar a Productos: con Stock apagado el router lo
              devuelve, y un botón que rebota parece roto. */}
          {puedeVerLaRuta(user, '/productos', config?.modulosActivos) && (
            <Link
              to="/productos?nuevo=1"
              className="inline-flex min-h-11 items-center rounded-lg border border-linea bg-white px-4 py-2 text-sm font-medium text-tinta transition hover:bg-bgsoft"
            >
              + Nuevo {t.producto.min}
            </Link>
          )}
          <Link
            to="/pos"
            className="inline-flex min-h-11 items-center rounded-lg bg-acento px-5 py-2 text-sm font-medium text-white transition hover:opacity-90"
          >
            Vender
          </Link>
        </div>
      </div>

      {/* RECIÉN CREADO EL NEGOCIO: lo que va a necesitar mañana para entrar,
          antes de que se le olvide. Se va cuando dice que ya lo anotó. */}
      <DatosParaEntrar />

      {/* LAS BOLETAS QUE NO LLEGARON AL SII, para quien puede hacer algo. */}
      {user?.esAdmin && <AvisoDeBoletas estado={boletasQ.data} alEmitir={boletasQ.reload} />}
      {/* Y LOS QUE EL SII RECIBIÓ Y NO CONTESTÓ, con "Volver a consultar" (F4.4). */}
      {user?.esAdmin && <EnviosSinRespuesta preguntar={emiteConSii} alReconsultar={boletasQ.reload} />}

      {/* LO QUE HAY QUE ATENDER HOY, mirado en los datos: se acabó o falta
          reponer, la caja abierta de otro día, los folios, el fiado. De a una,
          las urgentes primero (ver `lib/alertas-del-negocio`). */}
      <CarruselDeAlertas alertas={alertas} />

      {/* LO QUE LE FALTA AL QUE RECIÉN ENTRA. Va primero porque es lo primero
          que necesita, y desaparece sola cuando ya no queda nada. */}
      <PrimerosPasos
        estado={{
          // Sin permiso para preguntarlo, o sin respuesta todavía, es "no se
          // sabe" y no cero: con cero le pedía cargar productos al que tiene
          // el catálogo lleno y no lo puede ver.
          productos: cuantosSiSeSabe(fichas.stock || fichas.ventas, productosQ.data),
          ventas: cuantosSiSeSabe(fichas.ventas, ventas),
          rutNegocio: config?.rutNegocio ?? null,
          rutEmisor: emisorQ.data?.rut ?? null,
          rutConfirmado: (config?.rutVerificadoEl ?? null) !== null,
          emiteConSii: (config?.modulosActivos ?? []).includes('fiscal'),
          preparacionFiscal: preparacionQ.data,
          // Lo que contestó al registrarse: si dijo que emite, el paso no se descarta.
          dijoQueEmite: config?.respuestasDelAlta?.emite ?? null,
        }}
        terminoProducto={t.producto.plural.toLowerCase()}
      />

      <div className={`mb-4 grid grid-cols-1 gap-3 ${grillaDeArriba}`}>
        {fichas.ventas && (
        <FichaDelResumen titulo={`${t.venta.plural} de hoy`} a={aMisVentas}>
          <div className="mt-1 font-mono tabular-nums text-3xl font-medium tracking-tight">{clp(ventasHoy)}</div>
          <div className="mt-1 text-xs text-grisclaro">
            {deHoy.length} {deHoy.length === 1 ? 'documento emitido' : 'documentos emitidos'}
          </div>
          {enGarantiaHoy > 0 && (
            <div className="mt-1 text-xs text-grisclaro">En garantía por cascos: {clp(enGarantiaHoy)}</div>
          )}
          {/* ESTA SEMANA, DE LUNES A DOMINGO, para ver si hoy viene bien o mal
              comparado con los otros días (04-11-2026). Era una raya sola, sin días
              ni montos, y debajo de "de hoy" no se entendía: ahora dice el día de
              cada punto ("hoy" el de hoy) y el monto de hoy y del día más fuerte. */}
          <div className="mt-3">
            <div className="mb-2 text-xs text-grisclaro">Esta semana</div>
            <GraficoDeLinea datos={estaSemana} alto={84} formato={montoCorto} soloLosDestacados />
          </div>
          <EstadoDeLaEmision preparacion={preparacionQ.data} encendida={siiActivo} boletas={boletasQ.data} />
        </FichaDelResumen>
        )}
        {fichas.ventas && (
        <FichaDelResumen titulo="Boletas" a={aMisVentas}>
          <div className="mt-2 grid grid-cols-3 gap-2">
            {cifrasDeBoletas(boletas).map((c) => (
              <div key={c.etiqueta}>
                <div className="font-mono tabular-nums text-2xl font-medium">{c.valor}</div>
                <div className="text-xs text-grisclaro">{c.etiqueta}</div>
              </div>
            ))}
          </div>
          {/* Con cualquiera de los dos: antes los comprobantes internos solo se
              contaban si además había facturas. */}
          {(facturas > 0 || comprobantesInternos > 0) && (
            <div className="mt-2 text-xs text-grisclaro">
              {facturas > 0 && `más ${facturas} ${facturas === 1 ? 'factura' : 'facturas'}`}
              {facturas > 0 && comprobantesInternos > 0 && ' · '}
              {comprobantesInternos > 0 &&
                `${comprobantesInternos} ${comprobantesInternos === 1 ? 'comprobante interno' : 'comprobantes internos'}`}
            </div>
          )}
        </FichaDelResumen>
        )}
        {/* La tarjeta de la caja dice cuánto debería haber en el cajón: al
            cajero no se le muestra, para que cuente a ciegas al cerrar (ver
            `lib/caja-a-ciegas`). */}
        {fichas.caja && veLoQueDeberiaHaber(user) && (
        <FichaDelResumen titulo={ficha.titulo} a={aCaja}>
          <div className="mt-1 font-mono tabular-nums text-3xl font-medium">{ficha.monto}</div>
          <div className="mt-1 text-xs text-grisclaro">{ficha.detalle}</div>
        </FichaDelResumen>
        )}
        {fichas.gastos && (
        <FichaDelResumen titulo="Gastos del mes" a={aGastos}>
          <div className="mt-1 font-mono tabular-nums text-3xl font-medium">{clp(mes.gastado)}</div>
          {/* La resta necesita las dos mitades. Al que tiene Gastos y no Ventas
              le daría el negocio en pérdida todos los meses, siempre. */}
          {/* EN DOS RENGLONES CORTOS, la cuenta y lo que no cuenta. Decía
              "ventas sin IVA menos gastos: $168 · no descuenta lo que te costó
              la mercadería" y había que leerlo dos veces para saber si eso era
              la ganancia. No lo es, y la segunda línea lo dice sin rodeos. */}
          {/* LO QUE QUEDÓ, CON LA MERCADERÍA RESTADA (19-10-2026). Decía "ventas
              menos gastos" con una nota de que no restaba lo que se pagó por la
              mercadería: casi todo lo vendido en un almacén. Ahora la cuenta la
              hace el servidor; con uno de antes vuelve a lo de siempre. */}
          {fichas.loQueQuedo ? (
            <LoQueQuedo
              compacto
              desde={primerDiaDelMes()}
              hasta={hoyLocal()}
              siFalla={
                <>
                  <div className={`mt-1 text-sm ${mes.quedaron >= 0 ? 'text-ok' : 'text-error'}`}>
                    Ventas menos gastos: {clp(mes.quedaron)}
                  </div>
                  <div className="mt-0.5 text-xs text-grisclaro">sin IVA y sin restar lo que pagaste por la mercadería</div>
                  {mes.generales > 0 && (
                    <div className="mt-2 text-xs text-gris">
                      Gastos generales del negocio: <span className="font-mono tabular-nums">{clp(mes.generales)}</span>, aparte
                    </div>
                  )}
                </>
              }
            />
          ) : (
            mes.generales > 0 && (
              <div className="mt-2 text-xs text-gris">
                Gastos generales del negocio: <span className="font-mono tabular-nums">{clp(mes.generales)}</span>, aparte
              </div>
            )
          )}
        </FichaDelResumen>
        )}
        {/* SIN EL MÓDULO DE GASTOS (28-11-2026), Lo que quedó vivía dentro de
            "Gastos del mes" y no aparecía: el que no anota gastos no sabía si
            ganó. Ahora toma ese lugar, y dice que no resta lo que no se anota. */}
        {!fichas.gastos && fichas.loQueQuedo && (
        <FichaDelResumen titulo="Lo que quedó del mes" a={aLaPantalla('/reportes')}>
          <LoQueQuedo
            compacto
            desde={primerDiaDelMes()}
            hasta={hoyLocal()}
            nota={<div className="mt-2 text-xs text-grisclaro">{SIN_GASTOS_NO_SE_RESTAN}</div>}
          />
        </FichaDelResumen>
        )}
      </div>

      {fichas.ventas && (
      <div className="mb-4 grid grid-cols-1 gap-4 lg:grid-cols-[1.6fr_1fr]">
      <Card className="p-5">
        <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="text-sm font-medium text-gris">{t.venta.plural}</div>
            <div className="mt-0.5 font-mono tabular-nums text-sm">
              {ventasDelGrafico === null ? '…' : clp(totalPeriodo)}{' '}
              <span className="font-sans text-xs text-grisclaro">
                en {PERIODOS.find((p) => p.id === periodo)?.en}
              </span>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <SelectorDeVista
              opciones={VISTAS_DE_VENTAS}
              valor={vistaDeVentas}
              onCambio={setVistaDeVentas}
              etiqueta={`Ver las ${t.venta.pluralMin} como`}
            />
            <div className="flex rounded-lg bg-bgsoft p-0.5">
              {PERIODOS.map((p) => (
                <button
                  key={p.id}
                  onClick={() => setPeriodo(p.id)}
                  className={`rounded-lg px-2.5 py-1 text-xs transition ${
                    periodo === p.id ? 'bg-white font-semibold text-tinta shadow-sm ring-1 ring-linea' : 'text-gris'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>
        </div>
        {ventasDelGrafico === null ? (
          <Loading label={`Cargando ${PERIODOS.find((p) => p.id === periodo)?.en}`} />
        ) : (
          (() => {
            const datos = serie.map((d) => ({
              label: d.label,
              valor: d.total,
              esActual: d.esActual,
              conLabel: d.conLabel,
              sinDato: d.sinDato,
            }))
            return vistaDeVentas === 'linea' ? (
              <GraficoDeLinea datos={datos} formato={montoCorto} />
            ) : (
              <GraficoDeBarras datos={datos} formato={montoCorto} />
            )
          })()
        )}
      </Card>

      <Card className="p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="text-sm font-medium text-gris">Lo más vendido</div>
          {masVendidos.length > 0 && (
            <SelectorDeVista
              opciones={VISTAS_DE_REPARTO}
              valor={vistaDeLoMasVendido}
              onCambio={setVistaDeLoMasVendido}
              etiqueta="Ver lo más vendido como"
            />
          )}
        </div>
        {ventasDelGrafico === null ? (
          <Loading />
        ) : masVendidos.length === 0 ? (
          <div className="py-10 text-center text-sm text-gris">Vende algo para ver el ranking.</div>
        ) : vistaDeLoMasVendido === 'rueda' ? (
          <GraficoDeRueda
            partes={masVendidos.map((p) => ({
              etiqueta: p.nombre,
              proporcion: p.pct,
              valor: `${Math.round(p.pct * 100)}%`,
              esResto: p.esResto,
            }))}
            centro={{ valor: montoCorto(masVendidos.reduce((s, p) => s + p.monto, 0)), etiqueta: 'vendido' }}
          />
        ) : (
          <div className="space-y-3">
            {/* BARRAS ALINEADAS Y NO UN ANILLO: para saber si el segundo es la
                mitad del primero había que comparar dos arcos. Así se ve sin
                pensar, y de paso se puede leer el monto al lado. */}
            {masVendidos.map((p) => (
              <BarraDeRanking
                key={p.nombre}
                etiqueta={p.nombre}
                valor={`${Math.round(p.pct * 100)}%`}
                proporcion={p.pct / (masVendidos[0]?.pct || 1)}
              />
            ))}
          </div>
        )}
      </Card>
      </div>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* LO QUE SE ESTÁ POR PERDER, en la pantalla de inicio.
            Guardado en Stock no lo mira nadie: el aviso sirve el día que se
            puede hacer algo, que es bajarle el precio o ponerlo adelante. */}
        {fichas.stock && conVencimientos && porVencer.length > 0 && (
          <Card className="p-5 lg:col-span-2">
            <div className="mb-3 flex items-center justify-between">
              <span className="text-sm font-medium text-gris">Por vencer</span>
              <Link to="/inventario?ver=vencimientos" className="text-sm text-acento hover:underline">
                Ver todo
              </Link>
            </div>
            <div className="divide-y divide-linea">
              {porVencer.slice(0, 5).map((l) => (
                <div key={l.id} className="flex items-center justify-between py-2.5">
                  <div>
                    <div className="text-sm font-medium">{l.nombre}</div>
                    <div className="text-xs text-grisclaro">
                      quedan {l.enRiesgo} {l.unidad}
                      {l.costo !== null ? ` · ${clp(l.costo)}` : ''}
                    </div>
                  </div>
                  <Badge tone={l.diasRestantes < 0 ? 'red' : 'amber'}>
                    {l.diasRestantes < 0
                      ? 'vencido'
                      : l.diasRestantes === 0
                        ? 'vence hoy'
                        : `en ${l.diasRestantes} ${l.diasRestantes === 1 ? 'día' : 'días'}`}
                  </Badge>
                </div>
              ))}
            </div>
          </Card>
        )}

        {fichas.stock && (
        <Card className="p-5">
          <div className="mb-3 text-sm font-medium text-gris">Para reponer</div>
          {reponer.length === 0 ? (
            <div className="py-8 text-center text-sm text-gris">Todo con stock. Nada que reponer.</div>
          ) : (
            <div className="divide-y divide-linea">
              {reponerALaVista.map((s) => {
                const lectura = lecturaParaReponer(s, unidadProducto(s.productoId))
                return (
                  <div key={s.productoId} className="flex items-center justify-between gap-3 py-2.5">
                    <div className="min-w-0">
                      <div className="text-sm font-medium">{nombreProducto(s.productoId)}</div>
                      <div className="text-xs text-gris">{lectura.detalle}</div>
                    </div>
                    {/* La pastilla con el rojo más oscuro y no el `Badge` rojo:
                        el rojo de siempre sobre su fondo rosado medía bajo 4,5:1
                        y "faltan 10" se leía con esfuerzo justo donde importa. */}
                    <span className="inline-block shrink-0 whitespace-nowrap rounded-full bg-errorbg px-2 py-0.5 text-xs font-medium text-red-800 ring-1 ring-inset ring-errorlinea">
                      {lectura.aviso}
                    </span>
                  </div>
                )
              })}
            </div>
          )}
          {reponerQueFaltan > 0 && (
            <Link
              to="/inventario?ver=para-reponer"
              className="mt-2 inline-flex min-h-11 items-center text-sm font-medium text-acento hover:underline"
            >
              Ver {reponerQueFaltan === 1 ? 'el que falta' : `los ${reponerQueFaltan} que faltan`}
            </Link>
          )}
        </Card>
        )}

        {fichas.ventas && (
        <Card className="min-w-0 overflow-x-auto p-5">
          <div className="mb-3 text-sm font-medium text-gris">Últimas {t.venta.pluralMin}</div>
          {ultimas.length === 0 ? (
            <div className="py-8 text-center text-sm text-gris">Todavía no hay ventas.</div>
          ) : (
            // Aire entre columnas: con letra grande el número y el tipo se pegaban.
            <table className="w-full text-sm [&_td:not(:last-child)]:pr-3 [&_th:not(:last-child)]:pr-3 [&_td:last-child]:whitespace-nowrap">
              <thead>
                <tr className="border-b border-linea text-left text-xs font-medium text-gris">
                  <th className="pb-2">N°</th>
                  <th className="pb-2">Tipo</th>
                  <th className="pb-2">Cliente</th>
                  <th className="pb-2 text-right">Total</th>
                </tr>
              </thead>
              <tbody>
                {ultimas.map((v) => (
                  <tr key={v.id} className="border-b border-linea last:border-0">
                    <td className="whitespace-nowrap py-2 font-mono tabular-nums text-gris">
                      {numeroParaMostrar(v)}
                    </td>
                    {/* "Boleta", "Factura", "Comprobante interno": nunca "Ticket". */}
                    <td className="py-2">{nombreDelDocumento(v.tipoDocumento)}</td>
                    <td className="py-2">{nombreCliente(v.clienteId)}</td>
                    <td className="py-2 text-right font-mono tabular-nums">{clp(v.totales.total)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
        )}
      </div>

      {avanzado && <DashboardAvanzado desde={ventana.desde} hasta={ventana.hasta} />}
    </div>
  )
}
