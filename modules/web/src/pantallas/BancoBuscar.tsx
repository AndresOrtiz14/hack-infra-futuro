// PLANTILLA: pendiente de validación de Danilo.
// Banco: busca pymes que aceptaron compartir (D-014) por rubro, región y monto.
// La tabla va con ID anónimo y dudas abiertas; "Abrir ficha" lleva a /banco/:id.
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Cargando, Chip, Tarjeta } from '../componentes/piezas'
import { buscarPymes, type FilaBanco } from '../datos'
import { useDemo } from '../estado'
import { millones } from '../formato'

const RUBROS = ['Todos', 'Panadería', 'Pastelería', 'Cafetería']
const REGIONES = ['Todas', 'Metropolitana', 'Valparaíso', 'Biobío']
const MONTOS = [
  { valor: 10_000_000, texto: 'hasta $10 M' },
  { valor: 20_000_000, texto: 'hasta $20 M' },
  { valor: 50_000_000, texto: 'hasta $50 M' },
]

export function BancoBuscar() {
  const { estado } = useDemo()
  const navegar = useNavigate()
  const [rubro, setRubro] = useState('Panadería')
  const [region, setRegion] = useState('Metropolitana')
  const [montoMax, setMontoMax] = useState(20_000_000)
  const [filas, setFilas] = useState<FilaBanco[] | null>(null)
  const [buscando, setBuscando] = useState(false)

  const buscar = async () => {
    setBuscando(true)
    const [r] = await Promise.all([buscarPymes({ rubro, region, montoMax }, estado.compartido, { monto: estado.monto, plazoMeses: estado.plazoMeses }), new Promise((ok) => setTimeout(ok, 450))])
    setFilas(r)
    setBuscando(false)
  }

  return (
    <div style={{ display: 'grid', gap: 24 }}>
      <div className="aparecer">
        <h1 style={{ fontSize: 'var(--text-3xl)' }}>Pymes que buscan crédito</h1>
        <p className="nota">Solo aparecen las que aceptaron compartir su perfil. Sin nombre ni RUT hasta que la pyme acepte avanzar contigo.</p>
      </div>

      <Tarjeta i={1}>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'flex-end' }}>
          <Campo etiqueta="Rubro" valor={rubro} opciones={RUBROS} cambiar={setRubro} />
          <Campo etiqueta="Región" valor={region} opciones={REGIONES} cambiar={setRegion} />
          <label style={{ display: 'grid', gap: 4 }}>
            <span className="etiqueta">Pide</span>
            <select className="campo" value={montoMax} onChange={(e) => setMontoMax(Number(e.target.value))}>
              {MONTOS.map((m) => (
                <option key={m.valor} value={m.valor}>{m.texto}</option>
              ))}
            </select>
          </label>
          <button className="btn btn-primario" onClick={buscar} disabled={buscando}>Buscar</button>
        </div>

        {buscando && (
          <div style={{ marginTop: 16 }}>
            <Cargando texto="Buscando" />
          </div>
        )}
        {!buscando && filas && filas.length === 0 && <p className="nota" style={{ marginTop: 16 }}>No hay pymes con esos filtros. Prueba con otro rubro o región.</p>}
        {!buscando && filas && filas.length > 0 && (
          <div style={{ overflowX: 'auto' }}>
            <table className="tabla">
              <thead>
                <tr>
                  <th>Pyme</th>
                  <th>Rubro</th>
                  <th>Región</th>
                  <th>Ventas/mes (SII)</th>
                  <th>Pide</th>
                  <th>Dudas abiertas</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {filas.map((f, i) => (
                  <tr key={f.id} className={`aparecer ${f.ejemplo ? '' : 'sel'}`} style={{ ['--i' as string]: i }}>
                    <td className="anon">
                      {f.id}
                      {f.ejemplo && <div className="etiqueta">ejemplo</div>}
                    </td>
                    <td>{f.rubro}</td>
                    <td>{f.region}</td>
                    <td>{millones(f.ventasMes)}</td>
                    <td>
                      {millones(f.pide, 0)} · {f.plazoMeses} m
                    </td>
                    <td>
                      <Chip estado={f.dudasAbiertas > 0 ? 'abierta' : 'validada'} texto={String(f.dudasAbiertas)} />
                    </td>
                    <td>
                      <button
                        className="btn btn-secundario"
                        disabled={f.ejemplo}
                        title={f.ejemplo ? 'Fila de ejemplo, sin ficha' : undefined}
                        onClick={() => navegar(`/banco/${f.id}`)}
                      >
                        Abrir ficha
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {!buscando && filas && !estado.compartido && (
          <p className="nota" style={{ marginTop: 12 }}>La panadería del demo aparece aquí cuando comparte su perfil.</p>
        )}
      </Tarjeta>
    </div>
  )
}

function Campo({ etiqueta, valor, opciones, cambiar }: { etiqueta: string; valor: string; opciones: string[]; cambiar: (v: string) => void }) {
  return (
    <label style={{ display: 'grid', gap: 4 }}>
      <span className="etiqueta">{etiqueta}</span>
      <select className="campo" value={valor} onChange={(e) => cambiar(e.target.value)}>
        {opciones.map((o) => (
          <option key={o}>{o}</option>
        ))}
      </select>
    </label>
  )
}
