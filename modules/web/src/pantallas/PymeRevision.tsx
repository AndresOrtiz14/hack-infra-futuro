// PLANTILLA: pendiente de validación de Danilo.
// 2. Revisión: lo que encontramos en cada fuente conectada, el cruce de ventas, socios con sus
// alertas y, si algo no calza, la conversación con el agente: en vivo por voz (ElevenLabs) o, si no hay
// voz, la entrevista grabada (transcripción; sin trace: la pyme no ve datos técnicos). Botón primario: "Aclarar con el agente" mientras no
// termina; después, "Ver mi perfil". Abajo: volver a Conectar y avanzar a Mi perfil.
import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { IconoFuente } from '../componentes/Iconos'
import { Cargando, Chip, Contador, Fuente, Navegacion, Pasos, Tarjeta, Escribir } from '../componentes/piezas'
import { config } from '../config'
import { estadoDuda, hablarConElAgente, leerAnalisisFuentes, leerCruce, leerEntrevista, leerPerfil, leerPyme, NOMBRE_FUENTE, usarEntrevistaGrabada, type Duda, type Entrevista, type Llamada, type Pedido } from '../datos'
import { useDemo } from '../estado'
import { millones, rangoMeses } from '../formato'
import { useCargar, useReloj } from '../hooks'

export const PASOS_PYME = ['Conectar', 'Revisión', 'Mi perfil', 'Orientación']
export const RUTAS_PYME = ['/pyme', '/pyme/revision', '/pyme/perfil', '/pyme/orientacion']

const TINTA_BARRA: Record<string, string> = {
  FA: 'var(--color-fuente-sii)',
  PK: 'var(--color-fuente-payku)',
  VENTAS: 'var(--color-fuente-ventas)',
  ERP: 'var(--color-tinta-suave)',
  BANCO: 'var(--color-fuente-banco)',
  DEC: 'var(--color-fuente-declarado)',
}

