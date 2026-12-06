// PLANTILLA: pendiente de validación de Danilo.
// 1. Conectar: RUT de la empresa + ClaveÚnica simulada de quien la representa (si no es
// representante, no entra). Después, en la misma pantalla, autoriza y conecta cada fuente.
// Botón primario: "Entrar con ClaveÚnica" y luego "Conectar y revisar" → /pyme/revision.
import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Cargando, Chip, Fuente, Pasos, Tarjeta } from '../componentes/piezas'
import { config, type CodigoFuente } from '../config'
import { leerPyme, NOMBRE_FUENTE } from '../datos'
import { useDemo } from '../estado'
import { millones } from '../formato'
import { useCargar } from '../hooks'
import { PASOS_PYME } from './PymeRevision'

const PARA_QUE: Record<string, string> = {
  FA: 'Tus ventas, compras y socios: para comparar lo que vendes.',
  PK: 'Tus cobros de los últimos 12 meses.',
  ERP: 'Tus ventas por mes y cómo te pagan (sistema de ventas).',
  BANCO: 'Tus depósitos, incluido el efectivo (modo de prueba).',
}

const espera = (ms: number) => new Promise((ok) => setTimeout(ok, ms))

export function PymeConectar() {
  const { estado, cambiar } = useDemo()
  const navegar = useNavigate()
  const pyme = useCargar(leerPyme)
  const [quien, setQuien] = useState<'representante' | 'otro'>('representante')
  const [entrando, setEntrando] = useState(false)
  const [rechazado, setRechazado] = useState(false)
  const [autorizadas, setAutorizadas] = useState<CodigoFuente[]>(config.fuentesDelGuion)
  const [conectando, setConectando] = useState<CodigoFuente | null>(null)

  if (!pyme) return <Cargando />

  const entrar = async () => {
    setEntrando(true)
    setRechazado(false)
    await espera(900)
    setEntrando(false)
    if (quien === 'representante') cambiar({ entro: true })
    else setRechazado(true)
  }

  const conectar = async () => {
    const hechas: CodigoFuente[] = []
    for (const f of autorizadas) {
      setConectando(f)
      await espera(650)
      hechas.push(f)
      cambiar({ conectadas: [...hechas] })
    }
    setConectando(null)
    await espera(400)
    navegar('/pyme/revision')
  }

  const ocupado = conectando !== null

  return (
    <div style={{ display: 'grid', gap: 24, maxWidth: 760 }}>
      <Pasos actual={0} nombres={PASOS_PYME} />

      {!estado.entro ? (
        <>
          <div className="aparecer">
            <h1 style={{ fontSize: 'var(--text-3xl)' }}>Entra con tu empresa</h1>
            <p className="nota">Solo entra quien representa a la empresa ante el SII.</p>
          </div>
          <Tarjeta i={1}>
            <label style={{ display: 'grid', gap: 4, marginBottom: 14 }}>
              <span className="etiqueta">RUT de la empresa</span>
              <input className="campo num" defaultValue={pyme.rut} readOnly />
            </label>
            <fieldset style={{ border: 0, padding: 0, margin: '0 0 16px' }}>
              <legend className="etiqueta" style={{ marginBottom: 4 }}>Quién entra (simulado)</legend>
              <label className="fuente-conectar" style={{ cursor: 'pointer' }}>
                <span>
                  <b>{pyme.representante.nombre}</b>
                  <br />
                  <span className="nota">Representante</span>
                </span>
                <input type="radio" className="casilla" name="quien" checked={quien === 'representante'} onChange={() => setQuien('representante')} />
              </label>
              <label className="fuente-conectar" style={{ cursor: 'pointer' }}>
                <span>
                  <b>{pyme.noRepresentante.nombre}</b>
                  <br />
                  <span className="nota">Socio, no representante</span>
                </span>
                <input type="radio" className="casilla" name="quien" checked={quien === 'otro'} onChange={() => setQuien('otro')} />
              </label>
            </fieldset>
            {rechazado && (
              <div className="diferencia aparecer" role="alert" style={{ marginBottom: 14 }}>
                <b>{pyme.noRepresentante.nombre} no representa a la empresa.</b> Pídele a quien la representa que entre.
                <br />
                <Fuente fuente={{ codigo: 'FA', detalle: 'representantes vigentes' }} />
              </div>
            )}
            <button className="btn btn-primario" onClick={entrar} disabled={entrando}>
              {entrando ? <Cargando texto="Verificando con ClaveÚnica" heredar /> : 'Entrar con ClaveÚnica'}
            </button>
          </Tarjeta>
        </>
      ) : (
        <>
          <div className="aparecer">
            <h1 style={{ fontSize: 'var(--text-3xl)' }}>Hola, {pyme.representante.nombre.split(' ')[0]}</h1>
            <p className="nota">
              Entraste por {pyme.razonSocial}. Elige qué fuentes nos dejas leer: solo las usamos para preparar tu perfil y puedes quitarlas cuando quieras.
            </p>
          </div>

          <Tarjeta i={1}>
            {config.fuentesDelGuion.map((f) => {
              const lista = estado.conectadas.includes(f)
              return (
                <label key={f} className="fuente-conectar" style={{ cursor: ocupado ? 'default' : 'pointer' }}>
                  <span>
                    <b>{NOMBRE_FUENTE[f]}</b>
                    <br />
                    <span className="nota">{PARA_QUE[f]}</span>
                  </span>
                  {lista ? (
                    <Chip estado="validada" texto="Conectada" />
                  ) : conectando === f ? (
                    <Cargando texto="Conectando" />
                  ) : (
                    <input
                      type="checkbox"
                      className="casilla"
                      aria-label={`Autorizar ${NOMBRE_FUENTE[f]}`}
                      disabled={ocupado}
                      checked={autorizadas.includes(f)}
                      onChange={(e) => setAutorizadas((prev) => (e.target.checked ? [...prev, f] : prev.filter((x) => x !== f)))}
                    />
                  )}
                </label>
              )
            })}
          </Tarjeta>

          <Tarjeta i={2}>
            <div className="etiqueta">Lo que pides</div>
            <div className="dato-valor">
              {millones(pyme.pide.monto, 0)} · {pyme.pide.plazoMeses} meses
            </div>
            <p className="nota">{pyme.pide.paraQue}</p>
            <Fuente fuente={pyme.pide.fuente} />
          </Tarjeta>

          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center' }}>
            <button className="btn btn-primario" onClick={conectar} disabled={ocupado || autorizadas.length === 0}>
              Conectar y revisar
            </button>
            {estado.revisado && (
              <Link to="/pyme/perfil" className="btn btn-fantasma">Ir a mi perfil</Link>
            )}
          </div>
        </>
      )}
    </div>
  )
}
