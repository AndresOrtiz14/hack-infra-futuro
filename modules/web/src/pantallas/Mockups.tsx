// PLANTILLA: pendiente de validación de Danilo.
// Propuestas para elegir (ruta /mockups, fuera de la navegación). Cada bloque trae opciones con
// recursos y efectos distintos, todas con la paleta de Apta. ★ = la que está hoy en la app.
// Los números salen del modelo de Marco (escenario $15 M a 24 meses) por src/datos.ts.
import { useEffect, useState, type ReactNode } from 'react'
import { IconoFuente, TRAZOS } from '../componentes/Iconos'
import { Chip, Logo } from '../componentes/piezas'
import { config } from '../config'
import { leerCruce, leerPerfil, type Perfil } from '../datos'
import { millones } from '../formato'
import { useCargar } from '../hooks'
import './mockups.css'

const FUENTES = ['FA', 'PK', 'BANCO', 'VENTAS', 'ERP'] as const
const NOMBRES: Record<string, string> = { FA: 'SII', PK: 'Pasarela de pago', BANCO: 'Banco (Fintoc)', VENTAS: 'Sistema de ventas', ERP: 'ERP' }
const PEDIDO = { monto: 15_000_000, plazoMeses: 24 }
const espera = (ms: number) => new Promise((ok) => setTimeout(ok, ms))

// ---------- Marco de cada bloque y opción ----------

function Bloque({ n, titulo, nota, children }: { n: number; titulo: string; nota: string; children: ReactNode }) {
  return (
    <section style={{ display: 'grid', gap: 12 }}>
      <div>
        <h2 style={{ fontSize: 'var(--text-xl)' }}>
          {n}. {titulo}
        </h2>
        <p className="nota">{nota}</p>
      </div>
      <div style={{ display: 'grid', gap: 16, gridTemplateColumns: 'repeat(auto-fit, minmax(min(260px, 100%), 1fr))' }}>{children}</div>
    </section>
  )
}

function Opcion({ letra, nombre, recurso, actual = false, children }: { letra: string; nombre: string; recurso: string; actual?: boolean; children: (vuelta: number) => ReactNode }) {
  const [vuelta, setVuelta] = useState(0)
  return (
    <div className="tarjeta" style={{ display: 'grid', gap: 12, alignContent: 'start' }}>
      <div>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
          <b>
            {letra} · {nombre}
          </b>
          {actual && <span className="etiqueta">★ hoy</span>}
        </div>
        <span className="etiqueta">{recurso}</span>
      </div>
      <div key={vuelta} style={{ minHeight: 120, display: 'grid', alignContent: 'center', gap: 10 }}>
        {children(vuelta)}
      </div>
      <button className="btn btn-fantasma" style={{ justifySelf: 'start', paddingLeft: 0 }} onClick={() => setVuelta((v) => v + 1)}>
        ↺ Ver de nuevo
      </button>
    </div>
  )
}

// ---------- Recursos ----------

function IconoTrazado({ fuente, tam = 28 }: { fuente: string; tam?: number }) {
  return (
    <svg className="mk-trazar" width={tam} height={tam} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {(TRAZOS[fuente] ?? []).map((d) => (
        <path key={d} d={d} pathLength={1} />
      ))}
    </svg>
  )
}

function IconoAnillo({ fuente, avance = 1 }: { fuente: string; avance?: number }) {
  const largo = 2 * Math.PI * 25
  return (
    <span style={{ position: 'relative', width: 56, height: 56, display: 'inline-grid', placeItems: 'center' }}>
      <svg className="mk-anillo" width="56" height="56" viewBox="0 0 56 56" style={{ position: 'absolute', inset: 0, transform: 'rotate(-90deg)' }} aria-hidden>
        <circle cx="28" cy="28" r="25" fill="none" stroke="#e5e5e5" strokeWidth="3" />
        <circle
          className="mk-arco"
          cx="28"
          cy="28"
          r="25"
          fill="none"
          stroke="var(--color-azul)"
          strokeWidth="3"
          strokeLinecap="round"
          strokeDasharray={largo}
          style={{ ['--largo' as string]: largo, ['--hasta' as string]: largo * (1 - avance) }}
        />
      </svg>
      <IconoTrazado fuente={fuente} tam={24} />
    </span>
  )
}

/** Número que "rueda" dígito por dígito, como un odómetro. */
function Odometro({ texto }: { texto: string }) {
  return (
    <span className="mk-odometro" aria-label={texto}>
      {[...texto].map((c, i) =>
        /\d/.test(c) ? (
          <span key={i} className="mk-digito" style={{ transform: `translateY(-${Number(c)}em)` }} aria-hidden>
            {Array.from({ length: 10 }, (_, d) => (
              <span key={d}>{d}</span>
            ))}
          </span>
        ) : (
          <span key={i} aria-hidden style={{ whiteSpace: 'pre' }}>
            {c}
          </span>
        ),
      )}
    </span>
  )
}

