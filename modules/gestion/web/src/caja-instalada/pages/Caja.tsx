import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
  cajaApi,
  cajaPreferida,
  type Arqueo,
  type CajaAbierta,
  type CierreDelHistorial,
  type Cuenta,
  type MovimientoCuenta,
} from '../../api/caja'
import { ventasApi } from '../../api/ventas'
import { SacarPlata } from '../../components/SacarPlata'
import { Button, Modal } from '../../components/ui'
import { capturar } from '../../lib/analitica'
import { abrirContando, claveDeApertura, ultimoCierreCerrado } from '../../lib/apertura-de-caja'
import { useAuth } from '../../lib/auth'
import { montoEscritoAlAbrir, veLoQueDeberiaHaber } from '../../lib/caja-a-ciegas'
import { desdeCuando, montoEscrito, montoSugeridoAlAbrir } from '../../lib/caja-simple'
import { mensajeAlAbrir } from '../../lib/diferencia-al-abrir'
import { seLlevoAlCerrar } from '../../lib/lo-que-dejas-para-manana'
import { ESTADOS_VIGENTES } from '../../lib/estado-venta'
import { clp, hora } from '../../lib/format'
import { puedeVerLaRuta } from '../../lib/permisos'
import { toast } from '../../lib/toast'
import { useFetch } from '../../lib/useFetch'
import { useRefrescar } from '../../lib/useRefrescar'
import { Icono } from '../components/iconos'
import { cuentaDelCajon, vendidoPorMedio } from '../lib/caja'
import { useColaDeVentas } from '../lib/cola-de-la-caja'
import { revisarLosFolios, useFoliosDeLaCaja } from '../lib/folios-de-la-caja'
import { lineaDeLosFolios } from '../lib/folios-propios'
import { codigoDeLaCaja } from '../../lib/cajas-instaladas'
import { tokens } from '../../api/client'
import { dispositivoDeLaCaja } from '../lib/dispositivo'
import { useContextoDeLaCaja } from '../lib/contexto'
import { anotarLoUltimo, loUltimo } from '../lib/lo-ultimo'
import { AVISO_ABRIR_SIN_INTERNET, AVISO_CAJA_SIN_INTERNET, loQueFaltaParaCerrar } from '../lib/sin-internet'

/**
 * CAJA (K2 del diseño): la cuenta del cajón a la izquierda y lo vendido en el
 * turno a la derecha, con sacar plata, poner plata y cerrar.
 *
 * El cajero cuenta a ciegas (ver `lib/caja-a-ciegas`): quien no administra no
 * ve lo que debería haber ni las ventas en efectivo; lo ve al cerrar.
 */
export function Caja() {
  const { user, config } = useAuth()
  if (!puedeVerLaRuta(user, '/caja', config?.modulosActivos)) {
    return (
      <Centro>
        <div className="text-lg font-semibold">La caja no está a tu cargo</div>
        <p className="mt-2 text-sm leading-relaxed text-gris">
          Para abrirla, sacar plata o cerrarla hace falta el permiso de Caja. Pídeselo a quien administra.
        </p>
      </Centro>
    )
  }
  return <LaCaja />
}

