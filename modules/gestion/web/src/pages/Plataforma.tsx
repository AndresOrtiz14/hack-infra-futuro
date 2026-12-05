import { DialogoDeCertificacion, ResumenDeCertificaciones } from '../components/CertificacionEnLaConsola'
import { DialogoDeClaveDelDueno } from '../components/ClaveDelDuenoEnLaConsola'
import { DialogoDeAdicionales } from '../components/AdicionalesEnLaConsola'
import { useRef, useState, type ReactNode } from 'react'
import { useLocation } from 'react-router-dom'
import {
  nuevoIntentoDePago,
  plataformaApi,
  PRUEBA_NO_SE_EXTIENDE,
  type ComoQuedoLaPasarela,
  type MedioDePagoManual,
  type NegocioDeLaPlataforma,
} from '../api/plataforma'
import { detalleDelError } from '../api/error-con-detalle'
import {
  NOMBRE_DEL_PLAN,
  nombreParaMostrar,
  PLAN_UNICO,
  precioDelPlan,
  seVende,
  type MiPlan,
  type PlanEnVenta,
} from '../api/plan'
import { RUBROS } from '../api/config'
import { useFetch } from '../lib/useFetch'
import { useEsPlataforma } from '../lib/es-plataforma'
import { useMiPlan } from '../lib/mi-plan'
import {
  accionesDeLaFila,
  cobroEnLaConsola,
  cuantosPorFiltro,
  estadoEnLaConsola,
  FILTROS,
  lineaDelPlanQueNoSeVende,
  mensajeDelPago,
  montoSugerido,
  negociosParaLaConsola,
  opcionesDePlan,
  pruebaQueNoSeExtiende,
  resumenDelPago,
  type FiltroDeLaConsola,
} from '../lib/consola'
import { comoSalioLaPrueba } from '../lib/probar-la-pasarela'
import { PLANES_DE_LA_VITRINA } from '../lib/landing'
import { fecha } from '../lib/format'
import { toast } from '../lib/toast'
import {
  AccionDeFila,
  Badge,
  Button,
  CampoPesos,
  Card,
  EmptyState,
  ErrorBox,
  EsqueletoDeTabla,
  Field,
  Input,
  Loading,
  Modal,
  PageHeader,
  Select,
} from '../components/ui'

/** Los precios de la vitrina de los planes que se venden, por si el plan propio todavía no se leyó. */
const PRECIOS_DE_LA_VITRINA: MiPlan['precios'] = Object.fromEntries(
  PLANES_DE_LA_VITRINA.filter((p) => seVende(p.codigo)).map((p) => [p.codigo, p.precio]),
)

type TipoDeDialogo = 'pago' | 'prueba' | 'plan' | 'suspender' | 'reactivar' | 'certificacion' | 'clave' | 'adicionales'

/**
 * LA CONSOLA DE LA PLATAFORMA (PRD del onboarding, O4-RF9).
 *
 * Antes, para saber quién se había registrado, extenderle la prueba a alguien
 * o activar a un cliente que pagó por transferencia, había que entrar a la
 * base de producción. Esta pantalla es eso mismo sin tocar la base: la lista de
 * todos los negocios, con los nuevos de la semana arriba, filtros para las
 * preguntas de siempre, y en cada fila lo que se le puede hacer.
 *
 * NO EXIGE UN MÓDULO DEL NEGOCIO: no es del comerciante, es nuestra. Entra
 * quien el backend dice que es plataforma (`GET /plataforma/yo`); al resto se
 * le muestra lo mismo que una dirección que no existe. Y cada pedido lo vuelve
 * a revisar el backend, que es la seguridad de verdad.
 */
export function Plataforma() {
  const esPlataforma = useEsPlataforma()
  if (esPlataforma === null) return <Loading />
  if (!esPlataforma) return <NoExiste />
  return <Consola />
}

