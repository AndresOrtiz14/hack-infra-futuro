// 1. Conectar: la pyme ya entró con su correo y contó sus datos en /pyme/datos (el Marco la manda ahí si no).
// Desde el 06-12 las fuentes se conectan de verdad, cada una con su botón "Cargar información" (Danilo):
//  - Sistema de ventas (HiGestio), primero: subdominio y código de conexión. La llave de Apta la pone el servidor.
//    Va primero porque, con el mismo RUT, deja conectar el SII sin pedir la clave.
//  - SII por Fapro: la empresa lee y acepta los términos y escribe su Clave SII aquí. La clave va una sola vez
//    al servidor y no se guarda en el navegador. Si Fapro está bajando los datos, la pantalla espera sola.
// Payku y el banco (Fintoc) quedan para después. Botón primario: "Revisar mis datos" → /pyme/revision.
import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { IconoFuente } from '../componentes/Iconos'
import { Chip, Pasos, Tarjeta } from '../componentes/piezas'
import { config, type CodigoFuente } from '../config'
import { conectarHiGestio, conectarSii, estadoSii, leerTerminosSii, NOMBRE_FUENTE, type TerminosSii } from '../datos'
import { useDemo, type EstadoDemo } from '../estado'
import { millones } from '../formato'
import { PASOS_PYME, RUTAS_PYME } from './PymeRevision'

const QUE_TRAE: Partial<Record<CodigoFuente, string>> = {
  FA: 'Tus ventas y compras por mes, tus socios, quién representa a la empresa y si debes algo a Tesorería.',
  VENTAS: 'Cuánto vendes al mes, con qué documento y cómo te pagan. Solo totales por mes, nunca una venta suelta.',
  PK: 'Tus cobros con tarjeta y link de pago.',
  BANCO: 'Tus abonos y depósitos en efectivo.',
}
const TITULO: Partial<Record<CodigoFuente, string>> = {
  FA: 'SII, vía Fapro',
  VENTAS: 'Tu ERP o sistema de ventas · HiGestio',
}
const ORDEN: CodigoFuente[] = ['VENTAS', 'FA']
/** Mientras Fapro baja los datos se pregunta cada 5 s; pasados unos minutos, cada 30 s. */
const LARGO_MS = 3 * 60_000

const mensaje = (e: unknown) => (e instanceof Error ? e.message : String(e))

function Fuente({ f, conectada, detalle, children }: { f: CodigoFuente; conectada: boolean; detalle?: string; children?: ReactNode }) {
  return (
    <div className="conexion conexion-real">
      <IconoFuente fuente={f} estilo={conectada ? 'negro' : 'borde'} />
      <div className="conexion-texto">
        <b>{TITULO[f] ?? NOMBRE_FUENTE[f]}</b>
        <div className="nota">{conectada && detalle ? detalle : QUE_TRAE[f]}</div>
        {children}
      </div>
      {conectada && <Chip estado="validada" texto="Conectada" />}
    </div>
  )
}

function AvisoError({ texto }: { texto: string | null }) {
  return texto ? (
    <p className="conexion-error" role="alert">
      {texto}
    </p>
  ) : null
}

/** Sistema de ventas: subdominio de HiGestio y el código que da el dueño. */
function ConectarVentas({ inicial, alConectar }: { inicial: string; alConectar: (subdominio: string, detalle: string) => void }) {
  const [subdominio, setSubdominio] = useState(inicial)
  const [codigo, setCodigo] = useState('')
  const [cargando, setCargando] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const enviar = async (e: FormEvent) => {
    e.preventDefault()
    setCargando(true)
    setError(null)
    try {
      const r = await conectarHiGestio(subdominio, codigo)
      alConectar(subdominio.trim().toLowerCase(), r.detalle)
    } catch (er) {
      setError(mensaje(er))
    } finally {
      setCargando(false)
    }
  }

  return (
    <form className="conexion-form" onSubmit={enviar}>
      <div className="entrar-dos">
        <label>
          <span className="etiqueta">Tu negocio en HiGestio</span>
          <span className="campo-sufijo">
            <input className="campo" value={subdominio} onChange={(e) => setSubdominio(e.target.value)} placeholder="minegocio" autoComplete="off" spellCheck={false} />
            <span>.higestio.com</span>
          </span>
        </label>
        <label>
          <span className="etiqueta">Código de conexión</span>
          <input className="campo num" value={codigo} onChange={(e) => setCodigo(e.target.value)} placeholder="APTA-XXXX-XXXX" autoComplete="off" spellCheck={false} />
          <span className="nota">Lo generas en HiGestio: Configuración, pestaña Negocio, «Conectar con Apta».</span>
        </label>
      </div>
      <div>
        <button type="submit" className="btn btn-primario" disabled={cargando || !subdominio.trim() || !codigo.trim()}>
          {cargando ? 'Leyendo tus ventas…' : 'Cargar información'}
        </button>
      </div>
      <AvisoError texto={error} />
    </form>
  )
}