function LaCaja() {
  const { user, config } = useAuth()
  const { enLinea } = useContextoDeLaCaja()
  const cola = useColaDeVentas()
  const folios = useFoliosDeLaCaja()
  const emiteConSii = (config?.modulosActivos ?? []).includes('fiscal')
  const navegar = useNavigate()
  const aCiegas = !veLoQueDeberiaHaber(user)
  // SIN INTERNET, LO ÚLTIMO QUE SE SUPO (`lib/lo-ultimo`): la caja sigue
  // diciendo si está abierta y cómo iba, y lo dice arriba en ámbar.
  const cuentasQ = useFetch<Cuenta[]>(() => loUltimo('cuentas', () => cajaApi.cuentas()))
  const caja = useMemo(() => cajaPreferida(cuentasQ.data ?? []), [cuentasQ.data])
  const turnoQ = useFetch<CajaAbierta | null>(
    () =>
      loUltimo('turno', () => cajaApi.turnoDelLocal()).then((t) => {
        // Lo que sabe Caja también le sirve a Vender sin internet.
        if (navigator.onLine) anotarLoUltimo('hay-turno', t !== null)
        return t
      }),
    [caja?.id],
  )
  const turno = turnoQ.data ?? null
  const cuentaDelTurnoId = turno?.cuentaId ?? caja?.id ?? null
  const arqueoQ = useFetch<Arqueo | null>(
    () => (turno ? loUltimo(`arqueo:${turno.id}`, () => cajaApi.arqueo(turno.id)) : Promise.resolve(null)),
    [turno?.id],
  )
  const movimientosQ = useFetch<MovimientoCuenta[]>(
    () =>
      cuentaDelTurnoId && turno
        ? loUltimo(`movimientos:${turno.id}`, () => cajaApi.movimientos(cuentaDelTurnoId, turno.fecha))
        : Promise.resolve([]),
    [cuentaDelTurnoId, turno?.fecha],
  )
  const cierresQ = useFetch<CierreDelHistorial[]>(
    () => (caja ? loUltimo('cierres', () => cajaApi.historial(caja.id, 2)) : Promise.resolve([])),
    [caja?.id],
  )
  // Con la caja cerrada, lo anotado después del último cierre: ahí está lo que
  // se llevó al cerrar, y al abrir se propone lo que quedó y no lo contado.
  const ultimoCerrado = ultimoCierreCerrado(cierresQ.data ?? [])
  const despuesDelCierreQ = useFetch<MovimientoCuenta[]>(
    () =>
      caja && !turno && ultimoCerrado?.cerradoEn ? cajaApi.movimientos(caja.id, ultimoCerrado.cerradoEn) : Promise.resolve([]),
    [caja?.id, turno?.id, ultimoCerrado?.id],
  )
  // Cuántas ventas y cuánto en el turno, y lo fiado, que no pasa por la caja.
  const vendidoQ = useFetch(
    () =>
      turno
        ? loUltimo(`vendido:${turno.id}`, () => ventasApi.resumen({ desde: turno.fecha, estado: [...ESTADOS_VIGENTES] })).catch(() => null)
        : Promise.resolve(null),
    [turno?.fecha],
  )
  const fiadoQ = useFetch(
    () =>
      turno && !aCiegas
        ? loUltimo(`fiado:${turno.id}`, () =>
            ventasApi.resumen({ desde: turno.fecha, estado: [...ESTADOS_VIGENTES], medioPago: 'fiado' }),
          ).catch(() => null)
        : Promise.resolve(null),
    [turno?.fecha, aCiegas],
  )
  const faltaParaCerrar = loQueFaltaParaCerrar({ enLinea, porSubir: cola.porSubir, conProblema: cola.conProblema })

  const [sacando, setSacando] = useState(false)
  const [poniendo, setPoniendo] = useState(false)

  function refrescar() {
    cuentasQ.reload()
    turnoQ.reload()
    arqueoQ.reload()
    movimientosQ.reload()
    cierresQ.reload()
    vendidoQ.reload()
    fiadoQ.reload()
  }
  // Si la caja se abre o se cierra en otro equipo, esta pantalla se entera sola.
  useRefrescar(refrescar, { activo: !(sacando || poniendo) })

  const cargando = cuentasQ.loading || turnoQ.loading
  const arqueo = arqueoQ.data ?? null
  const delTurno = turno ? (cierresQ.data ?? []).find((c) => c.id === turno.id) : undefined
  const abrioPor = delTurno?.abrioPor ?? null

  if (cargando) return <Centro><p className="text-[15px] text-grisclaro">Mirando la caja</p></Centro>
  // Si no se sabe, se dice que no se sabe: "cerrada" con un turno abierto del otro lado es peor.
  if (cuentasQ.error || turnoQ.error) {
    return (
      <Centro>
        <div className="text-lg font-semibold">No pudimos saber cómo está la caja</div>
        <p className="mt-2 text-sm text-gris">{cuentasQ.error ?? turnoQ.error}</p>
        <Button className="mt-4" variant="ghost" onClick={refrescar}>
          Reintentar
        </Button>
      </Centro>
    )
  }
  if (!caja && !turno) {
    return (
      <Centro>
        <div className="text-lg font-semibold">Todavía no tienes una caja</div>
        <p className="mt-2 text-sm leading-relaxed text-gris">Créala una vez en el sistema, en Caja, y desde acá la abres y la cierras cada día.</p>
        <Link to="/caja" className="mt-4 inline-flex min-h-11 items-center rounded-lg bg-acento px-5 text-sm font-semibold text-white">
          Ir a Caja en el sistema
        </Link>
      </Centro>
    )
  }
  if (!turno) {
    return (
      <CajaCerrada
        cajaId={(caja as Cuenta).id}
        sugerido={montoSugeridoAlAbrir(ultimoCerrado, seLlevoAlCerrar(ultimoCerrado, despuesDelCierreQ.data ?? []))}
        enLinea={enLinea}
        aCiegas={aCiegas}
        onAbierta={() => {
          refrescar()
          // Al abrir el turno se mira si la caja tiene folios para la tarde, por si se corta internet.
          void revisarLosFolios()
        }}
      />
    )
  }

  const desde = desdeCuando(turno.fecha)
  const cajon = arqueo
    ? cuentaDelCajon({ saldoInicial: arqueo.saldoInicial, enCajon: arqueo.enCajon, movimientos: movimientosQ.data ?? [], desde: turno.fecha })
    : null
  // El efectivo del arqueo es lo que debería haber en el cajón, con lo que se
  // abrió adentro: rotulado "vendido" decía $80.000 recién abierta la caja.
  // Lo vendido en efectivo es el de la cuenta del cajón.
  const porMedio = arqueo
    ? vendidoPorMedio([
        ...arqueo.porMedio.filter((m) => m.medio !== 'efectivo').map((m) => ({ medio: m.medio, monto: m.esperado })),
        { medio: 'efectivo', monto: cajon?.ventasEnEfectivo ?? 0 },
        { medio: 'fiado', monto: fiadoQ.data?.monto ?? 0 },
      ])
    : []
  const vendido = vendidoQ.data

  return (
    <main className="flex min-h-0 flex-1 flex-col gap-4 bg-bgsoft px-7 py-5">
      {!enLinea && (
        <div className="flex items-center gap-2 rounded-xl border border-alertalinea bg-alertabg px-5 py-3 text-sm text-alerta">
          <Icono nombre="sinnube" tam={16} />
          {AVISO_CAJA_SIN_INTERNET}
        </div>
      )}
      {desde.seOlvidoDeCerrar && (
        <div className="rounded-xl border border-alertalinea bg-alertabg px-5 py-3 text-sm text-alerta">
          <span className="font-semibold">La caja está abierta desde {desde.texto}.</span> No se cerró al terminar ese día: ciérrala
          contando toda la plata del cajón y vuelve a abrirla.
        </div>
      )}
      <div className="flex min-h-0 flex-1 gap-4">
        <section className="flex w-[520px] shrink-0 flex-col overflow-y-auto rounded-xl border border-linea bg-white px-7 py-[26px]">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-base font-semibold">La cuenta del cajón</h2>
            <span className="rounded-lg bg-okbg px-3 py-1.5 text-sm font-semibold text-ok">
              Abierta desde las {hora(turno.fecha)}
              {abrioPor ? ` · ${abrioPor}` : ''}
            </span>
          </div>
          {arqueoQ.error ? (
            <div className="mt-4 text-sm text-error">
              No se pudo calcular la cuenta del cajón: {arqueoQ.error}{' '}
              <button type="button" className="min-h-11 font-semibold text-acento" onClick={arqueoQ.reload}>
                Reintentar
              </button>
            </div>
          ) : cajon === null ? (
            <p className="mt-4 text-sm text-grisclaro">Calculando</p>
          ) : (
            <>
              <div className="mt-2">
                <RenglonDelCajon signo="" titulo="Al abrir" detalle={`${hora(turno.fecha)}${abrioPor ? ` · contó ${abrioPor}` : ''}`}>
                  {clp(cajon.alAbrir)}
                </RenglonDelCajon>
                <RenglonDelCajon signo="+" titulo="Ventas en efectivo" detalle="Lo que pagaron en efectivo en el turno">
                  {cajon.ventasEnEfectivo === null ? <LoVesAlCerrar /> : clp(cajon.ventasEnEfectivo)}
                </RenglonDelCajon>
                {cajon.aMano.map((m) => (
                  <RenglonDelCajon key={m.id} signo={m.signo === '-' ? '−' : '+'} titulo={m.titulo} detalle={m.detalle} rojo={m.signo === '-'}>
                    {clp(m.monto)}
                  </RenglonDelCajon>
                ))}
              </div>
              <div className="flex items-baseline justify-between gap-4 pt-4">
                <span className="text-[17px] font-semibold">Debe haber</span>
                {cajon.debeHaber === null ? (
                  <span className="text-right text-[17px] text-gris">Lo ves al cerrar</span>
                ) : (
                  <span className="font-mono text-5xl font-semibold tracking-[-0.03em]">{clp(cajon.debeHaber)}</span>
                )}
              </div>
            </>
          )}
          <div className="min-h-6 flex-1" />
          <div className="flex flex-wrap gap-2">
            {/* Sacar y poner plata son movimientos que anota el servidor: sin internet, no. */}
            <BotonDeCaja onClick={() => setSacando(true)} disabled={!arqueo || !enLinea}>
              Sacar plata
            </BotonDeCaja>
            <BotonDeCaja onClick={() => setPoniendo(true)} disabled={!enLinea}>
              Poner plata
            </BotonDeCaja>
            <BotonDeCaja primario onClick={() => navegar('/caja-instalada/cerrar')} disabled={faltaParaCerrar !== null}>
              Cerrar la caja
            </BotonDeCaja>
          </div>
          {faltaParaCerrar !== null && <p className="mt-2.5 text-sm text-alerta">{faltaParaCerrar}</p>}
          {/* Cuántas boletas de verdad puede imprimir esta caja si se corta internet. */}
          {/* Con el código de la caja: es el que se ve en Configuración para anular sus folios si se pierde. */}
          {emiteConSii && folios.cargada && (
            <p className="mt-2.5 text-[13px] text-gris">
              {lineaDeLosFolios(folios.libres)}
              {codigoDeEstaCaja()}
            </p>
          )}
        </section>

        <section className="min-w-0 flex-1 overflow-y-auto rounded-xl border border-linea bg-white px-7 py-[26px]">
          <div className="flex items-baseline justify-between gap-3">
            <h2 className="text-base font-semibold">Lo vendido en el turno</h2>
            {vendido && (
              <span className="text-sm text-gris">
                {vendido.cantidad === 1 ? '1 venta' : `${vendido.cantidad} ventas`}
                {!aCiegas && (
                  <>
                    {' · '}
                    <span className="font-mono">{clp(vendido.monto)}</span>
                  </>
                )}
              </span>
            )}
          </div>
          {aCiegas ? (
            <p className="mt-4 max-w-md text-[15px] leading-relaxed text-gris">
              Lo que entró por cada medio lo ves al cerrar la caja, después de contar. Así la cuenta del cajón es honesta.
            </p>
          ) : (
            <>
              <div className="mt-2.5">
                {porMedio.map((m) => (
                  <div key={m.medio} className="grid h-[52px] grid-cols-[120px_minmax(0,1fr)_120px] items-center gap-4 border-b border-linea">
                    <span className="text-[15px] font-medium">{m.nombre}</span>
                    <div className="h-2 rounded bg-bgsoft">
                      <div className={`h-2 rounded ${m.medio === 'fiado' ? 'bg-gris/35' : 'bg-tinta'}`} style={{ width: `${m.largo}%` }} />
                    </div>
                    <span className="text-right font-mono text-base font-semibold">{clp(m.monto)}</span>
                  </div>
                ))}
              </div>
              <p className="mt-3.5 text-[13px] text-grisclaro">Solo el efectivo entra al cajón. El fiado queda en la cuenta de cada cliente.</p>
            </>
          )}
        </section>
      </div>

      {sacando && cuentaDelTurnoId && arqueo && (
        <SacarPlata
          caja={{ id: cuentaDelTurnoId, nombre: caja?.nombre ?? turno.cuentaNombre }}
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
      {poniendo && cuentaDelTurnoId && (
        <PonerPlata
          cuentaId={cuentaDelTurnoId}
          onClose={() => setPoniendo(false)}
          onListo={() => {
            setPoniendo(false)
            refrescar()
          }}
        />
      )}
    </main>
  )
}

function Centro({ children }: { children: ReactNode }) {
  return (
    <main className="grid min-h-0 flex-1 place-items-center bg-bgsoft px-7">
      <div className="max-w-md text-center">{children}</div>
    </main>
  )
}

function LoVesAlCerrar() {
  return <span className="font-sans text-[15px] font-normal text-gris">Lo ves al cerrar</span>
}

function RenglonDelCajon({
  signo,
  titulo,
  detalle,
  rojo = false,
  children,
}: {
  signo: string
  titulo: string
  detalle: string
  rojo?: boolean
  children: ReactNode
}) {
  return (
    <div className="grid grid-cols-[24px_minmax(0,1fr)_150px] items-baseline gap-2.5 border-b border-linea py-3">
      <span className="font-mono text-lg text-grisclaro">{signo}</span>
      <div className="min-w-0">
        <div className="text-[15px] font-semibold">{titulo}</div>
        <div className="truncate text-[13px] text-grisclaro">{detalle}</div>
      </div>
      <span className={`text-right font-mono text-lg font-medium ${rojo ? 'text-error' : ''}`}>{children}</span>
    </div>
  )
}

function BotonDeCaja({
  children,
  onClick,
  primario = false,
  disabled = false,
}: {
  children: string
  onClick: () => void
  primario?: boolean
  disabled?: boolean
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`h-[52px] rounded-[10px] px-[18px] text-[15px] font-semibold disabled:opacity-50 ${
        primario ? 'bg-acento text-white hover:brightness-110' : 'border border-linea bg-white text-tinta hover:bg-bgsoft'
      }`}
    >
      {children}
    </button>
  )
}

/**
 * LA CAJA ESTÁ CERRADA: se abre contando la plata del cajón. La diferencia con
 * lo que quedó anotado al cerrar la anota el servidor como ajuste al abrir.
 */
function CajaCerrada({
  cajaId,
  sugerido,
  enLinea,
  aCiegas = false,
  onAbierta,
}: {
  cajaId: string
  sugerido: number | null
  enLinea: boolean
  /**
   * Quien abre no es administrador (hallazgo B de la revisión del 30-11): el
   * campo llega vacío, no se le dice lo que se contó al cerrar ni la
   * diferencia al abrir. Igual que en Caja y en la caja simple.
   */
  aCiegas?: boolean
  onAbierta: () => void
}) {
  const [texto, setTexto] = useState(() => montoEscritoAlAbrir(sugerido, aCiegas))
  const [abriendo, setAbriendo] = useState(false)
  // El último cierre puede llegar después que la pantalla: si todavía no se
  // escribió nada, se propone lo contado entonces (solo al administrador).
  const escrito = useRef(false)
  useEffect(() => {
    if (!escrito.current && sugerido !== null) setTexto(montoEscritoAlAbrir(sugerido, aCiegas))
  }, [sugerido, aCiegas])
  // La clave vive lo que vive la pantalla: un reintento no duplica el ajuste.
  const [clave] = useState(() => claveDeApertura(cajaId))
  const monto = montoEscrito(texto)

  async function abrir(e: FormEvent) {
    e.preventDefault()
    if (abriendo || monto === null || !navigator.onLine) return
    setAbriendo(true)
    try {
      // Si otro equipo la abrió recién, no se abre encima.
      if (await cajaApi.turnoDelLocal()) {
        toast('La caja ya estaba abierta (quizás desde otro equipo).', 'error')
        onAbierta()
        return
      }
      const { saldoAlAbrir, ajuste } = await abrirContando(cajaApi, cajaId, monto, clave)
      // Vender se entera aunque después se corte internet: la caja quedó abierta.
      anotarLoUltimo('hay-turno', true)
      capturar('caja_abierta', { caja: 'instalada', diferencia: ajuste === 0 ? 'igual' : ajuste > 0 ? 'sobra' : 'falta' })
      const aviso = mensajeAlAbrir({ contado: monto, anotado: monto - ajuste, saldoAlAbrir, aCiegas })
      toast(aviso.texto, aviso.tono)
      onAbierta()
    } catch (err) {
      toast(err instanceof Error ? err.message : 'No se pudo abrir la caja', 'error')
    } finally {
      setAbriendo(false)
    }
  }

  return (
    <Centro>
      <form onSubmit={abrir} className="w-[420px] rounded-xl border border-linea bg-white px-7 py-[26px] text-left">
        <div className="text-xl font-semibold">La caja está cerrada</div>
        <p className="mt-1.5 text-[15px] leading-relaxed text-gris">Cuenta la plata que hay en el cajón y ábrela con ese monto.</p>
        <label htmlFor="al-abrir" className="mt-5 block text-sm font-semibold text-gris">
          ¿Con cuánta plata partes?
        </label>
        <input
          id="al-abrir"
          autoFocus
          inputMode="numeric"
          value={monto === null ? '' : clp(monto)}
          onChange={(e) => {
            escrito.current = true
            setTexto(e.target.value)
          }}
          onFocus={(e) => e.currentTarget.select()}
          className="mt-2 h-14 w-full rounded-[10px] border-[1.5px] border-acento px-4 font-mono text-2xl font-semibold outline-none!"
        />
        {sugerido !== null && !aCiegas && (
          <p className="mt-2 text-[13px] text-grisclaro">Al cerrar la última vez se contaron {clp(sugerido)}.</p>
        )}
        {!enLinea && <p className="mt-3 rounded-lg bg-alertabg px-4 py-3 text-sm text-alerta">{AVISO_ABRIR_SIN_INTERNET}</p>}
        <button
          type="submit"
          disabled={abriendo || monto === null || !enLinea}
          className="mt-5 h-[52px] w-full rounded-[10px] bg-acento text-base font-semibold text-white hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:brightness-100"
        >
          {abriendo ? 'Abriendo' : `Abrir la caja con ${clp(monto ?? 0)}`}
        </button>
      </form>
    </Centro>
  )
}

/** Plata que entra al cajón sin ser una venta: el sencillo del banco, lo que se trajo de la casa. */
function PonerPlata({ cuentaId, onClose, onListo }: { cuentaId: string; onClose: () => void; onListo: () => void }) {
  const [texto, setTexto] = useState('')
  const [motivo, setMotivo] = useState('')
  const [guardando, setGuardando] = useState(false)
  const [referencia] = useState(() => `puse-plata:${Date.now()}-${Math.random().toString(36).slice(2, 10)}`)
  const monto = montoEscrito(texto)
  const listo = monto !== null && monto > 0 && motivo.trim() !== ''

  async function guardar(e: FormEvent) {
    e.preventDefault()
    if (guardando || !listo || monto === null) return
    setGuardando(true)
    try {
      // Con motivo, anulable y en la bitácora: se lee "Puso plata: …".
      await cajaApi.ajustarSaldo(cuentaId, { delta: monto, motivo: motivo.trim(), claveDeAjuste: referencia, medioPago: 'efectivo' })
      toast(`Anotado: pusiste ${clp(monto)} en el cajón (${motivo.trim()})`)
      onListo()
    } catch (err) {
      toast(err instanceof Error ? err.message : 'No se pudo anotar', 'error')
    } finally {
      setGuardando(false)
    }
  }

  return (
    <Modal open onClose={onClose} title="Poner plata">
      <form onSubmit={guardar} className="space-y-4">
        <label className="block">
          <span className="text-sm font-semibold text-gris">¿Cuánto pusiste?</span>
          <input
            autoFocus
            inputMode="numeric"
            value={monto === null ? '' : clp(monto)}
            onChange={(e) => setTexto(e.target.value)}
            className="mt-1.5 h-12 w-full rounded-[10px] border border-linea px-4 font-mono text-lg focus:border-acento focus:outline-none"
          />
        </label>
        <label className="block">
          <span className="text-sm font-semibold text-gris">¿De dónde salió?</span>
          <input
            value={motivo}
            onChange={(e) => setMotivo(e.target.value)}
            placeholder="Ej: sencillo del banco"
            maxLength={150}
            className="mt-1.5 h-12 w-full rounded-[10px] border border-linea px-4 text-[15px] focus:border-acento focus:outline-none"
          />
        </label>
        <div className="flex justify-end gap-2 pt-1">
          <Button type="button" variant="ghost" onClick={onClose}>
            Volver
          </Button>
          <Button type="submit" disabled={guardando || !listo}>
            {guardando ? 'Anotando' : 'Anotar'}
          </Button>
        </div>
      </form>
    </Modal>
  )
}

/** El código corto de este computador, el mismo que se ve en Configuración. */
function codigoDeEstaCaja(): string {
  const id = dispositivoDeLaCaja(tokens.tenant)
  return id === null ? '' : ` Código de la caja: ${codigoDeLaCaja(id)}.`
}
