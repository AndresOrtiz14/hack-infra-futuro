// Entrar. La pyme entra con su correo y una contraseña (la ClaveÚnica no se puede pedir por ley:
// Danilo, 06-12); después cuenta quién es en /pyme/datos. El banco, con su correo de trabajo y un
// código de 6 dígitos. Todo simulado. Diseño del lienzo
// "Hackatón: marca, login y pantallas" (docs/hack-modelo-erp/diseno-front.md): panel negro con la
// marca a la izquierda y el formulario a la derecha. Van fuera del Marco: sin barra de arriba.
import { useState, type FormEvent, type ReactNode } from 'react'
import { Link, Navigate, useNavigate } from 'react-router-dom'
import { Cargando, Logo } from '../componentes/piezas'
import { Resguardo } from '../componentes/Resguardo'
import { config } from '../config'
import { entrarBanco } from '../banco'
import { useDemo } from '../estado'

const espera = (ms: number) => new Promise((ok) => setTimeout(ok, ms))
const CORREOS_PERSONALES = /@(gmail|hotmail|outlook|live|yahoo|icloud)\./i

export function Entrada(p: { etiqueta?: string; titulo: string; puntos: string[]; extra?: ReactNode; otroLado?: { a: string; texto: string }; children: ReactNode }) {
  return (
    <div className="entrar">
      <aside className="entrar-lado">
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <Link to="/" aria-label="Apta, inicio">
            <Logo />
          </Link>
          {p.etiqueta && <span className="entrar-etiqueta">{p.etiqueta}</span>}
        </div>
        <h1 className="aparecer">{p.titulo}</h1>
        <ol className="entrar-puntos">
          {p.puntos.map((texto, i) => (
            <li key={texto} className="aparecer" style={{ ['--i' as string]: i + 1 }}>
              <span className="num">{String(i + 1).padStart(2, '0')}</span>
              <span>{texto}</span>
            </li>
          ))}
        </ol>
        {p.extra}
        <div className="entrar-pie">
          {p.otroLado ? <Link to={p.otroLado.a}>{p.otroLado.texto}</Link> : <span />}
          <span className="entrar-ficticio">Demo Hack Infra Futuro 2026</span>
        </div>
      </aside>
      <main className="entrar-form">
        <Resguardo>{p.children}</Resguardo>
      </main>
    </div>
  )
}

export function PymeEntrar() {
  const { estado, cambiar } = useDemo()
  const navegar = useNavigate()
  const [crear, setCrear] = useState(false)
  const [correo, setCorreo] = useState(estado.correo ?? '')
  const [clave, setClave] = useState('apta-demo-2026')
  const [entrando, setEntrando] = useState(false)

  if (estado.entro) return <Navigate to={estado.datos ? '/pyme' : '/pyme/datos'} replace />

  const lista = correo.includes('@') && clave.length >= 8
  const entrar = async (e: FormEvent) => {
    e.preventDefault()
    if (!lista || entrando) return
    setEntrando(true)
    await espera(700)
    cambiar({ entro: true, correo: correo.trim() })
    navegar(estado.datos ? '/pyme' : '/pyme/datos')
  }

  return (
    <Entrada
      titulo="Prepárate antes de pedir crédito."
      puntos={['Juntamos tus datos en un solo lugar.', 'Te decimos qué tienes en regla y qué te falta antes de pedir.', 'Si algo no cuadra, lo aclaras gratis con un agente de voz.']}
      otroLado={config.ladoBanco ? { a: '/banco/entrar', texto: '¿Eres un banco? Entra aquí' } : undefined}
    >
      <form className="entrar-caja" onSubmit={entrar}>
        <div className="aparecer">
          <h2>{crear ? 'Crea tu cuenta' : 'Entra a tu pyme'}</h2>
          <p className="nota">Con tu correo. Después te preguntamos por tu pyme.</p>
        </div>
        <label>
          <span className="etiqueta">Tu correo</span>
          <input className="campo" type="email" required value={correo} onChange={(e) => setCorreo(e.target.value)} autoComplete="email" spellCheck={false} placeholder="tu@empresa.cl" />
        </label>
        <label>
          <span className="etiqueta">{crear ? 'Crea una contraseña' : 'Contraseña'}</span>
          <input className="campo" type="password" value={clave} onChange={(e) => setClave(e.target.value)} autoComplete={crear ? 'new-password' : 'current-password'} placeholder="Mínimo 8 caracteres" />
        </label>
        <button className="btn btn-primario" type="submit" disabled={!lista || entrando}>
          {entrando ? <Cargando texto="Entrando" heredar /> : crear ? 'Crear cuenta' : 'Entrar'}
        </button>
        <p className="nota">
          <span className="marca-simulado">Simulado en la demo</span> Sirve cualquier correo y una contraseña de 8 caracteres o más.
        </p>
        <button type="button" className="btn btn-fantasma" style={{ justifySelf: 'start', paddingLeft: 0 }} onClick={() => setCrear(!crear)}>
          {crear ? '¿Ya tienes cuenta? Entra' : '¿Primera vez? Crea tu cuenta'}
        </button>
      </form>
    </Entrada>
  )
}