/** Odómetro que arranca en ceros y gira a su valor al montarse. */
function OdometroQueGira({ texto }: { texto: string }) {
  const [mostrar, setMostrar] = useState(texto.replace(/\d/g, '0'))
  useEffect(() => {
    const id = setTimeout(() => setMostrar(texto), 60)
    return () => clearTimeout(id)
  }, [texto])
  return <Odometro texto={mostrar} />
}

function useReloj(hasta: number, ms: number) {
  const [t, setT] = useState(0)
  useEffect(() => {
    const id = setInterval(() => setT((x) => Math.min(hasta, x + 1)), ms)
    return () => clearInterval(id)
  }, [hasta, ms])
  return t
}

// ---------- Opciones con estado propio ----------

function ConectarConBoton() {
  const [estado, setEstado] = useState<'nada' | 'llenando' | 'lleno'>('nada')
  const ir = async () => {
    setEstado('llenando')
    await espera(1300)
    setEstado('lleno')
  }
  return (
    <button className={`btn btn-secundario mk-llenable ${estado === 'llenando' ? 'llenando' : ''} ${estado === 'lleno' ? 'lleno' : ''}`} onClick={ir} disabled={estado !== 'nada'}>
      <span>{estado === 'lleno' ? '✓ Conectada' : estado === 'llenando' ? 'Conectando…' : 'Conectar SII'}</span>
    </button>
  )
}

function ConectarDeslizando() {
  const [v, setV] = useState(0)
  const listo = v >= 96
  return listo ? (
    <div className="mk-caer">
      <Chip estado="validada" texto="Banco conectado" />
    </div>
  ) : (
    <div style={{ display: 'grid', gap: 6 }}>
      <input className="mk-deslizar" type="range" min={0} max={100} value={v} onChange={(e) => setV(Number(e.target.value))} onPointerUp={() => !listo && setV(0)} aria-label="Desliza para conectar el banco" />
      <span className="etiqueta">Desliza para autorizar al banco →</span>
    </div>
  )
}

function ConectarTodasSegmentos() {
  const [n, setN] = useState(0)
  const ir = async () => {
    for (let i = 1; i <= 5; i++) {
      await espera(450)
      setN(i)
    }
  }
  return (
    <>
      <div className="mk-segmentos">
        {FUENTES.map((f, i) => (
          <span key={f}>{i < n && <i />}</span>
        ))}
      </div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span className="num etiqueta">{n} de 5</span>
        <button className="btn btn-primario" onClick={ir} disabled={n > 0}>
          {n === 5 ? '✓ Listo' : 'Conectar todas'}
        </button>
      </div>
    </>
  )
}

function ConectarTodasHub() {
  const [n, setN] = useState(0)
  const ir = async () => {
    for (let i = 1; i <= 5; i++) {
      await espera(380)
      setN(i)
    }
  }
  const pos = FUENTES.map((_, i) => {
    const a = (-90 + i * 72) * (Math.PI / 180)
    return { x: 130 + 95 * Math.cos(a), y: 105 + 80 * Math.sin(a) }
  })
  return (
    <div style={{ display: 'grid', gap: 8, justifyItems: 'center' }}>
      <div style={{ position: 'relative', width: 260, height: 210 }}>
        <svg width="260" height="210" style={{ position: 'absolute', inset: 0 }} aria-hidden>
          {pos.map((p, i) => (
            <line key={i} x1={130} y1={105} x2={p.x} y2={p.y} stroke={i < n ? 'var(--color-negro)' : '#e5e5e5'} strokeWidth="1.5" strokeDasharray={i < n ? undefined : '3 4'} />
          ))}
        </svg>
        <span style={{ position: 'absolute', left: 130 - 26, top: 105 - 26, width: 52, height: 52, borderRadius: 12, background: 'var(--color-negro)', color: '#fff', display: 'grid', placeItems: 'center', fontWeight: 700 }}>
          {n}/5
        </span>
        {pos.map((p, i) => (
          <span key={i} style={{ position: 'absolute', left: p.x - 22, top: p.y - 22 }} className={i < n ? 'mk-caer' : ''}>
            <IconoFuente fuente={FUENTES[i]} estilo={i < n ? 'negro' : 'borde'} />
          </span>
        ))}
      </div>
      <button className="btn btn-primario" onClick={ir} disabled={n > 0}>
        {n === 5 ? '✓ Todo conectado' : 'Conectar todas'}
      </button>
    </div>
  )
}

function MontoConCuota({ cuotas }: { cuotas: Record<number, number> }) {
  const [m, setM] = useState(15)
  return (
    <>
      <div className="opciones">
        {config.montosM.map((x) => (
          <button key={x} className="opcion" aria-pressed={x === m} onClick={() => setM(x)} style={{ display: 'grid', lineHeight: 1.2, padding: '6px 14px' }}>
            ${x} M<span className="etiqueta" style={{ color: 'inherit', opacity: 0.8 }}>{cuotas[x] ? `${millones(cuotas[x])}/mes` : '…'}</span>
          </button>
        ))}
      </div>
      <span className="etiqueta">Cuota a 24 meses · calculada por el modelo</span>
    </>
  )
}

