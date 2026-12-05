import { useMemo, useRef, useState, type ComponentType, type FormEvent } from 'react'
import { capturar, detalleDelFallo, useEventoAlAbrir } from '../lib/analitica'
import { useLocation, useNavigate } from 'react-router-dom'
import {
  cajaApi,
  cajaPreferida,
  type Arqueo,
  type CajaAbierta,
  type CierreDelHistorial,
  type Cuenta,
  type DestinoPorMedio,
  type MovimientoCuenta,
} from '../api/caja'
import { tokens } from '../api/client'
import { ConciliacionDeTarjetaPanel, TarjetaDiaPorDia } from '../components/TarjetaEnElBanco'
import { useAuth } from '../lib/auth'
import { seDevuelvenCascos } from '../lib/devolver-cascos'
import { DevolverCascos } from '../components/DevolverCascos'
import { mostrarAvisosDelCierre } from '../lib/avisos-del-cierre'
import { abrirContando } from '../lib/apertura-de-caja'
import { lineaDeLoQueTeLlevas, loQueTeLlevas, montoParaDejarPropuesto, seLlevoAlCerrar } from '../lib/lo-que-dejas-para-manana'
import { configuraLasCuentas, montoEscritoAlAbrir, preguntaAntesDeCerrarACiegas, veLoQueDeberiaHaber } from '../lib/caja-a-ciegas'
import { useFetch } from '../lib/useFetch'
import { useRefrescar } from '../lib/useRefrescar'
import { intentoDeLaCaja, intentoDespuesDelError, type IntentoDeGuardado } from '../lib/intento-de-guardado'
import { destinoTrasAbrirLaCaja } from '../lib/volver-a-vender'
import {
  diferenciaAlAbrirEnPalabras,
  esLaPrimeraApertura,
  mensajeAlAbrir,
  QUE_SIGNIFICA_LA_DIFERENCIA_AL_ABRIR,
} from '../lib/diferencia-al-abrir'
import { clp, hora } from '../lib/format'
import { toast } from '../lib/toast'
import {
  avisosAntesDeCerrar,
  preguntaAntesDeCerrar,
  comoSeAnula,
  conceptoDelMovimiento,
  declaradosDelCierre,
  desdeCuando,
  estadoDelRetiro,
  lecturaDelConteo,
  mensajeDelCierre,
  montoDelMovimiento,
  montoEscrito,
  montoSugeridoAlAbrir,
  movimientosDelTurno,
  preguntaAntesDeAnular,
  ventasDelTurno,
} from '../lib/caja-simple'
import { Button, Card, ErrorBox, Field, Input, Loading, Modal, PageHeader } from '../components/ui'
import { AvisoDeVentasSinCobro, CerrarIgualConVentasSinCobro, CobrosPendientes } from '../components/CobrosPendientes'
import { CobrosSinVenta } from '../components/CobrosSinVenta'
import { alFrenarElServidor, type CierreConVentasSinCobro } from '../lib/cerrar-con-ventas-sin-cobro'
import {
  frenoConLaBandejaAlDia,
  frenoDelCierre,
  NO_SE_CIERRA_CON_VENTAS_SIN_COBRO,
  useBandejaAlDiaAlCerrar,
  useVentasSinCobro,
} from '../lib/ventas-sin-cobro'
import { ModoDeLaCaja } from '../components/ModoDeLaCaja'
import { SacarPlata } from '../components/SacarPlata'
import { useConfirmar } from '../components/Confirmar'
import { AvisoConsolidado } from '../components/SelectorSucursal'
import { useEsConsolidado } from '../lib/sucursal'
import { CierreImprimible, type DatosCierreImpreso } from '../components/CierreImprimible'
import { imprimirTicket } from '../components/Ticket'

/** Cuántos movimientos del turno se listan. Un turno de varios días puede traer cientos. */
const MOVIMIENTOS_A_LA_VISTA = 60

/** El detalle de un cierre (ver, imprimir el voucher, reabrir con clave). Lo pone la pantalla de Caja. */
export type DetalleDeCierreProps = {
  cierreId: string
  onClose: () => void
  onCambio: () => void
  onImprimirVoucher: (cierre: CierreDelHistorial) => void
  /** Vuelve a sacar el papel del cierre (sale solo una vez al cerrar). */
  onImprimirCierre?: (cierre: CierreDelHistorial) => void
}

/**
 * LA CAJA SIMPLE: el día, y nada más.
 *
 * Es la caja de todo negocio que no encendió "Caja completa". Una sola caja y
 * tres momentos: abrir el día con la plata que hay en el cajón, sacar o poner
 * plata mientras se atiende, y cerrar contando el efectivo y el cierre de la
 * máquina de tarjetas.
 *
 * POR QUÉ EXISTE: el primer negocio real terminó con quince cuentas creadas a
 * mano, una por día, y un turno abierto tres días seguidos. La pantalla
 * completa ofrecía crear cuentas, levantar plata, conciliar la tarjeta y fijar
 * topes antes que lo único que se hace todos los días.
 *
 * No inventa nada nuevo del lado del servidor: abre, retira y cierra con los
 * mismos llamados que la caja completa, así que las dos pueden convivir en el
 * mismo negocio (la simple hoy, la completa mañana) sin que nada se descuadre.
 */
