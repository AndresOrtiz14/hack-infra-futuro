import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'
import { cajaApi, cajaPreferida, type Arqueo, type CajaAbierta, type CierreDelHistorial, type Cuenta } from '../../api/caja'
import { tokens } from '../../api/client'
import { maquinasApi, type Maquina } from '../../api/maquinas'
import { CierreImprimible, type DatosCierreImpreso } from '../../components/CierreImprimible'
import { AvisoDeVentasSinCobro, CerrarIgualConVentasSinCobro } from '../../components/CobrosPendientes'
import { imprimirTicket } from '../../components/Ticket'
import { capturar, detalleDelFallo } from '../../lib/analitica'
import { alFrenarElServidor, type CierreConVentasSinCobro } from '../../lib/cerrar-con-ventas-sin-cobro'
import { useAuth } from '../../lib/auth'
import { veLoQueDeberiaHaber } from '../../lib/caja-a-ciegas'
import { mensajeDelCierre } from '../../lib/caja-simple'
import { lineaDeLoQueTeLlevas, loQueTeLlevas, montoParaDejarPropuesto } from '../../lib/lo-que-dejas-para-manana'
import { clp, hora } from '../../lib/format'
import { puedeVerLaRuta } from '../../lib/permisos'
import { useSucursal } from '../../lib/sucursal'
import { toast } from '../../lib/toast'
import { useFetch } from '../../lib/useFetch'
import {
  frenoConLaBandejaAlDia,
  frenoDelCierre,
  NO_SE_CIERRA_CON_VENTAS_SIN_COBRO,
  useBandejaAlDiaAlCerrar,
  useVentasSinCobro,
} from '../../lib/ventas-sin-cobro'
import { Icono } from '../components/iconos'
import { useColaDeVentas } from '../lib/cola-de-la-caja'
import { useContextoDeLaCaja } from '../lib/contexto'
import { loQueFaltaParaCerrar } from '../lib/sin-internet'
import { mostrarAvisosDelCierre } from '../../lib/avisos-del-cierre'
import {
  declaradosDelCierre,
  fraseDelCierre,
  montoTecleado,
  puedeCerrarElTurno,
  puedeSeguirDeLasMaquinas,
  resultadoDelCierre,
  teclaDelTecladoFisico,
  teclear,
  textoDeLaDiferencia,
  vistaPreviaDelCierre,
  type FilaDelCierre,
  type TeclaDelTeclado,
} from '../lib/cierre'

type Paso = 1 | 2 | 3

/** El campo donde escribe el teclado: el efectivo, una máquina, o las transferencias. */
type Campo = 'efectivo' | 'deja' | 'transferencia' | `maquina:${string}`

/** Sin máquinas registradas en el sistema, un solo campo para el papel de cierre. */
const MAQUINA_SUELTA = 'suelta'

/**
 * CERRAR LA CAJA EN TRES PASOS (Z2 y L3 del diseño): cuánto efectivo hay,
 * cuánto dicen las máquinas, y cómo quedó.
 *
 * El cajero cuenta a ciegas: lo que debería haber no se ve antes de cerrar.
 * Al administrador el tercer paso le muestra el resultado antes de confirmar;
 * al cajero, recién después, con los números que grabó el servidor.
 */
export function Cerrar() {
  const { user, config } = useAuth()
  if (!puedeVerLaRuta(user, '/caja', config?.modulosActivos)) return <Navigate to="/caja-instalada/caja" replace />
  return <CerrarLaCaja />
}

