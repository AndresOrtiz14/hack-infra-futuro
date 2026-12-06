// PLANTILLA: pendiente de validación de Danilo.
// 1. Conectar: RUT de la empresa + ClaveÚnica simulada de quien la representa (si no es
// representante, no entra). Después conecta cada fuente (o todas de una) y elige cuánto pide.
// Botón primario: "Entrar con ClaveÚnica" y luego "Revisar mis datos" → /pyme/revision.
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { IconoFuente } from '../componentes/Iconos'
import { Cargando, Chip, Fuente, Navegacion, Pasos, Tarjeta } from '../componentes/piezas'
import { config, type CodigoFuente } from '../config'
import { leerPyme, NOMBRE_FUENTE } from '../datos'
import { useDemo } from '../estado'
import { millones } from '../formato'
import { useCargar } from '../hooks'
import { PASOS_PYME, RUTAS_PYME } from './PymeRevision'

const PARA_QUE: Record<string, string> = {
  FA: 'Ventas, compras y socios.',
  PK: 'Tus cobros con tarjeta y link de pago.',
  BANCO: 'Tus abonos y depósitos en efectivo, vía Fintoc.',
  VENTAS: 'Tus ventas por mes y cómo te pagan.',
  ERP: 'Márgenes, gastos, caja y cuentas por cobrar.',
}

const espera = (ms: number) => new Promise((ok) => setTimeout(ok, ms))