export function BancoEntrar() {
  const { estado, cambiar } = useDemo()
  const navegar = useNavigate()
  const [correo, setCorreo] = useState('')
  const [codigo, setCodigo] = useState('')
  const [entrando, setEntrando] = useState(false)
  const [error, setError] = useState<string | null>(null)

  if (estado.bancoEntro) return <Navigate to="/banco/cartera" replace />

  const entrar = async (e: FormEvent) => {
    e.preventDefault()
    if (entrando) return
    if (CORREOS_PERSONALES.test(correo)) {
      setError('Usa el correo de tu institución, no uno personal.')
      return
    }
    setError(null)
    setEntrando(true)
    try {
      await entrarBanco(correo.trim(), codigo)
      cambiar({ bancoEntro: true })
      navegar('/banco/cartera')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No pudimos entrar. Intenta de nuevo.')
      setEntrando(false)
    }
  }

  return (
    <Entrada
      etiqueta="Bancos"
      titulo="Pymes que buscan crédito hoy, ya analizadas."
      puntos={['Flujo de caja revisado con sus cobros, su banco y el SII.', 'Puntaje por áreas y cuánto pide cada una.', 'Pides avanzar y la pyme decide si te da su nombre.']}
      extra={<p className="entrar-extra">Solo ves lo que cada pyme decidió compartir. No vendemos datos.</p>}
      otroLado={{ a: '/pyme/entrar', texto: '¿Eres una pyme? Entra aquí' }}
    >
      <form className="entrar-caja" onSubmit={entrar}>
        <div className="aparecer">
          <h2>Entra con tu correo de trabajo</h2>
          <p className="nota">Solo correos de instituciones con cuenta. Nada de Gmail ni Hotmail.</p>
        </div>
        <label>
          <span className="etiqueta">Correo de trabajo</span>
          <input className="campo" type="email" required value={correo} onChange={(e) => setCorreo(e.target.value)} autoComplete="off" spellCheck={false} />
        </label>
        <label>
          <span className="etiqueta">Código de acceso</span>
          <input
            className="campo num entrar-codigo"
            autoComplete="one-time-code"
            value={codigo}
            onChange={(e) => setCodigo(e.target.value.trim())}
            placeholder="Código"
          />
        </label>
        {error && (
          <div className="diferencia aparecer" role="alert" style={{ marginTop: 0 }}>
            {error}
          </div>
        )}
        <button className="btn btn-primario" type="submit" disabled={entrando || codigo.length < 4 || !correo.includes('@')}>
          {entrando ? <Cargando texto="Entrando" heredar /> : 'Entrar'}
        </button>
        <p className="nota">
          <span className="marca-simulado">Demostración</span> Acceso de demostración: el código lo entrega el equipo de Apta.
        </p>
      </form>
    </Entrada>
  )
}