export function CajaSimple({ DetalleDeCierre }: { DetalleDeCierre: ComponentType<DetalleDeCierreProps> }) {
  const { user, config } = useAuth()
  const { confirmar, dialogo } = useConfirmar()
  // El cajero cuenta a ciegas: lo que debería haber lo ve solo un administrador (ver `lib/caja-a-ciegas`).
  const aCiegas = !veLoQueDeberiaHaber(user)
  // En "Todos los locales" no hay un local concreto: no se abre, cierra ni
  // mueve plata hasta elegir uno (antes el ajuste caía en la caja de otro local).
  const consolidado = useEsConsolidado()
  const cuentasQ = useFetch<Cuenta[]>(() => cajaApi.cuentas())
  const caja = useMemo(() => cajaPreferida(cuentasQ.data ?? []), [cuentasQ.data])
  const location = useLocation()
  const navegar = useNavigate()
  const turnoQ = useFetch<CajaAbierta | null>(() => cajaApi.turnoDelLocal(), [caja?.id])
  const turno = turnoQ.data ?? null
  // Si el turno quedó abierto en otra cuenta (una desactivada), se cierra igual
  // desde acá: es lo que el local necesita para poder seguir.
  const cuentaDelTurnoId = turno?.cuentaId ?? caja?.id ?? null
  const turnoEnOtraCuenta = turno !== null && caja !== null && turno.cuentaId !== caja.id
  const arqueoQ = useFetch<Arqueo | null>(
    () => (turno ? cajaApi.arqueo(turno.id) : Promise.resolve(null)),
    [turno?.id],
  )
  // Solo lo del turno abierto: el servidor corta en la apertura. Sin turno no
  // hay nada que listar, así que ni se pregunta.
  const movimientosQ = useFetch<MovimientoCuenta[]>(
    () => (cuentaDelTurnoId && turno ? cajaApi.movimientos(cuentaDelTurnoId, turno.fecha) : Promise.resolve([])),
    [cuentaDelTurnoId, turno?.fecha],
  )
  // Los dos últimos: con la caja abierta, el primero es el turno en curso.
  const cierresQ = useFetch<CierreDelHistorial[]>(
    () => (caja ? cajaApi.historial(caja.id, 2) : Promise.resolve([])),
    [caja?.id],
  )

  // La cuenta de "Transbank por cobrar" (la del débito), solo para el
  // administrador: con ella se anota el depósito de la máquina.
  const destinosQ = useFetch<DestinoPorMedio[]>(
    () => (user?.esAdmin ? cajaApi.destinoPorMedio() : Promise.resolve([])),
    [user?.esAdmin],
  )
  const porCobrar = useMemo(() => {
    const id = (destinosQ.data ?? []).find((d) => d.medio === 'debito' || d.medio === 'credito')?.cuentaId
    return (cuentasQ.data ?? []).find((c) => c.id === id && c.activa) ?? null
  }, [destinosQ.data, cuentasQ.data])
  const [versionDeTarjeta, setVersionDeTarjeta] = useState(0)

  const [abriendo, setAbriendo] = useState(false)
  const [sacando, setSacando] = useState(false)
  /** "Devolver cascos": solo con Envases encendido (#31). */
  const [devolviendoCascos, setDevolviendoCascos] = useState(false)
  const [poniendo, setPoniendo] = useState(false)
  const [cerrando, setCerrando] = useState(false)
  const [creando, setCreando] = useState(false)
  const [detalleDe, setDetalleDe] = useState<string | null>(null)
  const [anulando, setAnulando] = useState<string | null>(null)
  const [paraImprimir, setParaImprimir] = useState<DatosCierreImpreso | null>(null)

  function refrescar() {
    cuentasQ.reload()
    turnoQ.reload()
    arqueoQ.reload()
    movimientosQ.reload()
    cierresQ.reload()
  }
  // Si la caja se abre o se cierra en otro equipo, esta pantalla se entera sola.
  // Con una ventana abierta (contando para cerrar, sacando plata) no se toca nada.
  useRefrescar(refrescar, { activo: !(abriendo || sacando || poniendo || cerrando || creando) })

  function imprimir(cierre: CierreDelHistorial, soloVoucher = false) {
    setParaImprimir({ negocio: tokens.tenant || 'Mi negocio', cierre, soloVoucher })
    imprimirTicket()
  }

  async function crearLaCaja() {
    setCreando(true)
    try {
      await cajaApi.crearCuenta({ nombre: 'Caja', tipo: 'caja' })
      toast('Listo: ya tienes tu caja. Ábrela con la plata que hay en el cajón.')
      refrescar()
    } catch (e) {
      toast(e instanceof Error ? e.message : 'No se pudo crear la caja', 'error')
    } finally {
      setCreando(false)
    }
  }

  /**
   * ABRIR PREGUNTA CON CUÁNTO SE PARTE, y la diferencia con lo que el sistema
   * tenía anotado queda como ajuste al abrir: así la foto de apertura es la
   * plata de verdad.
   *
   * Tres cuidados que la caja completa no tenía:
   * - La clave del ajuste es de ESTE intento y no del día. Con la del día, la
   *   segunda apertura del mismo día (o un reintento con otro conteo) se
   *   descartaba en silencio y el turno abría con un monto que nadie contó.
   * - Antes de anotar nada se vuelve a preguntar si ya hay turno y cuánto tiene
   *   la cuenta: si otro equipo abrió recién, el ajuste caería adentro del turno
   *   vivo y le correría lo que debería haber.
   * - Si el servidor abre con otro monto que el contado, se dice.
   */
  async function abrirCon(monto: number, clave: string) {
    try {
      const [turnoAhora, cuentasAhora] = await Promise.all([cajaApi.turnoDelLocal(), cajaApi.cuentas()])
      if (turnoAhora) {
        toast('La caja ya estaba abierta (se abrió recién, quizás desde otro equipo).', 'error')
        setAbriendo(false)
        refrescar()
        return
      }
      const cajaAhora = cajaPreferida(cuentasAhora)
      if (!cajaAhora) {
        toast('No se encontró la caja. Recarga la página.', 'error')
        return
      }
      // El servidor compara lo contado contra lo que se contó al cerrar (no
      // contra lo que el sistema creía tener) y abre en el mismo paso.
      const { saldoAlAbrir, ajuste: diferencia } = await abrirContando(cajaApi, cajaAhora.id, monto, clave)
      // Con la diferencia dicha: antes el aviso decía solo "Caja abierta con $X"
      // y la plata que faltaba desde la noche no quedaba a la vista en ninguna parte.
      // Si al abrir había otra plata que la anotada al cerrar: sin el monto, solo hacia dónde.
      capturar('caja_abierta', { caja: 'simple', diferencia: diferencia === 0 ? 'igual' : diferencia > 0 ? 'sobra' : 'falta' })
      // Sin ningún cierre antes no hay con qué comparar (hallazgo 8 del 28-11).
      const primeraVez = esLaPrimeraApertura(cierresQ.data)
      // A ciegas no se dice cuánto había anotado (hallazgo B del 30-11).
      const aviso = mensajeAlAbrir({ contado: monto, anotado: monto - diferencia, saldoAlAbrir, primeraVez, aCiegas })
      toast(aviso.texto, aviso.tono)
      setAbriendo(false)
      refrescar()
      // Si abrió con otro monto que el contado, se queda en Caja para revisarlo.
      const destino = destinoTrasAbrirLaCaja(location.search, saldoAlAbrir === monto)
      if (destino) navegar(destino)
    } catch (e) {
      toast(e instanceof Error ? e.message : 'No se pudo abrir la caja', 'error')
      refrescar()
    }
  }

  /**
   * UN "SACAR PLATA" MAL ANOTADO SE ANULA, NO SE BORRA: el servidor deja al
   * lado una entrada del mismo monto, y las dos quedan en el kardex y en el
   * papel del cierre.
   */
  async function anularRetiro(m: MovimientoCuenta) {
    if (!cuentaDelTurnoId || anulando) return
    if (!(await confirmar({ titulo: 'Anular', texto: preguntaAntesDeAnular(m), boton: 'Sí, anular', peligro: true }))) return
    setAnulando(m.id)
    try {
      // El "Sacar plata" y el "Poner plata" con motivo se anulan cada uno por su ruta.
      if (comoSeAnula(m) === 'ajuste') await cajaApi.anularAjuste(cuentaDelTurnoId, m.id)
      else await cajaApi.anularRetiro(cuentaDelTurnoId, m.id)
      const delta = m.delta ?? 0
      toast(delta < 0 ? `Anulado: vuelven a contarse ${clp(-delta)} en el cajón` : `Anulado: ${clp(delta)} dejan de contarse en el cajón`)
      refrescar()
    } catch (e) {
      toast(e instanceof Error ? e.message : 'No se pudo anular', 'error')
    } finally {
      setAnulando(null)
    }
  }

  const arqueo = arqueoQ.data ?? null
  const cargando = cuentasQ.loading || turnoQ.loading
  const delTurno = turno ? movimientosDelTurno(movimientosQ.data ?? [], turno.fecha) : []
  const ultimoCerrado = (cierresQ.data ?? []).find((c) => c.estado === 'cerrado') ?? null
  // Con la caja cerrada, lo anotado después del último cierre: ahí está lo que
  // se llevó al cerrar, y al abrir se propone lo que quedó y no lo contado.
  const despuesDelCierreQ = useFetch<MovimientoCuenta[]>(
    () =>
      caja && !turno && ultimoCerrado?.cerradoEn ? cajaApi.movimientos(caja.id, ultimoCerrado.cerradoEn) : Promise.resolve([]),
    [caja?.id, turno?.id, ultimoCerrado?.id],
  )
  const seLlevo = seLlevoAlCerrar(ultimoCerrado, despuesDelCierreQ.data ?? [])
  // La diferencia con que se abrió este turno, que se grabó justo antes de abrir.
  const diferenciaAlAbrir = diferenciaAlAbrirEnPalabras(
    turno ? (cierresQ.data ?? []).find((c) => c.id === turno.id)?.ajusteAlAbrir : null,
  )
  const desde = turno ? desdeCuando(turno.fecha) : null

  if (consolidado) {
    return (
      <div className="mx-auto max-w-3xl">
        <PageHeader title="Caja" subtitle="Abre el día, anota lo que sacas o pones, y ciérralo contando la plata." />
        <AvisoConsolidado accion="abrir, cerrar o mover la caja" />
      </div>
    )
  }

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="Caja" subtitle="Abre el día, anota lo que sacas o pones, y ciérralo contando la plata." />

      <AvisoConsolidado accion="mover plata" />
      <CobrosPendientes onResuelto={refrescar} enCaja esAdmin={user?.esAdmin === true} />
      <CobrosSinVenta />

      {cargando && <Loading />}

      {/* SI NO SE SABE, SE DICE QUE NO SE SABE. Con la consulta del turno caída,
          la pantalla mostraba "La caja está cerrada" y ofrecía abrirla, con un
          turno de tres días abierto del otro lado. */}
      {!cargando && (cuentasQ.error || turnoQ.error) && (
        <Card className="p-5">
          <ErrorBox message={`No se pudo saber cómo está la caja: ${cuentasQ.error ?? turnoQ.error}`} />
          <Button className="mt-3" variant="ghost" onClick={refrescar}>
            Reintentar
          </Button>
        </Card>
      )}

      {!cargando && !cuentasQ.error && !turnoQ.error && !caja && !turno && (
        <Card className="p-5">
          <div className="text-base font-semibold">Todavía no tienes una caja</div>
          <p className="mt-1 text-sm text-gris">
            La caja es donde entra la plata de las ventas en efectivo. Créala una vez y desde acá abres y
            cierras cada día.
          </p>
          {/* Crear una cuenta es del administrador (12-11). */}
          {configuraLasCuentas(user) ? (
            <Button className="mt-4" onClick={() => void crearLaCaja()} disabled={creando}>
              {creando ? 'Creando' : 'Crear la caja'}
            </Button>
          ) : (
            <p className="mt-3 text-sm text-gris">La caja la crea un administrador: pídeselo.</p>
          )}
        </Card>
      )}

      {!cargando && !cuentasQ.error && !turnoQ.error && caja && !turno && (
        <Card className="p-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <div className="text-base font-semibold">La caja está cerrada</div>
              <p className="mt-0.5 text-sm text-gris">Ábrela al empezar el día, con la plata que hay en el cajón.</p>
              {ultimoCerrado?.cerradoEn && (
                <p className="mt-2 text-xs text-grisclaro">
                  La última vez se cerró {desdeCuando(ultimoCerrado.cerradoEn).texto}
                  {ultimoCerrado.resumen && (
                    <>
                      {' · '}
                      {ultimoCerrado.resumen.descuadre === 0
                        ? 'cuadró'
                        : ultimoCerrado.resumen.descuadre < 0
                          ? `faltó ${clp(-ultimoCerrado.resumen.descuadre)}`
                          : `sobró ${clp(ultimoCerrado.resumen.descuadre)}`}
                    </>
                  )}
                  {' · '}
                  <button
                    type="button"
                    onClick={() => setDetalleDe(ultimoCerrado.id)}
                    className="font-medium text-gris underline underline-offset-2 hover:text-tinta"
                  >
                    Ver el cierre
                  </button>
                </p>
              )}
            </div>
            <Button className="px-6 text-base" onClick={() => setAbriendo(true)} data-recorrido="caja-abrir" data-ph-capture-attribute-elemento="caja-abrir">
              Abrir la caja
            </Button>
          </div>
        </Card>
      )}

      {!cargando && !turnoQ.error && turno && desde && (
        <>
          <Card className="p-5">
            {/* UNA CAJA ABIERTA HACE MÁS DE UN TURNO es un cierre que se olvidó. Se
                dice fuerte, porque el cierre de ahora va a cuadrar todo ese tiempo junto. */}
            {desde.seOlvidoDeCerrar && (
              <div className="mb-4 rounded-lg border border-alertalinea bg-alertabg px-4 py-3 text-sm text-alerta">
                <div className="font-semibold">La caja está abierta desde {desde.texto}</div>
                <div className="mt-0.5">
                  No se cerró al terminar ese día. Ciérrala ahora contando toda la plata que hay en el cajón, y
                  vuelve a abrirla para seguir vendiendo.
                </div>
              </div>
            )}
            {turnoEnOtraCuenta && (
              <div className="mb-4 rounded-lg border border-alertalinea bg-alertabg px-4 py-3 text-sm text-alerta">
                El turno quedó abierto en «{turno.cuentaNombre}», que no es la caja donde entran las ventas. Ciérralo
                acá y después abre la caja de siempre.
              </div>
            )}
            {arqueoQ.error ? (
              <>
                <ErrorBox message={`No se pudo calcular lo que debería haber en el cajón: ${arqueoQ.error}`} />
                <Button className="mt-3" variant="ghost" onClick={() => arqueoQ.reload()}>
                  Reintentar
                </Button>
              </>
            ) : arqueo === null ? (
              <Loading />
            ) : (
              <>
                <div className="flex flex-wrap items-end justify-between gap-4">
                  <div data-recorrido="caja-deberia-haber" data-ph-capture-attribute-elemento="caja-deberia-haber">
                    {aCiegas ? (
                      <>
                        <div className="text-sm text-gris">Caja abierta</div>
                        <div className="mt-1 max-w-sm text-base leading-relaxed">
                          Al terminar el turno, cuenta la plata del cajón y ciérrala. Te decimos si cuadró después de cerrar.
                        </div>
                      </>
                    ) : (
                      <>
                        <div className="text-sm text-gris">En el cajón debería haber</div>
                        <div className="font-mono text-4xl font-semibold tabular-nums">{clp(arqueo.enCajon)}</div>
                      </>
                    )}
                    <div className="mt-1 text-xs text-grisclaro">
                      Abierta {desde.texto} con {clp(arqueo.saldoInicial)}
                    </div>
                    {/* En ámbar y con qué significa: solo, el monto se leía
                        como un error del que abrió, y no lo es. Al cajero no
                        se le muestra: es un descuadre del cierre anterior, y
                        lo revisa el administrador. */}
                    {diferenciaAlAbrir && !aCiegas && (
                      <div className="mt-1 max-w-sm">
                        <div className="text-sm font-medium text-alerta">Al abrir {diferenciaAlAbrir}</div>
                        <div className="text-xs leading-relaxed text-gris">{QUE_SIGNIFICA_LA_DIFERENCIA_AL_ABRIR}</div>
                      </div>
                    )}
                  </div>
                  <Button className="px-6 text-base" onClick={() => setCerrando(true)} data-recorrido="caja-cerrar" data-ph-capture-attribute-elemento="caja-cerrar">
                    Cerrar la caja
                  </Button>
                </div>

                {/* Las ventas en efectivo más lo que se abrió dan lo que debería
                    haber: al cajero no se le muestra, por lo mismo. */}
                {!aCiegas && (
                <VentasDelTurno
                  arqueo={arqueo}
                  movimientos={movimientosQ.data ?? []}
                  desde={turno.fecha}
                  sinDatos={movimientosQ.error !== null}
                />
                )}

                {!turnoEnOtraCuenta && (
                  <div data-recorrido="caja-movimientos" data-ph-capture-attribute-elemento="caja-movimientos" className="mt-4 grid grid-cols-2 gap-2">
                    <Button variant="ghost" onClick={() => setSacando(true)}>
                      Sacar plata
                    </Button>
                    <Button variant="ghost" onClick={() => setPoniendo(true)}>
                      Poner plata
                    </Button>
                    {seDevuelvenCascos(config?.modulosActivos) && (
                      <Button variant="ghost" onClick={() => setDevolviendoCascos(true)}>
                        Devolver cascos
                      </Button>
                    )}
                  </div>
                )}
              </>
            )}
          </Card>

          <Card className="mt-4">
            <div className="border-b border-linea px-5 py-3 text-sm font-semibold">Desde que abriste</div>
            {movimientosQ.error ? (
              <div className="px-5 py-4">
                <ErrorBox message={`No se pudieron traer los movimientos: ${movimientosQ.error}`} />
                <Button className="mt-3" variant="ghost" onClick={() => movimientosQ.reload()}>
                  Reintentar
                </Button>
              </div>
            ) : movimientosQ.loading && movimientosQ.data === null ? (
              <Loading />
            ) : delTurno.length === 0 ? (
              <p className="px-5 py-4 text-sm text-gris">
                Todavía no hay movimientos. Las ventas en efectivo aparecen acá solas.
              </p>
            ) : (
              <>
                <ul className="divide-y divide-linea">
                  {delTurno.slice(0, MOVIMIENTOS_A_LA_VISTA).map((m) => {
                    const retiro = estadoDelRetiro(m, delTurno)
                    return (
                      <li key={m.id} className="flex items-center justify-between gap-3 px-5 py-2.5 text-sm">
                        <span className="flex min-w-0 items-baseline gap-3">
                          <span className="shrink-0 font-mono text-xs tabular-nums text-grisclaro">
                            {desde.seOlvidoDeCerrar ? desdeCuando(m.fecha).texto : hora(m.fecha)}
                          </span>
                          <span className="min-w-0 truncate">
                            {conceptoDelMovimiento(m)}
                            {retiro === 'anulado' && <span className="text-grisclaro"> · anulado</span>}
                          </span>
                        </span>
                        <span className="flex shrink-0 items-center gap-3">
                          {retiro === 'anulable' && !turnoEnOtraCuenta && (
                            <button
                              type="button"
                              onClick={() => void anularRetiro(m)}
                              disabled={anulando !== null}
                              className="text-xs font-medium text-gris underline underline-offset-2 hover:text-tinta disabled:opacity-50"
                            >
                              {anulando === m.id ? 'Anulando' : 'Anular'}
                            </button>
                          )}
                          {/* A ciegas, la venta del turno abierto llega sin monto: la fila dice qué fue. */}
                          <span className={`font-mono tabular-nums ${(m.delta ?? 0) < 0 ? 'text-error' : ''}`}>
                            {montoDelMovimiento(m.delta)}
                          </span>
                        </span>
                      </li>
                    )
                  })}
                </ul>
                {delTurno.length > MOVIMIENTOS_A_LA_VISTA && (
                  <p className="border-t border-linea px-5 py-2.5 text-xs text-grisclaro">
                    Y {delTurno.length - MOVIMIENTOS_A_LA_VISTA} movimientos más, de antes.
                  </p>
                )}
              </>
            )}
          </Card>
        </>
      )}

      {/* LA TARJETA EN EL BANCO, también en la caja simple: el negocio de una
          sola caja igual vende con tarjeta y tiene que saber si llegó la
          plata. Es del administrador: mueve plata entre cuentas. */}
      {user?.esAdmin && !cargando && porCobrar && (
        <>
          <TarjetaDiaPorDia
            porCobrar={porCobrar}
            bancos={(cuentasQ.data ?? []).filter((c) => c.activa && c.id !== porCobrar.id && c.tipo !== 'caja')}
            version={versionDeTarjeta}
            onCambio={() => {
              setVersionDeTarjeta((v) => v + 1)
              cuentasQ.reload()
            }}
          />
          <ConciliacionDeTarjetaPanel version={versionDeTarjeta} />
        </>
      )}

      {/* La caja con banco y tarjetas ya no es un módulo de Configuración: se
          elige acá mismo (24-10-2026). */}
      {!cargando && <ModoDeLaCaja conBanco={false} />}

      {/* Se espera lo que se llevó al cerrar: el monto propuesto se fija al abrir la ventana. */}
      {abriendo && caja && !despuesDelCierreQ.loading && (
        <AbrirModal
          sugerido={montoSugeridoAlAbrir(ultimoCerrado, seLlevo)}
          seLlevo={seLlevo}
          aCiegas={aCiegas}
          onClose={() => setAbriendo(false)}
          onAbrir={abrirCon}
        />
      )}
      {sacando && cuentaDelTurnoId && arqueo && (
        <SacarPlata
          caja={{ id: cuentaDelTurnoId, nombre: caja?.nombre ?? 'Caja' }}
          hayEnElCajon={arqueo.enCajon}
          aCiegas={aCiegas}
          destinos={(cuentasQ.data ?? []).filter((c) => c.activa && c.id !== cuentaDelTurnoId)}
          onClose={() => setSacando(false)}
          onListo={() => {
            setSacando(false)
            refrescar()
          }}
        />
      )}
      {devolviendoCascos && cuentaDelTurnoId && (
        <DevolverCascos
          cajaId={cuentaDelTurnoId}
          onClose={() => setDevolviendoCascos(false)}
          onListo={() => {
            setDevolviendoCascos(false)
            refrescar()
          }}
        />
      )}
      {poniendo && cuentaDelTurnoId && (
        <PonerPlataModal
          cuentaId={cuentaDelTurnoId}
          onClose={() => setPoniendo(false)}
          onListo={() => {
            setPoniendo(false)
            refrescar()
          }}
        />
      )}
      {cerrando && turno && arqueo && (
        <CerrarModal
          turno={turno}
          arqueo={arqueo}
          aCiegas={aCiegas}
          onClose={() => setCerrando(false)}
          onCerrada={async () => {
            setCerrando(false)
            refrescar()
            // El papel del cierre sale solo, como en la caja completa: es el momento
            // en que el cajero lo quiere engrapar con la plata.
            try {
              const cierres = await cajaApi.historial(turno.cuentaId, 1)
              if (cierres[0]?.estado === 'cerrado') imprimir(cierres[0])
            } catch {
              // Sin historial no hay papel, pero el cierre ya está hecho.
            }
          }}
        />
      )}
      {detalleDe && (
        <DetalleDeCierre
          cierreId={detalleDe}
          onClose={() => setDetalleDe(null)}
          onCambio={refrescar}
          onImprimirVoucher={(c) => imprimir(c, true)}
          onImprimirCierre={(c) => imprimir(c)}
        />
      )}
      <CierreImprimible datos={paraImprimir} />
      {dialogo}
    </div>
  )
}

