// PLANTILLA: pendiente de validación de Danilo.
// 3. Mi perfil: cada dato con su fuente, puntaje por área (lo ve solo la pyme) con lo que
// falta, el estado de cada duda y la entrada a la orientación pagada (paso 4).
// Con config.ladoBanco: compartir con los bancos (consentimiento por fuente) y, si un banco pidió
// avanzar, aquí mismo aparece "Aceptar". El banco está en pausa desde el 06-12.
import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Cargando, Chip, Contador, Fuente, Navegacion, Odometro, Pasos, Tarjeta } from '../componentes/piezas'
import { config, type CodigoFuente } from '../config'
import { leerPerfil, leerPyme, NOMBRE_FUENTE, type Dato } from '../datos'
import { useDemo } from '../estado'
import { millones, veces } from '../formato'
import { useCargar } from '../hooks'
import { PASOS_PYME, RUTAS_PYME } from './PymeRevision'

const FUENTES_COMPARTIBLES: CodigoFuente[] = [...config.fuentesDelGuion, 'CR']

export function ValorDato({ d }: { d: Dato }) {
  if (d.formato === 'texto') return <Odometro texto={d.texto ?? ''} />
  const f = d.formato === 'millones' ? (n: number) => millones(n) : d.formato === 'veces' ? veces : (n: number) => String(Math.round(n))
  return <Odometro texto={f(d.valor)} />
}