function CerrarLaCaja() {
  const { user } = useAuth()
  const { local } = useSucursal()
  const { nombreDeLaCaja, enLinea } = useContextoDeLaCaja()
  // CERRAR EXIGE INTERNET Y LA COLA VACÍA (30-10-2026): el cierre cuenta lo
  // vendido en el turno, y lo que sigue en este computador no está en esa cuenta.
  const cola = useColaDeVentas()
  const faltaParaCerrar = loQueFaltaParaCerrar({ enLinea, porSubir: cola.porSubir, conProblema: cola.conProblema })
  const navegar = useNavigate()
  const aCiegas = !veLoQueDeberiaHaber(user)
  // Las ventas de este turno que esperan cobro frenan el cierre, como en la
  // caja web (hallazgo K del 30-11, ver `lib/ventas-sin-cobro`).
  const freno = frenoDelCierre(useVentasSinCobro().bandeja?.ventas ?? [])
  // Al abrir el cierre se pide la bandeja de ahora, y otra vez justo antes de
  // confirmar: la compartida puede ser de hace una hora (hallazgo 1.2 del 01-12).
  useBandejaAlDiaAlCerrar()

  const cuentasQ = useFetch<Cuenta[]>(() => cajaApi.cuentas())
  const caja = useMemo(() => cajaPreferida(cuentasQ.data ?? []), [cuentasQ.data])
  const turnoQ = useFetch<CajaAbierta | null>(() => cajaApi.turnoDelLocal())
  const turno = turnoQ.data ?? null
  const arqueoQ = useFetch<Arqueo | null>(() => (turno ? cajaApi.arqueo(turno.id) : Promise.resolve(null)), [turno?.id])
  const cierresQ = useFetch<CierreDelHistorial[]>(() => (caja ? cajaApi.historial(caja.id, 2) : Promise.resolve([])), [caja?.id])
  // Las máquinas registradas del local, si el servidor deja verlas; si no, un campo suelto.
  const maquinasQ = useFetch<Maquina[]>(() => maquinasApi.listar().catch(() => []))
  const maquinas = useMemo(() => {
    const delLocal = (maquinasQ.data ?? []).filter((m) => m.activa && (m.sucursalId === null || m.sucursalId === local?.sucursalId))
    return delLocal.length > 0 ? delLocal.map((m) => ({ id: m.id, nombre: m.nombre })) : [{ id: MAQUINA_SUELTA, nombre: 'Máquina de tarjetas' }]
  }, [maquinasQ.data, local?.sucursalId])

  const arqueo = arqueoQ.data ?? null
  const lineaDe = (medio: string) => arqueo?.lineas.find((l) => l.medio === medio)
  const huboTarjeta = (lineaDe('tarjeta')?.cantidadDeCobros ?? 0) > 0 || (lineaDe('tarjeta')?.esperado ?? 0) > 0
  const huboTransferencia = (lineaDe('transferencia')?.cantidadDeCobros ?? 0) > 0 || (lineaDe('transferencia')?.esperado ?? 0) > 0

  const [paso, setPaso] = useState<Paso>(1)
  const [textos, setTextos] = useState<Record<string, string>>({})
  const [campo, setCampo] = useState<Campo>('efectivo')
  const [cerrando, setCerrando] = useState(false)
  // El servidor frenó el cierre por ventas del turno sin cobro (409).
  const [sinCobro, setSinCobro] = useState<CierreConVentasSinCobro | null>(null)
  const [resultado, setResultado] = useState<{ diferenciaEfectivo: number; filas: FilaDelCierre[] } | null>(null)
  const [paraImprimir, setParaImprimir] = useState<DatosCierreImpreso | null>(null)
  const prellenado = useRef(false)

  // Las transferencias vienen puestas con lo esperado para quien lo ve: lo
  // normal es que cuadren y solo se cotejan. A ciegas se escriben.
  useEffect(() => {
    if (prellenado.current || arqueo === null) return
    prellenado.current = true
    const esperado = arqueo.lineas.find((l) => l.medio === 'transferencia')?.esperado
    if (!aCiegas && esperado != null && esperado > 0) setTextos((t) => ({ ...t, transferencia: String(esperado) }))
  }, [arqueo, aCiegas])

  const contado = montoTecleado(textos.efectivo ?? '')
  // CUÁNTO QUEDA PARA MAÑANA (auditoría del 03-11, U07): lo demás se anota
  // como retiro al cerrar y la caja de mañana abre sin un faltante que no es.
  // Mientras no se toque, va la propuesta (el fondo fijo, o con cuánto se abrió).
  const propuestaDeja = montoParaDejarPropuesto({
    contado,
    fondoFijo: arqueo?.fondoFijo ?? null,
    conCuantoSeAbrio: turno?.saldoAlAbrir ?? null,
  })
  const dejar = loQueTeLlevas(
    contado,
    textos.deja === undefined ? propuestaDeja : montoTecleado(textos.deja),
  )
  const montosDeMaquinas = maquinas.map((m) => montoTecleado(textos[`maquina:${m.id}`] ?? ''))
  const transferencia = huboTransferencia ? montoTecleado(textos.transferencia ?? '') : null
  const declarados = declaradosDelCierre({ maquinas: montosDeMaquinas, transferencia })

  const puedeSeguir =
    resultado !== null ||
    (paso === 1 && contado !== null && dejar.sePuedeCerrar) ||
    (paso === 2 && puedeSeguirDeLasMaquinas({ huboTarjeta, maquinas: montosDeMaquinas })) ||
    (paso === 3 && puedeCerrarElTurno({ cerrando, faltaParaCerrar, freno }))

  function teclearEn(tecla: TeclaDelTeclado) {
    setTextos((t) => ({ ...t, [campo]: teclear(t[campo] ?? '', tecla) }))
  }

  function irAlPaso(siguiente: Paso) {
    setPaso(siguiente)
    if (siguiente === 1) setCampo('efectivo')
    if (siguiente === 2) setCampo(`maquina:${maquinas[0].id}`)
  }

  /**
   * `cerrarIgual` es el botón del administrador después del 409 del servidor:
   * ya decidió cerrar con las ventas sin cobro, así que no lo frena la bandeja
   * (que a esa altura puede traerlas). Internet y la cola vacía, sí.
   */
  async function cerrar(cerrarIgual = false) {
    const frenoQueVale = cerrarIgual ? { frena: false } : freno
    if (!turno || contado === null || !puedeCerrarElTurno({ cerrando, faltaParaCerrar, freno: frenoQueVale }) || !dejar.sePuedeCerrar) return
    setCerrando(true)
    try {
      if (!cerrarIgual && (await frenoConLaBandejaAlDia()).frena) {
        toast(NO_SE_CIERRA_CON_VENTAS_SIN_COBRO, 'error')
        return
      }
      const r = await cajaApi.cerrarCaja(turno.id, contado, undefined, declarados, {
        dejaEnCajon: dejar.dejaEnCajon ?? undefined,
        ...(cerrarIgual ? { cerrarConVentasSinCobro: true } : {}),
      })
      capturar('cierre_caja_confirmado', { caja: 'instalada', efectivo: r.descuadre === 0 ? 'cuadro' : r.descuadre < 0 ? 'falta' : 'sobra' })
      // El papel del cierre sale solo: es cuando el cajero lo quiere engrapar con la plata.
      try {
        const cierres = await cajaApi.historial(turno.cuentaId, 1)
        if (cierres[0]?.estado === 'cerrado') {
          setParaImprimir({ negocio: tokens.tenant || 'Mi negocio', cierre: cierres[0] })
          imprimirTicket()
        }
      } catch {
        // Sin historial no hay papel, pero el cierre ya está hecho.
      }
      mostrarAvisosDelCierre(r)
      if (aCiegas) {
        // El cajero ve cómo quedó recién ahora, con lo que grabó el servidor.
        setResultado(resultadoDelCierre(r))
      } else {
        const mensaje = mensajeDelCierre(r.lineas, r.descuadre, r.sinVoucher)
        toast(mensaje.texto, mensaje.todoCuadra ? 'ok' : 'error')
        navegar('/caja-instalada/caja')
      }
    } catch (err) {
      capturar('cierre_caja_fallido', { caja: 'instalada', ...detalleDelFallo(err) })
      toast(err instanceof Error ? err.message : 'No se pudo cerrar la caja', 'error')
      alFrenarElServidor(err, setSinCobro)
    } finally {
      setCerrando(false)
    }
  }

  function siguiente() {
    if (!puedeSeguir) return
    if (resultado !== null) navegar('/caja-instalada/caja')
    else if (paso === 1) irAlPaso(2)
    else if (paso === 2) irAlPaso(3)
    else void cerrar()
  }

  // El teclado físico escribe donde escribe el de la pantalla; Enter sigue.
  const siguienteRef = useRef(siguiente)
  siguienteRef.current = siguiente
  const teclearRef = useRef(teclearEn)
  teclearRef.current = teclearEn
  useEffect(() => {
    const alApretar = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return
      if (e.key === 'Enter') {
        e.preventDefault()
        siguienteRef.current()
        return
      }
      if (paso === 3 || resultado !== null) return
      const tecla = teclaDelTecladoFisico(e.key)
      if (tecla !== null) {
        e.preventDefault()
        teclearRef.current(tecla)
      }
    }
    window.addEventListener('keydown', alApretar)
    return () => window.removeEventListener('keydown', alApretar)
  }, [paso, resultado])

  if (turnoQ.loading || cuentasQ.loading) return <main className="min-h-0 flex-1 bg-bgsoft" />
  // Sin turno abierto no hay nada que cerrar (o ya se cerró en otro equipo).
  if (!turno && resultado === null) return <Navigate to="/caja-instalada/caja" replace />

  const subtitulo = turno
    ? `${nombreDeLaCaja} · abierta desde las ${hora(turno.fecha)}${cierresQ.data?.find((c) => c.id === turno.id)?.abrioPor ? ` · ${cierresQ.data.find((c) => c.id === turno.id)?.abrioPor}` : ''}`
    : nombreDeLaCaja

  let izquierda: ReactNode
  let derecha: ReactNode = null
  let volver: { texto: string; accion: () => void } | null
  let textoSiguiente: string
  let conImpresora = false

  if (resultado !== null) {
    izquierda = <ComoQuedo diferencia={resultado.diferenciaEfectivo} filas={resultado.filas} />
    volver = null
    textoSiguiente = 'Volver a la caja'
  } else if (paso === 1) {
    izquierda = (
      <>
        <Pregunta titulo="¿Cuánto efectivo hay en el cajón?">
          Cuenta los billetes y las monedas y escribe el total. Lo que debería haber lo ves al final, para que la cuenta sea honesta.
        </Pregunta>
        <div className="mt-[34px] text-sm font-semibold text-gris">Contaste</div>
        {/* Con "lo que dejas" a la vista, un toque acá vuelve el teclado a lo contado. */}
        <div
          onClick={() => setCampo('efectivo')}
          role="presentation"
          className={`flex h-[72px] items-center border-b-2 font-mono text-5xl font-semibold tracking-[-0.03em] ${campo === 'efectivo' ? 'border-acento' : 'border-linea'}`}
        >
          {contado === null ? <span className="text-grisclaro">$0</span> : clp(contado)}
          {campo === 'efectivo' && <span className="ml-1.5 h-[42px] w-[3px] bg-acento motion-safe:animate-pulse" />}
        </div>
        {contado !== null && (
          <div className="mt-5">
            <CampoDeMaquina
              icono="bajar"
              nombre="¿Cuánto dejas para mañana?"
              detalle={dejar.error ?? lineaDeLoQueTeLlevas(dejar.teLlevas ?? 0)}
              monto={dejar.dejaEnCajon}
              activo={campo === 'deja'}
              conError={dejar.error !== null}
              onElegir={() => setCampo('deja')}
            />
          </div>
        )}
      </>
    )
    derecha = <Teclado onTecla={teclearEn} />
    volver = { texto: 'Volver a la caja', accion: () => navegar('/caja-instalada/caja') }
    textoSiguiente = 'Siguiente: las máquinas'
  } else if (paso === 2) {
    izquierda = (
      <>
        <Pregunta titulo="¿Cuánto dicen las máquinas?">
          Saca el cierre del día en cada máquina de tarjetas y escribe su total, débito y crédito juntos.
          {!huboTarjeta && ' En este turno no hubo ventas con tarjeta: si no usaste la máquina, déjalo en blanco.'}
        </Pregunta>
        <div className="mt-[26px] flex flex-col gap-3">
          {maquinas.map((m) => (
            <CampoDeMaquina
              key={m.id}
              nombre={m.id === MAQUINA_SUELTA ? m.nombre : `${m.nombre} · débito y crédito`}
              detalle={m.id === MAQUINA_SUELTA ? 'Débito y crédito, del papel de cierre' : 'Del papel de cierre de la máquina'}
              monto={montoTecleado(textos[`maquina:${m.id}`] ?? '')}
              activo={campo === `maquina:${m.id}`}
              onElegir={() => setCampo(`maquina:${m.id}`)}
            />
          ))}
          {huboTransferencia && (
            <CampoDeMaquina
              nombre="Transferencias"
              detalle={aCiegas ? 'Suma los comprobantes que llegaron al banco' : 'Ya viene lo anotado: cotéjalo con el banco'}
              monto={transferencia}
              activo={campo === 'transferencia'}
              onElegir={() => setCampo('transferencia')}
            />
          )}
        </div>
      </>
    )
    derecha = <Teclado onTecla={teclearEn} />
    volver = { texto: 'Volver al efectivo', accion: () => irAlPaso(1) }
    textoSiguiente = 'Siguiente: ver cómo quedó'
  } else {
    conImpresora = true
    volver = { texto: 'Volver a contar', accion: () => irAlPaso(1) }
    textoSiguiente = cerrando ? 'Cerrando' : 'Cerrar e imprimir'
    if (!aCiegas && arqueo !== null && arqueo.enCajon !== null && contado !== null) {
      const previa = vistaPreviaDelCierre({ enCajon: arqueo.enCajon, contado, lineas: arqueo.lineas, declarados })
      izquierda = <ComoQuedo diferencia={previa.diferenciaEfectivo} filas={previa.filas} />
    } else {
      // A ciegas no se adelanta nada: se repite lo anotado para que un cero de más se vea antes de grabar.
      izquierda = (
        <>
          <div className="text-[28px] font-semibold leading-tight tracking-[-0.02em]">Revisa lo que anotaste</div>
          <p className="mt-2.5 text-[15px] text-gris">Al cerrar te mostramos si cuadró.</p>
          <div className="mt-7 w-[420px] border-t border-linea text-left">
            <FilaDeLoAnotado nombre="Efectivo" monto={contado} />
            <FilaDeLoAnotado nombre="Dejas para mañana" monto={dejar.dejaEnCajon} />
            {/* Sin ventas con tarjeta, la máquina en blanco no es algo que revisar. */}
            {maquinas
              .filter((m) => huboTarjeta || textos[`maquina:${m.id}`])
              .map((m) => (
                <FilaDeLoAnotado key={m.id} nombre={m.nombre} monto={montoTecleado(textos[`maquina:${m.id}`] ?? '')} />
              ))}
            {huboTransferencia && <FilaDeLoAnotado nombre="Transferencias" monto={transferencia} />}
          </div>
        </>
      )
    }
  }

  const centrado = paso === 3 || resultado !== null

  return (
    <main className="flex min-h-0 flex-1 flex-col bg-bgsoft px-7 py-5">
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-linea bg-white">
        <div className="flex h-[84px] shrink-0 items-center justify-between border-b border-linea px-9">
          <div>
            <div className="text-xl font-semibold tracking-[-0.01em]">Cerrar la caja</div>
            <div className="mt-0.5 text-sm text-gris">{subtitulo}</div>
          </div>
          <Pasos actual={resultado !== null ? 4 : paso} />
        </div>
        {faltaParaCerrar !== null && resultado === null && (
          <div className="shrink-0 border-b border-alertalinea bg-alertabg px-9 py-3 text-sm font-semibold text-alerta">{faltaParaCerrar}</div>
        )}
        {resultado === null && (freno.delTurno.cantidad > 0 || freno.deAntes.cantidad > 0) && (
          <div className="shrink-0 border-b border-linea px-9 py-3">
            <AvisoDeVentasSinCobro freno={freno} />
          </div>
        )}
        {resultado === null && sinCobro?.puedeCerrarIgual === true && (
          <div className="shrink-0 border-b border-linea px-9 py-3">
            <CerrarIgualConVentasSinCobro sinCobro={sinCobro} cerrando={cerrando} onCerrarIgual={() => void cerrar(true)} />
          </div>
        )}
        <div className="flex min-h-0 flex-1 items-center justify-center overflow-y-auto px-6 py-6">
          {centrado ? (
            <div className="flex w-[940px] max-w-full flex-col items-center text-center">{izquierda}</div>
          ) : (
            <div className="grid w-[940px] max-w-full grid-cols-[460px_400px] items-start justify-between">
              <div>{izquierda}</div>
              <div>{derecha}</div>
            </div>
          )}
        </div>
        <div className="flex h-[88px] shrink-0 items-center justify-between border-t border-linea px-9">
          {volver ? (
            <button
              type="button"
              onClick={volver.accion}
              disabled={cerrando}
              className="h-[52px] w-[180px] rounded-[10px] border border-linea bg-white text-[15px] font-semibold text-tinta hover:bg-bgsoft disabled:opacity-50"
            >
              {volver.texto}
            </button>
          ) : (
            <span />
          )}
          <button
            type="button"
            onClick={siguiente}
            disabled={!puedeSeguir}
            className="inline-flex h-[52px] w-[300px] items-center justify-center gap-2 rounded-[10px] bg-acento text-base font-semibold text-white hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:brightness-100"
          >
            {conImpresora && <Icono nombre="imprimir" />}
            {textoSiguiente}
          </button>
        </div>
      </div>
      <CierreImprimible datos={paraImprimir} />
    </main>
  )
}

