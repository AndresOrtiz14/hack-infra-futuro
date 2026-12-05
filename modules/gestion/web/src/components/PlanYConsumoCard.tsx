import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  planApi,
  type AdicionalesDelNegocio,
  type PlanYConsumo,
  type PreciosAdicionales,
  type UsoContraTope,
} from '../api/sucursales'
import {
  miPlanApi,
  NOMBRE_DEL_PLAN,
  nombreParaMostrar,
  PLAN_UNICO,
  planRetirado,
  precioDelPlan,
  type MiPlan,
  type PagoDelPlan,
  type Periodicidad,
  type AdicionalesCambiados,
  type PlanEnVenta,
} from '../api/plan'
import { PASARELA_APAGADA, suscripcionApi, type DestinoDeLaPasarela } from '../api/suscripcion'
import { detalleDelError } from '../api/error-con-detalle'
import { tokens } from '../api/client'
import { empresaDelSubdominio } from '../api/config'
import { useFetch } from '../lib/useFetch'
import { EL_PLAN } from '../lib/landing'
import { clp } from '../lib/format'
import { toast } from '../lib/toast'
import { direccionWeb } from '../lib/direccion-web'
import { useAuth } from '../lib/auth'
import { recargarMiPlan, useMiPlan } from '../lib/mi-plan'
import { PIDELE_AL_DUENO } from '../lib/aviso-de-cuenta'
import { CORREO_DE_SOPORTE, enlaceDeSoporte } from '../lib/soporte'
import {
  COBROS_QUE_SE_MUESTRAN,
  cobrosQueNoSeMuestran,
  lineasDeCobros,
  parteDeCobrosVisible,
} from '../lib/cobros-del-plan'
import {
  ADICIONALES_POR_MES,
  anualDisponible,
  avisoDeCobroRechazado,
  avisoDelPlanQueNoSeVende,
  avisosDelCambio,
  avisoDeTope,
  cantidadesDeArranque,
  conCantidad,
  consumoConAdicionales,
  convieneElPack,
  detalleDelPlan,
  estadoDelPlan,
  filasParaElegir,
  lineasDeAdicionales,
  lineasDelCambio,
  MAXIMO_POR_ADICIONAL,
  MENSAJE_DE_VUELTA,
  mensajeDeAdicionalesListos,
  mensajeDeErrorDeAdicionales,
  montoDeAdicionales,
  pagoResuelto,
  parteDePagoVisible,
  pasarelaDisponible,
  puedeComprarAdicionales,
  periodicidadDeLaSuscripcion,
  porPeriodo,
  precioSegun,
  PUEDES_CANCELAR,
  seccionDePago,
  SUMAR_PIDE_TARJETA,
  SUSCRIPCION_SIN_PASARELA,
  textoBajoElBotonDePago,
  textoDeAutorizacion,
  textoDeCancelacion,
  textoDelBotonDePago,
  textoDelPrimerCobro,
  textoDeLaBajaProgramada,
  textoDelProximoCobro,
  textoDeLaEspera,
  textoDeLaTarjeta,
  textoDelPlanActual,
  textoDeSuscripcionCancelada,
  vueltaDeLaPasarela,
} from '../lib/plan-y-cobro'
import { TextoConCorreo } from './TextoConCorreo'
import { Badge, Button, Card, ErrorBox, Loading, Modal } from './ui'

/** Cada cuánto se pregunta por la confirmación del pago al volver de la pasarela, y cuántas veces. */
const ESPERA_CADA_MS = 4000
const ESPERA_INTENTOS = 15

/**
 * QUÉ PLAN TIENES, CÓMO SE PAGA Y CUÁNTO LLEVAS USADO (PRD del onboarding, O3-RF13).
 *
 * POR QUÉ EXISTE: la prueba vencía y no había cómo pagar. Ahora el dueño ve su
 * plan y su estado, y paga con tarjeta todos los meses o una vez al año (desde
 * el 11-10-2026; el anual cuesta diez meses y, la primera vez, parte con un mes
 * gratis). Nadie paga sin haber marcado que autoriza el cargo, y cancelar dice
 * antes hasta qué día sigue el plan.
 *
 * DESDE EL 08-11-2026 HAY UN SOLO PLAN: no hay nada que elegir ni a qué subir.
 * Lo que crece son los adicionales, con los precios que manda el backend, y
 * el administrador los compra acá mismo. El que quedó en un plan que ya no se
 * vende (Pro) lo ve con su nombre y "ya no se ofrece".
 *
 * Lo del consumo sigue acá: un tope que el cliente descubre chocando es una
 * mala noticia en el peor momento.
 *
 * Qué se muestra en cada caso lo decide `lib/plan-y-cobro.ts`, con sus tests.
 */
