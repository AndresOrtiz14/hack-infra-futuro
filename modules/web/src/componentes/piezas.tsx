// PLANTILLA: pendiente de validación de Danilo.
// Piezas de docs/diseno/vista-previa.html como componentes de React.
import { useEffect, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { NOMBRE_FUENTE, type EstadoDuda, type EventoTrace, type Fuente as TFuente } from '../datos'
import { useContar } from '../hooks'

export function Logo({ grande = false, latir = false }: { grande?: boolean; latir?: boolean }) {
  return (
    <span className="logo" style={grande ? undefined : { fontSize: 'var(--text-xl)' }}>
      <span className="logo-marca">
        {/* Logo opción 1 (06-12): una "a" cuyo trazo termina en ✓. El color lo pone el tema (amarillo en neu). */}
        <svg className="check-trazo" width="22" height="22" viewBox="17 15 76 76" fill="none" stroke="#fff" strokeWidth="10" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <circle cx="41" cy="55" r="16" />
          <path d="M57 37 V71 L80 33" pathLength={30} />
        </svg>
      </span>
      <span>
        apta<span className={`logo-punto ${latir ? 'latir' : ''}`}>.</span>
      </span>
    </span>
  )
}

const TINTA: Record<string, string> = {
  FA: 'var(--color-fuente-sii)',
  PK: 'var(--color-fuente-payku)',
  VENTAS: 'var(--color-fuente-ventas)',
  ERP: 'var(--color-tinta-suave)',
  BANCO: 'var(--color-fuente-banco)',
  DEC: 'var(--color-fuente-declarado)',
  CR: 'var(--color-tinta-ligera)',
  KYC: 'var(--color-tinta-ligera)',
}

/** Chip de fuente: siempre al lado del dato. Acepta combinaciones como "PK+FA". */
export function Fuente({ fuente, simple = false }: { fuente: TFuente; simple?: boolean }) {
  const partes = String(fuente.codigo).split('+')
  return (
    <span className="fuente-tinta">
      {partes.map((p) => (
        <i key={p} style={{ background: TINTA[p] ?? 'var(--color-tinta-ligera)' }} />
      ))}
      {partes.map((p) => NOMBRE_FUENTE[p] ?? p).join(' + ')}
      {fuente.detalle && !simple ? ` · ${fuente.detalle}` : ''}
    </span>
  )
}

const TEXTO_ESTADO: Record<EstadoDuda, string> = { validada: 'Validada', explicada: 'Explicada por la pyme', abierta: 'Abierta' }

export function Chip({ estado, texto }: { estado: EstadoDuda; texto?: string }) {
  // key = estado: al cambiar de estado, el chip vuelve a "saltar".
  return (
    <span key={estado} className={`chip chip-${estado} pop`} style={{ whiteSpace: 'nowrap' }}>
      ● {texto ?? TEXTO_ESTADO[estado]}
    </span>
  )
}

export function Pasos({ actual, nombres, rutas }: { actual: number; nombres: string[]; rutas?: string[] }) {
  return (
    <nav className="pasos" aria-label="Pasos">
      {nombres.map((n, i) => {
        const clase = `paso ${i < actual ? 'hecho' : i === actual ? 'actual' : ''}`
        const contenido = (
          <>
            <b>{i < actual ? '✓' : i + 1}</b>
            {n}
          </>
        )
        return rutas && i !== actual ? (
          <Link key={n} to={rutas[i]} className={clase}>
            {contenido}
          </Link>
        ) : (
          <span key={n} className={clase} aria-current={i === actual ? 'step' : undefined}>
            {contenido}
          </span>
        )
      })}
    </nav>
  )
}

/** Botones de abajo para volver y avanzar entre los pasos de la pyme. Nunca son el primario. */
export function Navegacion({ atras, adelante }: { atras?: { a: string; texto: string }; adelante?: { a: string; texto: string } }) {
  return (
    <div className="navegacion">
      {atras ? (
        <Link to={atras.a} className="btn btn-fantasma" style={{ paddingLeft: 0 }}>
          ← {atras.texto}
        </Link>
      ) : (
        <span />
      )}
      {adelante && (
        <Link to={adelante.a} className="btn btn-secundario">
          {adelante.texto} →
        </Link>
      )}
    </div>
  )
}

/** Número que cuenta hacia su valor al aparecer. */
export function Contador({ valor, formato, ms }: { valor: number; formato: (n: number) => string; ms?: number }) {
  const v = useContar(valor, ms)
  return <span className="num">{formato(v)}</span>
}

export function Cargando({ texto = 'Cargando', heredar = false }: { texto?: string; heredar?: boolean }) {
  return (
    <span className={heredar ? '' : 'etiqueta'} style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }} role="status">
      {texto}
      <span className="cargando" aria-hidden>
        <span />
        <span />
        <span />
      </span>
    </span>
  )
}

