// Banco: ficha de una pyme que aceptó compartir (contrato del lado del banco, 06-12). Cada serie de ventas
// con su fuente; sin nombre ni RUT hasta que la pyme acepta. "Pedir avanzar" se refresca cada 3 s mientras espera.
import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { NavBanco } from '../componentes/NavBanco'
import { Cargando, Chip, Tarjeta } from '../componentes/piezas'
import { ErrorBanco, leerFicha, NoEncontrado, pedirAvanzar, SesionBancoVencida, type FichaBanco } from '../banco'
import { useDemo } from '../estado'
import { NOMBRE_AREA } from '../datos'
import { millones, nota } from '../formato'
import { InsigniaSolicitud } from './BancoBuscar'

const NOMBRE_FUENTE: Record<string, string> = { FA: 'SII (Fapro)', VENTAS: 'Sistema de ventas (HiGestio)', CR: 'Croma' }
const nombreFuente = (c: string) => NOMBRE_FUENTE[c] ?? c

export function BancoFicha() {
  const { id = '' } = useParams()
  const { cambiar } = useDemo()
  const navegar = useNavigate()
  const [ficha, setFicha] = useState<FichaBanco | null>(null)
  const [noExiste, setNoExiste] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [pidiendo, setPidiendo] = useState(false)

  const cargar = useCallback(async () => {
    try {
      setFicha(await leerFicha(id))
      setNoExiste(false)
      setError(null)
    } catch (e) {
      if (e instanceof SesionBancoVencida) {
        cambiar({ bancoEntro: false })
        navegar('/banco/entrar', { replace: true })
      } else if (e instanceof NoEncontrado) setNoExiste(true)
      else setError(e instanceof ErrorBanco ? e.message : 'No pudimos abrir la ficha.')
    }
  }, [id, cambiar, navegar])

  const solicitud = ficha?.solicitud ?? null
  useEffect(() => {
    void cargar()
  }, [cargar])
  useEffect(() => {
    if (solicitud !== 'pedido' && !noExiste) return
    const t = setInterval(() => void cargar(), 3000)
    return () => clearInterval(t)
  }, [solicitud, noExiste, cargar])

  const avanzar = async () => {
    setPidiendo(true)
    try {
      await pedirAvanzar(id)
      await cargar()
    } catch (e) {
      if (e instanceof SesionBancoVencida) {
        cambiar({ bancoEntro: false })
        navegar('/banco/entrar', { replace: true })
      } else setError(e instanceof ErrorBanco ? e.message : 'No pudimos mandar el pedido.')
    }
    setPidiendo(false)
  }

  if (noExiste) {
    return (
      <div className="tarjeta aparecer">
        <h1 style={{ fontSize: 'var(--text-xl)' }}>Esta pyme ya no comparte su perfil.</h1>
        <Link className="btn btn-secundario" to="/banco" style={{ marginTop: 12 }}>Volver a buscar</Link>
      </div>
    )
  }
  if (!ficha) {
    return error ? (
      <div className="diferencia" role="alert">{error}</div>
    ) : (
      <Cargando texto="Abriendo la ficha" />
    )
  }

  const idt = ficha.identidad
  const esperando = ficha.solicitud === 'pedido'

  return (
    <div style={{ display: 'grid', gap: 24 }}>
      <NavBanco />
      <div>
        <Link to="/banco" className="btn btn-fantasma" style={{ paddingLeft: 0 }}>← Volver a la búsqueda</Link>
      </div>

      <div className="aparecer" style={{ display: 'flex', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap', alignItems: 'flex-start' }}>
        <div>
          <h1 className="anon" style={{ fontSize: 'var(--text-3xl)', color: 'var(--color-tinta)' }}>{ficha.id}</h1>
          <p className="nota">
            {ficha.rubro} · {ficha.region}
            {!idt && ' · sin nombre ni RUT hasta que la pyme acepte'}
          </p>
        </div>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
          <InsigniaSolicitud s={ficha.solicitud} />
          {(ficha.solicitud === null || ficha.solicitud === 'pedido') && (
            <button className="btn btn-primario" disabled={esperando || pidiendo} onClick={avanzar}>
              {esperando ? 'Esperando a la pyme…' : 'Pedir avanzar'}
            </button>
          )}
        </div>
      </div>

      {error && <div className="diferencia" role="alert">{error}</div>}

      {esperando && (
        <div className="aviso aparecer">
          <span>
            <b>Le avisamos a la pyme.</b> Si acepta, aquí verás su nombre y su contacto.
          </span>
        </div>
      )}
      {ficha.solicitud === 'aceptado' && (
        <div className="aviso aviso-validado aparecer">
          <span>
            <b>La pyme aceptó: {idt?.razonSocial ?? 'ya puedes contactarla'}.</b> Prestar o no es decisión de tu equipo.
          </span>
        </div>
      )}
      {idt && (
        <Tarjeta i={0}>
          <div className="etiqueta">Datos de contacto</div>
          <h2 style={{ fontSize: 'var(--text-xl)' }}>{idt.razonSocial ?? 'Sin razón social'}</h2>
          <p className="nota">RUT {idt.rut ?? 'sin dato'}</p>
          <p className="nota">
            Contacto: {idt.contacto ?? 'sin dato'} · {idt.correo ?? 'sin correo'}
          </p>
        </Tarjeta>
      )}
      {ficha.solicitud === 'rechazado' && (
        <div className="aviso aparecer">
          <span>La pyme prefirió seguir sin dar su nombre por ahora. Puedes volver a mirar su ficha más adelante.</span>
        </div>
      )}

      <div style={{ display: 'grid', gap: 16, gridTemplateColumns: 'repeat(auto-fit, minmax(min(240px, 100%), 1fr))' }}>
        <Tarjeta i={1}>
          <div className="etiqueta">Lo que pide</div>
          {ficha.pide ? (
            <>
              <div className="dato-valor">{millones(ficha.pide.monto, 0)} · {ficha.pide.plazoMeses} meses</div>
              {ficha.pide.paraQue && <p className="nota">Para: {ficha.pide.paraQue}</p>}
            </>
          ) : (
            <p className="nota" style={{ marginTop: 8 }}>La pyme todavía no dijo cuánto pide.</p>
          )}
        </Tarjeta>
        <Tarjeta i={2}>
          <div className="etiqueta">Calificación</div>
          {ficha.calificacion ? (
            <>
              <div className="dato-valor">{nota(ficha.calificacion.global)} / 100</div>
              <p className="nota">{ficha.calificacion.tramo ? `Tramo ${ficha.calificacion.tramo} · ` : ''}semáforo {ficha.calificacion.semaforo}</p>
            </>
          ) : (
            <p className="nota" style={{ marginTop: 8 }}>Todavía sin calificación.</p>
          )}
        </Tarjeta>
      </div>

      <div style={{ display: 'grid', gap: 16, gridTemplateColumns: 'repeat(auto-fit, minmax(min(360px, 100%), 1fr))' }}>
        <Tarjeta i={3}>
          <div className="etiqueta">Puntaje por área</div>
          {ficha.areas.length === 0 && <p className="nota" style={{ marginTop: 8 }}>Sin áreas calificadas todavía.</p>}
          {ficha.areas.map((a, i) => (
            <div key={a.area} className="area">
              <div className="area-top">
                <span className="area-nombre">{NOMBRE_AREA[a.area] ?? a.area}</span>
                <span className="area-pts">{a.puntaje}</span>
              </div>
              <div className="area-barra">
                <span className="crecer" style={{ width: `${a.puntaje}%`, ['--i' as string]: i }} />
              </div>
            </div>
          ))}
        </Tarjeta>

        <Tarjeta i={4}>
          <div className="etiqueta">Ventas por mes</div>
          {ficha.ventas.length === 0 && <p className="nota" style={{ marginTop: 8 }}>La pyme no compartió sus ventas.</p>}
          {ficha.ventas.map((v) => (
            <div key={v.fuente} style={{ marginTop: 12 }}>
              <b>{v.nombre || nombreFuente(v.fuente)}</b>
              <p className="nota">Promedio {millones(v.promedioMes)} al mes</p>
              <div style={{ overflowX: 'auto' }}>
                <table className="tabla">
                  <tbody>
                    <tr>
                      {v.meses.map((m) => (
                        <th key={m}>{m}</th>
                      ))}
                    </tr>
                    <tr>
                      {v.valores.map((x, i) => (
                        <td key={v.meses[i]} className="num">{millones(x)}</td>
                      ))}
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          ))}
        </Tarjeta>
      </div>

      <Tarjeta i={5}>
        <div className="etiqueta">Dudas y cómo quedaron</div>
        {ficha.dudas.length === 0 && <p className="nota" style={{ marginTop: 8 }}>Sin dudas.</p>}
        {ficha.dudas.map((d) => (
          <div key={d.id} className="duda">
            <div>
              <b>{d.titulo}</b>
              <p>{d.resumen}</p>
            </div>
            <Chip estado={d.estado === 'abierta' ? 'abierta' : d.estado === 'aclarada' ? 'explicada' : 'validada'} texto={d.estado[0].toUpperCase() + d.estado.slice(1)} />
          </div>
        ))}
        <p className="nota" style={{ marginTop: 12 }}>
          Compartió: {ficha.fuentesCompartidas.length ? ficha.fuentesCompartidas.map(nombreFuente).join(', ') : 'nada'}.
          {ficha.fuentesNoCompartidas.length > 0 && <> No compartió: {ficha.fuentesNoCompartidas.map(nombreFuente).join(', ')}.</>}
        </p>
      </Tarjeta>
    </div>
  )
}
