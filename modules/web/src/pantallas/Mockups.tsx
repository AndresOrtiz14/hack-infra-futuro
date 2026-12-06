// PLANTILLA: pendiente de validación de Danilo.
// Propuestas para elegir (ruta /mockups, no está en la navegación). Cada bloque trae opciones
// A, B y C con el sistema de diseño de Apta. Marcada con ★ la que está hoy en la app.
import { useState, type ReactNode } from 'react'
import { Icono, IconoFuente } from '../componentes/Iconos'
import { Chip, Logo } from '../componentes/piezas'

const FUENTES = ['FA', 'PK', 'BANCO', 'VENTAS', 'ERP'] as const
const NOMBRES: Record<string, string> = { FA: 'SII', PK: 'Pasarela de pago', BANCO: 'Banco (Fintoc)', VENTAS: 'Sistema de ventas', ERP: 'ERP' }

function Bloque({ n, titulo, nota, children }: { n: number; titulo: string; nota: string; children: ReactNode }) {
  return (
    <section style={{ display: 'grid', gap: 12 }}>
      <div>
        <h2 style={{ fontSize: 'var(--text-xl)' }}>
          {n}. {titulo}
        </h2>
        <p className="nota">{nota}</p>
      </div>
      <div style={{ display: 'grid', gap: 16, gridTemplateColumns: 'repeat(auto-fit, minmax(min(300px, 100%), 1fr))' }}>{children}</div>
    </section>
  )
}

