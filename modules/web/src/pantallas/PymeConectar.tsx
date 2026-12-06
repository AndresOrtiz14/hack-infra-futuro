// PLANTILLA: pendiente de validación de Danilo.
// 1. Conectar: la pyme ya entró con su correo y contó sus datos en /pyme/datos (el Marco la manda ahí
// si no). Conecta cada fuente (o todas de una). Lo que pide se cambia en el onboarding ("Cambiar").
// Botón primario: "Revisar mis datos" → /pyme/revision.
import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { IconoFuente } from '../componentes/Iconos'
import { Cargando, Chip, Pasos, Tarjeta } from '../componentes/piezas'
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
  const [conectando, setConectando] = useState<CodigoFuente[]>([])

  if (!pyme) return <Cargando />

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

  const faltan = config.fuentesDelGuion.filter((f) => !estado.conectadas.includes(f))
  const ocupado = conectando.length > 0

  return (
    <div style={{ display: 'grid', gap: 24, maxWidth: 760 }}>
      <Pasos actual={0} nombres={PASOS_PYME} rutas={RUTAS_PYME} />
      <div className="aparecer">
        <h1 style={{ fontSize: 'var(--text-3xl)' }}>Hola, {(estado.datos?.nombre || pyme.representante.nombre).split(' ')[0]}</h1>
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
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <div>
            <div className="etiqueta">Lo que pides</div>
            <div className="dato-valor">
              {millones(estado.monto, 0)} · {estado.plazoMeses} meses
            </div>
            <p className="nota">Para qué: {(estado.datos?.paraQue ?? pyme.pide.paraQue).toLowerCase()}.</p>
          </div>
          <Link className="btn btn-secundario" to="/pyme/datos?paso=3">
            Cambiar
          </Link>
        </div>
      </Tarjeta>

      <div className="navegacion">
        <button className="btn btn-fantasma" style={{ paddingLeft: 0 }} onClick={() => navegar('/')}>
          ← Inicio
        </button>
        <button className="btn btn-primario" onClick={() => navegar('/pyme/revision')} disabled={estado.conectadas.length === 0 || ocupado}>
          Revisar mis datos →
        </button>
      </div>
    </div>
  )
}
