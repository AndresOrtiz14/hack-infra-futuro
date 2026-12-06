// Banco: cartera de clientes del Banco Simulado. Los datos se "cargan" de a un mes (contrato del 06-12).
import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Cargando, Chip, Tarjeta } from '../componentes/piezas'
import { NavBanco } from '../componentes/NavBanco'
import { cargarMes, ErrorBanco, leerCartera, reiniciarCartera, SesionBancoVencida, type CarteraBanco } from '../banco'
import { useDemo } from '../estado'
import { millones } from '../formato'

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']
export const mesLargo = (m: string) => {
  const [a, n] = m.split('-')
  return `${MESES[Number(n) - 1] ?? m} de ${a}`
}
const mesNombre = (m: string) => MESES[Number(m.split('-')[1]) - 1] ?? m
const mesCorto = (m: string) => mesNombre(m).slice(0, 3)

export function GraficoMeses({ datos }: { datos: { mes: string; ingresos: number; egresos: number }[] }) {
  const max = Math.max(1, ...datos.flatMap((d) => [d.ingresos, d.egresos]))
  return (
    <div>
      <div className="banco-grafico" role="img" aria-label="Ingresos y egresos por mes">
        {datos.map((d) => (
          <div className="mes" key={d.mes} title={`${mesLargo(d.mes)}: ingresos ${millones(d.ingresos)}, egresos ${millones(d.egresos)}`}>
            <div className="barras">
              <i className="ing" style={{ height: `${(d.ingresos / max) * 100}%` }} />
              <i className="egr" style={{ height: `${(d.egresos / max) * 100}%` }} />
            </div>
            <small>{mesCorto(d.mes)}</small>
          </div>
        ))}
      </div>
      <div className="banco-leyenda">
        <span><i style={{ background: 'var(--color-azul)' }} />Ingresos</span>
        <span><i style={{ background: 'var(--color-tinta)' }} />Egresos</span>
      </div>
    </div>
  )
}

export const Neto = ({ n }: { n: number }) => <span className={n < 0 ? 'banco-neg' : ''}>{millones(n)}</span>

export function BancoCartera() {
  const { cambiar } = useDemo()
  const navegar = useNavigate()
  const [c, setC] = useState<CarteraBanco | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [ocupado, setOcupado] = useState(false)
  const [aviso, setAviso] = useState<string | null>(null)

  const vencida = useCallback(() => {
    cambiar({ bancoEntro: false })
    navegar('/banco/entrar', { replace: true })
  }, [cambiar, navegar])

  const cargar = useCallback(async () => {
    try {
      setC(await leerCartera())
      setError(null)
    } catch (e) {
      if (e instanceof SesionBancoVencida) vencida()
      else setError(e instanceof ErrorBanco ? e.message : 'No pudimos abrir la cartera.')
    }
  }, [vencida])

  useEffect(() => {
    void cargar()
  }, [cargar])

  const accion = async (f: () => Promise<unknown>, mensaje: (nuevo: CarteraBanco) => string) => {
    setOcupado(true)
    setAviso(null)
    try {
      await f()
      const nuevo = await leerCartera()
      setC(nuevo)
      setError(null)
      setAviso(mensaje(nuevo))
    } catch (e) {
      if (e instanceof SesionBancoVencida) vencida()
      else setError(e instanceof ErrorBanco ? e.message : 'No pudimos hacerlo. Intenta de nuevo.')
    }
    setOcupado(false)
  }

  if (!c) {
    return (
      <div>
        <NavBanco />
        {error ? <div className="diferencia" role="alert">{error}</div> : <Cargando texto="Abriendo la cartera" />}
      </div>
    )
  }
  const r = c.resumen
  return (
    <div style={{ display: 'grid', gap: 24 }}>
      <NavBanco />
      <div className="aparecer" style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'flex-end', justifyContent: 'space-between' }}>
        <div>
          <h1 style={{ fontSize: 'var(--text-3xl)' }}>Mi cartera</h1>
          <p className="nota">Datos cargados hasta {mesLargo(c.mesCargado)}</p>
        </div>
        <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
          {c.siguiente && (
            <button className="btn btn-primario" disabled={ocupado} onClick={() => void accion(cargarMes, (n) => `Se cargó ${mesNombre(n.mesCargado)}: ${n.resumen.clientes} clientes actualizados.`)}>
              {ocupado ? 'Cargando…' : `Cargar ${mesNombre(c.siguiente)}`}
            </button>
          )}
          <button className="btn btn-fantasma" disabled={ocupado} onClick={() => void accion(reiniciarCartera, () => 'Volvimos al inicio de la demo.')}>
            Volver al inicio de la demo
          </button>
        </div>
      </div>

      {aviso && <div className="banco-aviso" role="status">{aviso}</div>}
      {error && <div className="diferencia" role="alert">{error}</div>}

      <Tarjeta i={1}>
        <h2 style={{ fontSize: 'var(--text-xl)', marginBottom: 12 }}>Resumen de {mesLargo(r.mes)}</h2>
        <div className="banco-resumen">
          <div className="dato"><span className="etiqueta">Ingresos</span><b>{millones(r.ingresos)}</b></div>
          <div className="dato"><span className="etiqueta">Egresos</span><b>{millones(r.egresos)}</b></div>
          <div className="dato"><span className="etiqueta">Neto</span><b><Neto n={r.neto} /></b></div>
          <div className="dato"><span className="etiqueta">Clientes</span><b>{r.clientes}</b></div>
          <div className="dato"><span className="etiqueta">En alerta</span><b>{r.enAlerta}</b></div>
        </div>
      </Tarjeta>

      <Tarjeta i={2}>
        <h2 style={{ fontSize: 'var(--text-xl)', marginBottom: 8 }}>Ingresos y egresos de la cartera, últimos 12 meses</h2>
        <GraficoMeses datos={c.serie} />
      </Tarjeta>

      <Tarjeta i={3}>
        <h2 style={{ fontSize: 'var(--text-xl)', marginBottom: 8 }}>Clientes</h2>
        <div style={{ overflowX: 'auto' }}>
          <table className="tabla">
            <thead>
              <tr><th>Cliente</th><th>Rubro</th><th>Región</th><th>Ingresos</th><th>Egresos</th><th>Neto</th><th>Ingresos vs mes anterior</th><th>Alerta</th></tr>
            </thead>
            <tbody>
              {c.clientes.map((f) => (
                <tr key={f.id} className="sel">
                  <td><Link to={`/banco/cartera/${f.id}`}>{f.nombre}</Link></td>
                  <td>{f.rubro}</td>
                  <td>{f.region}</td>
                  <td>{millones(f.ingresos)}</td>
                  <td>{millones(f.egresos)}</td>
                  <td><Neto n={f.neto} /></td>
                  <td className={f.variacionIngresos != null && f.variacionIngresos < 0 ? 'banco-neg' : ''}>
                    {f.variacionIngresos == null ? '—' : `${f.variacionIngresos > 0 ? '+' : ''}${(f.variacionIngresos * 100).toFixed(1).replace('.', ',')} %`}
                  </td>
                  <td>{f.alerta ? <Chip estado="explicada" texto={f.alerta} /> : <Chip estado="validada" texto="Sin alerta" />}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Tarjeta>
    </div>
  )
}
