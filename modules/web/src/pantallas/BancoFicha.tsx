// PLANTILLA: pendiente de validación de Danilo.
// Banco: ficha de una pyme que aceptó compartir. Cada dato con su fuente y el estado de cada
// duda. Sin nombre ni RUT hasta que la pyme acepta (config.fichaAnonimaHastaAceptar, pregunta 3).
// Botón primario: "Pedir avanzar". Secundario: "Seguir cada semana".
import { Link, useParams } from 'react-router-dom'
import { Cargando, Chip, Contador, Fuente, Tarjeta } from '../componentes/piezas'
import { config, type CodigoFuente } from '../config'
import { leerFicha, NOMBRE_FUENTE } from '../datos'
import { useDemo } from '../estado'
import { pct, veces } from '../formato'
import { useCargar } from '../hooks'
import { ValorDato } from './PymePerfil'

const SIEMPRE_VISIBLES = ['DEC', 'KYC', 'CALC']

export function BancoFicha() {
  const { id = '' } = useParams()
  const { estado, cambiar } = useDemo()
  const carga = useCargar(async () => ({ ficha: await leerFicha(id, { monto: estado.monto, plazoMeses: estado.plazoMeses }) }), [id, estado.monto, estado.plazoMeses])

  if (!carga) return <Cargando texto="Abriendo la ficha" />
  const { ficha } = carga
  if (!ficha) {
    return (
      <div className="tarjeta aparecer">
        <h1 style={{ fontSize: 'var(--text-xl)' }}>No encontramos esa pyme</h1>
        <Link className="btn btn-secundario" to="/banco" style={{ marginTop: 12 }}>Volver a buscar</Link>
      </div>
    )
  }
  if (!estado.compartido) {
    return (
      <div className="tarjeta aparecer">
        <h1 style={{ fontSize: 'var(--text-xl)' }}>Esta pyme todavía no comparte su perfil</h1>
        <p className="nota">Cuando la pyme lo comparta, su ficha aparece en la búsqueda.</p>
        <Link className="btn btn-secundario" to="/banco" style={{ marginTop: 12 }}>Volver a buscar</Link>
      </div>
    )
  }

  const compartida = (codigo: string) => String(codigo).split('+').some((c) => SIEMPRE_VISIBLES.includes(c) || estado.compartirFuentes.includes(c as CodigoFuente))
  const revelado = estado.pymeAcepto || !config.fichaAnonimaHastaAceptar
  const esperando = estado.bancoPidio && !estado.pymeAcepto && !estado.pymeRechazo
  const noCompartidas = ([...config.fuentesDelGuion, 'CR'] as CodigoFuente[]).filter((f) => !estado.compartirFuentes.includes(f))

  return (
    <div style={{ display: 'grid', gap: 24 }}>
      <div>
        <Link to="/banco" className="btn btn-fantasma" style={{ paddingLeft: 0 }}>← Volver a la búsqueda</Link>
      </div>

      <div className="aparecer" style={{ display: 'flex', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap', alignItems: 'flex-start' }}>
        <div>
          {revelado ? (
            <div key="revelado" className="pop">
              <h1 style={{ fontSize: 'var(--text-3xl)' }}>{ficha.revelado.razonSocial}</h1>
              <p className="nota">
                RUT {ficha.revelado.rut} · representante {ficha.revelado.representante}
              </p>
              <p className="nota">
                {ficha.revelado.correo} · {ficha.revelado.telefono}
              </p>
            </div>
          ) : (
            <div key="anonimo">
              <h1 className="anon" style={{ fontSize: 'var(--text-3xl)', color: 'var(--color-tinta)' }}>{ficha.id}</h1>
              <p className="nota">
                {ficha.rubro} · {ficha.region} · sin nombre ni RUT hasta que la pyme acepte
              </p>
            </div>
          )}
        </div>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <button className="btn btn-secundario" aria-pressed={estado.siguiendo} onClick={() => cambiar({ siguiendo: !estado.siguiendo })}>
            {estado.siguiendo ? '✓ La sigues cada semana' : 'Seguir cada semana'}
          </button>
          {!estado.pymeAcepto && (
            <button className="btn btn-primario" disabled={esperando || estado.pymeRechazo} onClick={() => cambiar({ bancoPidio: true })}>
              {esperando ? 'Esperando a la pyme…' : 'Pedir avanzar'}
            </button>
          )}
        </div>
      </div>

      {esperando && (
        <div className="aviso aparecer">
          <span>
            <b>Le avisamos a la pyme.</b> Si acepta, aquí verás su nombre y su contacto.
          </span>
        </div>
      )}
      {estado.pymeAcepto && (
        <div className="aviso aviso-validado aparecer">
          <span>
            <b>La pyme aceptó avanzar contigo.</b> Prestar o no es decisión de tu equipo.
          </span>
        </div>
      )}
      {estado.pymeRechazo && (
        <div className="aviso aparecer">
          <span>La pyme prefirió seguir sin nombre por ahora. La puedes seguir cada semana.</span>
        </div>
      )}

      <div style={{ display: 'grid', gap: 16, gridTemplateColumns: 'repeat(auto-fit, minmax(min(200px, 100%), 1fr))' }}>
        {ficha.datos.map((d, i) => (
          <Tarjeta key={d.etiqueta} i={i}>
            <div className="etiqueta">{d.etiqueta}</div>
            {compartida(String(d.fuente.codigo)) ? (
              <>
                <div className="dato-valor">
                  <ValorDato d={d} />
                </div>
                <Fuente fuente={d.fuente} />
              </>
            ) : (
              <p className="nota" style={{ marginTop: 8 }}>La pyme no compartió esta fuente.</p>
            )}
          </Tarjeta>
        ))}
      </div>

      <div style={{ display: 'grid', gap: 16, gridTemplateColumns: 'repeat(auto-fit, minmax(min(360px, 100%), 1fr))' }}>
        <Tarjeta i={5}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 12 }}>
            <div className="etiqueta">Puntaje por área</div>
            {ficha.global != null && (
              <span className="area-pts">
                <Contador valor={ficha.global} formato={(n) => `${Math.round(n)} / 100`} />
                {ficha.tramo && <span className="etiqueta"> · riesgo {ficha.tramo}</span>}
              </span>
            )}
          </div>
          {ficha.areas.map((a, i) => (
            <div key={a.id} className="area">
              <div className="area-top">
                <span className="area-nombre">{a.nombre}</span>
                <span className="area-pts">{a.puntaje}</span>
              </div>
              <div className="area-barra">
                <span className="crecer" style={{ width: `${a.puntaje}%`, ['--i' as string]: i }} />
              </div>
            </div>
          ))}
          {ficha.capacidad && (
            <div className="duda" style={{ marginTop: 8 }}>
              <div>
                <b>Capacidad de pago</b>
                <p>
                  Cubre <span className="num">{veces(ficha.capacidad.dscr)}</span> la cuota (entre {veces(ficha.capacidad.p10)} y {veces(ficha.capacidad.p90)}). No la cubre en el{' '}
                  <span className="num">{pct(ficha.capacidad.probNoCubre)}</span> de los escenarios simulados.
                </p>
                <Fuente fuente={{ codigo: 'ERP+DEC', detalle: '12 meses · 10.000 escenarios' }} />
              </div>
            </div>
          )}
          <span className="fuente-tinta">Modelo de riesgo v{ficha.version} · corte {ficha.corte.split('-').reverse().join('-')}</span>
        </Tarjeta>

        <Tarjeta i={6}>
          <div className="etiqueta">Dudas y cómo quedaron</div>
          {ficha.dudas.map((d) => (
            <div key={d.id} className="duda">
              <div>
                <b>{d.titulo}</b>
                <p>{d.evidenciaTecnica}</p>
                <Fuente fuente={d.fuente} />
                {d.respuesta && (
                  <p style={{ marginTop: 6 }}>
                    <b>La pyme:</b> {d.respuesta}
                  </p>
                )}
              </div>
              <Chip estado={d.estado} />
            </div>
          ))}
          <div className="etiqueta" style={{ marginTop: 16 }}>Socios de más de 10%</div>
          {ficha.socios.map((s, i) => (
            <div key={i} className="duda">
              <div>
                <b>
                  {s.tipo} · <span className="num">{s.porcentaje}%</span>
                </b>
                <Fuente fuente={{ codigo: 'FA', detalle: 'socios vigentes' }} />
              </div>
              {!compartida('CR') ? (
                <span className="etiqueta">Alertas no compartidas</span>
              ) : s.alerta ? (
                <Chip estado="abierta" texto={s.alerta} />
              ) : (
                <Chip estado="validada" texto="Sin alertas" />
              )}
            </div>
          ))}
          {noCompartidas.length > 0 && (
            <p className="nota" style={{ marginTop: 12 }}>
              No compartió: {noCompartidas.map((f) => NOMBRE_FUENTE[f]).join(', ')}.
            </p>
          )}
        </Tarjeta>
      </div>

      <p className="nota">{ficha.nota.charAt(0).toUpperCase() + ficha.nota.slice(1)}.</p>
    </div>
  )
}
