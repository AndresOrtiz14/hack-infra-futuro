// 1. Conectar: la pyme ya entró con su correo y contó sus datos en /pyme/datos (el Marco la manda ahí si no).
// Desde el 06-12 las fuentes se conectan de verdad, cada una con su botón "Cargar información" (Danilo):
//  - SII por Fapro: con el RUT de la empresa. Si todavía no está conectada, se conecta en la página segura de
//    Fapro (RUT, clave del SII de solo lectura y un permiso firmado). Apta nunca ve la clave.
//  - Sistema de ventas (HiGestio): subdominio y código de conexión. La llave de Apta la pone el servidor.
// Payku y el banco (Fintoc) quedan para después. Botón primario: "Revisar mis datos" → /pyme/revision.
import { useState, type FormEvent, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { IconoFuente } from '../componentes/Iconos'
import { Chip, Pasos, Tarjeta } from '../componentes/piezas'
import { config, type CodigoFuente } from '../config'
import { conectarFapro, conectarHiGestio, NOMBRE_FUENTE, type Conexion } from '../datos'
import { useDemo } from '../estado'
import { millones } from '../formato'
import { PASOS_PYME, RUTAS_PYME } from './PymeRevision'

const QUE_TRAE: Partial<Record<CodigoFuente, string>> = {
  FA: 'Tus ventas y compras por mes, tus socios, quién representa a la empresa y si debes algo a Tesorería.',
  VENTAS: 'Cuánto vendes al mes, con qué documento y cómo te pagan. Solo totales por mes, nunca una venta suelta.',
  PK: 'Tus cobros con tarjeta y link de pago.',
  BANCO: 'Tus abonos y depósitos en efectivo.',
}
const TITULO: Partial<Record<CodigoFuente, string>> = {
  FA: 'SII, vía Fapro',
  VENTAS: 'Tu ERP o sistema de ventas · HiGestio',
}

function Fuente({ f, conectada, detalle, children }: { f: CodigoFuente; conectada: boolean; detalle?: string; children?: ReactNode }) {
  return (
    <div className="conexion conexion-real">
      <IconoFuente fuente={f} estilo={conectada ? 'negro' : 'borde'} />
      <div className="conexion-texto">
        <b>{TITULO[f] ?? NOMBRE_FUENTE[f]}</b>
        <div className="nota">{conectada && detalle ? detalle : QUE_TRAE[f]}</div>
        {children}
      </div>
      {conectada && <Chip estado="validada" texto="Conectada" />}
    </div>
  )
}

export function PymeConectar() {
  const { estado, cambiar } = useDemo()
  const navegar = useNavigate()
  const datos = estado.datos
  const [cargando, setCargando] = useState<CodigoFuente | null>(null)
  const [errores, setErrores] = useState<Partial<Record<CodigoFuente, string>>>({})
  const [fapro, setFapro] = useState<Conexion | null>(null)
  const [subdominio, setSubdominio] = useState(estado.subdominio)
  const [codigo, setCodigo] = useState('')

  const listas = (['FA', 'VENTAS'] as CodigoFuente[]).filter((f) => estado.conectadas.includes(f))
  const hecha = (f: CodigoFuente, detalle: string) =>
    cambiar((prev) => ({ conectadas: prev.conectadas.includes(f) ? prev.conectadas : [...prev.conectadas, f], conexiones: { ...prev.conexiones, [f]: detalle } }))

  const cargar = async (f: CodigoFuente, fn: () => Promise<Conexion>) => {
    if (cargando) return
    setCargando(f)
    setErrores((e) => ({ ...e, [f]: undefined }))
    try {
      const r = await fn()
      if (f === 'FA') setFapro(r)
      if (r.ok) hecha(f, r.detalle)
    } catch (e) {
      setErrores((x) => ({ ...x, [f]: e instanceof Error ? e.message : String(e) }))
    } finally {
      setCargando(null)
    }
  }

  const cargarSii = () => cargar('FA', () => conectarFapro(datos?.empresaRut ?? ''))
  const cargarVentas = (e: FormEvent) => {
    e.preventDefault()
    cambiar({ subdominio: subdominio.trim().toLowerCase() })
    void cargar('VENTAS', () => conectarHiGestio(subdominio, codigo))
  }

  const AvisoError = ({ f }: { f: CodigoFuente }) =>
    errores[f] ? (
      <p className="conexion-error" role="alert">
        {errores[f]}
      </p>
    ) : null

  return (
    <div style={{ display: 'grid', gap: 24, maxWidth: 760 }}>
      <Pasos actual={0} nombres={PASOS_PYME} rutas={RUTAS_PYME} />
      <div className="aparecer">
        <h1 style={{ fontSize: 'var(--text-3xl)' }}>Hola, {(datos?.nombre ?? '').split(' ')[0] || 'bienvenida'}</h1>
        <p className="nota">Conecta tus fuentes. Leemos solo lo necesario para preparar tu perfil y puedes quitarlas cuando quieras.</p>
      </div>

      <Tarjeta i={1}>
        <div className="mk-segmentos" aria-hidden style={{ gridTemplateColumns: 'repeat(2, 1fr)', marginBottom: 12 }}>
          {(['FA', 'VENTAS'] as CodigoFuente[]).map((f) => (
            <span key={f}>{estado.conectadas.includes(f) && <i />}</span>
          ))}
        </div>
        <span className="etiqueta">
          <span className="num">{listas.length}</span> de <span className="num">2</span> conectadas
        </span>

        <Fuente f="FA" conectada={estado.conectadas.includes('FA')} detalle={estado.conexiones.FA}>
          {!estado.conectadas.includes('FA') && (
            <div className="conexion-form">
              <span className="nota">
                RUT de la empresa: <b className="num">{datos?.empresaRut || '—'}</b>
              </span>
              {fapro && !fapro.ok && (
                <div className="diferencia" style={{ marginTop: 0 }}>
                  <b>Tu empresa todavía no conecta su SII.</b> Hazlo en la página segura de Fapro: escribes tu RUT y tu clave del SII de solo
                  lectura y firmas el permiso. Apta nunca ve tu clave. Tarda unos 2 minutos.
                  {fapro.enrolamientoUrl && (
                    <div style={{ marginTop: 10 }}>
                      <a className="btn btn-secundario" href={fapro.enrolamientoUrl} target="_blank" rel="noreferrer">
                        Conectar en Fapro ↗
                      </a>
                    </div>
                  )}
                </div>
              )}
              <div>
                <button className="btn btn-primario" onClick={cargarSii} disabled={Boolean(cargando) || !datos?.empresaRut}>
                  {cargando === 'FA' ? 'Leyendo tu SII…' : fapro && !fapro.ok ? 'Ya la conecté: cargar información' : 'Cargar información'}
                </button>
              </div>
              <AvisoError f="FA" />
            </div>
          )}
        </Fuente>

        <Fuente f="VENTAS" conectada={estado.conectadas.includes('VENTAS')} detalle={estado.conexiones.VENTAS}>
          {!estado.conectadas.includes('VENTAS') && (
            <form className="conexion-form" onSubmit={cargarVentas}>
              <div className="entrar-dos">
                <label>
                  <span className="etiqueta">Tu negocio en HiGestio</span>
                  <span className="campo-sufijo">
                    <input className="campo" value={subdominio} onChange={(e) => setSubdominio(e.target.value)} placeholder="minegocio" autoComplete="off" spellCheck={false} />
                    <span>.higestio.com</span>
                  </span>
                </label>
                <label>
                  <span className="etiqueta">Código de conexión</span>
                  <input className="campo num" value={codigo} onChange={(e) => setCodigo(e.target.value)} autoComplete="off" spellCheck={false} />
                </label>
              </div>
              <div>
                <button type="submit" className="btn btn-primario" disabled={Boolean(cargando) || !subdominio.trim() || !codigo.trim()}>
                  {cargando === 'VENTAS' ? 'Leyendo tus ventas…' : 'Cargar información'}
                </button>
              </div>
              <AvisoError f="VENTAS" />
            </form>
          )}
        </Fuente>
      </Tarjeta>

      <Tarjeta i={2}>
        <div className="etiqueta">Más adelante</div>
        {config.fuentesOpcionales.map((f) => (
          <div key={f} className="conexion">
            <IconoFuente fuente={f} estilo="borde" />
            <div className="conexion-texto">
              <b>{NOMBRE_FUENTE[f]}</b>
              <div className="nota">{QUE_TRAE[f]}</div>
            </div>
            <span className="marca-simulado">Pronto</span>
          </div>
        ))}
      </Tarjeta>

      <Tarjeta i={3}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <div>
            <div className="etiqueta">Lo que pides</div>
            <div className="dato-valor">
              {millones(estado.monto, 0)} · {estado.plazoMeses} meses
            </div>
            {datos?.paraQue && <p className="nota">Para qué: {datos.paraQue.toLowerCase()}.</p>}
          </div>
          <Link className="btn btn-secundario" to="/pyme/datos?p=monto">
            Cambiar
          </Link>
        </div>
      </Tarjeta>

      <div className="navegacion">
        <button className="btn btn-fantasma" style={{ paddingLeft: 0 }} onClick={() => navegar('/')}>
          ← Inicio
        </button>
        <button className="btn btn-primario" onClick={() => navegar('/pyme/revision')} disabled={listas.length === 0 || Boolean(cargando)}>
          Revisar mis datos →
        </button>
      </div>
    </div>
  )
}
