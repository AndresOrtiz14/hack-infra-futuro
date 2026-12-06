// Banco: busca pymes que aceptaron compartir su perfil, por rubro, región y monto. Datos reales del servidor
// (contrato del lado del banco, 06-12): se busca al entrar y se refresca cada 3 s. Sin filas de ejemplo.
import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Cargando, Chip, Tarjeta } from '../componentes/piezas'
import { buscarPymes, ErrorBanco, salirBanco, SesionBancoVencida, type FilaBanco, type SolicitudBanco } from '../banco'
import { useDemo } from '../estado'
import { millones } from '../formato'

// Mismas listas que PymeDatos.tsx (el servidor compara el texto tal cual).
const RUBROS = ['Almacén o minimarket', 'Pan' + 'adería o pastelería', 'Restaurante o cafetería', 'Comercio', 'Servicios', 'Otro']
const REGIONES = [
  'Arica y Parinacota', 'Tarapacá', 'Antofagasta', 'Atacama', 'Coquimbo', 'Valparaíso', 'Metropolitana', "O'Higgins", 'Maule', 'Ñuble',
  'Biobío', 'La Araucanía', 'Los Ríos', 'Los Lagos', 'Aysén', 'Magallanes',
]
const MONTOS = [
  { valor: 0, texto: 'cualquier monto' },
  { valor: 10_000_000, texto: 'hasta $10 M' },
  { valor: 20_000_000, texto: 'hasta $20 M' },
  { valor: 50_000_000, texto: 'hasta $50 M' },
]

export function InsigniaSolicitud({ s }: { s: SolicitudBanco }) {
  if (s === 'pedido') return <Chip estado="explicada" texto="Esperando a la pyme" />
  if (s === 'aceptado') return <Chip estado="validada" texto="La pyme aceptó" />
  if (s === 'rechazado') return <Chip estado="abierta" texto="Prefirió esperar" />
  return <span className="etiqueta">Sin pedir</span>
}

export function BancoBuscar() {
  const { cambiar } = useDemo()
  const navegar = useNavigate()
  const [rubro, setRubro] = useState('')
  const [region, setRegion] = useState('')
  const [montoMax, setMontoMax] = useState(0)
  const [filas, setFilas] = useState<FilaBanco[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  const buscar = useCallback(async () => {
    try {
      setFilas(await buscarPymes({ rubro, region, montoMax }))
      setError(null)
    } catch (e) {
      if (e instanceof SesionBancoVencida) {
        cambiar({ bancoEntro: false })
        navegar('/banco/entrar', { replace: true })
      } else setError(e instanceof ErrorBanco ? e.message : 'No pudimos buscar. Intenta de nuevo.')
    }
  }, [rubro, region, montoMax, cambiar, navegar])

  useEffect(() => {
    void buscar()
    const t = setInterval(() => void buscar(), 3000)
    return () => clearInterval(t)
  }, [buscar])

  const salir = () => {
    salirBanco()
    cambiar({ bancoEntro: false })
    navegar('/banco/entrar', { replace: true })
  }

  return (
    <div style={{ display: 'grid', gap: 24 }}>
      <div className="aparecer">
        <h1 style={{ fontSize: 'var(--text-3xl)' }}>Pymes que buscan crédito</h1>
        <p className="nota">Solo aparecen las que aceptaron compartir su perfil. Sin nombre ni RUT hasta que la pyme acepte avanzar contigo.</p>
      </div>

      <Tarjeta i={1}>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'flex-end' }}>
          <Campo etiqueta="Rubro" valor={rubro} vacio="Todos" opciones={RUBROS} cambiar={setRubro} />
          <Campo etiqueta="Región" valor={region} vacio="Todas" opciones={REGIONES} cambiar={setRegion} />
          <label style={{ display: 'grid', gap: 4 }}>
            <span className="etiqueta">Pide</span>
            <select className="campo" value={montoMax} onChange={(e) => setMontoMax(Number(e.target.value))}>
              {MONTOS.map((m) => (
                <option key={m.valor} value={m.valor}>{m.texto}</option>
              ))}
            </select>
          </label>
          <button className="btn btn-fantasma" onClick={salir}>Salir</button>
        </div>

        {error && (
          <div className="diferencia" role="alert" style={{ marginTop: 16 }}>{error}</div>
        )}
        {!filas && !error && (
          <div style={{ marginTop: 16 }}>
            <Cargando texto="Buscando" />
          </div>
        )}
        {filas && filas.length === 0 && (
          <p className="nota" style={{ marginTop: 16 }}>
            {rubro || region || montoMax ? 'Ninguna pyme calza con esos filtros.' : 'Todavía ninguna pyme compartió su perfil.'}
          </p>
        )}
        {filas && filas.length > 0 && (
          <div style={{ overflowX: 'auto' }}>
            <table className="tabla">
              <thead>
                <tr>
                  <th>Pyme</th>
                  <th>Rubro</th>
                  <th>Región</th>
                  <th>Ventas/mes</th>
                  <th>Pide</th>
                  <th>Dudas abiertas</th>
                  <th>Tu pedido</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {filas.map((f) => (
                  <tr key={f.id} className="sel">
                    <td className="anon">
                      <Link to={`/banco/${f.id}`}>{f.id}</Link>
                    </td>
                    <td>{f.rubro}</td>
                    <td>{f.region}</td>
                    <td>{f.ventasMes != null ? millones(f.ventasMes) : 'No compartió'}</td>
                    <td>{f.pide ? `${millones(f.pide.monto, 0)} · ${f.pide.plazoMeses} m` : 'No dijo'}</td>
                    <td>
                      <Chip estado={f.dudasAbiertas > 0 ? 'abierta' : 'validada'} texto={String(f.dudasAbiertas)} />
                    </td>
                    <td>
                      <InsigniaSolicitud s={f.solicitud} />
                    </td>
                    <td>
                      <Link className="btn btn-secundario" to={`/banco/${f.id}`}>Abrir ficha</Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Tarjeta>
    </div>
  )
}

function Campo({ etiqueta, valor, vacio, opciones, cambiar }: { etiqueta: string; valor: string; vacio: string; opciones: string[]; cambiar: (v: string) => void }) {
  return (
    <label style={{ display: 'grid', gap: 4 }}>
      <span className="etiqueta">{etiqueta}</span>
      <select className="campo" value={valor} onChange={(e) => cambiar(e.target.value)}>
        <option value="">{vacio}</option>
        {opciones.map((o) => (
          <option key={o}>{o}</option>
        ))}
      </select>
    </label>
  )
}