/** SII por Fapro: términos, "Acepto" y la Clave SII. Si Fapro está bajando los datos, espera sola. */
function ConectarSii({ rut, conVentas, alConectar }: { rut: string; conVentas: boolean; alConectar: (detalle: string) => void }) {
  const [terminos, setTerminos] = useState<TerminosSii | null>(null)
  const [errorTerminos, setErrorTerminos] = useState<string | null>(null)
  const [acepta, setAcepta] = useState(false)
  // La clave vive solo en este campo: no va al estado de la demo ni a localStorage, y se borra al mandarla.
  const [clave, setClave] = useState('')
  const [enviando, setEnviando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [desde, setDesde] = useState<number | null>(null)
  const [vuelta, setVuelta] = useState(0)

  const cargarTerminos = useCallback(() => {
    setErrorTerminos(null)
    leerTerminosSii().then(setTerminos, (e) => setErrorTerminos(mensaje(e)))
  }, [])
  useEffect(cargarTerminos, [cargarTerminos])

  // Al volver a la pantalla: si Fapro ya estaba bajando los datos (o terminó), se retoma.
  useEffect(() => {
    let vivo = true
    estadoSii().then(
      (e) => {
        if (!vivo) return
        if (e.conectada) alConectar(e.detalle)
        else if (e.sincronizando) setDesde(Date.now())
      },
      () => {},
    )
    return () => {
      vivo = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (desde === null) return
    const t = window.setTimeout(
      async () => {
        try {
          const e = await estadoSii()
          if (e.conectada) {
            setDesde(null)
            alConectar(e.detalle)
            return
          }
        } catch {
          // se vuelve a preguntar en la próxima vuelta
        }
        setVuelta((v) => v + 1)
      },
      Date.now() - desde > LARGO_MS ? 30_000 : 5_000,
    )
    return () => window.clearTimeout(t)
  }, [desde, vuelta, alConectar])

  const enviar = async (e: FormEvent) => {
    e.preventDefault()
    if (!terminos) return
    const k = clave
    setClave('')
    setEnviando(true)
    setError(null)
    try {
      const r = await conectarSii(k, terminos.version)
      if (r.pideTerminos) {
        setAcepta(false)
        cargarTerminos()
        setError('Los términos cambiaron. Léelos y acéptalos de nuevo.')
      } else if (r.conectada) alConectar(r.detalle)
      else if (r.sincronizando) setDesde(Date.now())
    } catch (er) {
      setError(mensaje(er))
    } finally {
      setEnviando(false)
    }
  }

  if (desde !== null) {
    const largo = Date.now() - desde > LARGO_MS
    return (
      <div className="conexion-form" role="status">
        <div className="diferencia" style={{ marginTop: 0 }}>
          <b>Leyendo tu SII…</b> Tu clave sirvió y Fapro está bajando tus datos del SII. Esta pantalla se actualiza sola.
          {largo && <> Puede tardar un rato: sigue con lo demás y vuelve más tarde.</>}
        </div>
      </div>
    )
  }

  return (
    <form className="conexion-form" onSubmit={enviar}>
      <span className="nota">
        RUT de la empresa: <b className="num">{rut || '—'}</b>
      </span>
      {terminos ? (
        <div className="terminos">
          <b>{terminos.titulo}</b>
          <ul>
            {terminos.puntos.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        </div>
      ) : errorTerminos ? (
        <div>
          <AvisoError texto={errorTerminos} />
          <button type="button" className="btn btn-fantasma" style={{ paddingLeft: 0 }} onClick={cargarTerminos}>
            Volver a intentar
          </button>
        </div>
      ) : (
        <p className="nota">Trayendo los términos…</p>
      )}
      <label className="acepto">
        <input type="checkbox" checked={acepta} onChange={(e) => setAcepta(e.target.checked)} disabled={!terminos} />
        <span>Acepto estos términos</span>
      </label>
      <label style={{ display: 'grid', gap: 6, maxWidth: 360 }}>
        <span className="etiqueta">Clave SII</span>
        <input className="campo" type="password" value={clave} onChange={(e) => setClave(e.target.value)} autoComplete="off" spellCheck={false} />
        <span className="nota" style={{ margin: 0 }}>
          {conVentas ? 'Ya conectaste tu sistema de ventas: si es el mismo RUT, puedes dejarla en blanco.' : 'La misma con que entras al sitio del SII.'}
        </span>
      </label>
      <div>
        <button type="submit" className="btn btn-primario" disabled={!terminos || !acepta || enviando || (!clave && !conVentas)}>
          {enviando ? 'Conectando tu SII…' : 'Cargar información'}
        </button>
      </div>
      <AvisoError texto={error} />
    </form>
  )
}

export function PymeConectar() {
  const { estado, cambiar } = useDemo()
  const navegar = useNavigate()
  const datos = estado.datos
  const conectada = (f: CodigoFuente) => estado.conectadas.includes(f)
  const listas = ORDEN.filter(conectada)

  const hecha = useCallback(
    (f: CodigoFuente, detalle: string, extra: Partial<EstadoDemo> = {}) =>
      cambiar((prev) => ({
        ...extra,
        conectadas: prev.conectadas.includes(f) ? prev.conectadas : [...prev.conectadas, f],
        conexiones: { ...prev.conexiones, [f]: detalle },
      })),
    [cambiar],
  )
  const siiListo = useCallback((detalle: string) => hecha('FA', detalle), [hecha])

  return (
    <div style={{ display: 'grid', gap: 24, maxWidth: 760 }}>
      <Pasos actual={0} nombres={PASOS_PYME} rutas={RUTAS_PYME} />
      <div className="aparecer">
        <h1 style={{ fontSize: 'var(--text-3xl)' }}>Hola, {(datos?.nombre ?? '').split(' ')[0] || 'bienvenida'}</h1>
        <p className="nota">Conecta tus fuentes. Leemos solo lo necesario para preparar tu perfil y puedes quitarlas cuando quieras.</p>
      </div>

      <Tarjeta i={1}>
        <div className="mk-segmentos" aria-hidden style={{ gridTemplateColumns: 'repeat(2, 1fr)', marginBottom: 12 }}>
          {ORDEN.map((f) => (
            <span key={f}>{conectada(f) && <i />}</span>
          ))}
        </div>
        <span className="etiqueta">
          <span className="num">{listas.length}</span> de <span className="num">2</span> conectadas
        </span>

        <Fuente f="VENTAS" conectada={conectada('VENTAS')} detalle={estado.conexiones.VENTAS}>
          {!conectada('VENTAS') && <ConectarVentas inicial={estado.subdominio} alConectar={(sub, detalle) => hecha('VENTAS', detalle, { subdominio: sub })} />}
        </Fuente>

        <Fuente f="FA" conectada={conectada('FA')} detalle={estado.conexiones.FA}>
          {!conectada('FA') && <ConectarSii rut={datos?.empresaRut ?? ''} conVentas={conectada('VENTAS')} alConectar={siiListo} />}
        </Fuente>
      </Tarjeta>

      <Tarjeta i={2}>
        <div className="etiqueta">Más adelante</div>
        {config.fuentesOpcionales.map((f) => (
          <div key={f} className="conexion">
            <IconoFuente fuente={f} estilo="borde" />
            <div className="conexion-texto">
              <b>{NOMBRE_FUENTE[f]}</b>
              <div className="nota">{QUE_TRAE[f]}</div>
            </div>
            <span className="marca-simulado">Pronto</span>
          </div>
        ))}
      </Tarjeta>

      <Tarjeta i={3}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <div>
            <div className="etiqueta">Lo que pides</div>
            <div className="dato-valor">
              {millones(estado.monto, 0)} · {estado.plazoMeses} meses
            </div>
            {datos?.paraQue && <p className="nota">Para qué: {datos.paraQue.toLowerCase()}.</p>}
          </div>
          <Link className="btn btn-secundario" to="/pyme/datos?p=monto">
            Cambiar
          </Link>
        </div>
      </Tarjeta>

      <div className="navegacion">
        <button className="btn btn-fantasma" style={{ paddingLeft: 0 }} onClick={() => navegar('/')}>
          ← Inicio
        </button>
        <button className="btn btn-primario" onClick={() => navegar('/pyme/revision')} disabled={listas.length === 0}>
          Revisar mis datos →
        </button>
      </div>
    </div>
  )
}
