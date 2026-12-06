// Banco: un cliente de la cartera con su carpeta (contrato del 06-12).
import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { Cargando, Chip, Tarjeta } from '../componentes/piezas'
import { NavBanco } from '../componentes/NavBanco'
import { ErrorBanco, leerCliente, NoEncontrado, SesionBancoVencida, type ClienteCartera } from '../banco'
import { useDemo } from '../estado'
import { fechaCorta, millones } from '../formato'
import { GraficoMeses, mesLargo, Neto } from './BancoCartera'

export function BancoCliente() {
  const { id = '' } = useParams()
  const { cambiar } = useDemo()
  const navegar = useNavigate()
  const [c, setC] = useState<ClienteCartera | null>(null)
  const [noExiste, setNoExiste] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const cargar = useCallback(async () => {
    try {
      setC(await leerCliente(id))
      setNoExiste(false)
      setError(null)
    } catch (e) {
      if (e instanceof SesionBancoVencida) {
        cambiar({ bancoEntro: false })
        navegar('/banco/entrar', { replace: true })
      } else if (e instanceof NoEncontrado) setNoExiste(true)
      else setError(e instanceof ErrorBanco ? e.message : 'No pudimos abrir al cliente.')
    }
  }, [id, cambiar, navegar])

  useEffect(() => {
    void cargar()
  }, [cargar])

  const volver = <Link className="btn btn-secundario" to="/banco/cartera">← Volver a la cartera</Link>

  if (noExiste) {
    return (
      <div>
        <NavBanco />
        <div className="tarjeta aparecer">
          <h1 style={{ fontSize: 'var(--text-xl)' }}>Ese cliente no existe.</h1>
          <div style={{ marginTop: 12 }}>{volver}</div>
        </div>
      </div>
    )
  }
  if (!c) {
    return (
      <div>
        <NavBanco />
        {error ? <div className="diferencia" role="alert">{error}</div> : <Cargando texto="Abriendo al cliente" />}
      </div>
    )
  }

  const k = c.carpeta
  return (
    <div style={{ display: 'grid', gap: 24 }}>
      <NavBanco />
      <div className="aparecer">
        <div>{volver}</div>
        <h1 style={{ fontSize: 'var(--text-3xl)', marginTop: 12 }}>{c.nombre}</h1>
        <p className="nota">
          {c.razonSocial} · RUT {c.rut} · {c.rubro} · {c.region} · cliente desde {mesLargo(c.clienteDesde)} · datos hasta {mesLargo(c.mesCargado)}
        </p>
        {c.alertas.length > 0 && (
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 8 }}>
            {c.alertas.map((a) => <Chip key={a} estado="explicada" texto={a} />)}
          </div>
        )}
      </div>

      <Tarjeta i={1}>
        <h2 style={{ fontSize: 'var(--text-xl)', marginBottom: 8 }}>Ingresos y egresos, últimos 12 meses</h2>
        <GraficoMeses datos={c.meses} />
      </Tarjeta>

      <Tarjeta i={2}>
        <h2 style={{ fontSize: 'var(--text-xl)', marginBottom: 8 }}>Carpeta</h2>
        <div className="banco-resumen">
          <div className="dato"><span className="etiqueta">Ventas del sistema (prom.)</span><b>{millones(k.ventasSistemaPromedio)}</b></div>
          <div className="dato"><span className="etiqueta">Declarado al SII (prom.)</span><b>{millones(k.declaradoSiiPromedio)}</b></div>
          <div className="dato"><span className="etiqueta">Ingresos en banco (prom.)</span><b>{millones(k.ingresosBancoPromedio)}</b></div>
          <div className="dato"><span className="etiqueta">Egresos en banco (prom.)</span><b>{millones(k.egresosBancoPromedio)}</b></div>
        </div>
        <p style={{ marginTop: 12 }}>{k.cuadra ? '✓' : '⚠'} {k.nota}</p>
      </Tarjeta>

      <Tarjeta i={3}>
        <h2 style={{ fontSize: 'var(--text-xl)', marginBottom: 8 }}>Mes por mes</h2>
        <div style={{ overflowX: 'auto' }}>
          <table className="tabla">
            <thead>
              <tr><th>Mes</th><th>Ingresos</th><th>Egresos</th><th>Neto</th><th>Ventas del sistema</th><th>Declarado al SII</th><th>Efectivo depositado</th></tr>
            </thead>
            <tbody>
              {c.meses.map((m) => (
                <tr key={m.mes}>
                  <td>{mesLargo(m.mes)}</td>
                  <td>{millones(m.ingresos)}</td>
                  <td>{millones(m.egresos)}</td>
                  <td><Neto n={m.neto} /></td>
                  <td>{m.ventasSistema == null ? '—' : millones(m.ventasSistema)}</td>
                  <td>{millones(m.declaradoSii)}</td>
                  <td>{millones(m.efectivoDepositado)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Tarjeta>

      <div className="banco-dos">
        <Tarjeta i={4}>
          <h2 style={{ fontSize: 'var(--text-xl)', marginBottom: 8 }}>Ingresos de {mesLargo(c.categorias.mes)}</h2>
          <Lista filas={c.categorias.ingresos} />
        </Tarjeta>
        <Tarjeta i={5}>
          <h2 style={{ fontSize: 'var(--text-xl)', marginBottom: 8 }}>Egresos de {mesLargo(c.categorias.mes)}</h2>
          <Lista filas={c.categorias.egresos} />
        </Tarjeta>
      </div>

      <Tarjeta i={6}>
        <h2 style={{ fontSize: 'var(--text-xl)', marginBottom: 8 }}>Movimientos de {mesLargo(c.mesCargado)}</h2>
        <div style={{ overflowX: 'auto' }}>
          <table className="tabla">
            <thead><tr><th>Fecha</th><th>Descripción</th><th>Monto</th></tr></thead>
            <tbody>
              {c.movimientos.map((m, i) => (
                <tr key={i}>
                  <td>{fechaCorta(m.fecha)}</td>
                  <td>{m.descripcion}</td>
                  <td className={m.monto < 0 ? 'banco-neg' : 'banco-pos'}>{m.monto > 0 ? '+' : ''}{millones(m.monto)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Tarjeta>
    </div>
  )
}

function Lista({ filas }: { filas: { categoria: string; monto: number }[] }) {
  if (filas.length === 0) return <p className="nota">Sin movimientos.</p>
  return (
    <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'grid', gap: 6 }}>
      {filas.map((f) => (
        <li key={f.categoria} style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
          <span>{f.categoria}</span><b>{millones(f.monto)}</b>
        </li>
      ))}
    </ul>
  )
}