export function PymeRevision() {
  const navegar = useNavigate()
  const { estado } = useDemo()
  const pd = { monto: estado.monto, plazoMeses: estado.plazoMeses }
  const clave = `${pd.monto}-${pd.plazoMeses}`
  const pyme = useCargar(leerPyme)
  const cruce = useCargar(leerCruce)
  const analisis = useCargar(leerAnalisisFuentes)
  const perfil = useCargar(() => leerPerfil('primera', pd), [clave])
  const entrevista = useCargar(() => leerEntrevista(pd), [clave])

  if (!pyme || !cruce || !analisis || !perfil || !entrevista) return <Cargando texto="Cruzando tus fuentes" />

  // Si se llegó directo (sin conectar), se muestran todas las fuentes.
  const conectadas = estado.conectadas.length > 0 ? estado.conectadas : config.fuentesDelGuion
  const filas = cruce.filas.filter((f) => conectadas.includes(f.fuente))
  const hayDudas = perfil.dudas.length > 0
  const conAgente = hayDudas || !config.entrevistaSoloConDudas
  const maximo = Math.max(...filas.map((f) => f.monto), 1)

  return (
    <div style={{ display: 'grid', gap: 24 }}>
      <Pasos actual={1} nombres={PASOS_PYME} rutas={RUTAS_PYME} />
      <div className="aparecer">
        <h1 style={{ fontSize: 'var(--text-3xl)' }}>Lo que encontramos en tus datos</h1>
        <p className="nota">
          {pyme.razonSocial} · 12 meses, de {pyme.periodo}
        </p>
      </div>

      <div style={{ display: 'grid', gap: 16, gridTemplateColumns: 'repeat(auto-fit, minmax(min(260px, 100%), 1fr))' }}>
        {analisis
          .filter((a) => conectadas.includes(a.fuente))
          .map((a, i) => (
            <Tarjeta key={a.fuente} i={i}>
              <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
                <IconoFuente fuente={a.fuente} />
                <b>{NOMBRE_FUENTE[a.fuente]}</b>
              </div>
              <p style={{ margin: '12px 0 8px' }}>{a.resumen}</p>
              {a.filas.map((f) => (
                <div key={f.etiqueta} style={{ display: 'flex', justifyContent: 'space-between', gap: 12, padding: '4px 0' }}>
                  <span className="nota">{f.etiqueta}</span>
                  <b className="num">{f.valor}</b>
                </div>
              ))}
              {a.ejemplo && <div className="etiqueta" style={{ marginTop: 6 }}>Datos de ejemplo</div>}
            </Tarjeta>
          ))}
      </div>

      <div style={{ display: 'grid', gap: 16, gridTemplateColumns: 'repeat(auto-fit, minmax(min(340px, 100%), 1fr))' }}>
        <Tarjeta i={5}>
          <div className="etiqueta">Ventas al mes según cada fuente</div>
          {filas.map((f, i) => (
            <div key={f.fuente} className="cruce-fila">
              <span>
                {f.etiqueta}
                <br />
                <span className="fuente-tinta">
                  <i style={{ background: TINTA_BARRA[f.fuente] }} />
                  prom. 12 meses
                </span>
              </span>
              <div className="cruce-barra">
                <span className="crecer" style={{ width: `${(f.monto / maximo) * 100}%`, background: TINTA_BARRA[f.fuente], ['--i' as string]: i }} />
              </div>
              <span className="cruce-monto">
                <Contador valor={f.monto} formato={(n) => millones(n)} />
              </span>
            </div>
          ))}
          {cruce.duda && conectadas.includes('PK') && (
            <div className="diferencia aparecer" style={{ ['--i' as string]: 5 }}>
              <b>No calza de {rangoMeses(cruce.duda.fuente.detalle)}:</b> {cruce.duda.evidencia}. El agente te va a preguntar por qué.
              <br />
              <Fuente fuente={cruce.duda.fuente} />
            </div>
          )}
        </Tarjeta>

        <Tarjeta i={6}>
          <div className="etiqueta">Quién representa a la empresa y sus socios de más de 10%</div>
          <div className="duda" style={{ borderTop: 0 }}>
            <div>
              <b>{pyme.representante.nombre}</b>
              <p>Representante legal según el SII</p>
              <Fuente fuente={pyme.representante.fuente} />
            </div>
            <Chip estado="validada" texto="Verificada" />
          </div>
          {pyme.socios.map((s) => (
            <div key={s.nombre} className="duda">
              <div>
                <b>
                  {s.nombre} · <span className="num">{s.porcentaje}%</span>
                </b>
                <p>{s.tipo === 'empresa' ? 'Empresa socia' : 'Persona'}</p>
                <Fuente fuente={s.fuente} />
                {s.alerta && (
                  <div className="diferencia" style={{ marginTop: 8 }}>
                    {s.alerta.texto}
                    <br />
                    <Fuente fuente={s.alerta.fuente} />
                  </div>
                )}
              </div>
              {s.alerta ? <Chip estado="abierta" texto="Alerta" /> : <Chip estado="validada" texto="Sin alertas" />}
            </div>
          ))}
        </Tarjeta>
      </div>

      {conAgente ? (
        <SeccionAgente key={clave} entrevista={entrevista} dudas={perfil.dudas} pd={pd} alTerminar={() => navegar('/pyme/perfil')} />
      ) : (
        <div className="aviso aviso-validado aparecer">
          <span>
            <b>Todo cuadra.</b> No hace falta hablar con el agente.
          </span>
          <span style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <button className="btn btn-secundario" onClick={() => navegar('/pyme/orientacion')}>Ver la orientación</button>
            <button className="btn btn-primario" onClick={() => navegar('/pyme/perfil')}>Ver mi perfil</button>
          </span>
        </div>
      )}

      <Navegacion
        atras={{ a: '/pyme', texto: '1. Conectar' }}
        adelante={conAgente && !estado.entrevistaVista ? { a: '/pyme/perfil', texto: '3. Mi perfil' } : undefined}
      />
    </div>
  )
}

type EstadoVivo = 'conectando' | 'escucha' | 'habla' | 'termino'
const TEXTO_VIVO: Record<EstadoVivo, string> = { conectando: 'Conectando…', escucha: 'Te escucha', habla: 'Habla el agente', termino: 'Terminó la conversación' }