const mmss = (s: number) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${(s % 60).toFixed(1).padStart(4, '0')}`

/** Trace del agente. `hasta` = segundos de la grabación: muestra solo lo que ya pasó. */
export function Trace({ eventos, hasta = Infinity, titulo = 'Trace del agente' }: { eventos: EventoTrace[]; hasta?: number; titulo?: string }) {
  const vistos = eventos.filter((e) => e.t <= hasta)
  return (
    <div className="trace" style={{ minHeight: 200 }} aria-label={titulo} aria-live="polite">
      <div className="t" style={{ marginBottom: 8 }}>{titulo}</div>
      {vistos.length === 0 && <span className="trace-vacio">esperando…</span>}
      {vistos.map((e, i) => (
        <span key={i} className={`trace-linea nueva ${i === vistos.length - 1 && hasta !== Infinity ? 'trace-cursor' : ''}`}>
          <span className="t">{mmss(e.t)}</span> {e.nombre ? <span className="tool">{e.nombre}</span> : null}
          {e.nombre ? ' ' : ''}
          <span className={e.tipo === 'tool' ? '' : e.tipo}>{e.detalle}</span>
        </span>
      ))}
    </div>
  )
}

export function Tarjeta({ children, i = 0, className = '', style }: { children: ReactNode; i?: number; className?: string; style?: React.CSSProperties }) {
  return (
    <div className={`tarjeta aparecer ${className}`} style={{ ['--i' as string]: i, ...style }}>
      {children}
    </div>
  )
}

/** Retrasa un valor booleano (para simular "conectando…"). */
export function useDespues(ms: number, disparo: unknown): boolean {
  const [listo, setListo] = useState(false)
  useEffect(() => {
    setListo(false)
    const id = setTimeout(() => setListo(true), ms)
    return () => clearTimeout(id)
  }, [ms, disparo])
  return listo
}

/** Número que rueda dígito por dígito (odómetro, 7B de /mockups). Arranca en ceros al montarse. */
export function Odometro({ texto }: { texto: string }) {
  const [mostrar, setMostrar] = useState(texto.replace(/\d/g, '0'))
  useEffect(() => {
    const id = setTimeout(() => setMostrar(texto), 60)
    return () => clearTimeout(id)
  }, [texto])
  return (
    <span className="mk-odometro num" aria-label={texto} role="img">
      {[...mostrar].map((c, i) =>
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

/** Texto que aparece letra por letra (máquina de escribir, 9D de /mockups). Sin `activo`, sale entero. */
export function Escribir({ texto, activo, ms = 28 }: { texto: string; activo: boolean; ms?: number }) {
  const [n, setN] = useState(activo ? 0 : texto.length)
  useEffect(() => {
    if (!activo) return setN(texto.length)
    const id = setInterval(() => setN((x) => (x >= texto.length ? x : x + 1)), ms)
    return () => clearInterval(id)
  }, [activo, texto, ms])
  return (
    <span aria-label={texto}>
      <span aria-hidden className={n < texto.length ? 'mk-cursor' : ''}>
        {texto.slice(0, n)}
      </span>
    </span>
  )
}