export function PymeConectar() {
  const { estado, cambiar } = useDemo()
  const navegar = useNavigate()
  const pyme = useCargar(leerPyme)
  const [quien, setQuien] = useState<'representante' | 'otro'>('representante')
  const [entrando, setEntrando] = useState(false)
  const [rechazado, setRechazado] = useState(false)
  const [conectando, setConectando] = useState<CodigoFuente[]>([])
  const montoM = Math.round(estado.monto / 1_000_000)
  const [otro, setOtro] = useState(!config.montosM.includes(montoM))
  const [textoOtro, setTextoOtro] = useState(String(montoM))

  if (!pyme) return <Cargando />

  const entrar = async () => {
    setEntrando(true)
    setRechazado(false)
    await espera(900)
    setEntrando(false)
    if (quien === 'representante') cambiar({ entro: true })
    else setRechazado(true)
  }

  // Conectar = autorizar esa fuente (consentimiento por fuente) y leerla.
  const conectar = async (fuentes: CodigoFuente[]) => {
    const nuevas = fuentes.filter((f) => !estado.conectadas.includes(f) && !conectando.includes(f))
    if (nuevas.length === 0) return
    setConectando((c) => [...c, ...nuevas])
    for (const f of nuevas) {
      await espera(550)
      cambiar((prev) => ({ conectadas: prev.conectadas.includes(f) ? prev.conectadas : [...prev.conectadas, f] }))
      setConectando((c) => c.filter((x) => x !== f))
    }
  }

  const elegirMonto = (m: number) => {
    setOtro(false)
    setTextoOtro(String(m))
    cambiar({ monto: m * 1_000_000 })
  }
  // "Otro": solo millones enteros dentro del rango; hay un escenario del modelo para cada uno.
  const escribirMonto = (texto: string) => {
    setTextoOtro(texto)
    const m = Math.round(Number(texto))
    if (Number.isFinite(m) && m >= config.montoOtroM.min && m <= config.montoOtroM.max) cambiar({ monto: m * 1_000_000 })
  }

  const faltan = config.fuentesDelGuion.filter((f) => !estado.conectadas.includes(f))
  const ocupado = conectando.length > 0

  if (!estado.entro) {
    return (
      <div style={{ display: 'grid', gap: 24, maxWidth: 760 }}>
        <Pasos actual={0} nombres={PASOS_PYME} />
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
        <Navegacion atras={{ a: '/', texto: 'Inicio' }} />
      </div>
    )
  }

  return (
    <div style={{ display: 'grid', gap: 24, maxWidth: 760 }}>
      <Pasos actual={0} nombres={PASOS_PYME} rutas={RUTAS_PYME} />
      <div className="aparecer">
        <h1 style={{ fontSize: 'var(--text-3xl)' }}>Hola, {pyme.representante.nombre.split(' ')[0]}</h1>
        <p className="nota">Conecta tus fuentes. Solo las usamos para preparar tu perfil y puedes quitarlas cuando quieras.</p>
      </div>

      <Tarjeta i={1}>
        <div className="mk-segmentos" aria-hidden style={{ gridTemplateColumns: `repeat(${config.fuentesDelGuion.length}, 1fr)`, marginBottom: 12 }}>
          {config.fuentesDelGuion.map((f) => (
            <span key={f}>{estado.conectadas.includes(f) && <i />}</span>
          ))}
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginBottom: 4 }}>
          <span className="etiqueta">
            <span className="num">{estado.conectadas.length}</span> de <span className="num">{config.fuentesDelGuion.length}</span> conectadas
          </span>
          <button className="btn btn-secundario" onClick={() => conectar(faltan)} disabled={faltan.length === 0 || ocupado}>
            {faltan.length === 0 ? '✓ Todas conectadas' : 'Conectar todas'}
          </button>
        </div>
        {config.fuentesDelGuion.map((f) => {
          const lista = estado.conectadas.includes(f)
          return (
            <div key={f} className="conexion">
              <span className={conectando[0] === f ? 'mk-pulso' : ''} style={{ borderRadius: 'var(--radius-md)', display: 'inline-flex' }}>
                <IconoFuente fuente={f} estilo={lista ? 'negro' : 'borde'} />
              </span>
              <div className="conexion-texto">
                <b>{NOMBRE_FUENTE[f]}</b>
                <div className="nota">{PARA_QUE[f]}</div>
              </div>
              {lista ? (
                <Chip estado="validada" texto="Conectada" />
              ) : conectando.includes(f) ? (
                <Cargando texto="Conectando" />
              ) : (
                <button className="btn btn-secundario" onClick={() => conectar([f])} aria-label={`Conectar ${NOMBRE_FUENTE[f]}`}>
                  Conectar
                </button>
              )}
            </div>
          )
        })}
      </Tarjeta>

      <Tarjeta i={2}>
        <div className="etiqueta">¿Cuánto pides?</div>
        <div className="dato-valor">
          {millones(estado.monto, 0)} · {estado.plazoMeses} meses
        </div>
        <div className="opciones" role="group" aria-label="Monto">
          {config.montosM.map((m) => (
            <button key={m} className="opcion" aria-pressed={!otro && estado.monto === m * 1_000_000} onClick={() => elegirMonto(m)}>
              ${m} M
            </button>
          ))}
          <button className="opcion" aria-pressed={otro} onClick={() => setOtro(true)}>
            Otro
          </button>
        </div>
        {otro && (
          <label className="otro-monto aparecer">
            <span>$</span>
            <input
              className="campo num"
              type="number"
              inputMode="numeric"
              min={config.montoOtroM.min}
              max={config.montoOtroM.max}
              step={1}
              autoFocus
              value={textoOtro}
              onChange={(e) => escribirMonto(e.target.value)}
              aria-label="Monto en millones"
            />
            <span>millones</span>
          </label>
        )}
        {otro && (
          <p className="nota" style={{ marginTop: 6 }}>
            Entre ${config.montoOtroM.min} M y ${config.montoOtroM.max} M, en millones enteros.
          </p>
        )}
        <div className="etiqueta" style={{ marginTop: 14 }}>¿En cuántos meses?</div>
        <div className="opciones" role="group" aria-label="Plazo" style={{ marginTop: 4 }}>
          {config.plazos.map((p) => (
            <button key={p} className="opcion" aria-pressed={estado.plazoMeses === p} onClick={() => cambiar({ plazoMeses: p })}>
              {p} meses
            </button>
          ))}
        </div>
        <p className="nota" style={{ marginTop: 12 }}>Para qué: {pyme.pide.paraQue.toLowerCase()}.</p>
      </Tarjeta>

      <div className="navegacion">
        <button className="btn btn-fantasma" style={{ paddingLeft: 0 }} onClick={() => cambiar({ entro: false, conectadas: [] })}>
          ← Salir
        </button>
        <button className="btn btn-primario" onClick={() => navegar('/pyme/revision')} disabled={estado.conectadas.length === 0 || ocupado}>
          Revisar mis datos →
        </button>
      </div>
    </div>
  )
}