export function PlanYConsumoCard() {
  const { user, refrescarConfig } = useAuth()
  const esAdmin = !!user?.esAdmin
  const consumo = useFetch<PlanYConsumo>(() => planApi.consumo())
  const { plan: miPlan } = useMiPlan()
  /**
   * LOS COBROS QUE YA SE LE HICIERON. Solo el administrador los pide: al resto
   * el backend le responde 403, y no son cosa del cajero.
   */
  const cobros = useFetch<{ pagos: PagoDelPlan[] }>(
    () => (esAdmin ? miPlanApi.pagos() : Promise.resolve({ pagos: [] })),
    [esAdmin],
  )

  /** Cada cuánto quiere pagar: se elige al lado del botón de pagar. */
  const [periodicidad, setPeriodicidad] = useState<Periodicidad>('mensual')
  const [confirmandoPago, setConfirmandoPago] = useState(false)
  const [autorizo, setAutorizo] = useState(false)
  const [yendoALaPasarela, setYendoALaPasarela] = useState(false)
  /** El backend dijo 409 PASARELA_APAGADA aunque el plan leído dijera otra cosa. */
  const [apagadaPorRespuesta, setApagadaPorRespuesta] = useState(false)
  const [confirmandoCancelacion, setConfirmandoCancelacion] = useState(false)
  const [cancelando, setCancelando] = useState(false)

  // LA VUELTA DE LA PASARELA. Se lee una sola vez, se avisa, y la dirección
  // queda limpia: si no, cada recarga volvería a decir "tu tarjeta quedó inscrita".
  const [vuelta] = useState(() => vueltaDeLaPasarela(window.location.search))
  const [esperandoConfirmacion, setEsperandoConfirmacion] = useState(vuelta.resultado === 'ok')
  const vueltaAtendida = useRef(false)
  useEffect(() => {
    if (vuelta.resultado === null || vueltaAtendida.current) return
    vueltaAtendida.current = true
    toast(MENSAJE_DE_VUELTA[vuelta.resultado], vuelta.resultado === 'ok' ? 'ok' : 'error')
    window.history.replaceState(window.history.state, '', `${window.location.pathname}${vuelta.busquedaLimpia}#plan`)
    void recargarMiPlan()
  }, [vuelta])

  // LA CONFIRMACIÓN LLEGA DESPUÉS QUE LA PERSONA. El navegador vuelve de la
  // pasarela apenas se inscribe la tarjeta, y el cobro se confirma unos
  // segundos después: se pregunta un rato, hasta que la pasarela conteste.
  useEffect(() => {
    if (!esperandoConfirmacion) return
    let intentos = 0
    const id = window.setInterval(() => {
      intentos++
      if (intentos > ESPERA_INTENTOS) setEsperandoConfirmacion(false)
      else void recargarMiPlan()
    }, ESPERA_CADA_MS)
    return () => window.clearInterval(id)
  }, [esperandoConfirmacion])
  const recargarConsumo = consumo.reload
  const recargarCobros = cobros.reload
  useEffect(() => {
    if (!esperandoConfirmacion || miPlan === null || !pagoResuelto(miPlan)) return
    setEsperandoConfirmacion(false)
    // Pagar puede cambiar el plan, y con el plan cambian el menú y los topes.
    void refrescarConfig()
    recargarConsumo()
    // Y deja un cobro nuevo, que es lo que el dueño va a buscar enseguida.
    recargarCobros()
  }, [esperandoConfirmacion, miPlan, refrescarConfig, recargarConsumo, recargarCobros])

  const negocio = tokens.tenant ?? undefined
  const subdominio = empresaDelSubdominio() ?? undefined
  const planActual: string | null = miPlan?.plan ?? consumo.data?.plan ?? null
  const seccionLeida = miPlan ? seccionDePago(miPlan) : null
  const seccion = apagadaPorRespuesta && seccionLeida === 'pagar' ? 'pasarela_apagada' : seccionLeida
  /** Lo que paga el botón: siempre el plan único, aunque el negocio haya quedado en otro. */
  const aPagar: PlanEnVenta = PLAN_UNICO
  /** El precio que manda el backend y, mientras no llega, el de la vitrina. Nunca un $0 inventado. */
  const precioMensual: number = precioDelPlan(miPlan?.precios, aPagar) ?? EL_PLAN.precio
  /**
   * EL ANUAL SOLO SE OFRECE SI EL BACKEND MANDA SU PRECIO: uno de antes del
   * 11-10-2026 no lo manda y no sabría cobrarlo. Sin él, todo es mensual.
   */
  const ofreceAnual = miPlan !== null && anualDisponible(miPlan, aPagar)
  const periodicidadAPagar: Periodicidad = ofreceAnual ? periodicidad : 'mensual'
  /** Lo que muestra el plan: lo que paga hoy, o lo que está eligiendo. */
  const periodicidadMostrada: Periodicidad =
    miPlan !== null && seccionLeida === 'suscripcion' ? periodicidadDeLaSuscripcion(miPlan) : periodicidadAPagar
  /** El precio del plan según cada cuánto se paga; el anual, solo el que manda el backend. */
  const precioPor = (cada: Periodicidad): number | null =>
    cada === 'anual' ? (miPlan === null ? null : precioSegun(miPlan, aPagar, 'anual')) : precioMensual
  const precioAPagar = precioPor(periodicidadAPagar)
  const avisoDePlanRetirado = miPlan ? avisoDelPlanQueNoSeVende(miPlan, esAdmin) : null
  /** Pro no tiene precio: se muestra su nombre y nada más. */
  const precioDelPlanActual = planActual !== null && !planRetirado(planActual) ? precioPor(periodicidadMostrada) : null
  const adicionales = consumo.data ? lineasDeAdicionales(consumo.data) : null
  const preciosAdicionales = consumo.data?.preciosAdicionales
  const puedeComprar =
    esAdmin && adicionales !== null && consumo.data !== null && miPlan !== null && puedeComprarAdicionales(miPlan, consumo.data)

  /** El correo armado, con lo que quiere hacer y el negocio en el asunto. */
  function correoPara(queQuiere: string): string {
    const quien = [negocio, subdominio ? `(${subdominio})` : undefined].filter(Boolean).join(' ')
    return enlaceDeSoporte({
      negocio,
      subdominio,
      pantalla: 'Configuración · Plan',
      asunto: `${queQuiere}${quien ? ` · ${quien}` : ''}`,
    })
  }

  /**
   * A LA PASARELA, para inscribir la tarjeta la primera vez o para cambiarla.
   * El monto no viaja desde acá: lo pone el backend.
   */
  async function irALaPasarela(pedir: () => Promise<DestinoDeLaPasarela>) {
    setYendoALaPasarela(true)
    try {
      const { url } = await pedir()
      // Solo a una página web: un `javascript:` en la respuesta correría acá adentro.
      const destino = direccionWeb(url)
      if (destino === null) throw new Error('No pudimos abrir la pasarela de pago. Prueba de nuevo en un momento.')
      window.location.assign(destino)
    } catch (e) {
      setYendoALaPasarela(false)
      const { status, codigo } = detalleDelError(e)
      if (codigo === PASARELA_APAGADA) {
        setConfirmandoPago(false)
        setApagadaPorRespuesta(true)
        void recargarMiPlan()
        return
      }
      toast(e instanceof Error ? e.message : 'No pudimos abrir la pasarela de pago', 'error')
      // Un conflicto (la suscripción ya estaba vigente, o ya no lo está) dice
      // que lo que se ve está viejo: se vuelve a leer.
      if (status === 409) {
        setConfirmandoPago(false)
        void recargarMiPlan()
      }
    }
  }

  async function cancelarSuscripcion() {
    setCancelando(true)
    try {
      await suscripcionApi.cancelar()
      setConfirmandoCancelacion(false)
      toast('Suscripción cancelada. No se te va a cobrar de nuevo.')
      await recargarMiPlan()
    } catch (e) {
      toast(e instanceof Error ? e.message : 'No se pudo cancelar la suscripción', 'error')
      if (detalleDelError(e).status === 409) {
        setConfirmandoCancelacion(false)
        void recargarMiPlan()
      }
    } finally {
      setCancelando(false)
    }
  }

  const estado = miPlan ? estadoDelPlan(miPlan) : null
  const detalle = miPlan ? detalleDelPlan(miPlan) : null
  const cargandoTodo = miPlan === null && consumo.loading

  return (
    <Card className="p-5">
      <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">Plan y consumo</h2>
        {estado && <Badge tone={estado.tono}>{estado.texto}</Badge>}
      </div>
      <p className="mb-4 text-xs leading-relaxed text-gris">
        {planActual === null
          ? 'Lo que incluye tu plan, cómo se paga y cuánto llevas usado.'
          : textoDelPlanActual(planActual)}
        {detalle && ` ${detalle}`}
      </p>

      {cargandoTodo && <Loading />}

      {esperandoConfirmacion && (
        <div role="status" className="mb-4 rounded-lg border border-linea bg-bgsoft px-3 py-2.5 text-xs text-gris">
          Estamos confirmando con la pasarela. Esto tarda unos segundos.
        </div>
      )}

      {planActual !== null && (
        <Parte titulo="Tu plan">
          <div className="flex items-baseline justify-between gap-3">
            <span className="text-sm font-medium">{nombreParaMostrar(planActual)}</span>
            {precioDelPlanActual !== null && (
              <span className="font-mono text-sm tabular-nums">
                {clp(precioDelPlanActual)} {porPeriodo(periodicidadMostrada)}
              </span>
            )}
          </div>
          {!planRetirado(planActual) && (
            <p className="mt-0.5 text-xs text-gris">Trae {EL_PLAN.limites}, con todas las funciones.</p>
          )}
          {avisoDePlanRetirado !== null && (
            <p className="mt-2 text-xs font-medium text-tinta">{avisoDePlanRetirado}</p>
          )}
        </Parte>
      )}

      {miPlan !== null && seccion !== null && seccion !== 'al_dia' && parteDePagoVisible(miPlan, seccion, esAdmin) && (
        <Parte titulo="Pago">
          <SeccionDelPago
            miPlan={miPlan}
            seccion={seccion}
            esAdmin={esAdmin}
            aPagar={aPagar}
            precio={precioAPagar}
            periodicidad={periodicidadAPagar}
            ofreceAnual={ofreceAnual}
            precioPorPeriodo={precioPor}
            onElegirPeriodicidad={setPeriodicidad}
            yendo={yendoALaPasarela}
            correo={correoPara(seccion === 'suspendido' ? 'Reactivar el negocio' : `Activar el plan ${NOMBRE_DEL_PLAN[aPagar]}`)}
            onPagar={() => {
              setAutorizo(false)
              setConfirmandoPago(true)
            }}
            onReintentar={() =>
              void irALaPasarela(() =>
                // La que quedó pendiente ya sabe cada cuánto iba a cobrar.
                suscripcionApi.inscribirTarjeta(aPagar, miPlan.suscripcion?.periodicidad ?? periodicidadAPagar),
              )
            }
            onCambiarTarjeta={() => void irALaPasarela(() => suscripcionApi.cambiarTarjeta(miPlan.plan))}
            onCancelar={() => setConfirmandoCancelacion(true)}
          />
        </Parte>
      )}

      {parteDeCobrosVisible(cobros.data?.pagos, esAdmin) && (
        <Parte titulo="Cobros">
          <ul>
            {lineasDeCobros(cobros.data?.pagos).map((linea, i) => (
              <li
                key={`${linea.fecha}-${i}`}
                className="flex items-baseline justify-between gap-3 border-b border-linea py-2 last:border-b-0 last:pb-0"
              >
                <span>
                  <span className="block text-sm">{linea.plan}</span>
                  <span className="block text-xs text-gris">
                    {linea.fecha} · {linea.medio}
                  </span>
                </span>
                <span className="font-mono text-sm tabular-nums">{linea.monto}</span>
              </li>
            ))}
          </ul>
          {cobrosQueNoSeMuestran(cobros.data?.pagos) > 0 && (
            <p className="mt-2 text-xs text-gris">
              Se muestran los últimos {COBROS_QUE_SE_MUESTRAN} cobros. Si necesitas los anteriores, escríbenos a{' '}
              <a href={correoPara('Mis cobros anteriores')} className="font-medium text-acento hover:underline">
                {CORREO_DE_SOPORTE}
              </a>
              .
            </p>
          )}
        </Parte>
      )}

      {!cargandoTodo && (
        <Parte titulo="Consumo">
          {consumo.error !== null && <ErrorBox message={consumo.error} />}
          {consumo.data === null && consumo.loading && <Loading />}
          {consumo.data !== null && (
            <div className="space-y-4">
              <Medidor titulo="Personas con cuenta" uso={consumo.data.usuarios} unidad="personas" puedeComprar={puedeComprar} />
              <Medidor titulo="Locales abiertos" uso={consumo.data.locales} unidad="locales" puedeComprar={puedeComprar} />
              <div>
                <div className="flex items-baseline justify-between text-sm">
                  <span>Documentos emitidos este mes</span>
                  <span className="font-mono tabular-nums">{consumo.data.documentosDelMes}</span>
                </div>
                <p className="mt-1 text-xs text-gris">Sin tope.</p>
              </div>
            </div>
          )}
        </Parte>
      )}

      {adicionales !== null && consumo.data !== null && (
        <Parte titulo="Adicionales">
          {puedeComprar && preciosAdicionales !== undefined ? (
            <ComprarAdicionales
              consumo={consumo.data}
              precios={preciosAdicionales}
              onCambio={(cambio) => {
                consumo.setData((actual) => (actual === null ? actual : consumoConAdicionales(actual, cambio)))
                recargarConsumo()
                if (cambio.cobradoAhora > 0) recargarCobros()
              }}
              onConflicto={() => {
                recargarConsumo()
                void recargarMiPlan()
              }}
            />
          ) : (
            <>
              <ul>
                {adicionales.map((a) => (
                  <li
                    key={a.nombre}
                    className="flex items-baseline justify-between gap-3 border-b border-linea py-2 first:pt-0 last:border-b-0 last:pb-0"
                  >
                    <span>
                      <span className="block text-sm">{a.nombre}</span>
                      <span className="block font-mono text-xs tabular-nums text-gris">{clp(a.precio)} al mes</span>
                    </span>
                    <span className="font-mono text-sm tabular-nums">
                      {a.cantidad}
                      {a.cantidad > 0 && <span className="text-gris"> · {clp(a.monto)}</span>}
                    </span>
                  </li>
                ))}
              </ul>
              {(consumo.data.montoMensualDeAdicionales ?? 0) > 0 && (
                <div className="mt-2 flex items-baseline justify-between gap-3 border-t border-linea pt-2 text-sm font-medium">
                  <span>Suman al mes</span>
                  <span className="font-mono tabular-nums">{clp(consumo.data.montoMensualDeAdicionales ?? 0)}</span>
                </div>
              )}
              {textoDeLaBajaProgramada(consumo.data) !== null && (
                <p className="mt-2 text-xs leading-relaxed text-gris">{textoDeLaBajaProgramada(consumo.data)}</p>
              )}
              {esAdmin && miPlan !== null && !puedeComprar && (
                <p className="mt-2 text-xs font-medium leading-relaxed text-tinta">{SUMAR_PIDE_TARJETA}</p>
              )}
            </>
          )}
        </Parte>
      )}

      {miPlan !== null && precioAPagar !== null && (
        <Modal
          open={confirmandoPago}
          onClose={() => setConfirmandoPago(false)}
          title={`Pagar el plan ${NOMBRE_DEL_PLAN[aPagar]} con tarjeta`}
        >
          <div className="space-y-4">
            <div className="flex items-baseline justify-between gap-3 rounded-lg border border-linea bg-bgsoft px-4 py-3">
              <div>
                <div className="text-sm font-medium">Plan {NOMBRE_DEL_PLAN[aPagar]}</div>
                <div className="text-xs text-gris">
                  {periodicidadAPagar === 'anual' ? 'Al año, IVA incluido' : 'Al mes, IVA incluido'}
                </div>
              </div>
              <div className="font-mono text-lg font-semibold tabular-nums">{clp(precioAPagar)}</div>
            </div>
            {textoDelPrimerCobro(miPlan, periodicidadAPagar) !== null && (
              <p className="text-sm leading-snug text-tinta">{textoDelPrimerCobro(miPlan, periodicidadAPagar)}</p>
            )}
            <label className="flex cursor-pointer items-start gap-3 text-sm leading-snug">
              <input
                type="checkbox"
                checked={autorizo}
                onChange={(e) => setAutorizo(e.target.checked)}
                className="mt-0.5 h-5 w-5 shrink-0"
              />
              <span>{textoDeAutorizacion(precioAPagar, periodicidadAPagar)}</span>
            </label>
            <p className="text-xs text-gris">{PUEDES_CANCELAR}</p>
            <p className="text-xs text-gris">
              {miPlan.pasarela === 'simulada'
                ? 'Modo de prueba: vas a una página que hace de pasarela y no se cobra nada.'
                : 'Te llevamos a Flow para que inscribas tu tarjeta. Nosotros no vemos ni guardamos sus números.'}
            </p>
            <div className="flex flex-wrap justify-end gap-2 pt-1">
              <Button variant="ghost" onClick={() => setConfirmandoPago(false)}>
                Volver
              </Button>
              <Button
                onClick={() => void irALaPasarela(() => suscripcionApi.inscribirTarjeta(aPagar, periodicidadAPagar))}
                disabled={!autorizo || yendoALaPasarela}
              >
                {yendoALaPasarela ? 'Abriendo la pasarela' : 'Ir a inscribir la tarjeta'}
              </Button>
            </div>
          </div>
        </Modal>
      )}

      {miPlan !== null && (
        <Modal
          open={confirmandoCancelacion}
          onClose={() => setConfirmandoCancelacion(false)}
          title="Cancelar la suscripción"
        >
          <p className="text-sm leading-relaxed">{textoDeCancelacion(miPlan)}</p>
          <div className="mt-5 flex flex-wrap justify-end gap-2">
            <Button variant="ghost" onClick={() => setConfirmandoCancelacion(false)}>
              Volver
            </Button>
            <Button variant="danger" onClick={() => void cancelarSuscripcion()} disabled={cancelando}>
              {cancelando ? 'Cancelando' : 'Cancelar suscripción'}
            </Button>
          </div>
        </Modal>
      )}

    </Card>
  )
}