function MontoOdometro() {
  const [m, setM] = useState(15)
  return (
    <>
      <Odometro texto={`$${String(m).padStart(2, '0')} M`} />
      <input className="rango" type="range" min={5} max={25} step={5} value={m} onChange={(e) => setM(Number(e.target.value))} aria-label="Monto" />
    </>
  )
}

function MontoDial() {
  const [m, setM] = useState(15)
  const f = (m - 5) / 20
  return (
    <div style={{ display: 'grid', justifyItems: 'center', gap: 4 }}>
      <svg width="200" height="112" viewBox="0 0 200 112" aria-hidden>
        <path d="M20 100 A80 80 0 0 1 180 100" fill="none" stroke="#e5e5e5" strokeWidth="12" strokeLinecap="round" pathLength={100} />
        <path d="M20 100 A80 80 0 0 1 180 100" fill="none" stroke="var(--color-negro)" strokeWidth="12" strokeLinecap="round" pathLength={100} strokeDasharray={`${f * 100} 100`} style={{ transition: 'stroke-dasharray .4s cubic-bezier(.2,.7,.2,1)' }} />
        <text x="100" y="92" textAnchor="middle" style={{ font: '700 28px var(--font-titulo)' }}>${m} M</text>
      </svg>
      <div style={{ display: 'flex', gap: 8 }}>
        <button className="btn btn-secundario" onClick={() => setM((x) => Math.max(5, x - 5))} aria-label="Menos">−</button>
        <button className="btn btn-secundario" onClick={() => setM((x) => Math.min(25, x + 5))} aria-label="Más">+</button>
      </div>
    </div>
  )
}

function Karaoke() {
  const frase = 'Entre marzo y junio cobraste 34,3 millones por tu pasarela de pago, pero al SII declaraste 26,3. ¿Qué pasó esos meses?'.split(' ')
  const t = useReloj(frase.length, 260)
  return (
    <>
      <div className="mk-eq" aria-hidden>
        {Array.from({ length: 14 }, (_, i) => (
          <span key={i} style={{ animationDelay: `${(i % 5) * 0.12}s`, animationPlayState: t < frase.length ? 'running' : 'paused' }} />
        ))}
      </div>
      <p className="mk-subtitulo">
        {frase.map((w, i) => (
          <span key={i} className={i < t ? 'dicha' : 'por-decir'}>
            {w}{' '}
          </span>
        ))}
      </p>
    </>
  )
}

function Orbe() {
  const turnos = ['Agente: ¿Qué pasó esos meses?', 'Carolina: Un cliente me pagó por adelantado.', 'Agente: ¿Las facturas son del mismo cliente?']
  const t = useReloj(turnos.length * 2, 900)
  const i = Math.min(turnos.length - 1, Math.floor(t / 2))
  const habla = turnos[i].startsWith('Agente') && t < turnos.length * 2
  return (
    <div style={{ display: 'grid', justifyItems: 'center', gap: 12, textAlign: 'center' }}>
      <div className={`mk-orbe ${habla ? '' : 'callado'}`}>{habla ? 'habla' : 'escucha'}</div>
      <p key={i} className="mk-caer" style={{ margin: 0 }}>
        {turnos[i]}
      </p>
    </div>
  )
}

function MaquinaDeEscribir() {
  const texto = 'Fue un cliente de banquetería que me pagó por adelantado.'
  const t = useReloj(texto.length, 45)
  return (
    <div className="burbuja b-pyme" style={{ alignSelf: 'stretch', maxWidth: '100%' }}>
      <div className="quien">Carolina</div>
      <span className={t < texto.length ? 'mk-cursor' : ''}>{texto.slice(0, t)}</span>
    </div>
  )
}

function DudaTimeline() {
  const pasos = ['Detectada', 'Preguntada', 'Explicada']
  const t = useReloj(3, 700)
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 0 }}>
      {pasos.map((p, i) => (
        <div key={p} style={{ display: 'flex', alignItems: 'center', flex: i < 2 ? 1 : 'none' }}>
          <div style={{ display: 'grid', justifyItems: 'center', gap: 4 }}>
            <span
              style={{
                width: 28,
                height: 28,
                borderRadius: '50%',
                display: 'grid',
                placeItems: 'center',
                border: `2px solid ${i < t ? (i === 2 ? 'var(--color-explicada)' : 'var(--color-negro)') : '#e5e5e5'}`,
                background: i < t && i === 2 ? 'var(--color-explicada-bg)' : '#fff',
                transition: 'all .3s',
              }}
            >
              {i < t ? '✓' : ''}
            </span>
            <span className="etiqueta">{p}</span>
          </div>
          {i < 2 && <span style={{ flex: 1, height: 2, margin: '0 6px 22px', background: i < t - 1 ? 'var(--color-negro)' : '#e5e5e5', transition: 'background .3s' }} />}
        </div>
      ))}
    </div>
  )
}

