// PLANTILLA: pendiente de validación de Danilo.
// 2. Revisión: cruce de fuentes, socios con sus alertas y, si algo no calza, la entrevista
// grabada con el agente (transcripción + trace). Botón primario: "Aclarar con el agente"
// mientras no termina; después, "Ver mi perfil".
import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Cargando, Chip, Contador, Fuente, Pasos, Tarjeta, Trace } from '../componentes/piezas'
import { config } from '../config'
import { estadoDuda, leerCruce, leerEntrevista, leerPerfil, leerPyme, type Duda, type Entrevista } from '../datos'
import { useDemo } from '../estado'
import { millones, rangoMeses } from '../formato'
import { useCargar, useReloj } from '../hooks'

export const PASOS_PYME = ['Conectar', 'Revisión', 'Mi perfil']

const TINTA_BARRA: Record<string, string> = {
  FA: 'var(--color-fuente-sii)',
  PK: 'var(--color-fuente-payku)',
  ERP: 'var(--color-fuente-ventas)',
  BANCO: 'var(--color-fuente-banco)',
  DEC: 'var(--color-fuente-declarado)',
}

export function PymeRevision() {
  const navegar = useNavigate()
  const pyme = useCargar(leerPyme)
  const cruce = useCargar(leerCruce)
  const perfil = useCargar(() => leerPerfil('primera'))
  const entrevista = useCargar(leerEntrevista)

  if (!pyme || !cruce || !perfil || !entrevista) return <Cargando texto="Cruzando tus fuentes" />

  const hayDudas = perfil.dudas.length > 0
  const conAgente = hayDudas || !config.entrevistaSoloConDudas
  const maximo = Math.max(...cruce.filas.map((f) => f.monto))

  return (
    <div style={{ display: 'grid', gap: 24 }}>
      <Pasos actual={1} nombres={PASOS_PYME} />
      <div className="aparecer">
        <h1 style={{ fontSize: 'var(--text-3xl)' }}>Lo que encontramos en tus datos</h1>
        <p className="nota">
          {pyme.razonSocial} · 12 meses, de {pyme.periodo}
        </p>
      </div>

      <div style={{ display: 'grid', gap: 16, gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))' }}>
        <Tarjeta i={1}>
          <div className="etiqueta">Ventas al mes según cada fuente</div>
          {cruce.filas.map((f, i) => (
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
          {cruce.duda && (
            <div className="diferencia aparecer" style={{ ['--i' as string]: 5 }}>
              <b>No calza de {rangoMeses(cruce.duda.fuente.detalle)}:</b> {cruce.duda.evidencia}. El agente te va a preguntar por qué.
              <br />
              <Fuente fuente={cruce.duda.fuente} />
            </div>
          )}
        </Tarjeta>

        <Tarjeta i={2}>
          <div className="etiqueta">Quién representa a la empresa y sus socios de más de 10%</div>
          <div className="duda" style={{ borderTop: 0 }}>
            <div>
              <b>{pyme.representante.nombre}</b>
              <p>Representante · entró con ClaveÚnica</p>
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
        <SeccionAgente entrevista={entrevista} dudas={perfil.dudas} alTerminar={() => navegar('/pyme/perfil')} />
      ) : (
        <div className="aviso aviso-validado aparecer">
          <span>
            <b>Todo calza.</b> No hace falta hablar con el agente.
          </span>
          <button className="btn btn-primario" onClick={() => navegar('/pyme/perfil')}>Ver mi perfil</button>
        </div>
      )}
    </div>
  )
}

function SeccionAgente({ entrevista, dudas, alTerminar }: { entrevista: Entrevista; dudas: Duda[]; alTerminar: () => void }) {
  const { estado, cambiar } = useDemo()
  const reloj = useReloj(entrevista.duracion, config.velocidadEntrevista)
  const audio = useRef<HTMLAudioElement>(null)
  const conv = useRef<HTMLDivElement>(null)
  const [empezo, setEmpezo] = useState(false)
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

  const turnos = empezo || estado.entrevistaVista ? entrevista.turnos.filter((x) => x.t <= t) : []
  useEffect(() => {
    conv.current?.scrollTo({ top: conv.current.scrollHeight, behavior: 'smooth' })
  }, [turnos.length])

  // Estado de cada duda según lo que el agente ya marcó en el trace.
  const estados = useMemo(() => {
    const m: Record<string, Duda['estado']> = {}
    for (const e of entrevista.trace) if (e.duda && e.estado && e.t <= t) m[e.duda] = estadoDuda(e.estado)
    return m
  }, [entrevista.trace, t])

  const barras = useMemo(() => Array.from({ length: 64 }, (_, i) => 25 + Math.round(70 * Math.abs(Math.sin(i * 1.7) * Math.cos(i * 0.6)))), [])
  const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`

  const play = () => {
    if (!empezo) {
      setEmpezo(true)
      reloj.fijar(0)
    }
    reloj.alternar()
  }

  return (
    <section style={{ display: 'grid', gap: 16 }}>
      <div className="aparecer" style={{ ['--i' as string]: 3 }}>
        <h2 style={{ fontSize: 'var(--text-xl)' }}>
          Hay {dudas.length} cosas que el banco te va a preguntar{' '}
          {config.mostrarAgentePagado && <span className="chip chip-abierta" style={{ verticalAlign: 'middle' }}>Plan pagado</span>}
        </h2>
        <p className="nota">El agente de voz pregunta solo por lo que no calza. La conversación en vivo dura más de un minuto: aquí está grabada.</p>
      </div>

      <Tarjeta i={4}>
        {dudas.map((d) => (
          <div key={d.id} className="duda">
            <div>
              <b>{d.titulo}</b>
              <p>{d.evidencia}.</p>
              <Fuente fuente={d.fuente} />
            </div>
            <Chip estado={estados[d.id] ?? d.estado} />
          </div>
        ))}
      </Tarjeta>

      <div style={{ display: 'grid', gap: 16, gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))' }}>
        <Tarjeta i={5}>
          {entrevista.audio && <audio ref={audio} src={entrevista.audio} preload="auto" />}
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
          <div ref={conv} className="conv" style={{ maxHeight: 380, overflowY: 'auto', paddingRight: 4 }}>
            {turnos.length === 0 && <p className="nota">Dale play para escuchar cómo el agente aclara tus dudas.</p>}
            {turnos.map((x, i) => (
              <div key={i} className={`burbuja aparecer ${x.quien === 'agente' ? 'b-agente' : 'b-pyme'} ${x.repregunta ? 'b-repregunta' : ''}`}>
                <div className="quien">
                  {x.quien === 'agente' ? entrevista.agente : entrevista.pyme}
                  {x.repregunta ? ' · repregunta' : ''}
                </div>
                {x.texto}
              </div>
            ))}
          </div>
          {!terminado && empezo && (
            <button className="btn btn-fantasma" style={{ marginTop: 8 }} onClick={reloj.saltarAlFinal}>
              Saltar al final
            </button>
          )}
        </Tarjeta>
        <div className="aparecer" style={{ ['--i' as string]: 6 }}>
          <Trace eventos={entrevista.trace} hasta={empezo || estado.entrevistaVista ? t : -1} />
        </div>
      </div>

      {terminado && (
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
