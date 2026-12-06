// PLANTILLA: pendiente de validación de Danilo.
// 3. Mi perfil: cada dato con su fuente, puntaje por área (lo ve solo la pyme) con lo que
// falta, el estado de cada duda y la entrada a la orientación pagada (paso 4).
// Con config.ladoBanco: compartir con los bancos (consentimiento por fuente) y, si un banco pidió
// avanzar, aquí mismo aparece "Aceptar". El banco está en pausa desde el 06-12.
import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Cargando, Chip, Contador, Fuente, Navegacion, Odometro, Pasos, Tarjeta } from '../componentes/piezas'
import { config } from '../config'
import { compartirPerfil, dejarDeCompartir, leerCompartir, leerPerfil, leerPyme, responderSolicitud, type Dato, type EstadoCompartir, type FuenteCompartible } from '../datos'
import { useDemo } from '../estado'
import { millones, nota, veces } from '../formato'
import { useCargar } from '../hooks'
import { PASOS_PYME, RUTAS_PYME } from './PymeRevision'

const ETIQUETA_FUENTE: Record<FuenteCompartible, string> = { FA: 'SII (Fapro)', VENTAS: 'Ventas de HiGestio', CR: 'Registros públicos (Croma)' }
const nombresDe = (f: FuenteCompartible[]) => f.map((x) => ETIQUETA_FUENTE[x] ?? x).join(', ')