/** Lo vendido desde que se abrió, como lo mira el que atiende. */
function VentasDelTurno({
  arqueo,
  movimientos,
  desde,
  sinDatos,
}: {
  arqueo: Arqueo
  movimientos: MovimientoCuenta[]
  desde: string
  sinDatos: boolean
}) {
  const ventas = ventasDelTurno({ porMedio: arqueo.porMedio ?? [], movimientos, desde })
  const casillas = [
    // Sin el kardex no hay cómo separar las ventas del resto del efectivo: se
    // dice que no se sabe en vez de mostrar $0.
    { titulo: 'Ventas en efectivo', texto: sinDatos ? 'Sin datos' : clp(ventas.efectivo), siempre: true },
    { titulo: 'Máquina de tarjetas', texto: clp(ventas.maquina), siempre: true },
    { titulo: 'Transferencia', texto: clp(ventas.transferencia), siempre: ventas.transferencia > 0 },
  ].filter((c) => c.siempre)
  return (
    // Las casillas bajan de fila si no caben: con letra grande en el celular,
    // tres montos en fila se encimaban ("$1.181.5$45.005").
    <div className="mt-5 grid grid-cols-[repeat(auto-fit,minmax(7.5rem,1fr))] gap-3 rounded-lg bg-bgsoft p-3">
      {casillas.map((c) => (
        <div key={c.titulo}>
          <div className="text-xs text-gris">{c.titulo}</div>
          <div className="font-mono text-lg tabular-nums">{c.texto}</div>
        </div>
      ))}
    </div>
  )
}