function DudasProgreso() {
  const t = useReloj(2, 900)
  return (
    <>
      <div style={{ display: 'flex', justifyContent: 'space-between' }}>
        <b>Dudas resueltas</b>
        <OdometroChico n={t} />
      </div>
      <div className="area-barra" style={{ height: 12 }}>
        <span style={{ width: `${(t / 2) * 100}%`, background: 'var(--color-explicada)', transition: 'width .6s cubic-bezier(.2,.7,.2,1)' }} />
      </div>
      <span className="etiqueta">{t === 2 ? 'Todo listo para compartir' : 'El agente está aclarando…'}</span>
    </>
  )
}

function OdometroChico({ n }: { n: number }) {
  return (
    <span className="num">
      <b>{n}</b> de 2
    </span>
  )
}

function CargaCheck() {
  const t = useReloj(1, 1200)
  return t === 0 ? (
    <div className="mk-barra-sup">
      <i />
    </div>
  ) : (
    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }} className="mk-caer">
      <span className="logo-marca">
        <svg className="mk-trazar" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M5 12.5l4.5 4.5L19 7.5" pathLength={1} />
        </svg>
      </span>
      <b>Listo: tus 5 fuentes están cruzadas</b>
    </div>
  )
}

function TarjetaGiro({ perfil }: { perfil: Perfil }) {
  const [girada, setGirada] = useState(false)
  const d = perfil.datos[0]
  return (
    <div className={`mk-giro ${girada ? 'girada' : ''}`} onClick={() => setGirada((g) => !g)} role="button" tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && setGirada((g) => !g)} aria-label="Ver la fuente del dato">
      <div className="mk-giro-in">
        <div className="mk-cara">
          <div className="etiqueta">{d.etiqueta} · toca para ver la fuente</div>
          <div className="dato-valor">{millones(d.valor)}</div>
        </div>
        <div className="mk-cara atras">
          <div style={{ fontSize: 'var(--text-xs)', color: '#a3a3a3' }}>Fuente</div>
          <b>SII · boletas y facturas</b>
          <div style={{ fontSize: 'var(--text-xs)', color: '#a3a3a3' }}>Promedio de dic-2025 a nov-2026</div>
        </div>
      </div>
    </div>
  )
}

// ---------- Gráficos ----------

function Radar({ perfil }: { perfil: Perfil }) {
  const c = 100
  const r = 78
  const punto = (i: number, f: number) => {
    const a = (-90 + i * 72) * (Math.PI / 180)
    return `${c + r * f * Math.cos(a)},${c + r * f * Math.sin(a)}`
  }
  const anillo = (f: number) => perfil.areas.map((_, i) => punto(i, f)).join(' ')
  return (
    <svg viewBox="0 0 200 200" width="100%" style={{ maxWidth: 240, justifySelf: 'center' }} role="img" aria-label="Puntaje por área en forma de radar">
      {[0.25, 0.5, 0.75, 1].map((f) => (
        <polygon key={f} points={anillo(f)} fill="none" stroke="#e5e5e5" />
      ))}
      <polygon className="mk-centro" points={perfil.areas.map((a, i) => punto(i, a.puntaje / 100)).join(' ')} fill="var(--color-azul-suave)" stroke="var(--color-azul)" strokeWidth="2" style={{ transformOrigin: '100px 100px' }} />
      {perfil.areas.map((a, i) => {
        const [x, y] = punto(i, 1.18).split(',').map(Number)
        return (
          <text key={a.id} x={x} y={y} textAnchor="middle" dominantBaseline="middle" style={{ font: '600 14px var(--font-sans)' }}>
            {a.puntaje}
          </text>
        )
      })}
    </svg>
  )
}

function Medidor({ valor }: { valor: number }) {
  return (
    <svg viewBox="0 0 200 120" width="100%" style={{ maxWidth: 240, justifySelf: 'center' }} role="img" aria-label={`Puntaje ${valor} de 100`}>
      <path d="M20 100 A80 80 0 0 1 180 100" fill="none" stroke="#e5e5e5" strokeWidth="14" pathLength={100} />
      <path className="mk-trazar" d="M20 100 A80 80 0 0 1 180 100" fill="none" stroke="var(--color-negro)" strokeWidth="14" pathLength={100} strokeDasharray={`${valor} 100`} style={{ strokeDasharray: `${valor} 100` }} />
      <line className="mk-aguja" x1="100" y1="100" x2="100" y2="34" stroke="var(--color-rosa)" strokeWidth="3" strokeLinecap="round" style={{ ['--ang' as string]: `${-90 + valor * 1.8}deg` }} />
      <circle cx="100" cy="100" r="6" fill="var(--color-negro)" />
      <text x="100" y="80" textAnchor="middle" style={{ font: '700 26px var(--font-titulo)' }}>{Math.round(valor)}</text>
    </svg>
  )
}