/** Compartir con bancos: lo que dice el servidor, no lo que recuerda este navegador. */
function CompartirConBancos({ dudasAbiertas }: { dudasAbiertas: number }) {
  // P7 de config: con la opción apagada, primero se aclaran las dudas abiertas.
  const bloqueadoPorDudas = !config.compartirConDudasAbiertas && dudasAbiertas > 0
  const [est, setEst] = useState<EstadoCompartir | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)
  const [ocupado, setOcupado] = useState(false)
  const [elegidas, setElegidas] = useState<FuenteCompartible[] | null>(null)
  const [acepta, setAcepta] = useState(false)

  const leer = useCallback(() => {
    leerCompartir().then(
      (e) => {
        setEst(e)
        setAviso(null)
      },
      (e: Error & { status?: number }) =>
        setAviso(
          e.status === 409
            ? 'Conecta al menos una fuente para poder compartir tu perfil con los bancos.'
            : e.status === 404
              ? 'Todavía no tenemos tu sesión. Vuelve al inicio y conecta tus fuentes.'
              : e.message || 'No pudimos leer el estado. Intenta de nuevo en un momento.',
        ),
    )
  }, [])
  useEffect(leer, [leer])
  const compartido = est?.compartido ?? false
  useEffect(() => {
    if (!compartido) return
    const t = setInterval(leer, 3000)
    return () => clearInterval(t)
  }, [compartido, leer])

  const hacer = async (f: () => Promise<EstadoCompartir>) => {
    setOcupado(true)
    try {
      setEst(await f())
      setAviso(null)
    } catch (e) {
      setAviso((e as Error).message || 'No se pudo. Intenta de nuevo.')
    } finally {
      setOcupado(false)
    }
  }

  const pedidas = est?.solicitudes.filter((s) => s.estado === 'pedido') ?? []
  const historial = est?.solicitudes.filter((s) => s.estado !== 'pedido') ?? []
  const fuentes = elegidas ?? est?.fuentesConectadas ?? []

  return (
    <>
      {pedidas.map((s) => (
        <div key={s.id} className="aviso aparecer" role="alert">
          <span>
            <b>{s.institucion} quiere avanzar con tu solicitud.</b> Si aceptas, le mostraremos tu nombre, RUT y contacto. Si no, sigue sin verlos.
          </span>
          <span style={{ display: 'flex', gap: 10 }}>
            <button className="btn btn-secundario" disabled={ocupado} onClick={() => hacer(() => responderSolicitud(s.id, 'rechazar'))}>No por ahora</button>
            <button className="btn btn-primario" disabled={ocupado} onClick={() => hacer(() => responderSolicitud(s.id, 'aceptar'))}>Aceptar</button>
          </span>
        </div>
      ))}
      <Tarjeta i={6}>
        <h2 style={{ fontSize: 'var(--text-xl)' }}>Compartir con bancos</h2>
        {aviso && <p className="nota" role="status">{aviso}</p>}
        {est && !est.compartido && (
          <>
            <p className="nota">Los bancos te encuentran sin tu nombre ni tu RUT. Elige qué fuentes ven.</p>
            <div style={{ margin: '8px 0 16px' }}>
              {est.fuentesConectadas.map((f) => (
                <label key={f} className="fuente-conectar" style={{ cursor: 'pointer' }}>
                  <span><b>{ETIQUETA_FUENTE[f] ?? f}</b></span>
                  <input
                    type="checkbox"
                    className="casilla"
                    checked={fuentes.includes(f)}
                    onChange={(e) => setElegidas(e.target.checked ? [...fuentes, f] : fuentes.filter((x) => x !== f))}
                  />
                </label>
              ))}
            </div>
            <label style={{ display: 'flex', gap: 10, alignItems: 'flex-start', cursor: 'pointer', margin: '0 0 16px' }}>
              <input type="checkbox" className="casilla" checked={acepta} onChange={(e) => setAcepta(e.target.checked)} />
              <span>Acepto que los bancos inscritos vean mi perfil sin mi nombre ni RUT; mi nombre solo lo ven si acepto a un banco.</span>
            </label>
            {bloqueadoPorDudas && <p className="nota">Antes de compartir, aclara tus dudas abiertas.</p>}
            <button className="btn btn-primario" disabled={ocupado || !acepta || fuentes.length === 0 || bloqueadoPorDudas} onClick={() => hacer(() => compartirPerfil(fuentes))}>
              Compartir
            </button>
          </>
        )}
        {est?.compartido && (
          <>
            <p className="nota">
              Compartiendo desde {est.desde ? new Date(est.desde).toLocaleString('es-CL') : 'ahora'} ({nombresDe(est.fuentes)}). Tu código anónimo es <b>{est.idAnonimo}</b>.
            </p>
            <button className="btn btn-secundario" disabled={ocupado} onClick={() => hacer(dejarDeCompartir)}>Dejar de compartir</button>
          </>
        )}
        {historial.length > 0 && (
          <div style={{ marginTop: 16 }}>
            <div className="etiqueta">Respuestas a bancos</div>
            {historial.map((s) => (
              <p key={s.id} className="nota" style={{ margin: '4px 0' }}>
                {s.institucion}: {s.estado === 'aceptado' ? 'aceptaste, ya ve tu nombre y contacto' : 'dijiste no por ahora'}
              </p>
            ))}
          </div>
        )}
      </Tarjeta>
    </>
  )
}

export function ValorDato({ d }: { d: Dato }) {
  if (d.formato === 'texto') return <Odometro texto={d.texto ?? ''} />
  const f = d.formato === 'millones' ? (n: number) => millones(n) : d.formato === 'veces' ? veces : (n: number) => String(Math.round(n))
  return <Odometro texto={f(d.valor)} />
}