function AbrirModal({
  sugerido,
  seLlevo,
  aCiegas = false,
  onClose,
  onAbrir,
}: {
  /** Lo que quedó al cerrar la última vez, o null si no hay cierre anterior. */
  sugerido: number | null
  /** Lo que se llevó al cerrar: con algo, `sugerido` es lo que se dejó y no lo contado. */
  seLlevo: number
  /** Quien abre no es administrador: el campo llega vacío y no se le dice lo que había. */
  aCiegas?: boolean
  onClose: () => void
  onAbrir: (monto: number, clave: string) => Promise<void>
}) {
  const [texto, setTexto] = useState(() => montoEscritoAlAbrir(sugerido, aCiegas))
  const [guardando, setGuardando] = useState(false)
  // La clave es de este intento y de este monto: un reintento de este mismo
  // modal no duplica el ajuste, una apertura nueva no choca con la de la
  // mañana, y corregir el monto es otro intento (#10, `intentoDeLaCaja`).
  const intento = useRef<IntentoDeGuardado | null>(null)
  const monto = montoEscrito(texto)
  return (
    <Modal open onClose={onClose} title="Abrir la caja">
      <form
        onSubmit={async (e) => {
          e.preventDefault()
          if (guardando || monto === null) return
          setGuardando(true)
          intento.current = intentoDeLaCaja(intento.current, 'apertura', { cuentaId: null, monto })
          await onAbrir(monto, intento.current.clave)
          setGuardando(false)
        }}
      >
        <p className="mb-3 text-[15px] text-gris">Cuenta la plata que hay en el cajón antes de empezar.</p>
        <Field label="¿Con cuánta plata partes?">
          <Input
            autoFocus
            inputMode="numeric"
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            onFocus={(e) => e.currentTarget.select()}
            className="font-mono text-lg tabular-nums"
          />
        </Field>
        {sugerido !== null && !aCiegas && (
          <p className="mt-2 text-xs text-grisclaro">
            {seLlevo > 0
              ? `Al cerrar la última vez dejaste ${clp(sugerido)} en el cajón.`
              : `Al cerrar la última vez contaste ${clp(sugerido)}.`}
          </p>
        )}
        <div className="mt-5 flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" disabled={guardando || monto === null}>
            {guardando ? 'Abriendo' : `Abrir con ${clp(monto ?? 0)}`}
          </Button>
        </div>
      </form>
    </Modal>
  )
}