export function PymePerfil() {
  const { estado, cambiar } = useDemo()
  const navegar = useNavigate()
  const momento = estado.entrevistaVista ? 'segunda' : 'primera'
  const pd = { monto: estado.monto, plazoMeses: estado.plazoMeses }
  const perfil = useCargar(() => leerPerfil(momento, pd), [momento, pd.monto, pd.plazoMeses])
  const pyme = useCargar(leerPyme)
  const [elegidas, setElegidas] = useState<CodigoFuente[]>(FUENTES_COMPARTIBLES)

  if (!perfil || !pyme) return <Cargando texto="Armando tu perfil" />

  const abiertas = perfil.dudas.filter((d) => d.estado === 'abierta').length
  const bloqueadoPorDudas = !config.compartirConDudasAbiertas && abiertas > 0
  const pidiendo = config.ladoBanco && estado.compartido && estado.bancoPidio && !estado.pymeAcepto && !estado.pymeRechazo
  const sancion = pyme.socios.find((s) => s.alerta)

  return (
    <div style={{ display: 'grid', gap: 24 }}>
      <Pasos actual={2} nombres={PASOS_PYME} rutas={RUTAS_PYME} />

      {pidiendo && (
        <div className="aviso aparecer" role="alert">
          <span>
            <b>Un banco quiere avanzar con tu pyme.</b> Si aceptas, verá tu nombre y tu contacto. Si no, sigues sin nombre.
          </span>
          <span style={{ display: 'flex', gap: 10 }}>
            <button className="btn btn-secundario" onClick={() => cambiar({ pymeRechazo: true })}>No por ahora</button>
            <button className="btn btn-primario" onClick={() => cambiar({ pymeAcepto: true })}>Aceptar</button>
          </span>
        </div>
      )}
      {config.ladoBanco && estado.pymeAcepto && (
        <div className="aviso aviso-validado aparecer">
          <span>
            <b>Aceptaste.</b> El banco ya ve tu nombre y tu contacto, y te va a escribir.
          </span>
          <Link className="btn btn-secundario" to={`/banco/${pyme.idAnonimo}`} state={{ vistaPrevia: true }}>Ver lo que ve el banco</Link>
        </div>
      )}

      <div className="aparecer">
        <h1 style={{ fontSize: 'var(--text-3xl)' }}>Tu perfil para pedir crédito</h1>
        <p className="nota">
          {pyme.razonSocial} · para {pyme.pide.paraQue.toLowerCase()}
        </p>
      </div>

      <div style={{ display: 'grid', gap: 16, gridTemplateColumns: 'repeat(auto-fit, minmax(min(200px, 100%), 1fr))' }}>
        {perfil.datos.map((d, i) => (
          <Tarjeta key={d.etiqueta} i={i}>
            <div className="etiqueta">{d.etiqueta}</div>
            <div className="dato-valor" style={{ marginBottom: 4 }}>
              <ValorDato d={d} />
            </div>
            <Fuente fuente={d.fuente} simple />
          </Tarjeta>
        ))}
      </div>

      <div style={{ display: 'grid', gap: 16, gridTemplateColumns: 'repeat(auto-fit, minmax(min(360px, 100%), 1fr))' }}>
        <Tarjeta i={4}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 12 }}>
            <div>
              <div className="etiqueta">Tu puntaje por área · solo lo ves tú</div>
            </div>
            {perfil.global != null && (
              <span className="area-pts">
                <Contador valor={perfil.global} formato={(n) => `${Math.round(n)} / 100`} />
              </span>
            )}
          </div>
          {perfil.areas.map((a, i) => (
            <div key={a.id} className="area">
              <div className="area-top">
                <span className="area-nombre">{a.nombre}</span>
                <span className="area-pts">
                  <Contador valor={a.puntaje} formato={(n) => String(Math.round(n))} />
                </span>
              </div>
              <div className="area-barra">
                <span className="crecer" style={{ width: `${a.puntaje}%`, ['--i' as string]: i }} />
              </div>
              {a.falta && <div className="area-falta">{a.falta}</div>}
            </div>
          ))}
          <span className="fuente-tinta">Modelo de riesgo v{perfil.version} · corte {perfil.corte.split('-').reverse().join('-')}</span>
        </Tarjeta>

        <Tarjeta i={5}>
          <div className="etiqueta">Lo que no cuadraba entre tus fuentes</div>
          {perfil.dudas.map((d) => (
            <div key={d.id} className="duda">
              <div>
                <b>{d.titulo}</b>
                <p>{d.respuesta ?? `${d.evidencia}.`}</p>
                <Fuente fuente={d.respuesta ? { codigo: 'DEC', detalle: 'en la conversación con el agente' } : d.fuente} />
              </div>
              <Chip estado={d.estado} />
            </div>
          ))}
          {sancion?.alerta && (
            <div className="duda">
              <div>
                <b>Socio con sanción ({sancion.porcentaje}%)</b>
                <p>{sancion.alerta.texto}</p>
                <Fuente fuente={sancion.alerta.fuente} />
              </div>
              <Chip estado="abierta" texto="Aviso" />
            </div>
          )}
          {!estado.entrevistaVista && abiertas > 0 && (
            <Link to="/pyme/revision" className="btn btn-fantasma" style={{ marginTop: 8 }}>
              Aclarar estas dudas con el agente
            </Link>
          )}
        </Tarjeta>
      </div>

      <Tarjeta i={6}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 16, flexWrap: 'wrap' }}>
          <div>
            <h2 style={{ fontSize: 'var(--text-xl)' }}>¿Qué te falta para pedir crédito?</h2>
            <p className="nota" style={{ margin: 0 }}>
              La orientación te dice qué tienes en regla, qué te falta y dónde tienes más chance de que te presten.
            </p>
          </div>
          <Link to="/pyme/orientacion" className="btn btn-primario">Ver la orientación</Link>
        </div>
      </Tarjeta>

      {!config.ladoBanco ? null : !estado.compartido ? (
        <Tarjeta i={6}>
          <h2 style={{ fontSize: 'var(--text-xl)' }}>Compartir con bancos</h2>
          <p className="nota">
            Los bancos te encuentran sin tu nombre ni tu RUT. Elige qué ven. Tu nombre lo ven solo si tú aceptas.
          </p>
          <div style={{ margin: '8px 0 16px' }}>
            {FUENTES_COMPARTIBLES.map((f) => (
              <label key={f} className="fuente-conectar" style={{ cursor: 'pointer' }}>
                <span>
                  <b>{NOMBRE_FUENTE[f]}</b>
                </span>
                <input
                  type="checkbox"
                  className="casilla"
                  checked={elegidas.includes(f)}
                  onChange={(e) => setElegidas((prev) => (e.target.checked ? [...prev, f] : prev.filter((x) => x !== f)))}
                />
              </label>
            ))}
          </div>
          {bloqueadoPorDudas && <p className="nota">Antes de compartir, aclara tus dudas abiertas.</p>}
          <button
            className="btn btn-primario"
            disabled={elegidas.length === 0 || bloqueadoPorDudas || pidiendo}
            onClick={() => cambiar({ compartido: true, compartirFuentes: elegidas })}
          >
            Compartir con bancos
          </button>
        </Tarjeta>
      ) : (
        !pidiendo &&
        !estado.pymeAcepto && (
          <div className="aviso aviso-validado aparecer">
            <span>
              <b>Tu perfil ya está en la búsqueda de los bancos</b>, sin tu nombre ni tu RUT.
              {abiertas > 0 ? ` Se ven ${abiertas} dudas abiertas.` : ''}
            </span>
            <button className="btn btn-secundario" onClick={() => navegar('/banco')}>Ver como banco</button>
          </div>
        )
      )}

      <Navegacion atras={{ a: '/pyme/revision', texto: '2. Revisión' }} adelante={{ a: '/pyme/orientacion', texto: '4. Orientación' }} />
    </div>
  )
}