function Pasos({ actual }: { actual: number }) {
  return (
    <div className="flex items-center gap-3">
      {(['Efectivo', 'Máquinas', 'Listo'] as const).map((t, i) => {
        const n = i + 1
        const circulo =
          n < actual
            ? 'border-oklinea bg-okbg text-ok'
            : n === actual
              ? 'border-tinta bg-tinta text-white'
              : 'border-linea bg-white text-grisclaro'
        return (
          <div key={t} className="flex items-center gap-3">
            {i > 0 && <span className="h-px w-10 bg-linea" />}
            <div className="flex items-center gap-2.5">
              <span className={`grid h-7 w-7 place-items-center rounded-full border text-[13px] font-bold ${circulo}`}>{n}</span>
              <span className={`text-[15px] font-semibold ${n === actual ? 'text-tinta' : n < actual ? 'text-gris' : 'text-grisclaro'}`}>{t}</span>
            </div>
          </div>
        )
      })}
    </div>
  )
}

function Pregunta({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <>
      <div className="text-[28px] font-semibold leading-tight tracking-[-0.02em]">{titulo}</div>
      <div className="mt-2.5 text-[15px] leading-relaxed text-gris">{children}</div>
    </>
  )
}

const TECLAS: TeclaDelTeclado[] = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '000', '0', 'borrar']