/** Plata que entra al cajón sin ser una venta: el sencillo del banco, lo que se trajo de la casa. */
function PonerPlataModal({ cuentaId, onClose, onListo }: { cuentaId: string; onClose: () => void; onListo: () => void }) {
  const [texto, setTexto] = useState('')
  const [motivo, setMotivo] = useState('')
  const [guardando, setGuardando] = useState(false)
  // Corregir el monto tras un corte es otro intento, con otra clave (#10).
  const intento = useRef<IntentoDeGuardado | null>(null)
  const monto = montoEscrito(texto)
  const listo = monto !== null && monto > 0 && motivo.trim() !== ''

  async function guardar(e: FormEvent) {
    e.preventDefault()
    if (guardando || !listo || monto === null) return
    setGuardando(true)
    try {
      intento.current = intentoDeLaCaja(intento.current, 'puse-plata', { cuentaId, monto })
      // Con motivo y anulable, y en la bitácora: se lee "Puso plata: …".
      await cajaApi.ajustarSaldo(cuentaId, {
        delta: monto,
        motivo: motivo.trim(),
        claveDeAjuste: intento.current.clave,
        medioPago: 'efectivo',
      })
      intento.current = null
      toast(`Anotado: pusiste ${clp(monto)} en el cajón (${motivo.trim()})`)
      onListo()
    } catch (err) {
      intento.current = intentoDespuesDelError(intento.current, err)
      toast(err instanceof Error ? err.message : 'No se pudo anotar', 'error')
    } finally {
      setGuardando(false)
    }
  }

  return (
    <Modal open onClose={onClose} title="Poner plata">
      <form onSubmit={guardar} className="space-y-4">
        <Field label="¿Cuánto pusiste?">
          <Input autoFocus inputMode="numeric" value={texto} onChange={(e) => setTexto(e.target.value)} className="font-mono text-lg tabular-nums" />
        </Field>
        <Field label="¿De dónde salió?">
          <Input value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="Ej: sencillo del banco" maxLength={150} />
        </Field>
        <div className="flex justify-end gap-2 pt-1">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" disabled={guardando || !listo}>
            {guardando ? 'Anotando' : 'Anotar'}
          </Button>
        </div>
      </form>
    </Modal>
  )
}

