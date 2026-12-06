// PLANTILLA: pendiente de validación de Danilo.
// Propuestas de estilo visual (ruta /estilos, fuera de la navegación): la misma pantalla de
// "Mi perfil" en tres estilos para elegir. Ojo: glass y neumorfismo agregan sombras, transparencias
// y un gris de fondo que el sistema de diseño de Apta hoy no tiene; si se elige uno, hay que
// sumarlo a docs/diseno con Danilo. Los números salen del modelo de Marco por src/datos.ts.
import { useState } from 'react'
import { leerPerfil, type Perfil } from '../datos'
import { millones, veces } from '../formato'
import { useCargar } from '../hooks'
import './estilos.css'

const PEDIDO = { monto: 15_000_000, plazoMeses: 24 }

const ESTILOS = [
  { id: 'glass', nombre: 'Glassmorphism', idea: 'Vidrio esmerilado sobre manchas de color que se mueven. Liviano, moderno, se siente "fintech".' },
  { id: 'neu', nombre: 'Neumorphism', idea: 'Todo sale del mismo fondo gris, en relieve. Los botones se hunden al presionarlos. Suave y táctil.' },
  { id: 'bruto', nombre: 'Neobrutalismo', idea: 'Bordes gruesos, sombras duras desplazadas, bloques de color y una cinta que corre. Directo, con carácter.' },
] as const

type IdEstilo = (typeof ESTILOS)[number]['id']

export function Estilos() {
  const perfil = useCargar(() => leerPerfil('segunda', PEDIDO))
  const [solo, setSolo] = useState<IdEstilo | null>(null)
  if (!perfil) return null
  const visibles = solo ? ESTILOS.filter((e) => e.id === solo) : ESTILOS

  return (
    <div style={{ display: 'grid', gap: 32 }}>
      <div>
        <h1 style={{ fontSize: 'var(--text-3xl)' }}>Tres estilos para elegir</h1>
        <p className="nota">
          La misma pantalla (Mi perfil, $15 M a 24 meses) en tres estilos. Pasa el mouse por las tarjetas, presiona los botones y mueve el interruptor. Dime cuál prefieres, o qué mezclar de cada uno.
        </p>
        <div className="opciones" style={{ marginTop: 12 }} role="group" aria-label="Ver">
          <button className="opcion" aria-pressed={solo === null} onClick={() => setSolo(null)}>
            Las tres juntas
          </button>
          {ESTILOS.map((e) => (
            <button key={e.id} className="opcion" aria-pressed={solo === e.id} onClick={() => setSolo(e.id)}>
              {e.nombre}
            </button>
          ))}
        </div>
      </div>

      <div style={{ display: 'grid', gap: 24, gridTemplateColumns: solo ? 'minmax(0, 480px)' : 'repeat(auto-fit, minmax(min(320px, 100%), 1fr))', justifyContent: solo ? 'center' : undefined }}>
        {visibles.map((e, i) => (
          <section key={e.id} style={{ display: 'grid', gap: 10, alignContent: 'start' }}>
            <div>
              <h2 style={{ fontSize: 'var(--text-xl)' }}>
                {String.fromCharCode(65 + ESTILOS.findIndex((x) => x.id === e.id))} · {e.nombre}
              </h2>
              <p className="nota">{e.idea}</p>
            </div>
            <Muestra key={`${e.id}-${i}`} tema={e.id} perfil={perfil} />
          </section>
        ))}
      </div>
    </div>
  )
}

function Muestra({ tema, perfil }: { tema: IdEstilo; perfil: Perfil }) {
  const [conectado, setConectado] = useState(true)
  const [compartido, setCompartido] = useState(false)
  const ventas = perfil.datos[0]
  const cuota = perfil.datos[2]
  const cubre = perfil.datos[3]

  return (
    <div className={`es es-${tema}`}>
      {tema === 'glass' && (
        <div className="es-manchas" aria-hidden>
          <span />
          <span />
          <span />
        </div>
      )}
      {tema === 'bruto' && (
        <div className="es-cinta" aria-hidden>
          <div>
            {Array.from({ length: 2 }, (_, i) => (
              <span key={i}>Tu pyme, apta para crédito ✦ Cada número con su fuente ✦ Tú decides qué ve el banco ✦&nbsp;</span>
            ))}
          </div>
        </div>
      )}

      <div className="es-contenido">
        <header className="es-cabeza">
          <span className="es-logo">
            <span className="es-logo-marca">✓</span>apta.
          </span>
          <span className="es-pasos" aria-label="Paso 3 de 3">
            <i className="hecho" />
            <i className="hecho" />
            <i className="actual" />
          </span>
        </header>

        <div>
          <h3 className="es-titulo">Tu perfil para pedir crédito</h3>
          <p className="es-sub">Panadería Los Aromos SpA · para un segundo horno</p>
        </div>

        <div className="es-datos">
          <div className="es-tarjeta es-dato">
            <span className="es-etiqueta">{ventas.etiqueta}</span>
            <b className="es-valor">{millones(ventas.valor)}</b>
            <span className="es-fuente">SII</span>
          </div>
          <div className="es-tarjeta es-dato">
            <span className="es-etiqueta">{cuota.etiqueta}</span>
            <b className="es-valor">{millones(cuota.valor)}</b>
            <span className="es-fuente">Calculada</span>
          </div>
        </div>

        <div className="es-tarjeta">
          <div className="es-fila">
            <span className="es-etiqueta">Tu puntaje por área</span>
            <b className="es-global">{Math.round(perfil.global ?? 0)}</b>
          </div>
          {perfil.areas.slice(0, 3).map((a, i) => (
            <div key={a.id} className="es-area">
              <div className="es-fila">
                <span>{a.nombre}</span>
                <b className="num">{a.puntaje}</b>
              </div>
              <div className="es-pista">
                <span style={{ width: `${a.puntaje}%`, animationDelay: `${i * 0.12}s` }} />
              </div>
            </div>
          ))}
          <span className="es-fuente">Cubres la cuota {veces(cubre.valor)} · ERP</span>
        </div>

        <div className="es-tarjeta">
          <span className="es-etiqueta">Lo que el banco te va a preguntar</span>
          {perfil.dudas.map((d) => (
            <div key={d.id} className="es-fila es-duda">
              <span>{d.titulo}</span>
              <span className={`es-chip ${d.estado}`}>{d.estado === 'validada' ? 'Validada' : d.estado === 'explicada' ? 'Explicada' : 'Abierta'}</span>
            </div>
          ))}
          <div className="es-fila es-duda">
            <span>Socio con sanción</span>
            <span className="es-chip abierta">Abierta</span>
          </div>
        </div>

        <div className="es-tarjeta">
          <label className="es-fila es-conexion">
            <span>
              <b>Pasarela de pago</b>
              <br />
              <span className="es-fuente">{conectado ? 'Conectada' : 'Sin conectar'}</span>
            </span>
            <span className="es-switch">
              <input type="checkbox" checked={conectado} onChange={(e) => setConectado(e.target.checked)} aria-label="Conectar pasarela de pago" />
              <span />
            </span>
          </label>
        </div>

        <div className="es-burbuja">
          <span className="es-etiqueta">Agente Apta</span>
          ¿Esas facturas de julio y agosto son del mismo cliente?
        </div>

        <div className="es-botones">
          <button className="es-btn es-sec">Ver como banco</button>
          <button className="es-btn es-prim" onClick={() => setCompartido((c) => !c)}>
            {compartido ? '✓ Compartido' : 'Compartir con bancos'}
          </button>
        </div>
      </div>
    </div>
  )
}