/** Lo mismo que ve cualquiera en una dirección que no existe: no se confirma que la consola está acá. */
function NoExiste() {
  const { pathname } = useLocation()
  return (
    <div className="mx-auto max-w-md py-16 text-center">
      <div className="text-xl font-semibold">Esta pantalla no existe</div>
      <p className="mt-2 text-sm leading-relaxed text-gris">
        No encontramos nada en <span className="font-mono text-tinta">{pathname}</span>.
      </p>
    </div>
  )
}

function Consola() {
  const { data, loading, error, reload, refrescando } = useFetch<NegocioDeLaPlataforma[]>(() =>
    plataformaApi.negocios(),
  )
  const { plan: miPlan } = useMiPlan()
  const precios = miPlan?.precios ?? PRECIOS_DE_LA_VITRINA
  const [filtro, setFiltro] = useState<FiltroDeLaConsola>('todos')
  const [busqueda, setBusqueda] = useState('')
  /** Sube al cerrar el diálogo de certificación, para que el resumen vuelva a preguntar. */
  const [versionCertificaciones, setVersionCertificaciones] = useState(0)
  const [dialogo, setDialogo] = useState<{
    tipo: TipoDeDialogo
    negocio: NegocioDeLaPlataforma
    /** Con qué monto arranca el pago: $0 cuando se llega desde una prueba que no se extiende. */
    montoInicial?: number
  } | null>(null)

  const ahora = new Date()
  const negocios = data ?? []
  const cuantos = cuantosPorFiltro(negocios)
  const { nuevos, resto } = negociosParaLaConsola(negocios, { filtro, busqueda, ahora })
  const abrir = (tipo: TipoDeDialogo) => (negocio: NegocioDeLaPlataforma) => setDialogo({ tipo, negocio })
  const alTerminar = () => {
    setDialogo(null)
    reload()
  }

  return (
    <div>
      <PageHeader
        title="Plataforma"
        subtitle="Todos los negocios de HiGestio: quién se registró, quién paga y quién está por vencer."
        action={
          <Button variant="ghost" onClick={reload} disabled={refrescando}>
            {refrescando ? 'Actualizando' : 'Actualizar'}
          </Button>
        }
      />

      <ProbarLaPasarela />

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div role="group" aria-label="Qué negocios mostrar" className="flex flex-wrap gap-1.5">
          {FILTROS.map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setFiltro(f.id)}
              aria-pressed={filtro === f.id}
              className={`inline-flex min-h-11 items-center gap-2 rounded-lg border px-3 text-sm font-medium transition-colors ${
                filtro === f.id
                  ? 'border-acento bg-acento/10 text-acento'
                  : 'border-linea bg-white text-gris hover:bg-bgsoft hover:text-tinta'
              }`}
            >
              {f.nombre}
              <span className="font-mono text-xs tabular-nums">{data === null ? '' : cuantos[f.id]}</span>
            </button>
          ))}
        </div>
        <Input
          className="w-full sm:ml-auto sm:w-72"
          placeholder="Buscar por nombre, dirección o correo"
          value={busqueda}
          onChange={(e) => setBusqueda(e.target.value)}
          aria-label="Buscar negocios"
        />
      </div>

      {loading && <EsqueletoDeTabla filas={6} columnas={5} />}
      {error !== null && <ErrorBox message={error} />}

      {data !== null &&
        (nuevos.length + resto.length === 0 ? (
          <EmptyState
            message={negocios.length === 0 ? 'Todavía no hay negocios' : 'Ningún negocio calza con eso'}
            hint={negocios.length === 0 ? undefined : 'Prueba con otro filtro o borra la búsqueda.'}
          />
        ) : (
          <Card sinBorde className="overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[980px] text-sm">
                <thead>
                  <tr className="border-b border-linea text-left text-xs font-medium text-gris">
                    <th className="px-4 py-2.5">Negocio</th>
                    <th className="px-4 py-2.5">Plan y estado</th>
                    <th className="px-4 py-2.5">Dueño</th>
                    <th className="px-4 py-2.5">Uso</th>
                    <th className="px-4 py-2.5">Alta</th>
                    <th className="px-4 py-2.5 text-right">Qué hacer</th>
                  </tr>
                </thead>
                <tbody>
                  {nuevos.length > 0 && <FilaDeGrupo titulo="Nuevos esta semana" cantidad={nuevos.length} />}
                  {nuevos.map((n) => (
                    <FilaDeNegocio key={n.id} negocio={n} abrir={abrir} ahora={ahora} />
                  ))}
                  {nuevos.length > 0 && resto.length > 0 && (
                    <FilaDeGrupo titulo="Los demás" cantidad={resto.length} />
                  )}
                  {resto.map((n) => (
                    <FilaDeNegocio key={n.id} negocio={n} abrir={abrir} ahora={ahora} />
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        ))}

      {data !== null && (
        <ResumenDeCertificaciones negocios={negocios} abrir={abrir('certificacion')} version={versionCertificaciones} />
      )}

      {/* Cerrar el diálogo lo desmonta: cada vez que se abre es un intento
          nuevo, con su propia referencia. */}
      {dialogo?.tipo === 'pago' && (
        <DialogoDePago
          key={dialogo.negocio.id}
          negocio={dialogo.negocio}
          precios={precios}
          montoInicial={dialogo.montoInicial}
          onClose={() => setDialogo(null)}
          onHecho={alTerminar}
        />
      )}
      {dialogo?.tipo === 'prueba' && (
        <DialogoDePrueba
          negocio={dialogo.negocio}
          onClose={() => setDialogo(null)}
          onHecho={alTerminar}
          onRegistrarPago={() => setDialogo({ tipo: 'pago', negocio: dialogo.negocio, montoInicial: 0 })}
        />
      )}
      {dialogo?.tipo === 'plan' && (
        <DialogoDePlan negocio={dialogo.negocio} precios={precios} onClose={() => setDialogo(null)} onHecho={alTerminar} />
      )}
      {dialogo?.tipo === 'certificacion' && (
        <DialogoDeCertificacion
          negocio={dialogo.negocio}
          onClose={() => {
            setDialogo(null)
            setVersionCertificaciones((n) => n + 1)
          }}
        />
      )}
      {dialogo?.tipo === 'clave' && <DialogoDeClaveDelDueno negocio={dialogo.negocio} onClose={() => setDialogo(null)} />}
      {dialogo?.tipo === 'adicionales' && (
        <DialogoDeAdicionales negocio={dialogo.negocio} onClose={() => setDialogo(null)} onHecho={alTerminar} />
      )}
      {(dialogo?.tipo === 'suspender' || dialogo?.tipo === 'reactivar') && (
        <DialogoDeSuspension
          negocio={dialogo.negocio}
          suspender={dialogo.tipo === 'suspender'}
          onClose={() => setDialogo(null)}
          onHecho={alTerminar}
        />
      )}
    </div>
  )
}

/**
 * PROBAR LA PASARELA ANTES DE QUE UN CLIENTE LO HAGA POR NOSOTROS.
 *
 * Es de solo lectura: el backend le pregunta a Flow algo inofensivo y contesta
 * si las llaves firman. No crea clientes, no crea planes y no cobra, y nunca
 * devuelve las llaves. Está acá arriba porque lo que se mira el día del
 * encendido es esto, antes de la lista.
 */
function ProbarLaPasarela() {
  const [resultado, setResultado] = useState<ComoQuedoLaPasarela | null>(null)
  const [probando, setProbando] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const probar = async () => {
    setProbando(true)
    setError(null)
    try {
      setResultado(await plataformaApi.probarPasarela())
    } catch (e) {
      setResultado(null)
      setError(e instanceof Error ? e.message : 'No pudimos probar la pasarela')
    } finally {
      setProbando(false)
    }
  }

  const salida = resultado === null ? null : comoSalioLaPrueba(resultado)
  return (
    <Card sinBorde className="mb-4 px-4 py-3">
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="ghost" onClick={() => void probar()} disabled={probando}>
          {probando ? 'Probando' : 'Probar la pasarela'}
        </Button>
        {salida === null && error === null && (
          <span className="text-xs text-gris">
            Le pregunta a Flow si las llaves firman. No cobra nada ni crea nada.
          </span>
        )}
        {salida !== null && (
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <Badge tone={salida.tono}>{salida.titulo}</Badge>
            </div>
            {salida.detalles.map((linea) => (
              <div key={linea} className="mt-0.5 text-xs text-gris">
                {linea}
              </div>
            ))}
          </div>
        )}
      </div>
      {error !== null && <ErrorBox message={error} />}
    </Card>
  )
}

function FilaDeGrupo({ titulo, cantidad }: { titulo: string; cantidad: number }) {
  return (
    <tr className="border-b border-linea bg-bgsoft">
      <td colSpan={6} className="px-4 py-1.5 text-xs font-semibold text-gris">
        {titulo} · <span className="font-mono tabular-nums">{cantidad}</span>
      </td>
    </tr>
  )
}

function FilaDeNegocio({
  negocio,
  abrir,
  ahora,
}: {
  negocio: NegocioDeLaPlataforma
  abrir: (tipo: TipoDeDialogo) => (negocio: NegocioDeLaPlataforma) => void
  ahora: Date
}) {
  const estado = estadoEnLaConsola(negocio)
  const cobro = cobroEnLaConsola(negocio, ahora)
  const acciones = accionesDeLaFila(negocio)
  const rubro = RUBROS.find((r) => r.codigo === negocio.rubro)?.nombre ?? negocio.rubro
  const tarjeta = negocio.suscripcion?.tarjeta
  return (
    <tr className="border-b border-linea align-top last:border-0">
      <td className="px-4 py-3">
        <div className="font-medium">{negocio.nombre || negocio.subdominio}</div>
        <div className="text-xs text-gris">
          {negocio.subdominio}.higestio.com{rubro ? ` · ${rubro}` : ''}
        </div>
      </td>
      <td className="px-4 py-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="font-medium">{nombreParaMostrar(negocio.plan)}</span>
          <Badge tone={estado.tono}>{estado.texto}</Badge>
        </div>
        {estado.detalle && <div className="mt-0.5 text-xs text-gris">{estado.detalle}</div>}
        {cobro.problema !== null && <div className="mt-0.5 text-xs font-medium text-alerta">{cobro.problema}</div>}
        {tarjeta && (
          <div className="text-xs text-gris">
            {tarjeta.marca} terminada en {tarjeta.ultimos4}
          </div>
        )}
        {cobro.ultimoCobro !== null && <div className="text-xs text-gris">{cobro.ultimoCobro}</div>}
      </td>
      <td className="px-4 py-3">
        {negocio.correoDueno ? (
          <>
            <div className="break-all text-xs text-tinta">{negocio.correoDueno}</div>
            <div className={`text-xs ${negocio.correoConfirmado ? 'text-ok' : 'text-alerta'}`}>
              {negocio.correoConfirmado ? 'Correo confirmado' : 'Correo sin confirmar'}
            </div>
          </>
        ) : (
          <span className="text-xs text-grisclaro">Sin correo</span>
        )}
      </td>
      <td className="px-4 py-3 text-xs text-gris">
        <div>
          <span className="font-mono tabular-nums text-tinta">{negocio.productos}</span>{' '}
          {negocio.productos === 1 ? 'producto' : 'productos'} ·{' '}
          <span className="font-mono tabular-nums text-tinta">{negocio.ventas}</span>{' '}
          {negocio.ventas === 1 ? 'venta' : 'ventas'}
        </div>
        <div>{negocio.ultimaVenta ? `Última venta el ${fecha(negocio.ultimaVenta)}` : 'Sin ventas todavía'}</div>
      </td>
      <td className="whitespace-nowrap px-4 py-3 text-xs text-gris">{fecha(negocio.creadoEl)}</td>
      <td className="px-4 py-3">
        <div className="flex flex-wrap justify-end gap-1.5">
          <AccionDeFila tono="acento" onClick={() => abrir('pago')(negocio)}>
            Registrar pago
          </AccionDeFila>
          {acciones.extenderPrueba && (
            <AccionDeFila onClick={() => abrir('prueba')(negocio)}>Extender prueba</AccionDeFila>
          )}
          <AccionDeFila onClick={() => abrir('plan')(negocio)}>Cambiar plan</AccionDeFila>
          <AccionDeFila onClick={() => abrir('adicionales')(negocio)}>Adicionales</AccionDeFila>
          <AccionDeFila onClick={() => abrir('certificacion')(negocio)}>Certificación SII</AccionDeFila>
          <AccionDeFila onClick={() => abrir('clave')(negocio)}>Reponer clave</AccionDeFila>
          {acciones.suspender && (
            <AccionDeFila tono="peligro" onClick={() => abrir('suspender')(negocio)}>
              Suspender
            </AccionDeFila>
          )}
          {acciones.reactivar && (
            <AccionDeFila onClick={() => abrir('reactivar')(negocio)}>Reactivar</AccionDeFila>
          )}
        </div>
      </td>
    </tr>
  )
}

/** Lo común de los diálogos: el error adentro, y los dos botones abajo. */
function PieDelDialogo({
  error,
  onClose,
  children,
}: {
  error: string | null
  onClose: () => void
  children: ReactNode
}) {
  return (
    <>
      {error !== null && <ErrorBox message={error} />}
      <div className="flex flex-wrap justify-end gap-2 pt-1">
        <Button variant="ghost" onClick={onClose}>
          Cancelar
        </Button>
        {children}
      </div>
    </>
  )
}

/** Cómo se ve un campo que ya no se puede tocar: apagado, pero legible. */
const CAMPO_BLOQUEADO = 'disabled:cursor-not-allowed disabled:bg-bgsoft disabled:text-gris'

/** Registrar un pago que llegó por fuera de la tarjeta (O4-RF4). */
function DialogoDePago({
  negocio,
  precios,
  montoInicial,
  onClose,
  onHecho,
}: {
  negocio: NegocioDeLaPlataforma
  precios: MiPlan['precios']
  /** El monto con que arranca, en vez del precio por los meses (hoy, $0 para dar días). */
  montoInicial?: number
  onClose: () => void
  onHecho: () => void
}) {
  // Arranca siempre con el plan que se vende: el selector nunca ofrece el que
  // ya no está, aunque el negocio haya quedado en él.
  const inicial = PLAN_UNICO
  const [plan, setPlan] = useState<PlanEnVenta>(inicial)
  const [meses, setMeses] = useState('1')
  const [monto, setMonto] = useState(() => (montoInicial !== undefined ? String(montoInicial) : montoPropuesto(inicial, '1')))
  /** Si el monto se escribió a mano (o llegó dado), cambiar el plan o los meses ya no lo pisa. */
  const [montoAMano, setMontoAMano] = useState(montoInicial !== undefined)
  const [medio, setMedio] = useState<MedioDePagoManual>('transferencia')
  const [nota, setNota] = useState('')
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  /**
   * EL INTENTO NACE AL ABRIR EL DIÁLOGO, no en cada clic: el doble clic y el
   * reintento después de un error mandan la misma referencia, y el backend
   * anota un solo pago. Ver `nuevoIntentoDePago`.
   */
  const [intento] = useState(() => nuevoIntentoDePago())
  /** Frena el segundo clic antes de que el botón alcance a apagarse. */
  const enVuelo = useRef(false)
  /**
   * DESDE EL PRIMER ENVÍO, LOS CAMPOS NO SE TOCAN. Si el envío falló, pudo haber
   * llegado igual: el reintento tiene que ser el mismo pago (el intento ya lo
   * garantiza), y la pantalla no puede mostrar datos distintos de los que se
   * mandaron. Para cambiar algo se cierra y se abre de nuevo.
   */
  const [bloqueado, setBloqueado] = useState(false)

  const cuantosMeses = Number(meses)
  const cuanto = Number(monto)
  // 36 meses es el tope del backend. $0 vale: son días de cortesía, pero el
  // campo vacío no, para que un $0 sea siempre escrito a propósito.
  const valido = Number.isInteger(cuantosMeses) && cuantosMeses >= 1 && cuantosMeses <= 36 && monto !== ''

  /** El precio por los meses, o vacío si el precio no se sabe: nunca un $0 que nadie escribió. */
  function montoPropuesto(codigo: PlanEnVenta, cuantos: string): string {
    const precio = precioDelPlan(precios, codigo)
    return precio === null ? '' : String(montoSugerido(precio, Number(cuantos)))
  }

  function sugerir(nuevoPlan: PlanEnVenta, nuevosMeses: string) {
    if (!montoAMano) setMonto(montoPropuesto(nuevoPlan, nuevosMeses))
  }

  async function registrar() {
    if (enVuelo.current) return
    enVuelo.current = true
    setBloqueado(true)
    setGuardando(true)
    setError(null)
    try {
      const respuesta = await intento.registrar(negocio.id, {
        plan,
        meses: cuantosMeses,
        monto: cuanto,
        medio,
        ...(nota.trim() !== '' ? { nota: nota.trim() } : {}),
      })
      toast(mensajeDelPago(respuesta, negocio.nombre, plan))
      onHecho()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo registrar el pago')
    } finally {
      enVuelo.current = false
      setGuardando(false)
    }
  }

  return (
    <Modal open onClose={onClose} title={`Registrar un pago de ${negocio.nombre}`}>
      <div className="space-y-3">
        <p className="text-xs leading-relaxed text-gris">
          Corre la fecha de pago los meses que pongas, desde hoy o desde lo que ya tenía pagado si es más
          adelante, y deja el negocio activo en ese plan. Queda anotado quién lo registró.
        </p>
        {lineaDelPlanQueNoSeVende(negocio) !== null && (
          <p className="text-xs font-medium text-tinta">{lineaDelPlanQueNoSeVende(negocio)}</p>
        )}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Plan">
            <Select
              value={plan}
              disabled={bloqueado}
              className={CAMPO_BLOQUEADO}
              onChange={(e) => {
                const nuevo = e.target.value as PlanEnVenta
                setPlan(nuevo)
                sugerir(nuevo, meses)
              }}
            >
              {opcionesDePlan(precios).map((opcion) => (
                <option key={opcion.codigo} value={opcion.codigo}>
                  {opcion.texto}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Meses">
            <Input
              type="number"
              inputMode="numeric"
              min={1}
              max={36}
              value={meses}
              disabled={bloqueado}
              className={CAMPO_BLOQUEADO}
              onChange={(e) => {
                setMeses(e.target.value)
                sugerir(plan, e.target.value)
              }}
            />
          </Field>
        </div>
        <Field label="Monto recibido">
          <CampoPesos
            value={monto}
            disabled={bloqueado}
            className={CAMPO_BLOQUEADO}
            onChange={(digitos) => {
              setMonto(digitos)
              setMontoAMano(true)
            }}
          />
          {!bloqueado && (
            <span className="mt-1 block text-xs text-grisclaro">
              {monto === '0'
                ? 'Un pago de $0 da los meses sin cobrar. Deja en la nota por qué, para que se entienda después.'
                : 'Para dar días sin cobrar, pon $0.'}
            </span>
          )}
        </Field>
        <Field label="Medio">
          <Select
            value={medio}
            disabled={bloqueado}
            className={CAMPO_BLOQUEADO}
            onChange={(e) => setMedio(e.target.value as MedioDePagoManual)}
          >
            <option value="transferencia">Transferencia</option>
            <option value="efectivo">Efectivo</option>
            <option value="otro">Otro</option>
          </Select>
        </Field>
        <Field label="Nota, si hace falta">
          <Input
            value={nota}
            disabled={bloqueado}
            className={CAMPO_BLOQUEADO}
            onChange={(e) => setNota(e.target.value)}
            placeholder="Número de la transferencia, un descuento, lo que sirva después"
          />
        </Field>
        {bloqueado && (
          <p className="text-xs text-gris">
            Este pago ya se envió con estos datos: para cambiar algo, cierra el diálogo y ábrelo de nuevo.
          </p>
        )}
        <PieDelDialogo error={error} onClose={onClose}>
          <Button onClick={() => void registrar()} disabled={!valido || guardando}>
            {guardando
              ? 'Registrando'
              : bloqueado
                ? 'Intentar de nuevo'
                : `Registrar ${resumenDelPago(plan, cuantosMeses, cuanto)}`}
          </Button>
        </PieDelDialogo>
      </div>
    </Modal>
  )
}

/** Extender la prueba (O4-RF5). */
function DialogoDePrueba({
  negocio,
  onClose,
  onHecho,
  onRegistrarPago,
}: {
  negocio: NegocioDeLaPlataforma
  onClose: () => void
  onHecho: () => void
  /** Cuando la prueba no se extiende, sus días se dan con un pago: abre ese diálogo en $0. */
  onRegistrarPago: () => void
}) {
  const [dias, setDias] = useState('7')
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  /** El backend dijo 409 PRUEBA_NO_SE_EXTIENDE: se explica cómo darle días. */
  const [noSeExtiende, setNoSeExtiende] = useState<{ texto: string; ofrecerPago: boolean } | null>(null)
  const cuantos = Number(dias)
  // De 1 a 365, como el backend.
  const valido = Number.isInteger(cuantos) && cuantos >= 1 && cuantos <= 365

  async function extender() {
    setGuardando(true)
    setError(null)
    try {
      const respuesta = await plataformaApi.extenderPrueba(negocio.id, cuantos)
      const hasta = respuesta?.pruebaHasta ? `, hasta el ${fecha(respuesta.pruebaHasta)}` : ''
      toast(`La prueba de ${negocio.nombre} se extendió ${cuantos === 1 ? '1 día' : `${cuantos} días`}${hasta}`)
      onHecho()
    } catch (e) {
      const mensaje = e instanceof Error ? e.message : 'No se pudo extender la prueba'
      if (detalleDelError(e).codigo === PRUEBA_NO_SE_EXTIENDE) setNoSeExtiende(pruebaQueNoSeExtiende(negocio, mensaje))
      else setError(mensaje)
    } finally {
      setGuardando(false)
    }
  }

  return (
    <Modal open onClose={onClose} title={`Extender la prueba de ${negocio.nombre}`}>
      <div className="space-y-3">
        <p className="text-xs leading-relaxed text-gris">
          Suma los días desde hoy, o desde el fin de la prueba si es más adelante
          {negocio.pruebaHasta ? ` (fin de la prueba: ${fecha(negocio.pruebaHasta)})` : ''}. Si quedó en modo
          consulta por la prueba, vuelve a poder vender.
        </p>
        <div role="group" aria-label="Días rápidos" className="flex flex-wrap gap-1.5">
          {['7', '14', '30'].map((d) => (
            <button
              key={d}
              type="button"
              onClick={() => setDias(d)}
              aria-pressed={dias === d}
              className={`min-h-11 rounded-lg border px-4 text-sm font-medium transition-colors ${
                dias === d ? 'border-acento bg-acento/10 text-acento' : 'border-linea text-gris hover:bg-bgsoft hover:text-tinta'
              }`}
            >
              {d} días
            </button>
          ))}
        </div>
        <Field label="Días">
          <Input type="number" inputMode="numeric" min={1} max={365} value={dias} onChange={(e) => setDias(e.target.value)} />
        </Field>
        {noSeExtiende !== null && (
          <div role="alert" className="rounded-lg border border-alertalinea bg-alertabg p-3 text-sm leading-relaxed text-tinta">
            <p>{noSeExtiende.texto}</p>
            {noSeExtiende.ofrecerPago && (
              <Button className="mt-2" onClick={onRegistrarPago}>
                Registrar un pago de $0
              </Button>
            )}
          </div>
        )}
        <PieDelDialogo error={error} onClose={onClose}>
          <Button onClick={() => void extender()} disabled={!valido || guardando || noSeExtiende !== null}>
            {guardando ? 'Extendiendo' : `Extender ${valido ? (cuantos === 1 ? '1 día' : `${cuantos} días`) : ''}`}
          </Button>
        </PieDelDialogo>
      </div>
    </Modal>
  )
}

/** Cambiar el plan sin registrar un pago (O4-RF7). */
function DialogoDePlan({
  negocio,
  precios,
  onClose,
  onHecho,
}: {
  negocio: NegocioDeLaPlataforma
  precios: MiPlan['precios']
  onClose: () => void
  onHecho: () => void
}) {
  const [plan, setPlan] = useState<PlanEnVenta>(PLAN_UNICO)
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function cambiar() {
    setGuardando(true)
    setError(null)
    try {
      await plataformaApi.cambiarPlan(negocio.id, plan)
      toast(`${negocio.nombre} quedó en el plan ${NOMBRE_DEL_PLAN[plan]}`)
      onHecho()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo cambiar el plan')
    } finally {
      setGuardando(false)
    }
  }

  return (
    <Modal open onClose={onClose} title={`Cambiar el plan de ${negocio.nombre}`}>
      <div className="space-y-3">
        <p className="text-xs leading-relaxed text-gris">
          Hoy está en el plan {nombreParaMostrar(negocio.plan)}. Cambiarlo no registra un pago ni mueve sus
          fechas.
        </p>
        <Field label="Plan">
          <Select value={plan} onChange={(e) => setPlan(e.target.value as PlanEnVenta)}>
            {opcionesDePlan(precios).map((opcion) => (
              <option key={opcion.codigo} value={opcion.codigo}>
                {opcion.texto}
              </option>
            ))}
          </Select>
        </Field>
        <PieDelDialogo error={error} onClose={onClose}>
          <Button onClick={() => void cambiar()} disabled={plan === negocio.plan || guardando}>
            {guardando ? 'Cambiando' : `Cambiar al plan ${NOMBRE_DEL_PLAN[plan]}`}
          </Button>
        </PieDelDialogo>
      </div>
    </Modal>
  )
}

/** Suspender y reactivar (O4-RF6). */
function DialogoDeSuspension({
  negocio,
  suspender,
  onClose,
  onHecho,
}: {
  negocio: NegocioDeLaPlataforma
  suspender: boolean
  onClose: () => void
  onHecho: () => void
}) {
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function confirmar() {
    setGuardando(true)
    setError(null)
    try {
      if (suspender) await plataformaApi.suspender(negocio.id)
      else await plataformaApi.reactivar(negocio.id)
      toast(suspender ? `${negocio.nombre} quedó suspendido` : `${negocio.nombre} quedó reactivado`)
      onHecho()
    } catch (e) {
      setError(e instanceof Error ? e.message : suspender ? 'No se pudo suspender' : 'No se pudo reactivar')
    } finally {
      setGuardando(false)
    }
  }

  return (
    <Modal open onClose={onClose} title={suspender ? `Suspender ${negocio.nombre}` : `Reactivar ${negocio.nombre}`}>
      <div className="space-y-3">
        <p className="text-sm leading-relaxed">
          {suspender
            ? 'El negocio va a poder entrar, mirar y bajar todo, pero no vender ni hacer cambios hasta que lo reactives. Lo que ya vendió sigue llegando al SII.'
            : 'El negocio vuelve a poder vender, según su plan y sus fechas.'}
        </p>
        <PieDelDialogo error={error} onClose={onClose}>
          <Button variant={suspender ? 'danger' : 'primary'} onClick={() => void confirmar()} disabled={guardando}>
            {guardando ? (suspender ? 'Suspendiendo' : 'Reactivando') : suspender ? 'Suspender' : 'Reactivar'}
          </Button>
        </PieDelDialogo>
      </div>
    </Modal>
  )
}