export function PymePerfil() {
  const { estado } = useDemo()
  const momento = estado.entrevistaVista ? 'segunda' : 'primera'
  const pd = { monto: estado.monto, plazoMeses: estado.plazoMeses }
  const perfil = useCargar(() => leerPerfil(momento, pd), [momento, pd.monto, pd.plazoMeses])
  const pyme = useCargar(leerPyme)

  if (!perfil || !pyme) return <Cargando texto="Armando tu perfil" />

  const abiertas = perfil.dudas.filter((d) => d.estado === 'abierta').length
  const sancion = pyme.socios.find((s) => s.alerta)

  return (
    <div style={{ display: 'grid', gap: 24 }}>
      <Pasos actual={2} nombres={PASOS_PYME} rutas={RUTAS_PYME} />

      <div className="aparecer">
        <h1 style={{ fontSize: 'var(--text-3xl)' }}>Tu perfil para pedir crédito</h1>
        <p className="nota">
          {pyme.razonSocial} · para {pyme.pide.paraQue.toLowerCase()}
        </p>
      </div>

      <div style={{ display: 'grid', gap: 16, gridTemplateColumns: 'repeat(auto-fit, minmax(min(200px, 100%), 1fr))' }}>
        {perfil.datos.map((d, i) => (
          <Tarjeta key={d.etiqueta} i={i}>
            <div className="etiqueta">{d.etiqueta}</div>
            <div className="dato-valor" style={{ marginBottom: 4 }}>
              <ValorDato d={d} />
            </div>
            <Fuente fuente={d.fuente} simple />
          </Tarjeta>
        ))}
      </div>

      <div style={{ display: 'grid', gap: 16, gridTemplateColumns: 'repeat(auto-fit, minmax(min(360px, 100%), 1fr))' }}>
        <Tarjeta i={4}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 12 }}>
            <div>
              <div className="etiqueta">Tu puntaje por área · solo lo ves tú</div>
            </div>
            {perfil.global != null && (
              <span className="area-pts">
                <Contador valor={perfil.global} formato={(n) => `${nota(n)} / 100`} />
              </span>
            )}
          </div>
          {perfil.areas.map((a, i) => (
            <div key={a.id} className="area">
              <div className="area-top">
                <span className="area-nombre">{a.nombre}</span>
                <span className="area-pts">
                  <Contador valor={a.puntaje} formato={(n) => String(Math.round(n))} />
                </span>
              </div>
              <div className="area-barra">
                <span className="crecer" style={{ width: `${a.puntaje}%`, ['--i' as string]: i }} />
              </div>
              {a.falta && <div className="area-falta">{a.falta}</div>}
            </div>
          ))}
          <span className="fuente-tinta">Modelo de riesgo v{perfil.version} · corte {perfil.corte.split('-').reverse().join('-')}</span>
        </Tarjeta>

        <Tarjeta i={5}>
          <div className="etiqueta">Lo que no cuadraba entre tus fuentes</div>
          {perfil.dudas.map((d) => (
            <div key={d.id} className="duda">
              <div>
                <b>{d.titulo}</b>
                <p>{d.respuesta ?? `${d.evidencia}.`}</p>
                <Fuente fuente={d.respuesta ? { codigo: 'DEC', detalle: 'en la conversación con el agente' } : d.fuente} />
              </div>
              <Chip estado={d.estado} />
            </div>
          ))}
          {sancion?.alerta && (
            <div className="duda">
              <div>
                <b>Socio con sanción ({sancion.porcentaje}%)</b>
                <p>{sancion.alerta.texto}</p>
                <Fuente fuente={sancion.alerta.fuente} />
              </div>
              <Chip estado="abierta" texto="Aviso" />
            </div>
          )}
          {!estado.entrevistaVista && abiertas > 0 && (
            <Link to="/pyme/revision" className="btn btn-fantasma" style={{ marginTop: 8 }}>
              Aclarar estas dudas con el agente
            </Link>
          )}
        </Tarjeta>
      </div>

      <Tarjeta i={6}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 16, flexWrap: 'wrap' }}>
          <div>
            <h2 style={{ fontSize: 'var(--text-xl)' }}>¿Qué te falta para pedir crédito?</h2>
            <p className="nota" style={{ margin: 0 }}>
              La orientación te dice qué tienes en regla, qué te falta y dónde tienes más chance de que te presten.
            </p>
          </div>
          <Link to="/pyme/orientacion" className="btn btn-primario">Ver la orientación</Link>
        </div>
      </Tarjeta>

      {config.ladoBanco && <CompartirConBancos dudasAbiertas={abiertas} />}

      <Navegacion atras={{ a: '/pyme/revision', texto: '2. Revisión' }} adelante={{ a: '/pyme/orientacion', texto: '4. Orientación' }} />
    </div>
  )
}