function Opcion({ letra, nombre, actual = false, children }: { letra: string; nombre: string; actual?: boolean; children: ReactNode }) {
  return (
    <div className="tarjeta" style={{ display: 'grid', gap: 12, alignContent: 'start' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
        <b>
          {letra} · {nombre}
        </b>
        {actual && <span className="etiqueta">★ hoy en la app</span>}
      </div>
      {children}
    </div>
  )
}

export function Mockups() {
  const [monto, setMonto] = useState(15)
  return (
    <div style={{ display: 'grid', gap: 48 }}>
      <div>
        <Logo />
        <h1 style={{ fontSize: 'var(--text-3xl)', marginTop: 16 }}>Propuestas para elegir</h1>
        <p className="nota">Dime la letra de cada bloque (por ejemplo: 1B, 2A, 3C…) y la aplico. Todo usa la misma paleta: blanco y negro, azul y rosado solo con significado.</p>
      </div>

      <Bloque n={1} titulo="Íconos de las conexiones" nota="Íconos propios de línea. Los logos reales de Payku, Fintoc o el SII necesitan permiso de cada marca.">
        <Opcion letra="A" nombre="Línea con borde" actual>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            {FUENTES.map((f) => (
              <IconoFuente key={f} fuente={f} />
            ))}
          </div>
        </Opcion>
        <Opcion letra="B" nombre="Blanco sobre negro (como el logo)">
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            {FUENTES.map((f) => (
              <IconoFuente key={f} fuente={f} estilo="negro" />
            ))}
          </div>
        </Opcion>
        <Opcion letra="C" nombre="Siglas">
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            {FUENTES.map((f) => (
              <IconoFuente key={f} fuente={f} estilo="letras" />
            ))}
          </div>
        </Opcion>
      </Bloque>

      <Bloque n={2} titulo="Lista de conexiones" nota="Cómo se ve cada fuente para conectar.">
        <Opcion letra="A" nombre="Filas con botón" actual>
          {FUENTES.slice(0, 3).map((f, i) => (
            <div key={f} className="conexion">
              <IconoFuente fuente={f} />
              <div className="conexion-texto">
                <b>{NOMBRES[f]}</b>
              </div>
              {i === 0 ? <Chip estado="validada" texto="Conectada" /> : <button className="btn btn-secundario">Conectar</button>}
            </div>
          ))}
        </Opcion>
        <Opcion letra="B" nombre="Tarjetas en grilla">
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 10 }}>
            {FUENTES.slice(0, 4).map((f, i) => (
              <div key={f} className="tarjeta" style={{ padding: 14, display: 'grid', gap: 8, justifyItems: 'start' }}>
                <IconoFuente fuente={f} />
                <b>{NOMBRES[f]}</b>
                {i === 0 ? <Chip estado="validada" texto="Conectada" /> : <span className="etiqueta">Toca para conectar</span>}
              </div>
            ))}
          </div>
        </Opcion>
        <Opcion letra="C" nombre="Interruptores compactos">
          {FUENTES.slice(0, 3).map((f, i) => (
            <label key={f} className="conexion" style={{ cursor: 'pointer' }}>
              <Icono fuente={f} />
              <span className="conexion-texto">{NOMBRES[f]}</span>
              <input type="checkbox" className="casilla" defaultChecked={i === 0} />
            </label>
          ))}
        </Opcion>
      </Bloque>

      <Bloque n={3} titulo="Conectar todas" nota="Dónde va el botón que conecta todo de una vez.">
        <Opcion letra="A" nombre="Secundario arriba de la lista" actual>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span className="etiqueta">1 de 5 conectadas</span>
            <button className="btn btn-secundario">Conectar todas</button>
          </div>
        </Opcion>
        <Opcion letra="B" nombre="Primario abajo: conecta y avanza">
          <button className="btn btn-primario">Conectar todas y revisar →</button>
          <span className="etiqueta">Un solo clic para el demo.</span>
        </Opcion>
        <Opcion letra="C" nombre="Enlace discreto">
          <button className="btn btn-fantasma" style={{ paddingLeft: 0, textDecoration: 'underline' }}>Conectar todas</button>
        </Opcion>
      </Bloque>

      <Bloque n={4} titulo="Elegir cuánto pide" nota="Montos de $5 M a $25 M; el modelo de Marco recalcula cada uno.">
        <Opcion letra="A" nombre="Botones de monto" actual>
          <div className="opciones">
            {[5, 10, 15, 20, 25].map((m) => (
              <button key={m} className="opcion" aria-pressed={m === monto} onClick={() => setMonto(m)}>
                ${m} M
              </button>
            ))}
          </div>
        </Opcion>
        <Opcion letra="B" nombre="Barra deslizante">
          <div className="dato-valor">${monto} M</div>
          <input className="rango" type="range" min={5} max={25} step={5} value={monto} onChange={(e) => setMonto(Number(e.target.value))} aria-label="Monto" />
          <div style={{ display: 'flex', justifyContent: 'space-between' }} className="etiqueta">
            <span>$5 M</span>
            <span>$25 M</span>
          </div>
        </Opcion>
        <Opcion letra="C" nombre="Menos y más">
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <button className="btn btn-secundario" onClick={() => setMonto((m) => Math.max(5, m - 5))} aria-label="Menos">−</button>
            <span className="dato-valor" style={{ margin: 0, minWidth: 100, textAlign: 'center' }}>${monto} M</span>
            <button className="btn btn-secundario" onClick={() => setMonto((m) => Math.min(25, m + 5))} aria-label="Más">+</button>
          </div>
        </Opcion>
      </Bloque>

      <Bloque n={5} titulo="Gráfico del cruce de ventas" nota="Ventas al mes según cada fuente.">
        <Opcion letra="A" nombre="Barras horizontales" actual>
          {[
            ['SII', 8.8, 'var(--color-fuente-sii)'],
            ['Sistema de ventas', 9.7, 'var(--color-fuente-ventas)'],
            ['Pasarela de pago', 7.5, 'var(--color-fuente-payku)'],
          ].map(([n, v, c]) => (
            <div key={n as string} className="cruce-fila" style={{ gridTemplateColumns: '120px 1fr 64px' }}>
              <span>{n}</span>
              <div className="cruce-barra">
                <span style={{ width: `${((v as number) / 9.7) * 100}%`, background: c as string }} />
              </div>
              <span className="cruce-monto">${String(v).replace('.', ',')} M</span>
            </div>
          ))}
        </Opcion>
        <Opcion letra="B" nombre="Columnas">
          <div style={{ display: 'flex', alignItems: 'flex-end', gap: 16, height: 140 }}>
            {[
              ['SII', 8.8, 'var(--color-fuente-sii)'],
              ['Ventas', 9.7, 'var(--color-fuente-ventas)'],
              ['Pasarela', 7.5, 'var(--color-fuente-payku)'],
            ].map(([n, v, c]) => (
              <div key={n as string} style={{ flex: 1, display: 'grid', gap: 4, justifyItems: 'center' }}>
                <b className="num">${String(v).replace('.', ',')} M</b>
                <div style={{ width: '100%', height: ((v as number) / 9.7) * 90, background: c as string, borderRadius: 'var(--radius-sm)' }} />
                <span className="etiqueta">{n}</span>
              </div>
            ))}
          </div>
        </Opcion>
        <Opcion letra="C" nombre="Solo números, la diferencia en rosado">
          {[
            ['SII', '$8,8 M', ''],
            ['Sistema de ventas', '$9,7 M', '+10%'],
            ['Pasarela de pago', '$7,5 M', '−14%'],
          ].map(([n, v, d]) => (
            <div key={n} style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 0', borderTop: '1px solid var(--color-linea)' }}>
              <span>{n}</span>
              <span className="num">
                <b>{v}</b> {d && <span style={{ color: 'var(--color-rosa)' }}>{d}</span>}
              </span>
            </div>
          ))}
        </Opcion>
      </Bloque>

      <Bloque n={6} titulo="Tarjeta de un dato" nota="Mi perfil: cada número con su fuente al lado.">
        <Opcion letra="A" nombre="Con período">
          <div className="etiqueta">Ventas al mes</div>
          <div className="dato-valor">$8,8 M</div>
          <span className="fuente-tinta">
            <i style={{ background: 'var(--color-fuente-sii)' }} />
            SII · prom. dic-2025 a nov-2026
          </span>
        </Opcion>
        <Opcion letra="B" nombre="Solo la fuente" actual>
          <div className="etiqueta">Ventas al mes</div>
          <div className="dato-valor" style={{ marginBottom: 4 }}>$8,8 M</div>
          <span className="fuente-tinta">
            <i style={{ background: 'var(--color-fuente-sii)' }} />
            SII
          </span>
        </Opcion>
        <Opcion letra="C" nombre="Una línea, sin tarjeta">
          {[
            ['Ventas al mes', '$8,8 M', 'SII'],
            ['Cuota al mes', '$793 mil', 'Calculada'],
            ['Cubres la cuota', '0,8 veces', 'ERP'],
          ].map(([e, v, f]) => (
            <div key={e} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', padding: '6px 0', borderTop: '1px solid var(--color-linea)' }}>
              <span>{e}</span>
              <span>
                <b className="num">{v}</b> <span className="etiqueta">· {f}</span>
              </span>
            </div>
          ))}
        </Opcion>
      </Bloque>

      <Bloque n={7} titulo="Estado de una duda" nota="Validada (azul), explicada (rosado), abierta (borde punteado).">
        <Opcion letra="A" nombre="Chip con punto" actual>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <Chip estado="validada" />
            <Chip estado="explicada" />
            <Chip estado="abierta" />
          </div>
        </Opcion>
        <Opcion letra="B" nombre="Solo texto de color">
          <div style={{ display: 'grid', gap: 6 }}>
            <b style={{ color: 'var(--color-validada)' }}>✓ Validada</b>
            <b style={{ color: 'var(--color-explicada)' }}>● Explicada por la pyme</b>
            <b>○ Abierta</b>
          </div>
        </Opcion>
        <Opcion letra="C" nombre="Línea al costado">
          {[
            ['Validada', 'var(--color-validada)', 'solid'],
            ['Explicada por la pyme', 'var(--color-explicada)', 'solid'],
            ['Abierta', 'var(--color-negro)', 'dashed'],
          ].map(([t, c, b]) => (
            <div key={t} style={{ borderLeft: `3px ${b} ${c}`, paddingLeft: 12 }}>
              <b>Ventas</b>
              <div className="nota">{t}</div>
            </div>
          ))}
        </Opcion>
      </Bloque>

      <Bloque n={8} titulo="Moverse entre pasos" nota="Volver y avanzar en el lado de la pyme.">
        <Opcion letra="A" nombre="Pasos que se pueden tocar + botones abajo" actual>
          <div className="pasos">
            <span className="paso hecho"><b>✓</b>Conectar</span>
            <span className="paso actual"><b>2</b>Revisión</span>
            <span className="paso"><b>3</b>Mi perfil</span>
          </div>
          <div className="navegacion">
            <span className="btn btn-fantasma" style={{ paddingLeft: 0 }}>← 1. Conectar</span>
            <span className="btn btn-secundario">3. Mi perfil →</span>
          </div>
        </Opcion>
        <Opcion letra="B" nombre="Solo botones abajo">
          <div className="navegacion">
            <span className="btn btn-fantasma" style={{ paddingLeft: 0 }}>← Volver</span>
            <span className="btn btn-secundario">Seguir →</span>
          </div>
        </Opcion>
        <Opcion letra="C" nombre="Barra fija abajo de la pantalla">
          <div style={{ background: 'var(--color-negro)', color: '#fff', borderRadius: 'var(--radius-md)', padding: '8px 12px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span>← Conectar</span>
            <span className="num">2 de 3</span>
            <span>Mi perfil →</span>
          </div>
        </Opcion>
      </Bloque>
    </div>
  )
}