/**
 * CERRAR: DOS NÚMEROS Y LISTO. La plata contada en el cajón y el total del
 * cierre de la máquina de tarjetas. Lo que debería haber y la diferencia los
 * calcula el servidor al grabar. Al administrador se le muestran apenas
 * escribe lo contado (nunca antes, para que cuente de verdad); al cajero, nunca
 * antes de cerrar: si viera "Faltó $500" podría corregir el número hasta que
 * calce (ver `lib/caja-a-ciegas`).
 *
 * Si no cuadra, se pregunta antes de grabar: el cierre queda a nombre de quien
 * lo hace, y un cero de más ($1.200.000 por $120.000) no se deshace sin la
 * clave de administrador.
 */
function CerrarModal({
  turno,
  arqueo,
  aCiegas,
  onClose,
  onCerrada,
}: {
  turno: CajaAbierta
  arqueo: Arqueo
  aCiegas: boolean
  onClose: () => void
  onCerrada: () => void
}) {
  const [textoCajon, setTextoCajon] = useState('')
  const [textoMaquina, setTextoMaquina] = useState('')
  // Lo que se deja para mañana. `null` mientras no se toca: sigue la
  // propuesta, que cambia con lo contado (ver `lib/lo-que-dejas-para-manana`).
  const [textoDeja, setTextoDeja] = useState<string | null>(null)
  const [guardando, setGuardando] = useState(false)
  const { confirmar, dialogo } = useConfirmar()
  // El servidor frenó el cierre por ventas del turno sin cobro (409).
  const [sinCobro, setSinCobro] = useState<CierreConVentasSinCobro | null>(null)
  // El embudo del cierre para la medición de uso (ver `lib/analitica`).
  useEventoAlAbrir('cierre_caja_abierto', { caja: 'simple' })
  const contado = montoEscrito(textoCajon)
  const propuestaDeja = montoParaDejarPropuesto({ contado, fondoFijo: arqueo.fondoFijo, conCuantoSeAbrio: turno.saldoAlAbrir })
  const valorDeja = textoDeja ?? (propuestaDeja === null ? '' : String(propuestaDeja))
  const dejar = loQueTeLlevas(contado, montoEscrito(valorDeja))
  const maquina = montoEscrito(textoMaquina)
  const ventas = ventasDelTurno({ porMedio: arqueo.porMedio ?? [], movimientos: [], desde: turno.fecha })
  const desde = desdeCuando(turno.fecha)
  const lecturaCajon = lecturaDelConteo(arqueo.enCajon, contado)
  // Las ventas de este turno que esperan cobro frenan el cierre (ver `lib/ventas-sin-cobro`).
  const freno = frenoDelCierre(useVentasSinCobro().bandeja?.ventas ?? [])
  // Al abrir el cierre se pide la bandeja de ahora, y otra vez justo antes de
  // confirmar: la compartida puede ser de hace una hora (hallazgo 1.2 del 01-12).
  useBandejaAlDiaAlCerrar()
  // Sin ventas con tarjeta anotadas, lo de la máquina no tiene contra qué compararse:
  // decir "sobran" sería inventar un veredicto que el servidor tampoco va a grabar.
  const hayTarjeta = ventas.maquina > 0
  const lecturaMaquina = hayTarjeta ? lecturaDelConteo(ventas.maquina, maquina) : { texto: '', tono: 'neutro' as const }

  async function cerrar(e: FormEvent) {
    e.preventDefault()
    if (guardando || contado === null || !dejar.sePuedeCerrar || freno.frena) return
    // A ciegas no se puede avisar que no cuadra (sería soplar la cifra): se
    // repite lo escrito para que un cero de más se vea antes de grabar. Sin lo
    // esperado (un servidor que lo escondió) no hay avisos que dar. Con el
    // cuadro del sistema, no la ventanita del navegador (#165).
    const pregunta = preguntaAntesDeCerrar({
      aCiegas,
      textoACiegas: preguntaAntesDeCerrarACiegas(contado, maquina),
      avisos:
        aCiegas || arqueo.enCajon === null
          ? []
          : avisosAntesDeCerrar({ enCajon: arqueo.enCajon, contado, ventasConTarjeta: ventas.maquina, maquina }),
    })
    if (pregunta !== null && !(await confirmar(pregunta))) return
    await enviar(false)
  }

  /**
   * Manda el cierre. `cerrarIgual` es el botón del administrador después del
   * 409 del servidor: ya decidió cerrar con las ventas sin cobro, así que no
   * lo frena la bandeja (que a esa altura puede traerlas).
   */
  async function enviar(cerrarIgual: boolean) {
    if (guardando || contado === null || !dejar.sePuedeCerrar) return
    setGuardando(true)
    try {
      if (!cerrarIgual && (await frenoConLaBandejaAlDia()).frena) {
        toast(NO_SE_CIERRA_CON_VENTAS_SIN_COBRO, 'error')
        return
      }
      const r = await cajaApi.cerrarCaja(turno.id, contado, undefined, declaradosDelCierre(maquina), {
        dejaEnCajon: dejar.dejaEnCajon ?? undefined,
        ...(cerrarIgual ? { cerrarConVentasSinCobro: true } : {}),
      })
      capturar('cierre_caja_confirmado', { caja: 'simple', efectivo: r.descuadre === 0 ? 'cuadro' : r.descuadre < 0 ? 'falta' : 'sobra' })
      const mensaje = mensajeDelCierre(r.lineas, r.descuadre, r.sinVoucher)
      toast(mensaje.texto, mensaje.todoCuadra ? 'ok' : 'error')
      mostrarAvisosDelCierre(r)
      onCerrada()
    } catch (err) {
      capturar('cierre_caja_fallido', { caja: 'simple', ...detalleDelFallo(err) })
      toast(err instanceof Error ? err.message : 'No se pudo cerrar la caja', 'error')
      alFrenarElServidor(err, setSinCobro)
    } finally {
      setGuardando(false)
    }
  }

  const tono = (t: 'neutro' | 'ok' | 'alerta') => (t === 'ok' ? 'text-ok' : t === 'alerta' ? 'text-alerta' : 'text-gris')

  return (
    <>
    <Modal open onClose={onClose} title="Cerrar la caja">
      <form onSubmit={cerrar} className="space-y-5">
        <AvisoDeVentasSinCobro freno={freno} />
        <CerrarIgualConVentasSinCobro sinCobro={sinCobro} cerrando={guardando} onCerrarIgual={() => void enviar(true)} />
        {desde.seOlvidoDeCerrar && (
          <p className="rounded-lg bg-alertabg px-3 py-2 text-sm text-alerta">
            La caja está abierta desde {desde.texto}: cuenta toda la plata del cajón, y en la máquina anota la suma de
            sus cierres desde ese día.
          </p>
        )}
        <div>
          <Field label="¿Cuánta plata contaste en el cajón?">
            <Input autoFocus inputMode="numeric" value={textoCajon} onChange={(e) => setTextoCajon(e.target.value)} className="font-mono text-lg tabular-nums" />
          </Field>
          {/* Conteo a ciegas: lo que debería haber aparece recién cuando ya se
              escribió lo contado. Mostrado antes, el cajero se acomoda a esa
              cifra en vez de contar, y el cierre deja de ser un control. */}
          {contado === null || aCiegas ? (
            <p className="mt-1.5 text-sm text-gris">
              {aCiegas
                ? 'Cuenta billetes y monedas y escribe el total. Al cerrar te decimos si cuadró.'
                : 'Cuenta billetes y monedas y escribe el total. Después te decimos si cuadró.'}
            </p>
          ) : (
            <div className="mt-1.5 flex items-baseline justify-between text-sm">
              <span className="text-gris">Debería haber {clp(arqueo.enCajon)}</span>
              <span className={`font-semibold ${tono(lecturaCajon.tono)}`}>{lecturaCajon.texto}</span>
            </div>
          )}
        </div>

        {/* Lo que se lleva a la casa sale del cierre mismo: sin esta pregunta
            la caja de mañana esperaba lo contado entero y abría con un
            faltante que no era tal (auditoría del 03-11, U07). */}
        {contado !== null && (
          <div>
            <Field label="¿Cuánto dejas para mañana?">
              <Input
                inputMode="numeric"
                value={valorDeja}
                onChange={(e) => setTextoDeja(e.target.value)}
                onFocus={(e) => e.currentTarget.select()}
                aria-invalid={dejar.error !== null ? true : undefined}
                aria-describedby="cierre-te-llevas"
                className={`font-mono text-lg tabular-nums ${dejar.error !== null ? 'ring-2 ring-error' : ''}`}
              />
            </Field>
            <p id="cierre-te-llevas" className={`mt-1.5 text-sm ${dejar.error !== null ? 'font-medium text-error' : 'text-gris'}`}>
              {dejar.error ?? lineaDeLoQueTeLlevas(dejar.teLlevas ?? 0)}
            </p>
          </div>
        )}

        <div>
          <Field label={desde.seOlvidoDeCerrar ? 'Suma de los cierres de la máquina de tarjetas' : 'Total del cierre de la máquina de tarjetas'}>
            <Input inputMode="numeric" value={textoMaquina} onChange={(e) => setTextoMaquina(e.target.value)} className="font-mono text-lg tabular-nums" />
          </Field>
          <div className="mt-1.5 flex items-baseline justify-between gap-3 text-sm">
            <span className="text-gris">
              {aCiegas
                ? 'Suma los cierres que imprimió la máquina. Si no tienes máquina de tarjetas, déjalo en blanco'
                : hayTarjeta
                ? `Las ventas con tarjeta suman ${clp(ventas.maquina)}`
                : maquina !== null && maquina > 0
                  ? 'No hay ventas con tarjeta anotadas desde que abriste: si la máquina marca algo, alguna venta se anotó con otro medio'
                  : 'Si no tienes máquina de tarjetas, déjalo en blanco'}
            </span>
            {!aCiegas && <span className={`shrink-0 font-semibold ${tono(lecturaMaquina.tono)}`}>{lecturaMaquina.texto}</span>}
          </div>
        </div>

        <div className="flex justify-end gap-2 pt-1">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" disabled={guardando || contado === null || !dejar.sePuedeCerrar || freno.frena}>
            {guardando ? 'Cerrando' : 'Cerrar la caja'}
          </Button>
        </div>
      </form>
    </Modal>
    {dialogo}
    </>
  )
}