function Teclado({ onTecla }: { onTecla: (t: TeclaDelTeclado) => void }) {
  return (
    <div className="grid grid-cols-3 gap-2.5">
      {TECLAS.map((t) => (
        <button
          key={t}
          type="button"
          onClick={() => onTecla(t)}
          aria-label={t === 'borrar' ? 'Borrar' : t}
          className={`grid h-[68px] place-items-center rounded-xl border border-linea font-mono text-2xl font-medium text-tinta active:bg-bgsoft ${
            t === 'borrar' ? 'bg-bgsoft text-gris' : 'bg-white hover:bg-bgsoft'
          }`}
        >
          {t === 'borrar' ? <Icono nombre="borrar" tam={24} /> : t}
        </button>
      ))}
    </div>
  )
}

function CampoDeMaquina({
  nombre,
  detalle,
  monto,
  activo,
  onElegir,
  icono = 'maquina',
  conError = false,
}: {
  nombre: string
  detalle: string
  monto: number | null
  activo: boolean
  onElegir: () => void
  icono?: 'maquina' | 'bajar'
  /** El detalle dice un error (dejar más de lo contado): va en rojo. */
  conError?: boolean
}) {
  return (
    <button
      type="button"
      onClick={onElegir}
      aria-pressed={activo}
      className={`flex h-[76px] w-full items-center justify-between gap-4 rounded-[14px] border bg-white px-5 text-left ${
        activo ? 'border-acento shadow-[0_0_0_3px_rgba(0,112,243,0.12)]' : 'border-linea'
      }`}
    >
      <span className="flex min-w-0 items-center gap-3">
        <span className="text-gris">
          <Icono nombre={icono} tam={22} />
        </span>
        <span className="min-w-0">
          <span className="block truncate text-base font-semibold">{nombre}</span>
          <span className={`block truncate text-[13px] ${conError ? 'font-medium text-error' : 'text-grisclaro'}`}>{detalle}</span>
        </span>
      </span>
      <span className="flex shrink-0 items-center font-mono text-[28px] font-semibold tracking-[-0.02em]">
        {monto === null ? <span className="text-grisclaro">$0</span> : clp(monto)}
        {activo && <span className="ml-1 h-[26px] w-[3px] bg-acento motion-safe:animate-pulse" />}
      </span>
    </button>
  )
}