/** Una parte de la tarjeta, con su rótulo chico y una línea arriba. */
function Parte({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <section className="mt-5 border-t border-linea pt-4 first-of-type:mt-0">
      <h3 className="mb-2.5 text-xs font-medium text-gris">{titulo}</h3>
      {children}
    </section>
  )
}

/**
 * COMPRAR ADICIONALES: tres filas con menos y más, lo que suma en vivo y una
 * confirmación antes de tocar la tarjeta. Qué se dice en cada caso, y qué monto
 * se muestra, lo decide `lib/plan-y-cobro.ts`; el monto que se cobra, el backend.
 */
function ComprarAdicionales({
  consumo,
  precios,
  onCambio,
  onConflicto,
}: {
  consumo: PlanYConsumo
  precios: PreciosAdicionales
  onCambio: (cambio: AdicionalesCambiados) => void
  /** Un 409 dice que lo que se ve está viejo. */
  onConflicto: () => void
}) {
  /** `null` mientras no toque nada: así sigue a lo que manda el backend. */
  const [eleccion, setEleccion] = useState<AdicionalesDelNegocio | null>(null)
  const [confirmando, setConfirmando] = useState(false)
  const [guardando, setGuardando] = useState(false)

  const arranque = cantidadesDeArranque(consumo)
  const elegido = eleccion ?? arranque
  const cambios = lineasDelCambio(arranque, elegido)
  const baja = textoDeLaBajaProgramada(consumo)

  async function confirmar() {
    setGuardando(true)
    try {
      const cambio = await miPlanApi.cambiarAdicionales(elegido)
      setConfirmando(false)
      setEleccion(null)
      onCambio(cambio)
      toast(mensajeDeAdicionalesListos(cambio.cobradoAhora))
    } catch (e) {
      const { status, codigo } = detalleDelError(e)
      toast(
        mensajeDeErrorDeAdicionales(status, codigo, e instanceof Error ? e.message : 'No pudimos guardar los adicionales'),
        'error',
      )
      if (status === 409) {
        setConfirmando(false)
        onConflicto()
      }
    } finally {
      setGuardando(false)
    }
  }

  const estiloDelBoton =
    'flex h-11 w-11 items-center justify-center rounded-lg border border-linea bg-white text-lg text-tinta transition-colors hover:border-grisclaro hover:bg-bgsoft disabled:cursor-not-allowed disabled:bg-bgsoft disabled:text-grisclaro'

  return (
    <>
      <ul>
        {filasParaElegir(elegido, precios).map((fila) => (
          <li
            key={fila.clave}
            className="flex items-center justify-between gap-3 border-b border-linea py-2 first:pt-0 last:border-b-0 last:pb-0"
          >
            <span className="min-w-0">
              <span className="block text-sm">{fila.nombre}</span>
              <span className="block font-mono text-xs tabular-nums text-gris">{clp(fila.precio)} al mes</span>
            </span>
            <span className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                aria-label={`Quitar ${fila.nombre}`}
                className={estiloDelBoton}
                disabled={fila.cantidad <= 0}
                onClick={() => setEleccion(conCantidad(elegido, fila.clave, -1))}
              >
                −
              </button>
              <span aria-live="polite" className="w-9 text-center font-mono text-sm tabular-nums">
                {fila.cantidad}
              </span>
              <button
                type="button"
                aria-label={`Sumar ${fila.nombre}`}
                className={estiloDelBoton}
                disabled={fila.cantidad >= MAXIMO_POR_ADICIONAL}
                onClick={() => setEleccion(conCantidad(elegido, fila.clave, 1))}
              >
                +
              </button>
            </span>
          </li>
        ))}
      </ul>
      <div className="mt-2 flex items-baseline justify-between gap-3 border-t border-linea pt-2 text-sm font-medium">
        <span>Suman al mes</span>
        <span className="font-mono tabular-nums">{clp(montoDeAdicionales(elegido, precios))}</span>
      </div>
      {convieneElPack(elegido, precios) && <p className="mt-1 text-xs font-medium text-tinta">Te conviene el pack</p>}
      {baja !== null && <p className="mt-2 text-xs leading-relaxed text-gris">{baja}</p>}
      <p className="mt-2 text-xs leading-relaxed text-gris">{ADICIONALES_POR_MES}</p>
      {cambios.length > 0 && (
        <Button className="mt-3 w-full sm:w-auto" onClick={() => setConfirmando(true)}>
          Confirmar
        </Button>
      )}

      <Modal open={confirmando} onClose={() => !guardando && setConfirmando(false)} title="Confirmar adicionales">
        <div className="space-y-4">
          <ul>
            {cambios.map((c) => (
              <li key={c.nombre} className="flex items-baseline justify-between gap-3 py-1 text-sm">
                <span>{c.nombre}</span>
                <span className="shrink-0 font-mono tabular-nums">
                  de {c.antes} a {c.despues}
                </span>
              </li>
            ))}
          </ul>
          <div className="flex items-baseline justify-between gap-3 border-t border-linea pt-3 text-sm font-medium">
            <span>Total nuevo al mes</span>
            <span className="font-mono tabular-nums">{clp(montoDeAdicionales(elegido, precios))}</span>
          </div>
          {avisosDelCambio(consumo, elegido, precios).map((aviso) => (
            <p key={aviso} className="text-sm leading-snug text-tinta">
              {aviso}
            </p>
          ))}
          <div className="flex flex-wrap justify-end gap-2 pt-1">
            <Button variant="ghost" onClick={() => setConfirmando(false)} disabled={guardando}>
              Volver
            </Button>
            <Button onClick={() => void confirmar()} disabled={guardando}>
              {guardando ? 'Confirmando' : 'Confirmar'}
            </Button>
          </div>
        </div>
      </Modal>
    </>
  )
}

