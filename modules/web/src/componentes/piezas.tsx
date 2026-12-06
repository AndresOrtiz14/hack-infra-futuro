// PLANTILLA: pendiente de validación de Danilo.
// Piezas de docs/diseno/vista-previa.html como componentes de React.
import { useEffect, useState, type ReactNode } from 'react'
import { NOMBRE_FUENTE, type EstadoDuda, type EventoTrace, type Fuente as TFuente } from '../datos'
import { useContar } from '../hooks'

export function Logo({ grande = false, latir = false }: { grande?: boolean; latir?: boolean }) {
  return (
    <span className="logo" style={grande ? undefined : { fontSize: 'var(--text-xl)' }}>
      <span className="logo-marca">
        <svg className="check-trazo" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M5 12.5l4.5 4.5L19 7.5" />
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
  ERP: 'var(--color-fuente-ventas)',
  BANCO: 'var(--color-fuente-banco)',
  DEC: 'var(--color-fuente-declarado)',
  CR: 'var(--color-tinta-ligera)',
  KYC: 'var(--color-tinta-ligera)',
}

/** Chip de fuente: siempre al lado del dato. Acepta combinaciones como "PK+FA". */
export function Fuente({ fuente }: { fuente: TFuente }) {
  const partes = String(fuente.codigo).split('+')
  return (
    <span className="fuente-tinta">
      {partes.map((p) => (
        <i key={p} style={{ background: TINTA[p] ?? 'var(--color-tinta-ligera)' }} />
      ))}
      {partes.map((p) => NOMBRE_FUENTE[p] ?? p).join(' + ')}
      {fuente.detalle ? ` · ${fuente.detalle}` : ''}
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

export function Pasos({ actual, nombres }: { actual: number; nombres: string[] }) {
  return (
    <div className="pasos" aria-label="Pasos">
      {nombres.map((n, i) => {
        const clase = i < actual ? 'hecho' : i === actual ? 'actual' : ''
        return (
          <span key={n} className={`paso ${clase}`} aria-current={i === actual ? 'step' : undefined}>
            <b>{i < actual ? '✓' : i + 1}</b>
            {n}
          </span>
        )
      })}
    </div>
  )
}

/** Número que cuenta hacia su valor al aparecer. */
export function Contador({ valor, formato, ms }: { valor: number; formato: (n: number) => string; ms?: number }) {
  const v = useContar(valor, ms)
  return <span className="num">{formato(v)}</span>
}

export function Cargando({ texto = 'Cargando' }: { texto?: string }) {
  return (
    <span className="etiqueta" style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }} role="status">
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

/** Panel lateral con el trace, para cualquier pantalla. */
export function PanelTrace({ eventos, abierto, cerrar }: { eventos: EventoTrace[]; abierto: boolean; cerrar: () => void }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && cerrar()
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [cerrar])
  if (!abierto) return null
  return (
    <>
      <div className="velo" onClick={cerrar} />
      <aside className="panel-lateral" role="dialog" aria-label="Trace del agente">
        <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 8 }}>
          <button className="btn btn-oscuro" onClick={cerrar}>Cerrar</button>
        </div>
        <Trace eventos={eventos} />
      </aside>
    </>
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