function SeccionAgente({ entrevista, dudas, pd, alTerminar }: { entrevista: Entrevista; dudas: Duda[]; pd: Pedido; alTerminar: () => void }) {
  const { estado, cambiar } = useDemo()
  const reloj = useReloj(entrevista.duracion, config.velocidadEntrevista)
  const audio = useRef<HTMLAudioElement>(null)
  const conv = useRef<HTMLDivElement>(null)
  const [empezo, setEmpezo] = useState(false)
  // Voz en vivo: los turnos llegan de ElevenLabs y el estado de cada duda, del servidor.
  const [vivo, setVivo] = useState<{ estado: EstadoVivo; turnos: { quien: 'agente' | 'pyme'; texto: string; repregunta?: boolean }[] } | null>(null)
  const [estadosVivo, setEstadosVivo] = useState<Record<string, Duda['estado']>>({})
  const [aviso, setAviso] = useState<string | null>(null)
  const llamada = useRef<Llamada | null>(null)
  useEffect(() => () => void llamada.current?.colgar(), [])
  const t = estado.entrevistaVista && !empezo ? entrevista.duracion : reloj.t
  const terminado = t >= entrevista.duracion

  // Con audio grabado, el audio manda el reloj.
  useEffect(() => {
    const a = audio.current
    if (!a) return
    if (reloj.andando) a.play().catch(() => {})
    else a.pause()
  }, [reloj.andando])

  useEffect(() => {
    if (terminado && empezo && !estado.entrevistaVista) cambiar({ entrevistaVista: true, revisado: true })
  }, [terminado, empezo, estado.entrevistaVista, cambiar])

  const turnos = vivo ? vivo.turnos : empezo || estado.entrevistaVista ? entrevista.turnos.filter((x) => x.t <= t) : []
  useEffect(() => {
    conv.current?.scrollTo({ top: conv.current.scrollHeight, behavior: 'smooth' })
  }, [turnos.length])

  // Estado de cada duda según lo que el agente ya marcó en el trace.
  const estados = useMemo(() => {
    const m: Record<string, Duda['estado']> = {}
    for (const e of entrevista.trace) if (e.duda && e.estado && e.t <= t) m[e.duda] = estadoDuda(e.estado)
    return m
  }, [entrevista.trace, t])

  const barras = useMemo(() => Array.from({ length: 96 }, (_, i) => 25 + Math.round(70 * Math.abs(Math.sin(i * 1.7) * Math.cos(i * 0.6)))), [])
  const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`

  const play = () => {
    if (!empezo) {
      setEmpezo(true)
      reloj.fijar(0)
      void usarEntrevistaGrabada(pd) // Mi perfil queda con las respuestas de la grabada
    }
    reloj.alternar()
  }

  const enVivo = async () => {
    setAviso(null)
    setVivo({ estado: 'conectando', turnos: [] })
    try {
      const l = await hablarConElAgente(pd, {
        turno: (quien, texto) => setVivo((v) => v && { ...v, turnos: [...v.turnos, { quien, texto }] }),
        modo: (m) => setVivo((v) => v && v.estado !== 'termino' ? { ...v, estado: m } : v),
        dudas: setEstadosVivo,
        fin: () => {
          llamada.current = null
          setVivo((v) => v && { ...v, estado: 'termino' })
          cambiar({ entrevistaVista: true, revisado: true })
        },
        error: (e) => setAviso(`Se cortó la conexión con el agente: ${e}`),
      })
      if (!l) {
        setVivo(null)
        if (!config.respaldoFicticio) {
          setAviso('El agente en vivo no está disponible ahora. Vuelve a intentar en un rato.')
          return
        }
        setAviso('El agente en vivo no está disponible ahora: te mostramos la entrevista grabada.')
        play()
        return
      }
      llamada.current = l
    } catch (e) {
      setVivo(null)
      const texto = e instanceof Error ? e.message : String(e)
      // Empresa real: el servidor dice por qué no hay voz, en simple. Se muestra tal cual.
      if ((e as { sinVoz?: boolean }).sinVoz) setAviso(texto)
      else setAviso(`No se pudo conectar con el agente (${texto}).${config.respaldoFicticio ? ' Puedes ver la entrevista grabada.' : ' Vuelve a intentar en un rato.'}`)
    }
  }
  const colgar = () => void llamada.current?.colgar()
  const terminoVivo = vivo?.estado === 'termino'

  return (
    <section style={{ display: 'grid', gap: 16 }}>
      <div className="aparecer" style={{ ['--i' as string]: 3 }}>
        <h2 style={{ fontSize: 'var(--text-xl)' }}>
          {dudas.length === 1 ? 'Hay 1 cosa que no cuadra' : `Hay ${dudas.length} cosas que no cuadran`}
        </h2>
        <p className="nota">Algo de tus documentos no cuadra entre una fuente y otra. El agente de voz pregunta solo por eso y no tiene costo. Habla con él en vivo: te pide el micrófono.</p>
      </div>

      <Tarjeta i={4}>
        {dudas.map((d) => (
          <div key={d.id} className="duda">
            <div>
              <b>{d.titulo}</b>
              <p>{d.evidencia}.</p>
              <Fuente fuente={d.fuente} />
            </div>
            <Chip estado={estadosVivo[d.id] ?? estados[d.id] ?? d.estado} />
          </div>
        ))}
      </Tarjeta>

      <Tarjeta i={5}>
          {entrevista.audio && <audio ref={audio} src={entrevista.audio} preload="auto" />}
          {aviso && <p className="nota" role="status">{aviso}</p>}
          {vivo ? (
            <div className="audio">
              <span className={`onda ${vivo.estado === 'habla' ? 'sonando' : ''}`} aria-hidden>
                {barras.slice(0, 48).map((h, i) => (
                  <span key={i} className={vivo.estado === 'habla' ? 'sonado' : ''} style={{ height: `${h}%` }} />
                ))}
              </span>
              <b role="status">{TEXTO_VIVO[vivo.estado]}</b>
              {!terminoVivo && (
                <button className="btn btn-secundario" onClick={colgar}>
                  Colgar
                </button>
              )}
            </div>
          ) : !empezo && !estado.entrevistaVista ? (
            <div className="audio" style={{ flexWrap: 'wrap' }}>
              <button className="btn btn-primario" onClick={enVivo}>
                🎙 Hablar con el agente
              </button>
              {config.respaldoFicticio && (
                <button className="btn btn-fantasma" onClick={play}>
                  ▶ Ver la entrevista grabada
                </button>
              )}
            </div>
          ) : (
          <div className="audio">
            <button
              className={`btn ${terminado ? 'btn-secundario' : 'btn-primario'}`}
              onClick={play}
              aria-label={reloj.andando ? 'Pausar la entrevista' : 'Reproducir la entrevista'}
            >
              {reloj.andando ? '❚❚ Pausa' : terminado ? '↺ Repetir' : empezo ? '▶ Seguir' : '▶ Aclarar con el agente'}
            </button>
            <div className={`onda ${reloj.andando ? 'sonando' : ''}`} aria-hidden>
              {barras.map((h, i) => (
                <span key={i} className={i / barras.length < t / entrevista.duracion ? 'sonado' : ''} style={{ height: `${h}%` }} />
              ))}
            </div>
            <span className="num etiqueta">
              {mmss(t)} / {mmss(entrevista.duracion)}
            </span>
          </div>
          )}
          <div ref={conv} className="conv" style={{ maxHeight: 380, overflowY: 'auto', paddingRight: 4 }}>
            {turnos.length === 0 && <p className="nota">{vivo ? 'Cuando conecte, el agente te saluda y te pregunta por lo que no calza.' : 'Habla con el agente o mira cómo aclara tus dudas en la entrevista grabada.'}</p>}
            {turnos.map((x, i) => (
              <div key={i} className={`burbuja aparecer ${x.quien === 'agente' ? 'b-agente' : 'b-pyme'} ${x.repregunta ? 'b-repregunta' : ''}`}>
                <div className="quien">
                  {x.quien === 'agente' ? entrevista.agente : entrevista.pyme}
                  {x.repregunta ? ' · repregunta' : ''}
                </div>
                {vivo ? <p>{x.texto}</p> : <Escribir texto={x.texto} activo={reloj.andando && i === turnos.length - 1} />}
              </div>
            ))}
          </div>
          {!vivo && !terminado && empezo && (
            <button className="btn btn-fantasma" style={{ marginTop: 8 }} onClick={reloj.saltarAlFinal}>
              Saltar al final
            </button>
          )}
      </Tarjeta>

      {(vivo ? terminoVivo : terminado) && (
        <div className="aviso aviso-validado aparecer">
          <span>
            <b>Listo.</b> Tus respuestas quedaron en tu perfil.
          </span>
          <button className="btn btn-primario" onClick={alTerminar}>Ver mi perfil</button>
        </div>
      )}
    </section>
  )
}
