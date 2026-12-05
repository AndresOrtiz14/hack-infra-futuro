import { createContext, useContext, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { capturar, detalleDelFallo, useEventoAlAbrir } from '../lib/analitica'
import {
  cajaApi,
  cajaPreferida,
  type Arqueo,
  type CajaAbierta,
  type CategoriaDeCaja,
  type CierreDelHistorial,
  type FiltrosDelHistorial,
  type DetalleDeCierre,
  type DescuadreDePersona,
  type DestinoPorMedio,
  type Cuenta,
  type MovimientoCuenta,
} from '../api/caja'
import { useFetch } from '../lib/useFetch'
import { destinoTrasAbrirLaCaja } from '../lib/volver-a-vender'
import { ordenarCuentas } from '../lib/cuenta-sugerida'
import { tonoDeMovimiento } from '../lib/tono-de-plata'
import { abrirContando, montoPropuestoAlAbrir, sePuedeReabrir, ultimoCierreCerrado } from '../lib/apertura-de-caja'
import { intentoDeLaCaja, intentoDespuesDelError, type IntentoDeGuardado } from '../lib/intento-de-guardado'
import { useAuth } from '../lib/auth'
import { seDevuelvenCascos } from '../lib/devolver-cascos'
import { DevolverCascos } from '../components/DevolverCascos'
import { mostrarAvisosDelCierre } from '../lib/avisos-del-cierre'
import { LlevarAOtroLocal } from '../components/LlevarAOtroLocal'
import { Historial } from '../components/Historial'
import { ENTIDADES } from '../lib/historial-de-cambios'
import { avisoAlEliminar, configuraLasCuentas, cuentaEnCero, montoEscritoAlAbrir, saldoALaVista, veLoQueDeberiaHaber } from '../lib/caja-a-ciegas'
import { conPalabrasNuevas } from '../lib/palabras-viejas-guardadas'
import { CajaSimple } from './CajaSimple'
import { clp, fechaHora } from '../lib/format'
import { toast } from '../lib/toast'
import { lineaDeLoQueTeLlevas, loQueTeLlevas, montoParaDejarPropuesto, seLlevoAlCerrar } from '../lib/lo-que-dejas-para-manana'
import {
  diferenciaAlAbrirEnPalabras,
  esLaPrimeraApertura,
  mensajeAlAbrir,
  QUE_SIGNIFICA_LA_DIFERENCIA_AL_ABRIR,
} from '../lib/diferencia-al-abrir'
import { tokens } from '../api/client'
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
import { AvisoDeVentasSinCobro, CerrarIgualConVentasSinCobro, CobrosPendientes } from '../components/CobrosPendientes'
import { CobrosSinVenta } from '../components/CobrosSinVenta'
import { alFrenarElServidor, type CierreConVentasSinCobro } from '../lib/cerrar-con-ventas-sin-cobro'
import { ModoDeLaCaja } from '../components/ModoDeLaCaja'
import { ConciliacionDeTarjetaPanel, DepositoDelBancoModal, TarjetaDiaPorDia } from '../components/TarjetaEnElBanco'
import { SacarPlata } from '../components/SacarPlata'
import { useConfirmar } from '../components/Confirmar'
import { comoSeAnula, estadoDelRetiro, montoDelMovimiento, preguntaAntesDeAnular, sinCodigoInterno } from '../lib/caja-simple'
import { AvisoConsolidado } from '../components/SelectorSucursal'
import { useEsConsolidado } from '../lib/sucursal'
import {
  frenoConLaBandejaAlDia,
  frenoDelCierre,
  NO_SE_CIERRA_CON_VENTAS_SIN_COBRO,
  useBandejaAlDiaAlCerrar,
  useVentasSinCobro,
} from '../lib/ventas-sin-cobro'
import { CierreImprimible, type DatosCierreImpreso } from '../components/CierreImprimible'
import { comprimirFotoDeVoucher } from '../lib/foto-de-voucher'
import { descargarCsv } from '../lib/exportar'
import { columnasDelHistorialDeCierres } from '../lib/exportar-cierres'
import { imprimirTicket } from '../components/Ticket'
import {
  ETIQUETA_DE_MEDIO,
  armarDeclarados,
  avanzar,
  declarar,
  esElUltimoPaso,
  estadoInicial,
  montoDeclarado,
  pasoActual,
  puedeAvanzar,
  resumenDeVeredictos,
  veredicto,
  cuadreDeLinea,
  veredictoEnPalabras,
  volver,
  type EstadoDelCierre,
  type PasoDeCierre,
} from '../lib/cierre-por-medio'

/** Cómo se llama cada tipo de cuenta cuando se le habla a una persona (nada de `billetera_digital`). */
const NOMBRE_TIPO_CUENTA: Record<string, string> = {
  caja: 'Caja',
  banco: 'Banco',
  billetera_digital: 'Billetera digital',
  otro: 'Otra',
}

/**
 * "Cobro 331b1bc7…" no le dice nada a nadie. Y lo que se sacó o se puso a mano
 * se lee igual que en la caja simple: "Sacó plata" y "Puso plata". Los
 * movimientos viejos quedaron grabados como "Retiro" o "Ingreso manual" (el
 * texto por defecto de antes), así que se traducen al mostrarlos.
 */
function conceptoAmigable(m: MovimientoCuenta): string {
  if (/^Cobro /i.test(m.concepto)) return 'Cobro de venta'
  if (m.concepto === 'Retiro') return 'Sacó plata'
  if (m.concepto === 'Ingreso manual') return 'Puso plata'
  if (m.concepto.startsWith('Retiro: ')) return `Sacó plata: ${m.concepto.slice('Retiro: '.length)}`
  return sinCodigoInterno(conPalabrasNuevas(m.concepto))
}

/** Los cortes del billetaje, de mayor a menor, como se cuenta un cajón. */
const CORTES = [20000, 10000, 5000, 2000, 1000, 500, 100, 50, 10]

/**
 * CAJA: LA SIMPLE PARA TODOS, LA CON BANCO Y TARJETAS PARA EL QUE LA ELIGE.
 *
 * Con el ajuste en simple (como nace todo negocio), la pantalla es la caja
 * simple (abrir, sacar o poner plata, y cerrar). Con banco y tarjetas, la de
 * siempre, con varias cuentas, levantar plata, conciliación de tarjeta y
 * topes. Hasta el 24-10-2026 eso era el módulo "Caja completa"; ahora es un
 * ajuste que se cambia al pie de la misma caja (`ModoDeLaCaja`). Las dos usan
 * los mismos llamados al servidor, así que cambiar no descuadra nada.
 */
export function Caja() {
  const { config, refrescarConfig } = useAuth()
  // Sin configuración todavía no se sabe cuál corresponde: suponer la simple
  // dejaba toda la sesión en la simple a un negocio con la caja con banco si la
  // configuración había fallado al entrar. Se reintenta una vez; si vuelve a
  // fallar, queda la simple, que es la de todos.
  const [reintentoTerminado, setReintentoTerminado] = useState(false)
  useEffect(() => {
    if (config !== null || reintentoTerminado) return
    void refrescarConfig().finally(() => setReintentoTerminado(true))
    // Una sola vez por visita a la pantalla: refrescarConfig cambia en cada render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [config])
  if (config === null && !reintentoTerminado) return <Loading />
  return config?.cajaConBanco === true ? (
    <CajaCompleta />
  ) : (
    // El detalle del cierre (ver, imprimir, reabrir con clave) vive acá y se le
    // pasa a la simple: así la simple no importa esta pantalla y no hay ciclo.
    <CajaSimple DetalleDeCierre={DetalleDeCierreModal} />
  )
}

function CajaCompleta() {
  const { user, config } = useAuth()
  // El cajero cuenta a ciegas: lo esperado lo ve solo un administrador (ver `lib/caja-a-ciegas`).
  const aCiegas = !veLoQueDeberiaHaber(user)
  // Crear cuentas, el mapa de medios y los topes son del administrador (12-11).
  const configura = configuraLasCuentas(user)
  const location = useLocation()
  const navegar = useNavigate()
  const cuentasQ = useFetch<Cuenta[]>(() => cajaApi.cuentas())
  const [nueva, setNueva] = useState(false)
  const [movsDe, setMovsDe] = useState<Cuenta | null>(null)
  const [cerrando, setCerrando] = useState(false)
  const [levantando, setLevantando] = useState(false)
  const [retirando, setRetirando] = useState(false)
  /** "Devolver cascos": solo con Envases encendido (#31). */
  const [devolviendoCascos, setDevolviendoCascos] = useState(false)
  // C5: los filtros del historial (fechas, quién cerró, solo con descuadre).
  const [filtros, setFiltros] = useState<FiltrosDelHistorial>({})
  const [paraImprimir, setParaImprimir] = useState<DatosCierreImpreso | null>(null)
  const [detalleDe, setDetalleDe] = useState<string | null>(null)

  const consolidado = useEsConsolidado()
  /** Las cajas de los otros locales: con alguna, se puede llevarles plata (24-10-2026). */
  const otrosLocalesQ = useFetch(() => cajaApi.cajasDeOtrosLocales())
  const cuentas = cuentasQ.data ?? []
  const saldoTotal = cuentas.reduce((s, c) => s + (c.saldo ?? 0), 0)
  const cuentaCaja = useMemo(() => cajaPreferida(cuentas), [cuentas])

  /**
   * El turno abierto del LOCAL, no el de "mi caja". Ver `turnoDelLocal` en la
   * api: preguntando por la caja preferida, un turno abierto sobre otra cuenta
   * era invisible y dejaba la pantalla ofreciendo "abrir" contra un local
   * bloqueado, sin manera de cerrar el turno que lo bloqueaba.
   */
  const abiertaQ = useFetch<CajaAbierta | null>(() => cajaApi.turnoDelLocal(), [cuentaCaja?.id])
  /** El turno está abierto en OTRA caja (típicamente una que se desactivó con el turno vivo). */
  const turnoDeOtraCaja =
    abiertaQ.data != null && cuentaCaja != null && abiertaQ.data.cuentaId !== cuentaCaja.id
  // El arqueo viene del SERVIDOR: la pantalla ya no reconstruye nada. Es el
  // mismo número que el cierre va a grabar, así que lo que se muestra y lo que
  // queda escrito no pueden diferir.
  const arqueoQ = useFetch<Arqueo | null>(
    () => (abiertaQ.data ? cajaApi.arqueo(abiertaQ.data.id) : Promise.resolve(null)),
    [abiertaQ.data?.id],
  )
  // El último cierre, sin los filtros del historial: de ahí sale con cuánto se propone abrir.
  const ultimosQ = useFetch<CierreDelHistorial[]>(
    () => (cuentaCaja ? cajaApi.historial(cuentaCaja.id, 2) : Promise.resolve([])),
    [cuentaCaja?.id],
  )
  // Con la caja cerrada, lo anotado después del último cierre: ahí está lo que
  // se llevó al cerrar, y al abrir se propone lo que quedó y no lo contado.
  const ultimoCerrado = ultimoCierreCerrado(ultimosQ.data ?? [])
  const despuesDelCierreQ = useFetch<MovimientoCuenta[]>(
    () =>
      cuentaCaja && !abiertaQ.data && ultimoCerrado?.cerradoEn
        ? cajaApi.movimientos(cuentaCaja.id, ultimoCerrado.cerradoEn)
        : Promise.resolve([]),
    [cuentaCaja?.id, abiertaQ.data?.id, ultimoCerrado?.id],
  )
  const seLlevo = seLlevoAlCerrar(ultimoCerrado, despuesDelCierreQ.data ?? [])
  // Sin ningún cierre antes no hay con qué comparar lo contado (hallazgo 8 del 28-11).
  const primeraVez = esLaPrimeraApertura(ultimosQ.data)
  const historialQ = useFetch<CierreDelHistorial[]>(
    () => (cuentaCaja ? cajaApi.historial(cuentaCaja.id, 60, filtros) : Promise.resolve([])),
    [cuentaCaja?.id, filtros.desde, filtros.hasta, filtros.usuarioCierreId, filtros.soloConDescuadre],
  )
  const categoriasQ = useFetch<CategoriaDeCaja[]>(() => cajaApi.categorias())
  const descuadresQ = useFetch<DescuadreDePersona[]>(() => cajaApi.descuadrePorPersona())
  // C4: qué cuenta recibe la tarjeta ("Transbank por cobrar"), desde la
  // configuración de C1 y no adivinando por nombre. Es la que puede registrar
  // el abono del banco.
  const destinosQ = useFetch<DestinoPorMedio[]>(() => cajaApi.destinoPorMedio())
  const cuentasDeTarjeta = useMemo(
    () => new Set((destinosQ.data ?? []).filter((d) => d.medio === 'debito' || d.medio === 'credito').map((d) => d.cuentaId)),
    [destinosQ.data],
  )

  // La cuenta de "Transbank por cobrar" (la del débito), para la tarjeta día por día.
  const porCobrar = cuentas.find((c) => cuentasDeTarjeta.has(c.id) && c.activa) ?? null

  // C4: la conciliación de tarjeta se vuelve a pedir cada vez que algo cambia
  // en la pantalla (un abono, un cobro resuelto): sube este contador.
  const [version, setVersion] = useState(0)

  function refrescar() {
    setVersion((v) => v + 1)
    destinosQ.reload()
    cuentasQ.reload()
    abiertaQ.reload()
    arqueoQ.reload()
    historialQ.reload()
    ultimosQ.reload()
    categoriasQ.reload()
    descuadresQ.reload()
  }

  const [abriendo, setAbriendo] = useState(false)

  /**
   * ABRIR PREGUNTA CON CUÁNTO SE PARTE.
   *
   * Antes abría con el saldo que el sistema creía tener, sin preguntar. Si en el
   * cajón había otra cosa (el sencillo que se puso a la mañana, o lo que quedó
   * de un cierre que no cuadró), el arqueo del día venía torcido desde el
   * arranque y nadie sabía por qué "no cuadraba". La diferencia con lo que el
   * sistema creía queda anotada como un ajuste al abrir, en efectivo, en el
   * mismo paso del servidor que abre: así la foto de apertura es la plata de
   * verdad, y lo que faltó al cerrar no se vuelve a cobrar al abrir.
   */
  async function abrirCajaCon(monto: number, clave: string) {
    if (!cuentaCaja) return
    try {
      // El saldo de AHORA y no el de cuando se cargó la pantalla: si un intento
      // anterior ya anotó el ajuste, la diferencia que queda es cero.
      // El servidor compara lo contado contra lo que se contó al cerrar (no
      // contra lo que el sistema creía tener) y abre en el mismo paso.
      const { saldoAlAbrir, ajuste: diferencia } = await abrirContando(cajaApi, cuentaCaja.id, monto, clave)
      // Si al abrir había otra plata que la anotada al cerrar: sin el monto, solo hacia dónde.
      capturar('caja_abierta', { caja: 'completa', diferencia: diferencia === 0 ? 'igual' : diferencia > 0 ? 'sobra' : 'falta' })
      // A ciegas no se dice cuánto había anotado (hallazgo B del 30-11).
      const aviso = mensajeAlAbrir({ contado: monto, anotado: monto - diferencia, saldoAlAbrir, primeraVez, aCiegas })
      toast(aviso.texto, aviso.tono)
      setAbriendo(false)
      refrescar()
      const destino = destinoTrasAbrirLaCaja(location.search)
      if (destino) navegar(destino)
    } catch (e) {
      toast(e instanceof Error ? e.message : 'No se pudo abrir la caja', 'error')
      refrescar()
    }
  }

  function imprimirCierre(cierre: CierreDelHistorial) {
    setParaImprimir({ negocio: tokens.tenant || 'Mi negocio', cierre })
    imprimirTicket()
  }

  const arqueo = arqueoQ.data ?? null

  return (
    <div>
      {/* Sin "+ Nueva cuenta" arriba: era el botón verde más visible de la
          pantalla y crear una cuenta se hace una vez. Quedó junto al saldo de
          las cuentas; lo de todos los días (abrir, cerrar) manda. */}
      <PageHeader title="Caja" subtitle="La plata de tus ventas al contado entra sola acá." />

      <AvisoConsolidado accion="mover plata" />

      <CobrosPendientes onResuelto={refrescar} enCaja esAdmin={user?.esAdmin === true} />
      <CobrosSinVenta />

      {cuentasQ.loading && <Loading />}
      {cuentasQ.error && <ErrorBox message={cuentasQ.error} />}

      {cuentasQ.data && (
        <>
          {!cuentaCaja && !abiertaQ.loading && !abiertaQ.data && (
            <Card className="mb-4 border-acento/40 p-4">
              <p className="text-sm">
                Todavía no tienes una cuenta de caja: los cobros del punto de venta no se están
                acreditando en ningún lado.
              </p>
              <Button className="mt-3" onClick={() => setNueva(true)}>
                Crear mi caja
              </Button>
            </Card>
          )}

          {/* En "Todos los locales" el turno no es de ningún local: se abre y se
              cierra recién eligiendo uno (el aviso de arriba ofrece cuál). */}
          {!consolidado && (cuentaCaja || abiertaQ.data) && !abiertaQ.loading && (
            <Card className="mb-4 p-5">
              {abiertaQ.data ? (
                arqueo ? (
                  <>
                    {/*
                      EL TURNO ABIERTO EN OTRA CAJA. Es el callejón sin salida
                      que dejó a un cliente once días sin poder abrir ni
                      cerrar: el turno estaba vivo en una caja desactivada, que
                      no sale en ninguna lista, así que la pantalla mostraba
                      "abrir" y el servidor contestaba que ya había un turno.
                      Diciéndolo con el nombre de la caja, cerrarlo es un clic.
                    */}
                    {turnoDeOtraCaja && (
                      <div className="mb-3 rounded-lg border border-alertalinea bg-alertabg px-4 py-2.5 text-sm text-alerta">
                        El turno está abierto en la caja «{abiertaQ.data.cuentaNombre}», no en{' '}
                        «{cuentaCaja?.nombre}». Ciérralo acá abajo y recién ahí vas a poder abrir la
                        otra: el local trabaja con un turno a la vez.
                      </div>
                    )}
                    <div className="mb-3 flex items-center justify-between">
                      <div className="text-sm font-medium">
                        {(historialQ.data ?? []).some((c) => c.reemplazadoPor === abiertaQ.data?.id) ? 'Caja reabierta' : 'Caja abierta'}
                        <span className="ml-2 font-normal text-gris">
                          {(historialQ.data ?? []).some((c) => c.reemplazadoPor === abiertaQ.data?.id)
                            ? `sobre el turno de las ${fechaHora(abiertaQ.data.fecha)}: se vuelve a cerrar`
                            : `desde el ${fechaHora(abiertaQ.data.fecha)}`}
                        </span>
                      </div>
                      <Badge tone="green">abierta</Badge>
                    </div>
                    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                      <div>
                        <div className="text-xs text-gris">Al abrir</div>
                        <div className="font-mono tabular-nums text-lg font-medium">{clp(arqueo.saldoInicial)}</div>
                      </div>
                      {/* Lo que entró y salió más lo que se abrió da lo que debería
                          haber: al cajero no se le muestra ninguno de los tres. */}
                      {aCiegas ? (
                        <div className="col-span-1 text-sm leading-relaxed text-gris lg:col-span-3">
                          Al terminar el turno, cuenta la plata y ciérrala. Te decimos si cuadró después de cerrar.
                        </div>
                      ) : (
                      <>
                      <div>
                        <div className="text-xs text-gris">Entró</div>
                        <div className={`font-mono tabular-nums text-lg font-medium ${tonoDeMovimiento(arqueo.entradas ?? 0, 'entra')}`}>
                          {clp(arqueo.entradas)}
                        </div>
                      </div>
                      <div>
                        <div className="text-xs text-gris">Salió</div>
                        <div className={`font-mono tabular-nums text-lg font-medium ${tonoDeMovimiento(arqueo.salidas ?? 0, 'sale')}`}>
                          {clp(arqueo.salidas)}
                        </div>
                      </div>
                      <div data-recorrido="caja-deberia-haber" data-ph-capture-attribute-elemento="caja-deberia-haber">
                        <div className="text-xs text-gris">Debería haber en el cajón</div>
                        <div className="font-mono tabular-nums text-lg font-medium">{clp(arqueo.enCajon)}</div>
                        {(arqueo.lineas ?? []).filter((l) => l.medio !== 'efectivo').length > 0 && (
                          <div className="text-xs text-grisclaro">
                            Además:{' '}
                            {(arqueo.lineas ?? [])
                              .filter((l) => l.medio !== 'efectivo')
                              .map((l) => `${ETIQUETA_DE_MEDIO[l.medio]} ${clp(l.esperado)}`)
                              .join(' · ')}
                          </div>
                        )}
                      </div>
                      </>
                      )}
                    </div>
                    {arqueo.hayDemasiadoEfectivo && (
                      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-alertalinea bg-alertabg px-4 py-2.5 text-sm text-alerta">
                        <span>
                          {aCiegas
                            ? 'Hay más plata en el cajón de la que conviene tener. Saca plata a otra cuenta.'
                            : `Hay ${clp(arqueo.enCajon)} en el cajón, más de los ${clp(arqueo.topeDeEfectivo ?? 0)} que te fijaste. Conviene sacar plata a otra cuenta.`}
                        </span>
                        <button
                          onClick={() => setLevantando(true)}
                          className="shrink-0 font-medium underline"
                        >
                          Sacar ahora
                        </button>
                      </div>
                    )}
                    <div className="mt-4 flex flex-wrap gap-2">
                      <Button onClick={() => setCerrando(true)} data-recorrido="caja-cerrar" data-ph-capture-attribute-elemento="caja-cerrar">
                        Cerrar caja
                      </Button>
                      <Button variant="ghost" onClick={() => setRetirando(true)} data-recorrido="caja-movimientos" data-ph-capture-attribute-elemento="caja-movimientos">
                        Sacar plata
                      </Button>
                      {!arqueo.hayDemasiadoEfectivo && (
                        <Button variant="ghost" onClick={() => setLevantando(true)} data-recorrido="caja-movimientos" data-ph-capture-attribute-elemento="caja-movimientos">
                          Sacar plata a otra cuenta
                        </Button>
                      )}
                      {seDevuelvenCascos(config?.modulosActivos) && (
                        <Button variant="ghost" onClick={() => setDevolviendoCascos(true)}>
                          Devolver cascos
                        </Button>
                      )}
                    </div>
                    {/* "Sacar plata" y "Sacar plata a otra cuenta" se parecen a
                        propósito (la palabra es la misma en todo el sistema),
                        pero son dos cosas: una plata se va del negocio y la otra
                        se guarda en otra cuenta tuya. */}
                    <p className="mt-2 text-xs text-gris">
                      Sacar plata: lo que se paga en efectivo, como el pan o el gasfíter. A otra cuenta: pasar
                      plata del cajón al banco o a la caja fuerte.
                    </p>
                  </>
                ) : (
                  <Loading />
                )
              ) : (
                <div className="flex items-center justify-between">
                  <div>
                    <div className="text-sm font-medium">La caja está cerrada</div>
                    <div className="mt-0.5 text-xs text-gris">
                      Ábrela al empezar el día: queda anotado con cuánta plata partes.
                    </div>
                  </div>
                  <Button onClick={() => setAbriendo(true)} data-recorrido="caja-abrir" data-ph-capture-attribute-elemento="caja-abrir">
                    Abrir la caja
                  </Button>
                </div>
              )}
            </Card>
          )}

          <Card className="mb-4 flex flex-wrap items-start justify-between gap-3 p-5">
            <div>
              <div className="text-sm text-gris">Saldo total</div>
              {/* A ciegas, el total lleva adentro lo que debería haber en el cajón: no se muestra. */}
              {cuentas.some((c) => !saldoALaVista(c, aCiegas)) ? (
                <div className="mt-1 text-sm text-gris">Lo ve un administrador</div>
              ) : (
                <div className="mt-1 font-mono tabular-nums text-3xl font-medium">{clp(saldoTotal)}</div>
              )}
              <div className="mt-1 text-xs text-grisclaro">
                {cuentas.length} {cuentas.length === 1 ? 'cuenta' : 'cuentas'}
              </div>
            </div>
            {configura && (
              <Button variant="ghost" onClick={() => setNueva(true)}>
                + Nueva cuenta
              </Button>
            )}
          </Card>

          {cuentas.length === 0 ? (
            <Card>
              <EmptyState
                message="Todavía no tienes una caja."
                hint={
                  configura
                    ? 'La caja es donde entra la plata de las ventas. Crea una y desde ahí abres y cierras cada día.'
                    : 'La caja la crea un administrador. Pídeselo y desde ahí abres y cierras cada día.'
                }
                accion={configura ? { texto: 'Crear la caja', onClick: () => setNueva(true) } : undefined}
              />
            </Card>
          ) : (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {cuentas.map((c) => (
                <CuentaCard
                  key={c.id}
                  cuenta={c}
                  cuentas={cuentas}
                  hayOtrosLocales={(otrosLocalesQ.data ?? []).length > 0}
                  esPorCobrarDeTarjeta={cuentasDeTarjeta.has(c.id)}
                  aCiegas={aCiegas}
                  onChanged={refrescar}
                  onMovs={() => setMovsDe(c)}
                />
              ))}
            </div>
          )}

          {cuentas.length > 0 && configura && <DestinoPorMedioPanel cuentas={cuentas} />}

          {/* La tarjeta en el banco: día por día (lo que llegó y lo atrasado) y
              la conciliación del mes. Con la cuenta de "por cobrar" a la vista. */}
          {/* Del administrador (24-10-2026): lo vendido con tarjeta de hoy es lo
              que el cajero cuenta a ciegas, y el servidor ya no se lo manda. */}
          {user?.esAdmin === true && porCobrar && (
            <TarjetaDiaPorDia
              porCobrar={porCobrar}
              bancos={cuentas.filter((c) => c.activa && c.id !== porCobrar.id && c.tipo !== 'caja')}
              version={version}
              onCambio={refrescar}
            />
          )}
          {user?.esAdmin === true && cuentasDeTarjeta.size > 0 && <ConciliacionDeTarjetaPanel version={version} />}

          <CategoriasDeCaja categorias={categoriasQ.data ?? []} cuentas={cuentas} onChanged={refrescar} />

          {cuentaCaja && (
            <HistorialDeCierres
              cierres={historialQ.data ?? []}
              filtros={filtros}
              onFiltros={setFiltros}
              onImprimir={imprimirCierre}
              onDetalle={(c) => setDetalleDe(c.id)}
            />
          )}

          <DescuadrePorPersona descuadres={descuadresQ.data ?? []} />
        </>
      )}

      {/* Se espera lo que se llevó al cerrar: el monto propuesto se fija al abrir la ventana. */}
      {abriendo && cuentaCaja && !despuesDelCierreQ.loading && (
        <AbrirCajaModal
          caja={cuentaCaja}
          sugerido={montoPropuestoAlAbrir(ultimosQ.data ?? [], cuentaCaja.saldo, seLlevo)}
          contraQue={
            !ultimoCerrado ? 'lo anotado' : seLlevo > 0 ? 'lo que se dejó al cerrar' : 'lo que se contó al cerrar'
          }
          primeraVez={primeraVez}
          aCiegas={aCiegas}
          onClose={() => setAbriendo(false)}
          onAbrir={abrirCajaCon}
        />
      )}
      <NuevaCuentaModal
        open={nueva}
        onClose={() => setNueva(false)}
        onCreated={() => {
          setNueva(false)
          refrescar()
        }}
      />
      <MovimientosModal cuenta={movsDe} onClose={() => setMovsDe(null)} onCambio={refrescar} />
      {cerrando && abiertaQ.data && arqueo && (
        <CerrarCajaModal
          cierre={abiertaQ.data}
          arqueo={arqueo}
          aCiegas={aCiegas}
          onClose={() => setCerrando(false)}
          onDone={async () => {
            setCerrando(false)
            refrescar()
            // El papel del cierre sale solo: es el momento en que el cajero lo
            // quiere engrapar con la plata, no dos pantallas después.
            try {
              const cierres = await cajaApi.historial(abiertaQ.data!.cuentaId, 1)
              if (cierres[0]?.estado === 'cerrado') imprimirCierre(cierres[0])
            } catch {
              // Sin historial no hay papel, pero el cierre ya está hecho.
            }
          }}
        />
      )}
      {devolviendoCascos && cuentaCaja && (
        <DevolverCascos
          cajaId={cuentaCaja.id}
          onClose={() => setDevolviendoCascos(false)}
          onListo={() => {
            setDevolviendoCascos(false)
            refrescar()
          }}
        />
      )}
      {(retirando || levantando) && cuentaCaja && (
        <SacarPlata
          caja={cuentaCaja}
          hayEnElCajon={cuentaCaja.saldo}
          aCiegas={aCiegas}
          destinos={ordenarCuentas(cuentas.filter((c) => c.activa && c.id !== cuentaCaja.id))}
          configuracion={destinosQ.data}
          sugerencia={arqueo?.sugerenciaDeLevantada ?? 0}
          // "Sacar plata a otra cuenta" y el aviso de mucho efectivo abren directo en ese destino.
          inicial={levantando ? 'cuenta' : null}
          onClose={() => {
            setRetirando(false)
            setLevantando(false)
          }}
          onListo={() => {
            setRetirando(false)
            setLevantando(false)
            refrescar()
          }}
        />
      )}
      {detalleDe && (
        <DetalleDeCierreModal
          cierreId={detalleDe}
          onClose={() => setDetalleDe(null)}
          onCambio={refrescar}
          onImprimirVoucher={(c) => {
            setParaImprimir({ negocio: tokens.tenant || 'Mi negocio', cierre: c, soloVoucher: true })
            imprimirTicket()
          }}
          onImprimirCierre={imprimirCierre}
        />
      )}
      <ModoDeLaCaja conBanco />
      <CierreImprimible datos={paraImprimir} />
    </div>
  )
}

/**
 * EL DETALLE DE UN CIERRE (C3): la tarjeta al lado del voucher.
 *
 * Los cobros de tarjeta del turno uno por uno, el voucher (total, operaciones,
 * foto), la comparación sistema contra voucher y, si hay descuadre, las
 * sugerencias con su acción. Es una ventana VIVA: si se anula un cobro desde
 * acá, se vuelve a pedir y la sugerencia se apaga sola. Las sugerencias dicen
 * "puede ser", nunca "es"; anular es siempre un clic explícito con
 * confirmación (C3-RN3).
 */
/** "¿Con cuánta plata partes?": el monto que el sistema cree, editable, y la diferencia a la vista. */
function AbrirCajaModal({
  caja,
  sugerido,
  contraQue,
  primeraVez = false,
  aCiegas = false,
  onClose,
  onAbrir,
}: {
  caja: Cuenta
  /** Lo que quedó en el último cierre (o lo anotado, si no hay cierre anterior). */
  sugerido: number
  /** Cómo se llama `sugerido` en la frase: "lo que se dejó al cerrar", "lo que se contó al cerrar" o "lo anotado". */
  contraQue: string
  /** La caja nunca se cerró: lo contado no se compara con nada. */
  primeraVez?: boolean
  /** Quien abre no es administrador: el campo llega vacío y no se le dice lo que había. */
  aCiegas?: boolean
  onClose: () => void
  onAbrir: (monto: number, clave: string) => Promise<void>
}) {
  const [monto, setMonto] = useState(() => montoEscritoAlAbrir(sugerido, aCiegas))
  const [guardando, setGuardando] = useState(false)
  // Una clave por intento y por monto: un reintento no duplica el ajuste, la
  // segunda apertura del día no se confunde con la primera, y corregir el
  // monto es otro intento (#10, `intentoDeLaCaja`).
  const intento = useRef<IntentoDeGuardado | null>(null)
  const valor = Number(monto.replace(/[^\d]/g, ''))
  // Vacío no es $0: hay que escribir lo que se contó, aunque sea cero.
  const sinContar = monto.trim() === ''
  // Contra lo que se contó al cerrar, no contra lo que el sistema creía tener:
  // el faltante del cierre ya quedó anotado en ese cierre.
  const diferencia = valor - sugerido
  return (
    <Modal open onClose={onClose} title="Abrir la caja">
      <form
        onSubmit={async (e) => {
          e.preventDefault()
          if (guardando || sinContar || !Number.isFinite(valor) || valor < 0) return
          setGuardando(true)
          intento.current = intentoDeLaCaja(intento.current, 'apertura', { cuentaId: caja.id, monto: valor })
          await onAbrir(valor, intento.current.clave)
          setGuardando(false)
        }}
      >
        <p className="mb-3 text-[15px] text-gris">Cuenta la plata que hay en el cajón antes de empezar.</p>
        <Field label="¿Con cuánta plata partes en el cajón?">
          <Input
            autoFocus
            inputMode="numeric"
            value={monto}
            onChange={(e) => setMonto(e.target.value)}
            onFocus={(e) => e.currentTarget.select()}
            className="text-lg font-mono tabular-nums"
          />
        </Field>
        {/* A ciegas no se compara: decir "coincide" o "hay $X más" sopla la cifra. */}
        {!aCiegas && (
        <p className="mt-2 text-sm text-gris">
          {primeraVez
            ? 'Es la primera vez que abres esta caja: parte con lo que cuentes.'
            : diferencia === 0
            ? `Coincide con ${contraQue} (${clp(sugerido)}).`
            : diferencia > 0
              ? `Hay ${clp(diferencia)} más que ${contraQue} (${clp(sugerido)}). Queda anotado como ajuste al abrir.`
              : `Hay ${clp(-diferencia)} menos que ${contraQue} (${clp(sugerido)}). Queda anotado como ajuste al abrir.`}
        </p>
        )}
        <div className="mt-5 flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" disabled={guardando || sinContar || !Number.isFinite(valor) || valor < 0}>
            {guardando ? 'Abriendo' : `Abrir con ${clp(Number.isFinite(valor) ? valor : 0)}`}
          </Button>
        </div>
      </form>
    </Modal>
  )
}

function DetalleDeCierreModal({
  cierreId,
  onClose,
  onCambio,
  onImprimirVoucher,
  onImprimirCierre,
}: {
  cierreId: string
  onClose: () => void
  onCambio: () => void
  /** C5: el ticket corto para pegar detrás del voucher. */
  onImprimirVoucher: (cierre: CierreDelHistorial) => void
  /** Vuelve a sacar el papel del cierre (al cerrar sale una sola vez). */
  onImprimirCierre?: (cierre: CierreDelHistorial) => void
}) {
  const detalleQ = useFetch<DetalleDeCierre>(() => cajaApi.detalleDeCierre(cierreId), [cierreId])
  const [fotoUrl, setFotoUrl] = useState<string | null>(null)
  const [anulando, setAnulando] = useState<string | null>(null)
  const [confirmar, setConfirmar] = useState<{ cobroId: string; monto: number } | null>(null)
  // Anular un cobro pide la clave de un administrador, como reabrir.
  const [claveAnular, setClaveAnular] = useState('')
  // C5: reabrir con clave de supervisor y motivo.
  const [reabriendo, setReabriendo] = useState(false)
  const [motivoReapertura, setMotivoReapertura] = useState('')
  const [claveReapertura, setClaveReapertura] = useState('')
  const [guardandoReapertura, setGuardandoReapertura] = useState(false)
  const d = detalleQ.data ?? null

  async function reabrir() {
    if (guardandoReapertura) return
    setGuardandoReapertura(true)
    try {
      await cajaApi.reabrirCierre(cierreId, claveReapertura, motivoReapertura.trim())
      toast('Cierre reabierto: la caja volvió a abrirse sobre el mismo turno. Ciérrala de nuevo cuando esté listo.')
      onCambio()
      onClose()
    } catch (e) {
      toast(e instanceof Error ? e.message : 'No se pudo reabrir el cierre', 'error')
    } finally {
      // La clave del administrador no se queda en la pantalla: salga bien o
      // mal, se tipea de nuevo. Una caja queda sola a cada rato.
      setClaveReapertura('')
      setGuardandoReapertura(false)
    }
  }

  useEffect(() => {
    let url: string | null = null
    if (d?.tarjeta?.tieneFoto) {
      void cajaApi.fotoDeVoucher(cierreId).then((u) => {
        url = u
        setFotoUrl(u)
      })
    }
    return () => {
      if (url) URL.revokeObjectURL(url)
    }
  }, [cierreId, d?.tarjeta?.tieneFoto])

  async function anular(cobroId: string) {
    if (anulando !== null || claveAnular === '') return
    setAnulando(cobroId)
    try {
      await cajaApi.anularCobro(cobroId, claveAnular)
      toast('Cobro anulado: la plata volvió de la cuenta de la tarjeta.')
      setConfirmar(null)
      detalleQ.reload()
      onCambio()
    } catch (e) {
      toast(e instanceof Error ? e.message : 'No se pudo anular el cobro', 'error')
    } finally {
      // La clave del administrador no se queda en la pantalla.
      setClaveAnular('')
      setAnulando(null)
    }
  }

  const titulo = d ? `Cierre del ${fechaHora(d.cierre.cerradoEn ?? d.cierre.fecha)}` : 'Detalle del cierre'

  return (
    <Modal open onClose={onClose} title={titulo}>
      {detalleQ.loading && <Loading />}
      {detalleQ.error && <ErrorBox message={detalleQ.error} />}
      {d && (
        <div className="space-y-4 text-sm">
          {diferenciaAlAbrirEnPalabras(d.cierre.ajusteAlAbrir) && (
            <div className="rounded-lg bg-alertabg px-3 py-2 text-xs text-alerta">
              <div className="font-medium">Al abrir este turno {diferenciaAlAbrirEnPalabras(d.cierre.ajusteAlAbrir)}.</div>
              <div className="mt-0.5 text-gris">{QUE_SIGNIFICA_LA_DIFERENCIA_AL_ABRIR}</div>
            </div>
          )}
          {d.cierre.lineas.length > 0 && (
            <div className="rounded-lg bg-bgsoft p-3">
              <div className="mb-1 text-xs font-medium text-gris">El cuadre por medio</div>
              {d.cierre.lineas.map((l) => (
                <div key={l.medio} className="flex justify-between gap-3">
                  <span>{ETIQUETA_DE_MEDIO[l.medio as PasoDeCierre] ?? l.medio}</span>
                  <span className="font-mono tabular-nums">
                    <span
                      className={
                        l.descuadre === 0 ? 'text-ok' : l.descuadre === null ? 'text-gris' : l.descuadre < 0 ? 'text-error' : 'text-alerta'
                      }
                    >
                      {cuadreDeLinea(l, clp)}
                    </span>
                  </span>
                </div>
              ))}
              {d.cierre.sinVoucher && <div className="mt-1 text-xs text-error">Cerrado sin voucher.</div>}
            </div>
          )}

          {d.tarjeta && d.comparacion && (
            <>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="rounded-lg border border-linea p-3">
                  <div className="text-xs font-medium text-gris">El sistema</div>
                  <div className="mt-1 font-mono tabular-nums text-lg font-medium">{clp(d.comparacion.sumaDelSistema)}</div>
                  <div className="text-xs text-grisclaro">
                    {d.comparacion.cobrosDelSistema} {d.comparacion.cobrosDelSistema === 1 ? 'cobro' : 'cobros'} vivos con tarjeta
                  </div>
                </div>
                <div className="rounded-lg border border-linea p-3">
                  <div className="text-xs font-medium text-gris">El voucher de la máquina de tarjetas</div>
                  <div className="mt-1 font-mono tabular-nums text-lg font-medium">
                    {d.comparacion.totalDelVoucher === null ? 'sin declarar' : clp(d.comparacion.totalDelVoucher)}
                  </div>
                  <div className="text-xs text-grisclaro">
                    {d.comparacion.operacionesDelVoucher === null
                      ? 'operaciones sin anotar'
                      : `${d.comparacion.operacionesDelVoucher} ${d.comparacion.operacionesDelVoucher === 1 ? 'operación' : 'operaciones'}`}
                    {d.tarjeta.tieneFoto ? ' · con foto' : ' · sin foto'}
                  </div>
                </div>
              </div>

              {fotoUrl && (
                <a href={fotoUrl} target="_blank" rel="noopener noreferrer" className="block">
                  <img src={fotoUrl} alt="Foto del voucher" className="max-h-64 rounded-lg border border-linea object-contain" />
                </a>
              )}

              {d.sugerencias.length > 0 && (
                <div className="space-y-2">
                  {d.sugerencias.map((s) => (
                    <div key={s.tipo} className="rounded-lg border border-alertalinea bg-alertabg p-3 text-alerta">
                      <div className="font-medium">{s.titulo}</div>
                      <div className="mt-0.5 text-xs">{s.detalle}</div>
                      {s.cobros.length > 0 && (
                        <ul className="mt-2 space-y-1">
                          {s.cobros.map((c) => (
                            <li key={c.cobroId} className="flex flex-wrap items-center justify-between gap-2 text-xs">
                              <span>
                                {fechaHora(c.fecha)} · <span className="font-mono tabular-nums">{clp(c.monto)}</span>
                                {s.explicaLaDiferencia && ' · explica la diferencia'}
                              </span>
                              {confirmar?.cobroId === c.cobroId ? (
                                <form
                                  className="flex flex-wrap items-center gap-2"
                                  data-analitica-ocultar
                                  onSubmit={(e) => {
                                    e.preventDefault()
                                    void anular(c.cobroId)
                                  }}
                                >
                                  <span>¿Anular este cobro de {clp(c.monto)}?</span>
                                  <Input
                                    type="password"
                                    autoFocus
                                    autoComplete="off"
                                    aria-label="Clave de administrador"
                                    placeholder="Clave de administrador"
                                    className="w-44 px-2 py-1 text-xs"
                                    value={claveAnular}
                                    onChange={(e) => setClaveAnular(e.target.value)}
                                  />
                                  <Button
                                    type="submit"
                                    variant="danger"
                                    className="px-2 py-1 text-xs"
                                    disabled={anulando !== null || claveAnular === ''}
                                  >
                                    {anulando === c.cobroId ? 'Anulando' : 'Sí, anular'}
                                  </Button>
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    className="px-2 py-1 text-xs"
                                    onClick={() => {
                                      setClaveAnular('')
                                      setConfirmar(null)
                                    }}
                                  >
                                    No
                                  </Button>
                                </form>
                              ) : (
                                <button
                                  type="button"
                                  className="font-medium underline"
                                  onClick={() => {
                                    setClaveAnular('')
                                    setConfirmar({ cobroId: c.cobroId, monto: c.monto })
                                  }}
                                >
                                  Anular este cobro
                                </button>
                              )}
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  ))}
                </div>
              )}

              <div>
                <div className="mb-1 text-xs font-medium text-gris">Los cobros con tarjeta del turno</div>
                {d.cobrosDeTarjeta.length === 0 ? (
                  <div className="text-xs text-grisclaro">No hubo cobros con tarjeta.</div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="text-left text-gris">
                          <th className="py-1 pr-2 font-medium">Hora</th>
                          <th className="py-1 pr-2 font-medium">Monto</th>
                          <th className="py-1 pr-2 font-medium">Medio</th>
                          <th className="py-1 pr-2 font-medium">Venta</th>
                          <th className="py-1 pr-2 font-medium">Cobró</th>
                          <th className="py-1 font-medium"></th>
                        </tr>
                      </thead>
                      <tbody>
                        {d.cobrosDeTarjeta.map((c) => (
                          <tr key={c.cobroId} className={`border-t border-linea ${c.anulado ? 'text-grisclaro line-through' : ''}`}>
                            <td className="py-1 pr-2 whitespace-nowrap">{fechaHora(c.fecha)}</td>
                            <td className="py-1 pr-2 font-mono tabular-nums">{clp(c.monto)}</td>
                            <td className="py-1 pr-2">{c.medio === 'debito' ? 'Débito' : 'Crédito'}</td>
                            <td className="py-1 pr-2">{c.documento ?? ''}</td>
                            <td className="py-1 pr-2">{c.cobradoPor ?? ''}</td>
                            <td className="py-1">{c.anulado && <Badge tone="gray">anulado</Badge>}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </>
          )}

          {!d.tarjeta && <div className="text-xs text-grisclaro">Este turno no tuvo cobros con tarjeta.</div>}

          {d.cierre.retiros.length > 0 && (
            <div>
              <div className="mb-1 text-xs font-medium text-gris">Plata que salió del cajón</div>
              <ul className="space-y-0.5 text-xs">
                {d.cierre.retiros.map((r, i) => (
                  <li key={i} className="flex justify-between">
                    <span>
                      {fechaHora(r.fecha)} · {r.motivo}
                    </span>
                    <span className="font-mono tabular-nums">{clp(r.monto)}</span>
                  </li>
                ))}
                <li className="flex justify-between border-t border-linea pt-1 font-medium">
                  <span>Plata sacada</span>
                  <span className="font-mono tabular-nums">{clp(d.cierre.retirosTotal)}</span>
                </li>
              </ul>
            </div>
          )}

          {d.cierre.estado === 'reemplazado' && (
            <div className="rounded-lg bg-bgsoft p-3 text-xs text-gris">
              Este cierre fue reabierto y reemplazado por otro
              {d.cierre.motivoReapertura ? `: "${d.cierre.motivoReapertura}"` : ''}. Queda como registro; el
              vigente es el nuevo.
            </div>
          )}

          {d.cierre.estado === 'cerrado' && !sePuedeReabrir(d.cierre) && (
            <div className="rounded-lg bg-bgsoft p-3 text-xs text-gris">
              Solo se puede reabrir el último cierre de este local. Este ya quedó contado en los turnos que
              vinieron después.
            </div>
          )}

          {reabriendo ? (
            <form
              // La clave del administrador no se graba (ver `lib/analitica`).
              data-analitica-ocultar
              className="space-y-2 rounded-lg border border-alertalinea bg-alertabg p-3 text-sm text-alerta"
              onSubmit={(e) => {
                e.preventDefault()
                void reabrir()
              }}
            >
              <div className="font-medium">Reabrir este cierre</div>
              <div className="text-xs">
                El cierre queda como está, marcado "reemplazado", y la caja vuelve a abrirse sobre el mismo
                turno para cerrarla de nuevo. Se necesita la clave de administrador y el motivo.
              </div>
              <Field label="Motivo">
                <Input value={motivoReapertura} onChange={(e) => setMotivoReapertura(e.target.value)} placeholder="Ej: faltó contar el sobre de la mañana" />
              </Field>
              <Field label="Clave de administrador">
                <Input type="password" value={claveReapertura} onChange={(e) => setClaveReapertura(e.target.value)} autoComplete="off" />
              </Field>
              <div className="flex justify-end gap-2">
                <Button
                  type="button"
                  variant="ghost"
                  className="px-3 py-1.5 text-xs"
                  onClick={() => {
                    setClaveReapertura('')
                    setReabriendo(false)
                  }}
                >
                  Cancelar
                </Button>
                <Button
                  type="submit"
                  variant="danger"
                  className="px-3 py-1.5 text-xs"
                  disabled={guardandoReapertura || motivoReapertura.trim() === '' || claveReapertura === ''}
                >
                  {guardandoReapertura ? 'Reabriendo' : 'Reabrir'}
                </Button>
              </div>
            </form>
          ) : null}

          {/* Quién abrió, cerró o reabrió este turno, con su descuadre. */}
          <Historial entidad={ENTIDADES.cierreCaja} objetoId={cierreId} />

          <div className="flex flex-wrap justify-between gap-2 pt-2">
            <div className="flex gap-2">
              {sePuedeReabrir(d.cierre) && !reabriendo && (
                <Button variant="ghost" onClick={() => setReabriendo(true)}>
                  Reabrir
                </Button>
              )}
              {onImprimirCierre && d.cierre.estado !== 'abierto' && d.cierre.resumen && (
                <Button variant="ghost" onClick={() => onImprimirCierre(d.cierre)}>
                  Imprimir el cierre
                </Button>
              )}
              {d.tarjeta && (
                <Button variant="ghost" onClick={() => onImprimirVoucher(d.cierre)}>
                  Ticket para el voucher
                </Button>
              )}
            </div>
            <Button variant="ghost" onClick={onClose}>
              Cerrar
            </Button>
          </div>
        </div>
      )}
    </Modal>
  )
}

/**
 * EL PASO A PASO DEL CIERRE (C2): efectivo, tarjeta, transferencias.
 *
 * (1) Efectivo: el conteo del cajón corte por corte, o el total. Contar por
 *     billetes es más lento que tipear un total, pero deja el faltante
 *     EXPLICADO: por eso el total no se tipea cuando hay conteo.
 * (2) Tarjeta: solo si hubo débito o crédito. El total del voucher de cierre
 *     de la máquina de tarjetas, con lo esperado a la vista.
 * (3) Transferencias: solo si hubo. Prellenado con lo esperado y la lista de
 *     los cobros del turno para cotejar contra los comprobantes.
 *
 * Nada se manda al servidor hasta "Cerrar la caja" del último paso: si el
 * cajero cierra el navegador en el paso 2, el turno sigue abierto. La lógica
 * de los pasos vive en `lib/cierre-por-medio.ts`, probada aparte.
 */
/**
 * A CIEGAS EN EL CIERRE DEL CAJERO. Lo que el sistema espera por medio y el
 * veredicto (Cuadró, Faltó, Sobró) se muestran solo al administrador; al
 * cajero se le esconden hasta después de cerrar, para que cuente la plata y
 * los vouchers en vez de copiar la cifra (ver `lib/caja-a-ciegas`).
 */
const CierreACiegas = createContext(false)

/** El monto que el sistema espera, o, a ciegas, cuándo se va a saber. */
function MontoDelSistema({ monto }: { monto: number }) {
  return useContext(CierreACiegas) ? (
    <span className="text-grisclaro">lo ves al cerrar</span>
  ) : (
    <span className="font-mono tabular-nums font-medium">{clp(monto)}</span>
  )
}

function SoloAdministrador({ children }: { children: ReactNode }) {
  return useContext(CierreACiegas) ? null : <>{children}</>
}

function CerrarCajaModal({
  cierre,
  arqueo,
  aCiegas,
  onClose,
  onDone,
}: {
  cierre: CajaAbierta
  arqueo: Arqueo
  aCiegas: boolean
  onClose: () => void
  onDone: () => void | Promise<void>
}) {
  const [modo, setModo] = useState<'billetaje' | 'total'>('billetaje')
  const [conteo, setConteo] = useState<Record<number, string>>({})
  const [contadoManual, setContadoManual] = useState('')
  // Lo que se deja para mañana, en dígitos. `null` mientras no se toca: sigue
  // la propuesta, que cambia con lo contado (ver `lib/lo-que-dejas-para-manana`).
  const [digitosDeja, setDigitosDeja] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  // El servidor frenó el cierre por ventas del turno sin cobro (409).
  const [sinCobro, setSinCobro] = useState<CierreConVentasSinCobro | null>(null)
  // El embudo del cierre para la medición de uso (ver `lib/analitica`).
  useEventoAlAbrir('cierre_caja_abierto', { caja: 'completa' })
  const lineas = arqueo.lineas ?? [{ medio: 'efectivo' as const, esperado: arqueo.enCajon, cantidadDeCobros: 0 }]
  const [estado, setEstado] = useState<EstadoDelCierre>(() => estadoInicial(lineas))
  // C3: los dos datos opcionales del voucher. La foto se achica al elegirla y
  // se sube DESPUÉS de cerrar: si falla, el cierre ya está hecho (C3-RN1).
  const [operaciones, setOperaciones] = useState('')
  const [foto, setFoto] = useState<{ blob: Blob; url: string } | null>(null)
  const [comprimiendo, setComprimiendo] = useState(false)
  // Las ventas de este turno que esperan cobro frenan el cierre (ver `lib/ventas-sin-cobro`).
  const freno = frenoDelCierre(useVentasSinCobro().bandeja?.ventas ?? [])
  // Al abrir el cierre se pide la bandeja de ahora, y otra vez justo antes de
  // confirmar: la compartida puede ser de hace una hora (hallazgo 1.2 del 01-12).
  useBandejaAlDiaAlCerrar()

  const totalBilletaje = CORTES.reduce((s, corte) => s + corte * (Number(conteo[corte]) || 0), 0)
  const hayConteo = CORTES.some((corte) => (Number(conteo[corte]) || 0) > 0)
  const contado =
    modo === 'billetaje' ? (hayConteo ? totalBilletaje : null) : contadoManual === '' ? null : Number(contadoManual)
  const diferencia = contado === null || arqueo.enCajon === null ? null : contado - arqueo.enCajon
  const propuestaDeja = montoParaDejarPropuesto({ contado, fondoFijo: arqueo.fondoFijo, conCuantoSeAbrio: cierre.saldoAlAbrir })
  const valorDeja = digitosDeja ?? (propuestaDeja === null ? '' : String(propuestaDeja))
  const dejar = loQueTeLlevas(contado, valorDeja === '' ? null : Number(valorDeja))

  const paso = pasoActual(estado)
  const ultimo = esElUltimoPaso(estado)
  const variosPasos = estado.pasos.length > 1
  const esperadoDe = (medio: string) => lineas.find((l) => l.medio === medio)?.esperado ?? 0
  const debito = arqueo.porMedio?.find((m) => m.medio === 'debito')
  const credito = arqueo.porMedio?.find((m) => m.medio === 'credito')
  const transferencias = (arqueo.detalle ?? []).filter((d) => d.medio === 'transferencia')

  /**
   * `cerrarIgual` es el botón del administrador después del 409 del servidor:
   * ya decidió cerrar con las ventas sin cobro, así que no lo frena la bandeja
   * (que a esa altura puede traerlas).
   */
  async function confirmar(cerrarIgual = false) {
    if (saving || contado === null || !dejar.sePuedeCerrar || (freno.frena && !cerrarIgual)) return
    setSaving(true)
    try {
      if (!cerrarIgual && (await frenoConLaBandejaAlDia()).frena) {
        toast(NO_SE_CIERRA_CON_VENTAS_SIN_COBRO, 'error')
        return
      }
      const billetaje =
        modo === 'billetaje' && hayConteo
          ? Object.fromEntries(
              CORTES.filter((corte) => (Number(conteo[corte]) || 0) > 0).map((corte) => [
                String(corte),
                Number(conteo[corte]),
              ]),
            )
          : undefined
      const declarados = armarDeclarados(estado).map((d) =>
        d.medio === 'tarjeta' && operaciones.trim() !== '' && Number.isInteger(Number(operaciones)) && Number(operaciones) >= 0
          ? { ...d, operaciones: Number(operaciones) }
          : d,
      )
      const resultado = await cajaApi.cerrarCaja(cierre.id, contado, billetaje, declarados, {
        dejaEnCajon: dejar.dejaEnCajon ?? undefined,
        ...(cerrarIgual ? { cerrarConVentasSinCobro: true } : {}),
      })
      if (foto) {
        try {
          await cajaApi.subirFotoDeVoucher(cierre.id, foto.blob)
        } catch (e) {
          // La caja ya cerró: la foto es opcional siempre. Se avisa y sigue.
          toast(e instanceof Error ? `La foto del voucher no se subió: ${e.message}` : 'La foto del voucher no se subió', 'error')
        }
      }
      const { descuadre } = resultado
      capturar('cierre_caja_confirmado', { caja: 'completa', efectivo: descuadre === 0 ? 'cuadro' : descuadre < 0 ? 'falta' : 'sobra' })
      const otros = (resultado.lineas ?? [])
        .filter((l) => l.medio !== 'efectivo' && l.descuadre !== null && l.descuadre !== 0)
        .map((l) => `${ETIQUETA_DE_MEDIO[l.medio as PasoDeCierre] ?? l.medio}: ${veredictoEnPalabras(l.descuadre, clp)}`)
      const cola = otros.length > 0 ? ` · ${otros.join(' · ')}` : ''
      if (descuadre === 0 && otros.length === 0) toast('Caja cerrada: cuadró.')
      else if (descuadre === 0) toast(`Caja cerrada: el efectivo cuadró${cola}`, 'error')
      else if (descuadre < 0) toast(`Caja cerrada: faltó ${clp(-descuadre)} de efectivo${cola}`, 'error')
      else toast(`Caja cerrada: sobró ${clp(descuadre)} de efectivo${cola}`)
      if (resultado.sinVoucher) toast('Quedó marcada como cerrada sin voucher.', 'error')
      mostrarAvisosDelCierre(resultado)
      await onDone()
    } catch (err) {
      capturar('cierre_caja_fallido', { caja: 'completa', ...detalleDelFallo(err) })
      toast(err instanceof Error ? err.message : 'No se pudo cerrar la caja', 'error')
      alFrenarElServidor(err, setSinCobro)
    } finally {
      setSaving(false)
    }
  }

  function submit(e: FormEvent) {
    e.preventDefault()
    if (!puedeAvanzar(estado, contado) || !dejar.sePuedeCerrar || freno.frena) return
    if (ultimo) void confirmar()
    else setEstado(avanzar(estado))
  }

  const titulo = variosPasos
    ? `Cerrar la caja · ${estado.indice + 1} de ${estado.pasos.length}: ${ETIQUETA_DE_MEDIO[paso]}`
    : 'Cerrar la caja'

  return (
    <CierreACiegas.Provider value={aCiegas}>
    {/* Ancho "lg": el conteo de billetes va en dos columnas y el modal deja de
        ser más alto que una pantalla chica (en 640 px de alto se salía). */}
    <Modal open onClose={onClose} title={titulo} ancho="lg">
      <form onSubmit={submit} className="space-y-4">
        {variosPasos && (
          <ol className="flex gap-2 text-xs" aria-label="Pasos del cierre">
            {estado.pasos.map((p, i) => (
              <li
                key={p}
                className={`rounded-full px-2.5 py-0.5 ${
                  i === estado.indice
                    ? 'bg-acento text-white'
                    : i < estado.indice
                      ? 'bg-bgsoft text-tinta'
                      : 'bg-bgsoft text-grisclaro'
                }`}
              >
                {ETIQUETA_DE_MEDIO[p]}
              </li>
            ))}
          </ol>
        )}

        {paso === 'efectivo' && (
          <>
            <AvisoDeVentasSinCobro freno={freno} />
            {/* Conteo a ciegas: arriba solo se dice qué contar. Lo que debería
                haber aparece abajo recién cuando ya hay algo contado; mostrado
                antes, el cajero se acomoda a esa cifra en vez de contar. */}
            <p className="text-sm text-gris">
              {aCiegas
                ? 'Cuenta billetes y monedas del cajón. Al cerrar te decimos si cuadró.'
                : 'Cuenta billetes y monedas del cajón. Cuando lo escribas te mostramos cuánto debería haber.'}
              {variosPasos && ' No cuentes la tarjeta ni las transferencias: van en los pasos siguientes.'}
            </p>

            {/* Dos maneras de contar, como dos botones y no como dos palabritas
                subrayadas: se ven, se tocan con el dedo y se nota cuál está elegida. */}
            <div className="flex flex-wrap gap-2 text-sm font-medium" role="group" aria-label="Cómo contar">
              <button
                type="button"
                onClick={() => setModo('billetaje')}
                aria-pressed={modo === 'billetaje'}
                className={`min-h-11 rounded-lg border px-4 transition-colors ${
                  modo === 'billetaje'
                    ? 'border-acento bg-acento/10 text-acento'
                    : 'border-linea text-gris hover:bg-bgsoft hover:text-tinta'
                }`}
              >
                Contar por billetes
              </button>
              <button
                type="button"
                onClick={() => setModo('total')}
                aria-pressed={modo === 'total'}
                className={`min-h-11 rounded-lg border px-4 transition-colors ${
                  modo === 'total'
                    ? 'border-acento bg-acento/10 text-acento'
                    : 'border-linea text-gris hover:bg-bgsoft hover:text-tinta'
                }`}
              >
                Anotar solo el total
              </button>
            </div>

            {modo === 'billetaje' ? (
              <div>
                {/* Dos columnas cuando hay ancho: nueve renglones uno debajo del
                    otro no cabían en una pantalla chica y el botón de cerrar
                    quedaba abajo del todo. */}
                <div className="grid gap-x-6 gap-y-1.5 sm:grid-cols-2">
                  {CORTES.map((corte) => {
                    const cantidad = Number(conteo[corte]) || 0
                    return (
                      <div key={corte} className="flex items-center gap-3 text-sm">
                        <span className="w-16 shrink-0 text-right font-mono tabular-nums text-gris">{clp(corte)}</span>
                        <Input
                          type="number"
                          min="0"
                          inputMode="numeric"
                          className="w-20 text-center"
                          value={conteo[corte] ?? ''}
                          onChange={(e) => setConteo((c) => ({ ...c, [corte]: e.target.value }))}
                          placeholder="0"
                          aria-label={`Cantidad de ${clp(corte)}`}
                        />
                        <span className="min-w-0 flex-1 truncate text-right font-mono tabular-nums text-grisclaro">
                          {cantidad > 0 ? clp(corte * cantidad) : ''}
                        </span>
                      </div>
                    )
                  })}
                </div>
                <div className="mt-2 flex items-center justify-between border-t border-linea pt-2 text-sm font-medium">
                  <span>Total contado</span>
                  <span className="font-mono tabular-nums">{clp(totalBilletaje)}</span>
                </div>
              </div>
            ) : (
              <Field label="¿Cuánto efectivo contaste en el cajón?">
                <CampoPesos autoFocus value={contadoManual} onChange={setContadoManual} required />
              </Field>
            )}

            {diferencia !== null && !aCiegas && (
              <div className="rounded-lg bg-bgsoft p-3 text-sm">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="text-gris">
                    Debería haber <span className="font-mono tabular-nums font-medium text-tinta">{clp(arqueo.enCajon)}</span>
                  </span>
                  <Veredicto diferencia={diferencia} />
                </div>
                <div className="mt-1 text-xs text-grisclaro">
                  Al abrir {clp(arqueo.saldoInicial)} · entró {clp(arqueo.entradasEfectivo)} · salió{' '}
                  {clp(arqueo.salidasEfectivo)}
                </div>
              </div>
            )}
            {/* Lo que se lleva a la casa sale del cierre mismo: sin esta pregunta
                la caja de mañana esperaba lo contado entero y abría con un
                faltante que no era tal (auditoría del 03-11, U07). Con fondo
                fijo se propone el fondo fijo: es con cuánto queda el cajón. */}
            {contado !== null && (
              <div>
                <Field label="¿Cuánto dejas para mañana?">
                  <CampoPesos
                    value={valorDeja}
                    onChange={setDigitosDeja}
                    onFocus={(e) => e.currentTarget.select()}
                    aria-describedby="cierre-te-llevas"
                    className={`text-lg ${dejar.error !== null ? 'ring-2 ring-error' : ''}`}
                  />
                </Field>
                <p
                  id="cierre-te-llevas"
                  className={`mt-1.5 text-sm ${dejar.error !== null ? 'font-medium text-error' : 'text-gris'}`}
                >
                  {dejar.error ?? lineaDeLoQueTeLlevas(dejar.teLlevas ?? 0)}
                </p>
              </div>
            )}
          </>
        )}

        {paso === 'tarjeta' && (
          <>
            <div className="rounded-lg bg-bgsoft p-3 text-sm">
              <div className="flex justify-between">
                <span className="text-gris">El sistema cobró con tarjeta</span>
                <MontoDelSistema monto={esperadoDe('tarjeta')} />
              </div>
              <div className="mt-1 text-xs text-grisclaro">
                <SoloAdministrador>
                  {debito && `Débito ${clp(debito.esperado)} (${debito.cantidadDeCobros})`}
                  {debito && credito && ' · '}
                  {credito && `Crédito ${clp(credito.esperado)} (${credito.cantidadDeCobros})`}
                </SoloAdministrador>
              </div>
            </div>
            <Field label="Total del voucher de cierre de la máquina de tarjetas">
              <CampoPesos
                autoFocus
                value={estado.declarado.tarjeta ?? ''}
                onChange={(digitos) => setEstado(declarar(estado, 'tarjeta', digitos))}
                placeholder="Lo que dice el papel de la máquina"
              />
            </Field>
            <p className="text-xs text-grisclaro">
              Haz el cierre de lote en la máquina y copia el total. Si la máquina se quedó sin papel,
              anota 0: la caja se cierra igual pero queda marcada sin voucher.
            </p>
            <Veredicto diferencia={veredicto(esperadoDe('tarjeta'), montoDeclarado(estado, 'tarjeta'))} />
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label="N° de operaciones del voucher (opcional)">
                <Input
                  type="number"
                  min="0"
                  inputMode="numeric"
                  value={operaciones}
                  onChange={(e) => setOperaciones(e.target.value)}
                  placeholder={aCiegas ? 'Ej.: 12' : `El sistema tiene ${lineas.find((l) => l.medio === 'tarjeta')?.cantidadDeCobros ?? 0}`}
                />
              </Field>
              <Field label="Foto del voucher (opcional)">
                <div className="flex items-center gap-2">
                  <label className="cursor-pointer rounded-lg border border-linea px-3 py-1.5 text-sm hover:bg-bgsoft">
                    {comprimiendo ? 'Preparando' : foto ? 'Cambiar foto' : 'Sacar o elegir foto'}
                    <input
                      type="file"
                      accept="image/*"
                      capture="environment"
                      className="hidden"
                      onChange={async (e) => {
                        const archivo = e.target.files?.[0]
                        e.target.value = ''
                        if (!archivo) return
                        setComprimiendo(true)
                        try {
                          const blob = await comprimirFotoDeVoucher(archivo)
                          if (foto) URL.revokeObjectURL(foto.url)
                          setFoto({ blob, url: URL.createObjectURL(blob) })
                        } catch (err) {
                          toast(err instanceof Error ? err.message : 'No se pudo leer la foto', 'error')
                        } finally {
                          setComprimiendo(false)
                        }
                      }}
                    />
                  </label>
                  {foto && (
                    <>
                      <img src={foto.url} alt="Foto del voucher" className="h-10 w-10 rounded object-cover" />
                      <button
                        type="button"
                        className="text-xs text-gris underline"
                        onClick={() => {
                          URL.revokeObjectURL(foto.url)
                          setFoto(null)
                        }}
                      >
                        Quitar
                      </button>
                    </>
                  )}
                </div>
              </Field>
            </div>
          </>
        )}

        {paso === 'transferencia' && (
          <>
            <div className="rounded-lg bg-bgsoft p-3 text-sm">
              <div className="flex justify-between">
                <span className="text-gris">El sistema anotó por transferencia</span>
                <MontoDelSistema monto={esperadoDe('transferencia')} />
              </div>
              {transferencias.length > 0 && (
                <ul className="mt-2 space-y-0.5 text-xs">
                  {transferencias.map((t) => (
                    <li key={t.cobroId} className="flex justify-between text-gris">
                      <span>{fechaHora(t.fecha)}</span>
                      <span className="font-mono tabular-nums">{clp(t.monto)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <Field label="Transferencias verificadas en el banco">
              <CampoPesos
                autoFocus
                value={estado.declarado.transferencia ?? ''}
                onChange={(digitos) => setEstado(declarar(estado, 'transferencia', digitos))}
              />
            </Field>
            <p className="text-xs text-grisclaro">
              Coteja cada una contra el comprobante. Si alguna no llegó, resta su monto.
            </p>
            <Veredicto
              diferencia={veredicto(esperadoDe('transferencia'), montoDeclarado(estado, 'transferencia'))}
            />
          </>
        )}

        {paso === 'cheque' && (
          <>
            <div className="rounded-lg bg-bgsoft p-3 text-sm">
              <div className="flex justify-between">
                <span className="text-gris">El sistema anotó en cheques</span>
                <MontoDelSistema monto={esperadoDe('cheque')} />
              </div>
            </div>
            <Field label="Cheques que tienes en la mano">
              <CampoPesos
                autoFocus
                value={estado.declarado.cheque ?? ''}
                onChange={(digitos) => setEstado(declarar(estado, 'cheque', digitos))}
              />
            </Field>
            <Veredicto diferencia={veredicto(esperadoDe('cheque'), montoDeclarado(estado, 'cheque'))} />
          </>
        )}

        {ultimo && variosPasos && !aCiegas && (
          <div className="rounded-lg border border-linea p-3 text-sm">
            <div className="mb-1 text-xs font-medium text-gris">Antes de confirmar</div>
            {resumenDeVeredictos(estado, lineas, contado).map((r) => (
              <div key={r.medio} className="flex justify-between">
                <span>{ETIQUETA_DE_MEDIO[r.medio]}</span>
                <span className={r.diferencia === 0 ? 'text-ok' : r.diferencia === null ? 'text-gris' : r.diferencia < 0 ? 'text-error' : 'text-alerta'}>
                  {veredictoEnPalabras(r.diferencia, clp)}
                </span>
              </div>
            ))}
          </div>
        )}

        <CerrarIgualConVentasSinCobro sinCobro={sinCobro} cerrando={saving} onCerrarIgual={() => void confirmar(true)} />

        <div className="flex justify-between gap-2 pt-2">
          <div>
            {estado.indice > 0 && (
              <Button type="button" variant="ghost" onClick={() => setEstado(volver(estado))}>
                Volver
              </Button>
            )}
          </div>
          <div className="flex gap-2">
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancelar
            </Button>
            <Button type="submit" disabled={saving || !puedeAvanzar(estado, contado) || !dejar.sePuedeCerrar || freno.frena}>
              {ultimo ? (saving ? 'Cerrando' : 'Cerrar la caja') : 'Siguiente'}
            </Button>
          </div>
        </div>
      </form>
    </Modal>
    </CierreACiegas.Provider>
  )
}

/** El veredicto en vivo de un medio, en una línea con su color. */
function Veredicto({ diferencia }: { diferencia: number | null }) {
  const aCiegas = useContext(CierreACiegas)
  if (diferencia === null || aCiegas) return null
  return (
    <p
      className={`text-sm font-medium ${
        diferencia === 0 ? 'text-ok' : diferencia < 0 ? 'text-error' : 'text-alerta'
      }`}
    >
      {diferencia === 0 ? 'Cuadró.' : diferencia < 0 ? `Faltó ${clp(-diferencia)}` : `Sobró ${clp(diferencia)}`}
    </p>
  )
}

/**
 * Cómo viene cuadrando cada persona. No acusa a nadie: un descuadre suelto es
 * un error humano normal, y esto solo pone el dato sobre la mesa para poder
 * conversarlo. Por eso muestra también cuántos cierres cuadraron.
 */
function DescuadrePorPersona({ descuadres }: { descuadres: DescuadreDePersona[] }) {
  if (descuadres.length === 0) return null
  return (
    <Card className="mt-4 p-5">
      <div className="text-sm font-medium">Cómo viene cuadrando cada uno</div>
      <div className="mt-0.5 text-xs text-gris">Últimos 30 días, según quién cerró la caja.</div>
      <div className="mt-3 space-y-1">
        {descuadres.map((d) => (
          <div
            key={d.persona}
            className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-linea px-3 py-2 text-sm"
          >
            <div>
              <div className="font-medium">{d.persona}</div>
              <div className="text-xs text-grisclaro">
                {d.cuadraron} de {d.cierres} {d.cierres === 1 ? 'cierre cuadrado' : 'cierres cuadrados'} en efectivo
                {d.peorFaltante > 0 && ` · lo que más faltó fue ${clp(d.peorFaltante)}`}
                {d.porMedio && d.porMedio.tarjeta.cierres > 0 && (
                  <>
                    {' · tarjeta: '}
                    {d.porMedio.tarjeta.descuadreTotal === 0
                      ? 'cuadró'
                      : d.porMedio.tarjeta.descuadreTotal < 0
                        ? `faltó ${clp(-d.porMedio.tarjeta.descuadreTotal)}`
                        : `sobró ${clp(d.porMedio.tarjeta.descuadreTotal)}`}
                  </>
                )}
              </div>
            </div>
            {d.descuadreTotal === 0 ? (
              <Badge tone="green">Cuadró</Badge>
            ) : d.descuadreTotal < 0 ? (
              <Badge tone="red">Faltó {clp(-d.descuadreTotal)}</Badge>
            ) : (
              <Badge tone="amber">Sobró {clp(d.descuadreTotal)}</Badge>
            )}
          </div>
        ))}
      </div>
    </Card>
  )
}

/**
 * Para qué se usa cada caja. El sistema trae tres (Mostrador, Caja chica,
 * Reserva) y el negocio agrega las suyas: la botillería que abre una caja
 * aparte los días de partido no tiene por qué llamarla como nosotros.
 */
/**
 * A QUÉ CUENTA ENTRA CADA MEDIO DE PAGO (C1).
 *
 * Es la única configuración que hace que el débito entre a "Transbank por
 * cobrar" y no al cajón. Se elige una vez; el cajero no vuelve a elegir cuenta
 * al cobrar. Sin cuenta para un medio, ese medio no se puede cobrar (el
 * sistema avisa acá mismo qué falta).
 */
const MEDIOS_CONFIGURABLES: Array<{ medio: DestinoPorMedio['medio']; etiqueta: string; pista: string }> = [
  { medio: 'efectivo', etiqueta: 'Efectivo', pista: 'Solo una cuenta de tipo caja: es la que se cuenta en el cajón' },
  { medio: 'debito', etiqueta: 'Débito', pista: 'Lo que la máquina de tarjetas deposita después, neto de comisión' },
  { medio: 'credito', etiqueta: 'Crédito', pista: 'Igual que Débito, se deposita en 48 horas hábiles' },
  { medio: 'transferencia', etiqueta: 'Transferencia', pista: 'La cuenta del banco donde llega' },
  { medio: 'cheque', etiqueta: 'Cheque', pista: 'Casi no se usa; suele ir al banco' },
]

function DestinoPorMedioPanel({ cuentas }: { cuentas: Cuenta[] }) {
  const destinosQ = useFetch<DestinoPorMedio[]>(() => cajaApi.destinoPorMedio())
  const [borrador, setBorrador] = useState<Record<string, string> | null>(null)
  const [saving, setSaving] = useState(false)

  const activas = cuentas.filter((c) => c.activa)
  const actual: Record<string, string> = {}
  for (const d of destinosQ.data ?? []) actual[d.medio] = d.cuentaId
  const valores = borrador ?? actual
  const faltan = MEDIOS_CONFIGURABLES.filter((m) => m.medio !== 'cheque' && !valores[m.medio])
  const cambio = borrador !== null && JSON.stringify(borrador) !== JSON.stringify(actual)

  function elegir(medio: string, cuentaId: string) {
    setBorrador({ ...valores, [medio]: cuentaId })
  }

  async function guardar() {
    if (saving || borrador === null) return
    setSaving(true)
    try {
      const destinos = Object.entries(borrador)
        .filter(([, cuentaId]) => cuentaId !== '')
        .map(([medio, cuentaId]) => ({ medio, cuentaId }))
      await cajaApi.guardarDestinoPorMedio(destinos)
      toast('Listo: cada medio ya entra a su cuenta')
      setBorrador(null)
      destinosQ.reload()
    } catch (err) {
      toast(err instanceof Error ? err.message : 'No se pudo guardar', 'error')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Card className="mt-4 p-5">
      <details>
      {/* PLEGADO: es configuración de una vez. Abierto, la pantalla de Caja
          medía siete pantallas de largo y lo del día (abrir, cerrar, cierres
          anteriores) quedaba enterrado entre selectores. */}
      <summary className="cursor-pointer select-none text-sm font-medium">A qué cuenta entra cada medio de pago</summary>
      <div className="mt-0.5 text-xs text-gris">
        Se elige una vez. Al cobrar, el sistema manda cada medio a su cuenta solo: el efectivo al
        cajón, la tarjeta a la cuenta donde la máquina de tarjetas deposita después.
      </div>
      {faltan.length > 0 && !destinosQ.loading && (
        <p className="mt-2 text-xs text-alerta">
          Sin cuenta para {faltan.map((m) => m.etiqueta).join(', ')}: por ese medio no se
          puede cobrar hasta elegir una.
        </p>
      )}
      <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
        {MEDIOS_CONFIGURABLES.map((m) => {
          const opciones = m.medio === 'efectivo' ? activas.filter((c) => c.tipo === 'caja') : activas
          return (
            <Field key={m.medio} label={m.etiqueta}>
              <Select value={valores[m.medio] ?? ''} onChange={(e) => elegir(m.medio, e.target.value)}>
                <option value="">Sin cuenta</option>
                {opciones.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nombre}
                  </option>
                ))}
              </Select>
              <div className="mt-1 text-xs text-grisclaro">{m.pista}</div>
            </Field>
          )
        })}
      </div>
      {cambio && (
        <div className="mt-3 flex justify-end gap-2">
          <Button variant="ghost" onClick={() => setBorrador(null)} disabled={saving}>
            Deshacer
          </Button>
          <Button onClick={() => void guardar()} disabled={saving}>
            {saving ? 'Guardando...' : 'Guardar'}
          </Button>
        </div>
      )}
      </details>
    </Card>
  )
}

/**
 * PARA QUÉ SE USA CADA CUENTA. Es configuración de una vez: antes cada tarjeta
 * de cuenta traía su selector "Sin categoría" en la pantalla de todos los días,
 * al lado de la plata. Ahora vive acá, plegado, junto a las etiquetas.
 */
function CategoriasDeCaja({
  categorias,
  cuentas,
  onChanged,
}: {
  categorias: CategoriaDeCaja[]
  cuentas: Cuenta[]
  onChanged: () => void
}) {
  const [nueva, setNueva] = useState('')
  const [saving, setSaving] = useState(false)

  async function crear(e: FormEvent) {
    e.preventDefault()
    if (saving || nueva.trim() === '') return
    setSaving(true)
    try {
      await cajaApi.crearCategoria(nueva.trim())
      toast(`Categoría "${nueva.trim()}" creada`)
      setNueva('')
      onChanged()
    } catch (err) {
      toast(err instanceof Error ? err.message : 'No se pudo crear la categoría', 'error')
    } finally {
      setSaving(false)
    }
  }

  async function cambiarCategoria(cuenta: Cuenta, categoriaId: string) {
    try {
      await cajaApi.cambiarCategoriaDeCuenta(cuenta.id, categoriaId === '' ? null : categoriaId)
      onChanged()
    } catch (err) {
      toast(err instanceof Error ? err.message : 'No se pudo cambiar la categoría', 'error')
    }
  }

  async function eliminar(categoria: CategoriaDeCaja) {
    try {
      await cajaApi.eliminarCategoria(categoria.id)
      toast(`Categoría "${categoria.nombre}" eliminada`)
      onChanged()
    } catch (err) {
      toast(err instanceof Error ? err.message : 'No se pudo eliminar', 'error')
    }
  }

  return (
    <Card className="mt-4 p-5">
      <details>
      <summary className="cursor-pointer select-none text-sm font-medium">Para qué usas cada caja</summary>
      <div className="mt-0.5 text-xs text-gris">
        Etiquetas para ordenarte. Las del sistema no se pueden borrar; las tuyas sí.
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        {categorias.map((c) => (
          <span
            key={c.id}
            className="inline-flex items-center gap-1.5 rounded-full border border-linea px-3 py-1 text-xs"
          >
            {c.nombre}
            {!c.predefinida && (
              <button
                onClick={() => eliminar(c)}
                className="text-grisclaro hover:text-error"
                aria-label={`Eliminar la categoría ${c.nombre}`}
              >
                ×
              </button>
            )}
          </span>
        ))}
      </div>
      <form onSubmit={crear} className="mt-3 flex gap-2">
        <Input
          value={nueva}
          onChange={(e) => setNueva(e.target.value)}
          placeholder="Ej: Delivery"
          maxLength={60}
          aria-label="Nombre de la categoría nueva"
          className="max-w-xs"
        />
        <Button type="submit" variant="ghost" disabled={saving || nueva.trim() === ''}>
          {saving ? 'Creando' : 'Agregar'}
        </Button>
      </form>
      {categorias.length > 0 && cuentas.length > 0 && (
        <div className="mt-4 divide-y divide-linea border-t border-linea">
          {cuentas.map((cuenta) => (
            <div key={cuenta.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <span className="text-sm">{cuenta.nombre}</span>
              <div className="w-full sm:w-56">
                <Select
                  value={cuenta.categoria?.id ?? ''}
                  onChange={(e) => cambiarCategoria(cuenta, e.target.value)}
                  aria-label={`Para qué se usa ${cuenta.nombre}`}
                >
                  <option value="">Sin categoría</option>
                  {categorias.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.nombre}
                    </option>
                  ))}
                </Select>
              </div>
            </div>
          ))}
        </div>
      )}
      </details>
    </Card>
  )
}

/** Cómo vienen cuadrando los días, sin pedirle nada a nadie. */
function HistorialDeCierres({
  cierres,
  filtros,
  onFiltros,
  onImprimir,
  onDetalle,
}: {
  cierres: CierreDelHistorial[]
  filtros: FiltrosDelHistorial
  onFiltros: (f: FiltrosDelHistorial) => void
  onImprimir: (cierre: CierreDelHistorial) => void
  onDetalle: (cierre: CierreDelHistorial) => void
}) {
  // Los reemplazados se muestran (marcados), los abiertos no: no son historia todavía.
  const cerrados = cierres.filter((c) => c.estado !== 'abierto' && c.resumen)
  const esConsolidado = useEsConsolidado()
  const hayFiltros = Boolean(filtros.desde || filtros.hasta || filtros.usuarioCierreId || filtros.soloConDescuadre)
  /**
   * De a diez. La historia entera de cierres hacía la pantalla de Caja tres o
   * cuatro veces más larga de lo que hace falta para el día; los últimos diez
   * son los que se miran, y el resto está a un toque (o en el filtro por fecha,
   * o en el Excel).
   */
  const [mostrarTodos, setMostrarTodos] = useState(false)
  const visibles = mostrarTodos || hayFiltros ? cerrados : cerrados.slice(0, 10)
  const ocultos = cerrados.length - visibles.length
  if (cerrados.length === 0 && !hayFiltros) return null
  return (
    <Card className="mt-4 p-5">
      <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="text-sm font-medium">Cierres anteriores</div>
          <div className="mt-0.5 text-xs text-gris">Filtra por fechas o solo los que descuadraron, y expórtalo para el contador.</div>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <Field label="Desde">
            <Input type="date" className="text-xs" value={filtros.desde ?? ''} onChange={(e) => onFiltros({ ...filtros, desde: e.target.value || undefined })} />
          </Field>
          <Field label="Hasta">
            <Input type="date" className="text-xs" value={filtros.hasta ?? ''} onChange={(e) => onFiltros({ ...filtros, hasta: e.target.value || undefined })} />
          </Field>
          <label className="flex items-center gap-1.5 pb-2 text-xs">
            <input
              type="checkbox"
              checked={Boolean(filtros.soloConDescuadre)}
              onChange={(e) => onFiltros({ ...filtros, soloConDescuadre: e.target.checked || undefined })}
            />
            Solo con descuadre
          </label>
          <Button
            variant="ghost"
            className="mb-0.5 px-3 py-1.5 text-xs"
            disabled={cerrados.length === 0}
            onClick={() => descargarCsv('cierres-de-caja', columnasDelHistorialDeCierres(), cerrados)}
          >
            Exportar
          </Button>
        </div>
      </div>
      {cerrados.length === 0 && <EmptyState message="Ningún cierre con esos filtros." />}
      <div className="space-y-1">
        {visibles.map((c) => {
          const r = c.resumen!
          return (
            <div
              key={c.id}
              className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border border-linea px-3 py-2 text-sm ${
                c.estado === 'reemplazado' ? 'opacity-70' : ''
              }`}
            >
              <div>
                <div className="font-medium">
                  {fechaHora(c.cerradoEn ?? c.fecha)}
                  {/* De qué local es, en «Todos los locales» (24-10-2026). */}
                  {esConsolidado && c.local && <span className="font-normal text-gris"> · {c.local}</span>}
                  {c.estado === 'reemplazado' && <Badge tone="gray">reemplazado</Badge>}
                </div>
                <div className="text-xs text-grisclaro">
                  {c.abrioPor && `Abrió ${c.abrioPor}`}
                  {c.abrioPor && c.cerroPor && ' · '}
                  {c.cerroPor && `Cerró ${c.cerroPor}`}
                  {c.estado === 'reemplazado' && c.motivoReapertura && ` · Reabierto: ${c.motivoReapertura}`}
                  {c.retirosTotal > 0 && ` · plata sacada ${clp(c.retirosTotal)}`}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono tabular-nums text-gris">{clp(r.saldoFinal)}</span>
                {r.descuadre === 0 ? (
                  <Badge tone="green">{c.lineas.length > 1 ? 'Efectivo cuadró' : 'Cuadró'}</Badge>
                ) : r.descuadre < 0 ? (
                  <Badge tone="red">Faltó {clp(-r.descuadre)}{c.lineas.length > 1 ? ' de efectivo' : ''}</Badge>
                ) : (
                  <Badge tone="amber">Sobró {clp(r.descuadre)}{c.lineas.length > 1 ? ' de efectivo' : ''}</Badge>
                )}
                {c.lineas
                  .filter((l) => l.medio !== 'efectivo')
                  .map((l) => (
                    <Badge
                      key={l.medio}
                      tone={l.descuadre === null ? 'gray' : l.descuadre === 0 ? 'green' : l.descuadre < 0 ? 'red' : 'amber'}
                    >
                      {ETIQUETA_DE_MEDIO[l.medio as PasoDeCierre] ?? l.medio}: {veredictoEnPalabras(l.descuadre, clp)}
                    </Badge>
                  ))}
                {c.sinVoucher && <Badge tone="red">cerrado sin voucher</Badge>}
                <AccionDeFila tono="acento" onClick={() => onDetalle(c)}>
                  Ver detalle
                </AccionDeFila>
                <AccionDeFila onClick={() => onImprimir(c)}>Imprimir</AccionDeFila>
              </div>
            </div>
          )
        })}
      </div>
      {ocultos > 0 && (
        <div className="mt-3 text-center">
          <Button variant="ghost" onClick={() => setMostrarTodos(true)}>
            Ver los {ocultos} anteriores
          </Button>
        </div>
      )}
    </Card>
  )
}

function MovimientosModal({
  cuenta,
  onClose,
  onCambio,
}: {
  cuenta: Cuenta | null
  onClose: () => void
  onCambio?: () => void
}) {
  const { data, loading, reload } = useFetch<MovimientoCuenta[]>(
    () => (cuenta ? cajaApi.movimientos(cuenta.id) : Promise.resolve([])),
    [cuenta?.id],
  )
  const { confirmar, dialogo } = useConfirmar()
  const [anulando, setAnulando] = useState<string | null>(null)

  /**
   * UN "PONER O SACAR PLATA" O UN "SACAR PLATA" MAL ANOTADO SE ANULA, NO SE
   * BORRA: el servidor deja al lado el movimiento contrario y quedan los dos.
   */
  async function anular(m: MovimientoCuenta) {
    if (!cuenta || anulando) return
    if (!(await confirmar({ titulo: 'Anular', texto: preguntaAntesDeAnular(m), boton: 'Sí, anular', peligro: true }))) return
    setAnulando(m.id)
    try {
      if (comoSeAnula(m) === 'ajuste') await cajaApi.anularAjuste(cuenta.id, m.id)
      else await cajaApi.anularRetiro(cuenta.id, m.id)
      toast('Anulado: quedó anotado al lado del movimiento')
      reload()
      onCambio?.()
    } catch (e) {
      toast(e instanceof Error ? e.message : 'No se pudo anular', 'error')
    } finally {
      setAnulando(null)
    }
  }

  return (
    <Modal open={!!cuenta} onClose={onClose} title={`Movimientos · ${cuenta?.nombre ?? ''}`}>
      {loading ? (
        <Loading />
      ) : !data || data.length === 0 ? (
        <p className="py-6 text-center text-sm text-gris">Sin movimientos todavía.</p>
      ) : (
        <div className="max-h-80 space-y-1 overflow-auto">
          {data.map((m) => (
            <div
              key={m.id}
              className="flex items-center justify-between rounded-lg border border-linea px-3 py-2 text-sm"
            >
              <div>
                <div className="font-medium">{conceptoAmigable(m)}</div>
                <div className="text-xs text-grisclaro">{fechaHora(m.fecha)}</div>
              </div>
              <div className="flex items-center gap-3 text-right font-mono tabular-nums">
                {estadoDelRetiro(m, data) === 'anulable' && (
                  <button
                    type="button"
                    onClick={() => void anular(m)}
                    disabled={anulando !== null}
                    className="font-sans text-xs font-medium text-gris underline underline-offset-2 hover:text-tinta disabled:opacity-50"
                  >
                    {anulando === m.id ? 'Anulando' : 'Anular'}
                  </button>
                )}
                {/* A ciegas, la venta del turno abierto llega sin monto: la fila dice qué fue. */}
                <span className={(m.delta ?? 0) < 0 ? 'text-error' : 'text-ok'}>{montoDelMovimiento(m.delta, true)}</span>
                {/* A ciegas el servidor no manda el saldo que deja cada movimiento del cajón. */}
                {m.saldoResultante !== null && <span className="ml-2 text-grisclaro">→ {clp(m.saldoResultante)}</span>}
              </div>
            </div>
          ))}
        </div>
      )}
      {dialogo}
    </Modal>
  )
}

function CuentaCard({
  cuenta,
  cuentas,
  esPorCobrarDeTarjeta,
  aCiegas,
  onChanged,
  onMovs,
  hayOtrosLocales = false,
}: {
  cuenta: Cuenta
  /** Todas las cuentas activas: para elegir el banco del depósito (C4). */
  cuentas: Cuenta[]
  /** Hay otro local abierto con caja: se le puede llevar plata (24-10-2026). */
  hayOtrosLocales?: boolean
  /** C4: esta es la cuenta configurada para débito o crédito ("Transbank por cobrar"). */
  esPorCobrarDeTarjeta: boolean
  /** El que mira no es administrador: el saldo de una caja no se le muestra (conteo a ciegas). */
  aCiegas: boolean
  onChanged: () => void
  onMovs: () => void
}) {
  const [mov, setMov] = useState(false)
  const [pasando, setPasando] = useState(false)
  const [llevando, setLlevando] = useState(false)
  const [topes, setTopes] = useState(false)
  const [abonando, setAbonando] = useState(false)
  /** null = ningún modal de clave abierto. */
  const [accion, setAccion] = useState<'principal' | 'eliminar' | null>(null)

  return (
    <Card className="p-5">
      <div className="flex flex-wrap items-center gap-2">
        <Badge>{NOMBRE_TIPO_CUENTA[cuenta.tipo] ?? cuenta.tipo}</Badge>
        {cuenta.esPrincipal && <Badge tone="green">principal</Badge>}
        {cuenta.categoria && <Badge>{cuenta.categoria.nombre}</Badge>}
      </div>
      <div className="mt-2 font-semibold">{cuenta.nombre}</div>
      {saldoALaVista(cuenta, aCiegas) ? (
        <div className="mt-1 font-mono tabular-nums text-2xl font-semibold">{clp(cuenta.saldo)}</div>
      ) : (
        <div className="mt-1 text-sm text-gris">El saldo de la caja lo ve un administrador</div>
      )}
      <div className="mt-3 flex flex-wrap gap-1.5">
        <AccionDeFila tono="acento" onClick={() => setMov(true)}>
          Poner o sacar plata
        </AccionDeFila>
        <AccionDeFila onClick={() => setPasando(true)}>Pasar a otra cuenta</AccionDeFila>
        {cuenta.tipo === 'caja' && hayOtrosLocales && (
          <AccionDeFila onClick={() => setLlevando(true)}>Llevar a otro local</AccionDeFila>
        )}
        <AccionDeFila onClick={onMovs}>Movimientos</AccionDeFila>
        {esPorCobrarDeTarjeta && (
          <AccionDeFila tono="acento" onClick={() => setAbonando(true)}>
            Anotar depósito del banco
          </AccionDeFila>
        )}
        {/* Sin filtrar por rol: lo que autoriza es la CLAVE del jefe, no la
            sesión. Esconderlo al cajero solo lo obligaría a cerrar sesión para
            que el jefe entre, que es peor. */}
        {/* Los topes, en cambio, son del administrador (12-11): el servidor se los niega al cajero. */}
        {cuenta.tipo === 'caja' && !aCiegas && <AccionDeFila onClick={() => setTopes(true)}>Fondo fijo y avisos</AccionDeFila>}
        {cuenta.tipo === 'caja' && !cuenta.esPrincipal && (
          <AccionDeFila onClick={() => setAccion('principal')}>Hacer principal</AccionDeFila>
        )}
        {/* Lo destructivo, aparte y al final: antes "Eliminar" en rojo iba
            pegado a "Movimientos" y un dedo grande lo tocaba sin querer. */}
        <AccionDeFila tono="peligro" onClick={() => setAccion('eliminar')}>
          Eliminar la cuenta
        </AccionDeFila>
      </div>
      <MovimientoModal
        cuenta={cuenta}
        open={mov}
        onClose={() => setMov(false)}
        onDone={() => {
          setMov(false)
          onChanged()
        }}
      />
      {llevando && (
        <LlevarAOtroLocal
          origen={cuenta}
          onClose={() => setLlevando(false)}
          onDone={() => {
            setLlevando(false)
            onChanged()
          }}
        />
      )}
      {pasando && (
        <TransferirModal
          origen={cuenta}
          destinos={ordenarCuentas(cuentas.filter((c) => c.activa && c.id !== cuenta.id))}
          aCiegas={aCiegas}
          onClose={() => setPasando(false)}
          onDone={() => {
            setPasando(false)
            onChanged()
          }}
        />
      )}
      {abonando && (
        <DepositoDelBancoModal
          porCobrar={cuenta}
          bancos={cuentas.filter((c) => c.activa && c.id !== cuenta.id && c.tipo !== 'caja')}
          onClose={() => setAbonando(false)}
          onDone={() => {
            setAbonando(false)
            onChanged()
          }}
        />
      )}
      {topes && (
        <TopesDelCajonModal
          cuenta={cuenta}
          onClose={() => setTopes(false)}
          onDone={() => {
            setTopes(false)
            onChanged()
          }}
        />
      )}
      {accion === 'principal' && (
        <ConfirmarConClaveModal
          titulo={`Hacer principal · ${cuenta.nombre}`}
          aviso="Los cobros del punto de venta van a entrar a esta caja desde ahora."
          verbo="Hacer principal"
          onClose={() => setAccion(null)}
          onConfirmar={async (clave) => {
            await cajaApi.hacerPrincipal(cuenta.id, clave)
            toast(`${cuenta.nombre} es ahora la caja principal`)
            setAccion(null)
            onChanged()
          }}
        />
      )}
      {accion === 'eliminar' && (
        <ConfirmarConClaveModal
          titulo={`Eliminar · ${cuenta.nombre}`}
          aviso={avisoAlEliminar(cuenta, aCiegas)}
          verbo="Eliminar"
          peligrosa
          deshabilitada={cuentaEnCero(cuenta) === false}
          onClose={() => setAccion(null)}
          onConfirmar={async (clave) => {
            await cajaApi.eliminarCuenta(cuenta.id, clave)
            toast(`${cuenta.nombre} eliminada`)
            setAccion(null)
            onChanged()
          }}
        />
      )}
    </Card>
  )
}

/**
 * Los dos topes del cajón. No mueven un peso: sirven para que el sistema
 * sugiera cuánto levantar y avise cuando hay demasiada plata a mano. Vacío
 * apaga cada uno por separado.
 */
function TopesDelCajonModal({
  cuenta,
  onClose,
  onDone,
}: {
  cuenta: Cuenta
  onClose: () => void
  onDone: () => void
}) {
  const [fondoFijo, setFondoFijo] = useState(cuenta.fondoFijo === null ? '' : String(cuenta.fondoFijo))
  const [tope, setTope] = useState(cuenta.topeDeEfectivo === null ? '' : String(cuenta.topeDeEfectivo))
  const [saving, setSaving] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (saving) return
    setSaving(true)
    try {
      await cajaApi.ajustarTopes(cuenta.id, {
        fondoFijo: fondoFijo.trim() === '' ? null : Number(fondoFijo),
        topeDeEfectivo: tope.trim() === '' ? null : Number(tope),
      })
      toast('Listo, así queda configurada tu caja')
      onDone()
    } catch (err) {
      toast(err instanceof Error ? err.message : 'No se pudo guardar', 'error')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal open onClose={onClose} title={`Fondo fijo y avisos · ${cuenta.nombre}`}>
      <form onSubmit={submit} className="space-y-4">
        <Field label="Fondo fijo: con cuánto quieres que quede el cajón al cerrar">
          <CampoPesos value={fondoFijo} onChange={setFondoFijo} placeholder="Déjalo vacío si no usas fondo fijo" />
        </Field>
        <p className="-mt-2 text-xs text-gris">
          Es el sencillo que dejas para dar vuelto mañana. Al cerrar te vamos a sugerir sacar a otra
          cuenta lo que pase de esta cantidad.
        </p>
        <Field label="Avísame cuando en el cajón haya más de">
          <CampoPesos value={tope} onChange={setTope} placeholder="Déjalo vacío para no recibir avisos" />
        </Field>
        <p className="-mt-2 text-xs text-gris">
          Tener mucha plata en el mostrador es un riesgo. Con esto puesto, te avisamos apenas se
          pase para que la saques a otra cuenta.
        </p>
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" disabled={saving}>
            {saving ? 'Guardando' : 'Guardar'}
          </Button>
        </div>
      </form>
    </Modal>
  )
}

/**
 * La clave DEL ADMINISTRADOR antes de una acción de dueño. No es la del que
 * está logueado: en el mostrador el que está logueado es el cajero, y lo que
 * autoriza acá es que el jefe se acerque y tipee la suya. La sesión abierta no
 * alcanza — una pantalla de mostrador queda sola a cada rato.
 */
function ConfirmarConClaveModal({
  titulo,
  aviso,
  verbo,
  peligrosa = false,
  deshabilitada = false,
  onClose,
  onConfirmar,
}: {
  titulo: string
  aviso: string
  verbo: string
  peligrosa?: boolean
  deshabilitada?: boolean
  onClose: () => void
  onConfirmar: (clave: string) => Promise<void>
}) {
  const [clave, setClave] = useState('')
  const [saving, setSaving] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (saving || clave === '' || deshabilitada) return
    setSaving(true)
    try {
      await onConfirmar(clave)
    } catch (err) {
      toast(err instanceof Error ? err.message : 'No se pudo confirmar', 'error')
    } finally {
      // La clave del administrador no queda escrita: si falló, se tipea de nuevo.
      setClave('')
      setSaving(false)
    }
  }

  return (
    <Modal open onClose={onClose} title={titulo}>
      {/* La clave del administrador no se graba (ver `lib/analitica`). */}
      <form onSubmit={submit} className="space-y-4" data-analitica-ocultar>
        <p className={`text-sm ${peligrosa && !deshabilitada ? 'text-error' : 'text-gris'}`}>{aviso}</p>
        {!deshabilitada && (
          <Field label="Clave de administrador">
            <Input
              autoFocus
              type="password"
              // "off" y no "current-password": es la clave de administrador tipeada en el
              // equipo del cajero, y el navegador no tiene que ofrecer guardarla
              // ni rellenarla con la del que está conectado.
              autoComplete="off"
              value={clave}
              onChange={(e) => setClave(e.target.value)}
              placeholder="La de un administrador del negocio"
              required
            />
          </Field>
        )}
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" disabled={saving || clave === '' || deshabilitada}>
            {saving ? 'Confirmando' : verbo}
          </Button>
        </div>
      </form>
    </Modal>
  )
}

/**
 * PASAR PLATA ENTRE DOS CUENTAS CUALESQUIERA: del banco a la caja (el
 * sencillo), de la caja chica al banco. Antes solo se podía sacar desde la caja
 * principal, y lo demás se anotaba como dos movimientos sueltos o no se
 * anotaba. Es una sola transferencia: sale de una y entra en la otra, con el
 * motivo, y queda en la bitácora.
 */
function TransferirModal({
  origen,
  destinos,
  aCiegas,
  onClose,
  onDone,
}: {
  origen: Cuenta
  destinos: Cuenta[]
  aCiegas: boolean
  onClose: () => void
  onDone: () => void
}) {
  const [destinoId, setDestinoId] = useState(destinos[0]?.id ?? '')
  const [monto, setMonto] = useState('')
  const [motivo, setMotivo] = useState('')
  const [saving, setSaving] = useState(false)
  // La clave del intento: si la respuesta se pierde y se vuelve a apretar, se pasa UNA vez.
  const [clave] = useState(() => `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`)
  // A ciegas, el saldo de una caja no se muestra ni frena el botón: el servidor dice si es de más.
  const veElSaldo = saldoALaVista(origen, aCiegas)
  const seVaDeMas = veElSaldo && origen.saldo !== null && monto !== '' && Number(monto) > origen.saldo
  const listo = monto !== '' && destinoId !== '' && motivo.trim().length >= 3 && !seVaDeMas

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (saving || !listo) return
    setSaving(true)
    try {
      await cajaApi.transferir({
        origenId: origen.id,
        destinoId,
        monto: Number(monto),
        motivo: motivo.trim(),
        claveDeTransferencia: clave,
      })
      const destino = destinos.find((d) => d.id === destinoId)
      toast(`Pasaste ${clp(Number(monto))} de ${origen.nombre} a ${destino?.nombre ?? 'la otra cuenta'}`)
      onDone()
    } catch (err) {
      toast(err instanceof Error ? err.message : 'No se pudo pasar la plata', 'error')
    } finally {
      setSaving(false)
    }
  }

  if (destinos.length === 0) {
    return (
      <Modal open onClose={onClose} title="Pasar a otra cuenta">
        <p className="text-sm text-gris">Esta es tu única cuenta. Crea otra (banco, caja chica) para pasar plata entre ellas.</p>
        <div className="flex justify-end pt-4">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cerrar
          </Button>
        </div>
      </Modal>
    )
  }

  return (
    <Modal open onClose={onClose} title={`Pasar plata de ${origen.nombre}`}>
      <form onSubmit={submit} className="space-y-4">
        {veElSaldo && (
          <div className="flex justify-between rounded-lg bg-bgsoft p-3 text-sm">
            <span className="text-gris">Hay en {origen.nombre}</span>
            <span className="font-mono tabular-nums font-medium">{clp(origen.saldo)}</span>
          </div>
        )}
        <Field label="¿A qué cuenta va?">
          <Select value={destinoId} onChange={(e) => setDestinoId(e.target.value)}>
            {destinos.map((d) => (
              <option key={d.id} value={d.id}>
                {d.nombre}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="¿Cuánto?">
          <CampoPesos mayorQueCero autoFocus value={monto} onChange={setMonto} required />
        </Field>
        <Field label="¿Por qué? (obligatorio)">
          <Input value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="Ej: sencillo para la caja, depósito" maxLength={120} required />
        </Field>
        {seVaDeMas && (
          <p className="text-sm font-medium text-error">En {origen.nombre} hay {clp(origen.saldo)}: no puedes pasar más que eso.</p>
        )}
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" disabled={saving || !listo}>
            {saving ? 'Pasando' : 'Pasar la plata'}
          </Button>
        </div>
      </form>
    </Modal>
  )
}

function MovimientoModal({
  cuenta,
  open,
  onClose,
  onDone,
}: {
  cuenta: Cuenta
  open: boolean
  onClose: () => void
  onDone: () => void
}) {
  const [tipo, setTipo] = useState<'ingreso' | 'egreso'>('ingreso')
  const [monto, setMonto] = useState('')
  const [concepto, setConcepto] = useState('')
  const [saving, setSaving] = useState(false)
  // La clave de este intento: el doble toque es un solo movimiento. Se renueva
  // al anotar, y con otro monto es otro intento (#10, `intentoDeLaCaja`).
  const intento = useRef<IntentoDeGuardado | null>(null)
  // Sin motivo no se anota: era la puerta más ancha para que la plata saliera sin explicación.
  const motivoListo = concepto.trim().length >= 3

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (saving || !motivoListo) return
    setSaving(true)
    try {
      const delta = (tipo === 'egreso' ? -1 : 1) * Number(monto)
      intento.current = intentoDeLaCaja(intento.current, 'movimiento', { cuentaId: cuenta.id, monto: delta })
      await cajaApi.ajustarSaldo(cuenta.id, {
        delta,
        motivo: concepto.trim(),
        claveDeAjuste: intento.current.clave,
        ...(cuenta.tipo === 'caja' ? { medioPago: 'efectivo' } : {}),
      })
      toast(tipo === 'ingreso' ? `Plata puesta: ${concepto.trim()}` : `Plata sacada: ${concepto.trim()}`)
      setMonto('')
      setConcepto('')
      setTipo('ingreso')
      intento.current = null
      onDone()
    } catch (err) {
      intento.current = intentoDespuesDelError(intento.current, err)
      toast(err instanceof Error ? err.message : 'No se pudo anotar', 'error')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal open={open} onClose={onClose} title={`Poner o sacar plata · ${cuenta.nombre}`}>
      <form onSubmit={submit} className="space-y-4">
        <Field label="Tipo">
          <Select value={tipo} onChange={(e) => setTipo(e.target.value as 'ingreso' | 'egreso')}>
            <option value="ingreso">Poner plata</option>
            <option value="egreso">Sacar plata</option>
          </Select>
        </Field>
        <Field label="Monto ($)">
          <CampoPesos mayorQueCero value={monto} onChange={setMonto} required />
        </Field>
        <Field label="¿Por qué? (obligatorio)">
          <Input
            value={concepto}
            onChange={(e) => setConcepto(e.target.value)}
            placeholder="Ej: comisión del banco, sencillo para la caja"
            maxLength={150}
            required
          />
        </Field>
        <p className="text-xs text-gris">
          Queda anotado con el motivo y tu nombre, y se puede anular desde Movimientos.
          {cuenta.tipo === 'caja' && ' En una caja, solo con el turno abierto: así entra al cuadre.'}
        </p>
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" disabled={saving || !motivoListo}>
            {saving ? 'Anotando' : 'Anotar'}
          </Button>
        </div>
      </form>
    </Modal>
  )
}

function NuevaCuentaModal({
  open,
  onClose,
  onCreated,
}: {
  open: boolean
  onClose: () => void
  onCreated: () => void
}) {
  const [nombre, setNombre] = useState('')
  const [tipo, setTipo] = useState('caja')
  const [saldoInicial, setSaldoInicial] = useState('')
  const [saving, setSaving] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setSaving(true)
    try {
      await cajaApi.crearCuenta({
        nombre: nombre.trim(),
        tipo,
        saldoInicial: saldoInicial ? Number(saldoInicial) : undefined,
      })
      toast('Cuenta creada')
      setNombre('')
      setTipo('caja')
      setSaldoInicial('')
      onCreated()
    } catch (err) {
      toast(err instanceof Error ? err.message : 'No se pudo crear', 'error')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal open={open} onClose={onClose} title="Nueva cuenta">
      <form onSubmit={submit} className="space-y-4">
        <Field label="Nombre">
          <Input value={nombre} onChange={(e) => setNombre(e.target.value)} required />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Tipo">
            <Select value={tipo} onChange={(e) => setTipo(e.target.value)}>
              <option value="caja">Caja</option>
              <option value="banco">Banco</option>
              <option value="billetera_digital">Billetera</option>
            </Select>
          </Field>
          <Field label="Saldo inicial">
            <CampoPesos value={saldoInicial} onChange={setSaldoInicial} placeholder="0" />
          </Field>
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" disabled={saving}>
            {saving ? 'Guardando' : 'Crear cuenta'}
          </Button>
        </div>
      </form>
    </Modal>
  )
}