/**
 * LA PARTE DEL PAGO, según en qué está el negocio. Cada caso lo decide
 * `seccionDePago`; acá solo se dibuja.
 */
function SeccionDelPago({
  miPlan,
  seccion,
  esAdmin,
  aPagar,
  precio,
  periodicidad,
  ofreceAnual,
  precioPorPeriodo,
  onElegirPeriodicidad,
  yendo,
  correo,
  onPagar,
  onReintentar,
  onCambiarTarjeta,
  onCancelar,
}: {
  miPlan: MiPlan
  seccion: 'suscripcion' | 'pendiente' | 'pagar' | 'pasarela_apagada' | 'suspendido'
  esAdmin: boolean
  aPagar: PlanEnVenta
  precio: number | null
  /** Cada cuánto va a pagar: lo que dice el botón y lo que se le pide a la pasarela. */
  periodicidad: Periodicidad
  /** Si se le ofrece elegir el anual (el backend mandó su precio). */
  ofreceAnual: boolean
  precioPorPeriodo: (periodicidad: Periodicidad) => number | null
  onElegirPeriodicidad: (periodicidad: Periodicidad) => void
  yendo: boolean
  correo: string
  onPagar: () => void
  /** Volver a inscribir la tarjeta cuando la suscripción quedó pendiente. */
  onReintentar?: () => void
  onCambiarTarjeta: () => void
  onCancelar: () => void
}) {
  const enlaceAlCorreo = (
    <a href={correo} className="font-medium text-acento hover:underline">
      {CORREO_DE_SOPORTE}
    </a>
  )
  /** Al que no es administrador no se le ofrece pagar: no puede, y el backend lo rechazaría. */
  const pedirAlDueno = miPlan.estado !== 'activo' && <p className="text-sm text-tinta">{PIDELE_AL_DUENO}</p>

  switch (seccion) {
    case 'suspendido':
      return esAdmin ? (
        <p className="text-sm leading-relaxed text-tinta">
          Tu negocio está suspendido. Para reactivarlo, escríbenos a {enlaceAlCorreo}.
        </p>
      ) : (
        <p className="text-sm text-tinta">Tu negocio está suspendido. Pídele al dueño que nos escriba.</p>
      )

    case 'pasarela_apagada':
      if (!esAdmin) return pedirAlDueno || null
      return (
        <div className="space-y-2">
          {textoDeSuscripcionCancelada(miPlan) && <p className="text-xs text-gris">{textoDeSuscripcionCancelada(miPlan)}</p>}
          <p className="rounded-lg border border-linea bg-bgsoft px-3 py-2.5 text-sm leading-relaxed text-tinta">
            El pago con tarjeta se habilita muy pronto.{' '}
            {miPlan.estado === 'activo' ? 'Para renovar tu plan escríbenos a' : 'Para activar tu plan hoy escríbenos a'}{' '}
            {enlaceAlCorreo}
          </p>
        </div>
      )

    case 'pagar':
      if (!esAdmin) return pedirAlDueno || null
      return (
        <div>
          {textoDeSuscripcionCancelada(miPlan) && (
            <p className="mb-3 text-xs text-gris">{textoDeSuscripcionCancelada(miPlan)}</p>
          )}
          {precio === null ? (
            <p className="text-sm text-tinta">No pudimos leer el precio de ese plan. Recarga la pantalla para pagar.</p>
          ) : (
            <>
              {ofreceAnual && (
                <div role="radiogroup" aria-label="Cada cuánto pagas" className="mb-3 grid gap-2 sm:grid-cols-2">
                  {(['mensual', 'anual'] as const).map((cada) => {
                    const elegida = cada === periodicidad
                    const suPrecio = precioPorPeriodo(cada)
                    return (
                      <button
                        key={cada}
                        type="button"
                        role="radio"
                        aria-checked={elegida}
                        onClick={() => onElegirPeriodicidad(cada)}
                        className={`rounded-lg border px-3 py-2.5 text-left transition-colors ${
                          elegida ? 'border-acento bg-bgsoft' : 'border-linea hover:border-grisclaro'
                        }`}
                      >
                        <span className="block text-sm font-medium">{cada === 'anual' ? 'Pago anual' : 'Pago mensual'}</span>
                        {suPrecio !== null && (
                          <span className="block font-mono text-xs tabular-nums text-gris">
                            {clp(suPrecio)} {porPeriodo(cada)}
                          </span>
                        )}
                        <span className="mt-0.5 block text-xs text-grisclaro">
                          {cada === 'anual'
                            ? miPlan.mesGratisDelAnualHasta
                              ? 'Dos meses gratis, más un mes de prueba'
                              : 'Pagas diez meses y usas doce'
                            : 'Se cobra cada mes'}
                        </span>
                      </button>
                    )
                  })}
                </div>
              )}
              <Button onClick={onPagar} disabled={yendo}>
                {textoDelBotonDePago(precio, periodicidad)}
              </Button>
              {textoDelPrimerCobro(miPlan, periodicidad) !== null && (
                <p className="mt-2 text-sm text-tinta">{textoDelPrimerCobro(miPlan, periodicidad)}</p>
              )}
              <p className="mt-2 text-xs text-gris">
                {textoBajoElBotonDePago(aPagar, periodicidad)} {PUEDES_CANCELAR}
              </p>
            </>
          )}
        </div>
      )

    case 'pendiente': {
      const { espera, ayuda } = textoDeLaEspera(miPlan, esAdmin)
      return (
        <div>
          <p className="text-sm leading-relaxed text-tinta">{espera}</p>
          {ayuda !== null && (
            <p className="mt-2 text-sm leading-relaxed text-tinta">
              <TextoConCorreo texto={ayuda} />
            </p>
          )}
          {esAdmin && onReintentar && pasarelaDisponible(miPlan) && (
            <Button variant="ghost" className="mt-3" onClick={onReintentar} disabled={yendo}>
              {yendo ? 'Abriendo la pasarela' : 'Inscribir la tarjeta de nuevo'}
            </Button>
          )}
        </div>
      )
    }

    case 'suscripcion': {
      const conProblemas = miPlan.suscripcion?.estado === 'con_problemas'
      const proximo = textoDelProximoCobro(miPlan)
      return (
        <div>
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
            <span className="text-sm font-medium">{textoDeLaTarjeta(miPlan)}</span>
            {proximo && <span className="text-xs text-gris">{proximo}</span>}
          </div>
          {conProblemas && (
            <p className="mt-2 rounded-lg border border-errorlinea bg-errorbg px-3 py-2 text-sm leading-relaxed text-error">
              {avisoDeCobroRechazado(miPlan)}
            </p>
          )}
          {esAdmin &&
            (pasarelaDisponible(miPlan) ? (
              <div className="mt-3 flex flex-wrap gap-2">
                <Button variant={conProblemas ? 'primary' : 'ghost'} onClick={onCambiarTarjeta} disabled={yendo}>
                  {yendo ? 'Abriendo la pasarela' : conProblemas ? 'Actualizar tarjeta' : 'Cambiar tarjeta'}
                </Button>
                <Button variant="danger" onClick={onCancelar}>
                  Cancelar suscripción
                </Button>
              </div>
            ) : (
              <p className="mt-3 text-sm leading-relaxed text-tinta">
                <TextoConCorreo texto={SUSCRIPCION_SIN_PASARELA} />
              </p>
            ))}
        </div>
      )
    }
  }
}