/** L3: la diferencia grande, la frase, y medio por medio si cuadra o cuánto se aleja. */
function ComoQuedo({ diferencia, filas }: { diferencia: number; filas: FilaDelCierre[] }) {
  const color = diferencia === 0 ? 'text-ok' : 'text-alerta'
  return (
    <>
      <div className={`font-mono text-[76px] font-semibold leading-none tracking-[-0.04em] ${color}`}>
        {diferencia === 0 ? clp(0) : textoDeLaDiferencia(diferencia, clp)}
      </div>
      <div className="mt-3 text-lg font-semibold">{fraseDelCierre(diferencia, clp)}</div>
      <div className="mt-7 w-[420px] max-w-full border-t border-linea text-left">
        {filas.map((f) => (
          <div key={f.medio} className="flex h-11 items-center justify-between border-b border-linea">
            <span className={`text-base ${f.diferencia !== 0 ? 'font-semibold' : ''}`}>{f.nombre}</span>
            <span className={`font-mono text-base font-semibold ${f.diferencia === 0 ? 'text-ok' : f.diferencia === null ? 'text-grisclaro' : 'text-alerta'}`}>
              {textoDeLaDiferencia(f.diferencia, clp)}
            </span>
          </div>
        ))}
      </div>
    </>
  )
}

function FilaDeLoAnotado({ nombre, monto }: { nombre: string; monto: number | null }) {
  return (
    <div className="flex h-11 items-center justify-between border-b border-linea">
      <span className="text-base">{nombre}</span>
      <span className={`font-mono text-base font-semibold ${monto === null ? 'text-grisclaro' : ''}`}>{monto === null ? 'sin anotar' : clp(monto)}</span>
    </div>
  )
}