function Anillos({ perfil }: { perfil: Perfil }) {
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: 6 }}>
      {perfil.areas.map((a) => (
        <div key={a.id} style={{ display: 'grid', justifyItems: 'center', gap: 2, textAlign: 'center' }}>
          <svg width="48" height="48" viewBox="0 0 48 48" style={{ transform: 'rotate(-90deg)' }} aria-hidden>
            <circle cx="24" cy="24" r="20" fill="none" stroke="#e5e5e5" strokeWidth="5" />
            <circle className="mk-trazar" cx="24" cy="24" r="20" fill="none" stroke="var(--color-negro)" strokeWidth="5" strokeLinecap="round" pathLength={100} strokeDasharray={`${a.puntaje} 100`} style={{ strokeDasharray: `${a.puntaje} 100` }} />
          </svg>
          <b className="num">{a.puntaje}</b>
        </div>
      ))}
    </div>
  )
}

// ---------- Página ----------

export function Mockups() {
  const perfil = useCargar(() => leerPerfil('segunda', PEDIDO))
  const cruce = useCargar(leerCruce)
  const cuotas = useCargar(async () => {
    const r: Record<number, number> = {}
    for (const m of config.montosM) r[m] = (await leerPerfil('primera', { monto: m * 1_000_000, plazoMeses: 24 })).datos[2].valor
    return r
  })
  if (!perfil || !cruce || !cuotas) return null

  const filas = cruce.filas.filter((f) => f.fuente !== 'BANCO')
  const sii = filas.find((f) => f.fuente === 'FA')!.monto
  const max = Math.max(...filas.map((f) => f.monto))
  const tinta: Record<string, string> = { FA: 'var(--color-fuente-sii)', PK: 'var(--color-fuente-payku)', VENTAS: '#a3a3a3' }

  return (
    <div style={{ display: 'grid', gap: 48 }}>
      <div>
        <Logo />
        <h1 style={{ fontSize: 'var(--text-3xl)', marginTop: 16 }}>Propuestas para elegir</h1>
        <p className="nota">
          Cada opción usa un recurso distinto (íconos que se dibujan, anillos, interruptores, odómetro, radar, sellos…). Toca "Ver de nuevo" para repetir la animación. Dime la letra de cada bloque, por ejemplo 1B, 2D, 6C, y la aplico.
        </p>
      </div>

      <Bloque n={1} titulo="Íconos de las conexiones" nota="Qué pasa con el ícono cuando la fuente se conecta.">
        <Opcion letra="A" nombre="Estático con borde" recurso="Ícono de línea fijo" actual>
          {() => (
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
              {FUENTES.map((f) => (
                <IconoFuente key={f} fuente={f} />
              ))}
            </div>
          )}
        </Opcion>
        <Opcion letra="B" nombre="Se dibuja al conectar" recurso="Trazo SVG animado">
          {() => (
            <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap' }}>
              {FUENTES.map((f) => (
                <IconoTrazado key={f} fuente={f} />
              ))}
            </div>
          )}
        </Opcion>
        <Opcion letra="C" nombre="Anillo de progreso" recurso="Círculo que se completa">
          {() => (
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {FUENTES.map((f, i) => (
                <IconoAnillo key={f} fuente={f} avance={i < 3 ? 1 : 0.4} />
              ))}
            </div>
          )}
        </Opcion>
        <Opcion letra="D" nombre="Pulso mientras conecta" recurso="Onda que se expande">
          {() => (
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
              {FUENTES.map((f, i) => (
                <span key={f} className={i === 2 ? 'mk-pulso' : ''} style={{ borderRadius: 'var(--radius-md)' }}>
                  <IconoFuente fuente={f} estilo={i < 2 ? 'negro' : 'borde'} />
                </span>
              ))}
            </div>
          )}
        </Opcion>
      </Bloque>

      <Bloque n={2} titulo="Conectar una fuente" nota="El gesto para autorizar cada fuente.">
        <Opcion letra="A" nombre="Botón y chip" recurso="Cambio de estado simple" actual>
          {() => (
            <div className="conexion" style={{ borderTop: 0 }}>
              <IconoFuente fuente="FA" />
              <b className="conexion-texto">SII</b>
              <Chip estado="validada" texto="Conectada" />
            </div>
          )}
        </Opcion>
        <Opcion letra="B" nombre="Interruptor" recurso="Switch con rebote">
          {() => (
            <div style={{ display: 'grid', gap: 8 }}>
              {FUENTES.slice(0, 3).map((f, i) => (
                <label key={f} style={{ display: 'flex', alignItems: 'center', gap: 12, cursor: 'pointer' }}>
                  <IconoFuente fuente={f} />
                  <span style={{ flex: 1 }}>{NOMBRES[f]}</span>
                  <span className="mk-switch">
                    <input type="checkbox" defaultChecked={i === 0} aria-label={`Conectar ${NOMBRES[f]}`} />
                    <span />
                  </span>
                </label>
              ))}
            </div>
          )}
        </Opcion>
        <Opcion letra="C" nombre="Botón que se llena" recurso="El botón es la barra de progreso">
          {() => <ConectarConBoton />}
        </Opcion>
        <Opcion letra="D" nombre="Deslizar para autorizar" recurso="Gesto de confirmar (como en el celular)">
          {() => <ConectarDeslizando />}
        </Opcion>
      </Bloque>

      <Bloque n={3} titulo="Conectar todas" nota="Cómo se ve conectar las 5 de una vez.">
        <Opcion letra="A" nombre="Botón secundario" recurso="Botón y contador" actual>
          {() => (
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span className="etiqueta">0 de 5 conectadas</span>
              <button className="btn btn-secundario">Conectar todas</button>
            </div>
          )}
        </Opcion>
        <Opcion letra="B" nombre="Barra en segmentos" recurso="Un segmento por fuente que se llena">
          {() => <ConectarTodasSegmentos />}
        </Opcion>
        <Opcion letra="C" nombre="Diagrama: Apta al centro" recurso="Las fuentes se unen al centro una a una">
          {() => <ConectarTodasHub />}
        </Opcion>
      </Bloque>

      <Bloque n={4} titulo="Elegir cuánto pide" nota="Montos de $5 M a $25 M. La cuota sale del modelo de Marco.">
        <Opcion letra="A" nombre="Botones de monto" recurso="Botones que se marcan" actual>
          {() => (
            <div className="opciones">
              {config.montosM.map((m) => (
                <button key={m} className="opcion" aria-pressed={m === 15}>
                  ${m} M
                </button>
              ))}
            </div>
          )}
        </Opcion>
        <Opcion letra="B" nombre="Botones con la cuota" recurso="Cada monto muestra su cuota al mes">
          {() => <MontoConCuota cuotas={cuotas} />}
        </Opcion>
        <Opcion letra="C" nombre="Barra con odómetro" recurso="Los dígitos ruedan al mover la barra">
          {() => <MontoOdometro />}
        </Opcion>
        <Opcion letra="D" nombre="Medidor circular" recurso="Arco que se llena con − y +">
          {() => <MontoDial />}
        </Opcion>
      </Bloque>

      <Bloque n={5} titulo="Gráfico del cruce de ventas" nota="Ventas al mes según cada fuente (modelo de Marco).">
        <Opcion letra="A" nombre="Barras horizontales" recurso="Barras que crecen" actual>
          {() =>
            filas.map((f, i) => (
              <div key={f.fuente} className="cruce-fila" style={{ gridTemplateColumns: '110px 1fr 64px', margin: '4px 0' }}>
                <span>{f.etiqueta}</span>
                <div className="cruce-barra">
                  <span className="crecer" style={{ width: `${(f.monto / max) * 100}%`, background: tinta[f.fuente], ['--i' as string]: i }} />
                </div>
                <span className="cruce-monto">{millones(f.monto)}</span>
              </div>
            ))
          }
        </Opcion>
        <Opcion letra="B" nombre="La diferencia rayada" recurso="Barra contra el SII con la brecha marcada">
          {() =>
            filas
              .filter((f) => f.fuente !== 'FA')
              .map((f, i) => {
                const desde = Math.min(f.monto, sii) / max
                const hasta = Math.max(f.monto, sii) / max
                return (
                  <div key={f.fuente} style={{ display: 'grid', gap: 4 }}>
                    <span>
                      {f.etiqueta} vs SII · <b className="num" style={{ color: 'var(--color-rosa)' }}>{f.monto > sii ? '+' : '−'}{millones(Math.abs(f.monto - sii))}</b>
                    </span>
                    <div style={{ position: 'relative', height: 16, background: '#fafafa', borderRadius: 999 }}>
                      <span className="crecer" style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: `${desde * 100}%`, background: 'var(--color-negro)', borderRadius: 999, ['--i' as string]: i }} />
                      <span
                        className="aparecer"
                        style={{
                          position: 'absolute',
                          left: `${desde * 100}%`,
                          top: 0,
                          bottom: 0,
                          width: `${(hasta - desde) * 100}%`,
                          background: 'repeating-linear-gradient(45deg, var(--color-rosa) 0 4px, var(--color-rosa-suave) 4px 8px)',
                          borderRadius: '0 999px 999px 0',
                          ['--i' as string]: 4,
                        }}
                      />
                    </div>
                  </div>
                )
              })
          }
        </Opcion>
        <Opcion letra="C" nombre="Puntos sobre una línea" recurso="Gráfico de puntos con el SII como referencia">
          {() => {
            const min = Math.min(...filas.map((f) => f.monto)) * 0.9
            const x = (v: number) => 20 + ((v - min) / (max * 1.05 - min)) * 240
            return (
              <svg viewBox="0 0 280 110" width="100%" role="img" aria-label="Ventas por fuente en una línea">
                <line x1="20" y1="60" x2="260" y2="60" stroke="#e5e5e5" strokeWidth="2" />
                <line x1={x(sii)} y1="20" x2={x(sii)} y2="80" stroke="var(--color-negro)" strokeDasharray="3 3" />
                {filas.map((f, i) => (
                  <g key={f.fuente} className="mk-caer" style={{ animationDelay: `${i * 0.2}s` }}>
                    <circle cx={x(f.monto)} cy="60" r="8" fill={f.fuente === 'FA' ? 'var(--color-negro)' : tinta[f.fuente]} />
                    <text x={x(f.monto)} y={i % 2 ? 98 : 36} textAnchor="middle" style={{ font: '600 14px var(--font-sans)' }}>
                      {millones(f.monto)}
                    </text>
                  </g>
                ))}
              </svg>
            )
          }}
        </Opcion>
        <Opcion letra="D" nombre="Columnas que suben" recurso="Columnas con el número encima">
          {() => (
            <div style={{ display: 'flex', alignItems: 'flex-end', gap: 14, height: 150 }}>
              {filas.map((f, i) => (
                <div key={f.fuente} style={{ flex: 1, display: 'grid', gap: 4, justifyItems: 'center' }}>
                  <b className="num">{millones(f.monto)}</b>
                  <div className="mk-centro" style={{ width: '100%', height: (f.monto / max) * 90, background: tinta[f.fuente], borderRadius: 'var(--radius-sm)', transformOrigin: 'bottom', animationDelay: `${i * 0.15}s` }} />
                  <span className="etiqueta" style={{ textAlign: 'center' }}>{f.etiqueta.split(' ')[0]}</span>
                </div>
              ))}
            </div>
          )}
        </Opcion>
      </Bloque>

      <Bloque n={6} titulo="Puntaje por área" nota={`Los 5 puntajes del modelo (global ${Math.round(perfil.global ?? 0)}).`}>
        <Opcion letra="A" nombre="Barras" recurso="Barras que crecen" actual>
          {() =>
            perfil.areas.slice(0, 3).map((a, i) => (
              <div key={a.id}>
                <div className="area-top">
                  <span>{a.nombre}</span>
                  <b className="num">{a.puntaje}</b>
                </div>
                <div className="area-barra">
                  <span className="crecer" style={{ width: `${a.puntaje}%`, ['--i' as string]: i }} />
                </div>
              </div>
            ))
          }
        </Opcion>
        <Opcion letra="B" nombre="Radar" recurso="Pentágono que se expande desde el centro">
          {() => <Radar perfil={perfil} />}
        </Opcion>
        <Opcion letra="C" nombre="Medidor con aguja" recurso="La aguja oscila hasta el puntaje global">
          {() => <Medidor valor={perfil.global ?? 0} />}
        </Opcion>
        <Opcion letra="D" nombre="Anillos" recurso="Un anillo por área que se completa">
          {() => <Anillos perfil={perfil} />}
        </Opcion>
      </Bloque>

      <Bloque n={7} titulo="Tarjeta de un dato" nota="Cómo se muestra un número con su fuente.">
        <Opcion letra="A" nombre="Número y fuente" recurso="El número cuenta hacia arriba" actual>
          {() => (
            <>
              <div className="etiqueta">Ventas al mes</div>
              <div className="dato-valor">{millones(perfil.datos[0].valor)}</div>
              <span className="fuente-tinta">
                <i style={{ background: 'var(--color-fuente-sii)' }} />
                SII
              </span>
            </>
          )}
        </Opcion>
        <Opcion letra="B" nombre="Odómetro" recurso="Los dígitos ruedan al aparecer">
          {() => (
            <>
              <div className="etiqueta">Ventas al mes · SII</div>
              <OdometroQueGira texto={millones(perfil.datos[0].valor)} />
            </>
          )}
        </Opcion>
        <Opcion letra="C" nombre="Se da vuelta" recurso="Tarjeta que gira y muestra la fuente atrás">
          {() => <TarjetaGiro perfil={perfil} />}
        </Opcion>
        <Opcion letra="D" nombre="Se levanta al pasar" recurso="Se eleva y marca el borde (pasa el mouse)">
          {() => (
            <div className="tarjeta mk-levantar">
              <div className="etiqueta">Cuota al mes</div>
              <div className="dato-valor">{millones(perfil.datos[2].valor)}</div>
              <span className="etiqueta">Calculada · modelo de riesgo</span>
            </div>
          )}
        </Opcion>
      </Bloque>

      <Bloque n={8} titulo="Estado de una duda" nota="Cómo se ve que una duda quedó aclarada.">
        <Opcion letra="A" nombre="Chip que salta" recurso="Chip con punto de color" actual>
          {() => (
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <Chip estado="validada" />
              <Chip estado="explicada" />
              <Chip estado="abierta" />
            </div>
          )}
        </Opcion>
        <Opcion letra="B" nombre="Línea de tiempo" recurso="Detectada → preguntada → explicada">
          {() => <DudaTimeline />}
        </Opcion>
        <Opcion letra="C" nombre="Sello" recurso="Un timbre cae sobre la duda">
          {() => (
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
              <div>
                <b>Socio con sanción</b>
                <div className="nota">No es representante en el SII.</div>
              </div>
              <span className="mk-sello">Validada</span>
            </div>
          )}
        </Opcion>
        <Opcion letra="D" nombre="Progreso de dudas" recurso="Barra de dudas resueltas">
          {() => <DudasProgreso />}
        </Opcion>
      </Bloque>

      <Bloque n={9} titulo="La entrevista con el agente" nota="Cómo se ve la grabación mientras suena.">
        <Opcion letra="A" nombre="Burbujas de chat" recurso="Conversación con onda de audio" actual>
          {() => (
            <div className="conv" style={{ minHeight: 0 }}>
              <div className="burbuja b-agente aparecer">
                <div className="quien">Agente Apta</div>¿Qué pasó esos meses?
              </div>
              <div className="burbuja b-pyme aparecer" style={{ ['--i' as string]: 2 }}>
                <div className="quien">Carolina</div>Un cliente me pagó por adelantado.
              </div>
            </div>
          )}
        </Opcion>
        <Opcion letra="B" nombre="Subtítulos grandes" recurso="Ecualizador + palabra por palabra (karaoke)">
          {() => <Karaoke />}
        </Opcion>
        <Opcion letra="C" nombre="Orbe que respira" recurso="Círculo que late cuando habla el agente">
          {() => <Orbe />}
        </Opcion>
        <Opcion letra="D" nombre="Máquina de escribir" recurso="La respuesta aparece letra por letra">
          {() => <MaquinaDeEscribir />}
        </Opcion>
      </Bloque>

      <Bloque n={10} titulo="Mientras carga" nota="Lo que se ve al conectar o cruzar fuentes.">
        <Opcion letra="A" nombre="Tres puntos" recurso="Puntos que laten" actual>
          {() => (
            <span className="etiqueta" style={{ display: 'inline-flex', gap: 8, alignItems: 'center' }}>
              Cruzando tus fuentes
              <span className="cargando" aria-hidden>
                <span />
                <span />
                <span />
              </span>
            </span>
          )}
        </Opcion>
        <Opcion letra="B" nombre="Esqueleto" recurso="La forma de la pantalla con brillo que pasa">
          {() => (
            <div style={{ display: 'grid', gap: 8 }}>
              <div className="mk-esqueleto" style={{ height: 18, width: '60%' }} />
              <div className="mk-esqueleto" style={{ height: 36, width: '40%' }} />
              <div className="mk-esqueleto" style={{ height: 14, width: '80%' }} />
            </div>
          )}
        </Opcion>
        <Opcion letra="C" nombre="Barra y ✓ que se dibuja" recurso="Barra de progreso y luego el check del logo">
          {() => <CargaCheck />}
        </Opcion>
      </Bloque>

      <Bloque n={11} titulo="Moverse entre pasos" nota="Volver y avanzar en el lado de la pyme.">
        <Opcion letra="A" nombre="Pasos y botones abajo" recurso="Píldoras que se tocan" actual>
          {() => (
            <div className="pasos">
              <span className="paso hecho"><b>✓</b>Conectar</span>
              <span className="paso actual"><b>2</b>Revisión</span>
              <span className="paso"><b>3</b>Mi perfil</span>
            </div>
          )}
        </Opcion>
        <Opcion letra="B" nombre="Línea de progreso" recurso="Una línea continua que se llena entre pasos">
          {() => (
            <div style={{ display: 'grid', gap: 6 }}>
              <div className="area-barra" style={{ height: 6 }}>
                <span className="crecer" style={{ width: '50%' }} />
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span>Conectar</span>
                <b>Revisión</b>
                <span className="etiqueta">Mi perfil</span>
              </div>
            </div>
          )}
        </Opcion>
        <Opcion letra="C" nombre="Contador circular" recurso="Anillo 2 de 3 con flechas a los lados">
          {() => (
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span className="btn btn-fantasma" style={{ paddingLeft: 0 }}>← Conectar</span>
              <span style={{ position: 'relative', width: 56, height: 56, display: 'grid', placeItems: 'center' }}>
                <svg width="56" height="56" viewBox="0 0 56 56" style={{ position: 'absolute', transform: 'rotate(-90deg)' }} aria-hidden>
                  <circle cx="28" cy="28" r="24" fill="none" stroke="#e5e5e5" strokeWidth="4" />
                  <circle className="mk-trazar" cx="28" cy="28" r="24" fill="none" stroke="var(--color-negro)" strokeWidth="4" pathLength={100} strokeDasharray="66 100" style={{ strokeDasharray: '66 100' }} />
                </svg>
                <b className="num">2/3</b>
              </span>
              <span className="btn btn-fantasma">Mi perfil →</span>
            </div>
          )}
        </Opcion>
      </Bloque>
    </div>
  )
}