function Medidor({
  titulo,
  uso,
  unidad,
  puedeComprar,
}: {
  titulo: string
  uso: UsoContraTope
  unidad: string
  puedeComprar: boolean
}) {
  const sinTope = uso.tope === null
  // Al 100% el mensaje cambia de tono: ya no es información, es lo que te va a
  // frenar la próxima vez que intentes agregar a alguien.
  const lleno = !sinTope && uso.usado >= (uso.tope as number)
  const porcentaje = sinTope ? 0 : Math.min(100, Math.round((uso.usado / (uso.tope as number)) * 100))
  /**
   * "1 de 1" NO es una alarma. Un negocio con un solo local está exactamente
   * donde tiene que estar; pintarle la barra roja y decirle "llegaste al tope"
   * lo asustaba por algo que no pidió. La alarma queda para cuando el tope es
   * mayor que uno y se llenó, o cuando de verdad chocó al intentar agregar (eso
   * lo dice el formulario correspondiente).
   */
  const alarma = lleno && (uso.tope as number) > 1

  return (
    <div>
      <div className="flex items-baseline justify-between text-sm">
        <span>{titulo}</span>
        <span className="font-mono tabular-nums">
          {uso.usado}
          {sinTope ? '' : ` de ${uso.tope}`}
        </span>
      </div>
      {sinTope ? (
        <p className="mt-1 text-xs text-gris">Sin tope en tu plan.</p>
      ) : (
        <>
          <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-bgsoft">
            <div
              className={`h-full rounded-full ${alarma ? 'bg-error' : lleno ? 'bg-grisclaro' : 'bg-acento'}`}
              style={{ width: `${porcentaje}%` }}
            />
          </div>
          {alarma && (
            <p className="mt-1 text-xs text-error">
              <TextoConCorreo texto={avisoDeTope(unidad, puedeComprar)} />
            </p>
          )}
        </>
      )}
    </div>
  )
}
