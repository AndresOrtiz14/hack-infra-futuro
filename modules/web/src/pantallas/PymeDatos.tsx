// Onboarding de la pyme, después de entrar con su correo: cuatro pasos cortos (tú, tu empresa,
// tus ventas, tu pedido). Es lo que la pyme declara: después se cruza con el SII, la pasarela de
// pago, el banco y el sistema de ventas, y el agente pregunta solo por lo que no calce.
// Parte con los datos de la panadería de la demo para no tipear frente al jurado.
// Hoy el servidor usa monto y plazo (POST /api/sesion); lo demás queda en el navegador (estado.datos).
import { useState, type ReactNode } from 'react'
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom'
import { Cargando } from '../componentes/piezas'
import { config } from '../config'
import { leerPyme } from '../datos'
import { useDemo, type DatosPyme } from '../estado'
import { millones } from '../formato'
import { useCargar } from '../hooks'
import { Entrada } from './Entrar'

const PASOS = ['Tú', 'Tu empresa', 'Tus ventas', 'Tu pedido']
const RUBROS = ['Panadería', 'Pastelería', 'Cafetería', 'Almacén o minimarket', 'Restaurante', 'Otro']
const REGIONES = ['Metropolitana', 'Valparaíso', 'Biobío', 'Otra']
const CARGOS: { id: DatosPyme['cargo']; texto: string }[] = [
  { id: 'representante', texto: 'Represento a la empresa' },
  { id: 'socio', texto: 'Soy socio, pero no la represento' },
  { id: 'trabajo', texto: 'Trabajo ahí' },
]
const MEDIOS = ['Efectivo', 'Tarjeta o link de pago', 'Transferencia']
const REGISTROS = ['En un sistema de ventas, como HiGestio', 'En Excel o un cuaderno', 'No las anoto']
/** Lo que declara la panadería del guion (caso-demo de modules/entrevista): vende $8 M al mes y lleva 7 años. */
const VENTAS_DEMO = 8_000_000
const DESDE_DEMO = 2019

const pesos = (n: number) => (n > 0 ? `$${n.toLocaleString('es-CL')}` : '')

function Campo({ etiqueta, children }: { etiqueta: string; children: ReactNode }) {
  return (
    <label>
      <span className="etiqueta">{etiqueta}</span>
      {children}
    </label>
  )
}

export function PymeDatos() {
  const { estado, cambiar } = useDemo()
  const navegar = useNavigate()
  const [params, setParams] = useSearchParams()
  const pyme = useCargar(leerPyme)
  const [borrador, setBorrador] = useState<DatosPyme | null>(estado.datos)
  const montoM = Math.round(estado.monto / 1_000_000)
  const [otro, setOtro] = useState(!config.montosM.includes(montoM))
  const [textoOtro, setTextoOtro] = useState(String(montoM))

  if (!estado.entro) return <Navigate to="/pyme/entrar" replace />
  if (!pyme) {
    return (
      <Entrada titulo="Cuéntanos de tu pyme." puntos={[]} otroLado={{ a: '/', texto: 'Volver al inicio' }}>
        <Cargando />
      </Entrada>
    )
  }

  const d: DatosPyme = borrador ?? {
    nombre: pyme.representante.nombre,
    rut: pyme.representante.rut,
    cargo: 'representante',
    empresaRut: pyme.rut,
    empresaNombre: pyme.razonSocial,
    rubro: pyme.rubro,
    region: pyme.region,
    desde: DESDE_DEMO,
    ventasMes: VENTAS_DEMO,
    medios: ['Efectivo', 'Tarjeta o link de pago'],
    registro: REGISTROS[0],
    paraQue: pyme.pide.paraQue,
  }
  const poner = (parcial: Partial<DatosPyme>) => setBorrador({ ...d, ...parcial })
  const paso = Math.min(3, Math.max(0, Number(params.get('paso') ?? 0) || 0))
  const ir = (n: number) => setParams(n ? { paso: String(n) } : {}, { replace: true })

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

  const noRepresenta = d.cargo !== 'representante'
  const listo = [
    Boolean(d.nombre.trim() && d.rut.trim()) && !noRepresenta,
    Boolean(d.empresaRut.trim() && d.empresaNombre.trim() && d.desde > 1900),
    d.ventasMes > 0 && d.medios.length > 0,
    Boolean(d.paraQue.trim()),
  ][paso]

  const seguir = () => {
    if (!listo) return
    if (paso < 3) return ir(paso + 1)
    cambiar({ datos: d })
    navegar('/pyme')
  }

  const hoy = new Date().getFullYear()

  return (
    <Entrada
      titulo="Cuéntanos de tu pyme."
      puntos={['Lo cruzamos con el SII, tus cobros, tu banco y tu sistema de ventas.', 'Si algo no calza, el agente te pregunta solo por eso.', 'Tus datos no salen de aquí sin tu permiso.']}
      otroLado={config.ladoBanco ? { a: '/banco/entrar', texto: '¿Eres un banco? Entra aquí' } : undefined}
    >
      <form
        className="entrar-caja"
        onSubmit={(e) => {
          e.preventDefault()
          seguir()
        }}
      >
        <nav className="entrar-pasos" aria-label="Pasos">
          {PASOS.map((nombre, i) => (
            <button key={nombre} type="button" className={i === paso ? 'actual' : i < paso ? 'hecho' : ''} disabled={i > paso} onClick={() => ir(i)} aria-current={i === paso ? 'step' : undefined}>
              <b className="num">{i + 1}</b> {nombre}
            </button>
          ))}
        </nav>

        {paso === 0 && (
          <>
            <div className="aparecer">
              <h2>Primero, tú</h2>
              <p className="nota">Para pedir crédito a nombre de la empresa tiene que hacerlo quien la representa ante el SII.</p>
            </div>
            <Campo etiqueta="Tu nombre">
              <input className="campo" value={d.nombre} onChange={(e) => poner({ nombre: e.target.value })} autoComplete="name" />
            </Campo>
            <Campo etiqueta="Tu RUT">
              <input className="campo num" value={d.rut} onChange={(e) => poner({ rut: e.target.value })} placeholder="12.345.678-9" autoComplete="off" spellCheck={false} />
            </Campo>
            <fieldset className="entrar-opciones">
              <legend className="etiqueta">¿Qué eres en la empresa?</legend>
              {CARGOS.map((c) => (
                <label key={c.id} className="fuente-conectar" style={{ cursor: 'pointer' }}>
                  <span>{c.texto}</span>
                  <input type="radio" className="casilla" name="cargo" checked={d.cargo === c.id} onChange={() => poner({ cargo: c.id })} />
                </label>
              ))}
            </fieldset>
            {noRepresenta && (
              <div className="diferencia aparecer" role="alert" style={{ marginTop: 0 }}>
                <b>Esto lo tiene que hacer quien representa a la empresa.</b> Pídele que cree su cuenta con su correo. Al conectar el SII revisamos quién la representa.
              </div>
            )}
          </>
        )}

        {paso === 1 && (
          <>
            <div className="aparecer">
              <h2>Tu empresa</h2>
              <p className="nota">Con el RUT buscamos tu empresa en el SII cuando la conectes.</p>
            </div>
            <Campo etiqueta="RUT de la empresa">
              <input className="campo num" value={d.empresaRut} onChange={(e) => poner({ empresaRut: e.target.value })} placeholder="76.543.210-K" autoComplete="off" spellCheck={false} />
            </Campo>
            <Campo etiqueta="Nombre de la empresa">
              <input className="campo" value={d.empresaNombre} onChange={(e) => poner({ empresaNombre: e.target.value })} autoComplete="organization" />
            </Campo>
            <div className="entrar-dos">
              <Campo etiqueta="Rubro">
                <select className="campo" value={d.rubro} onChange={(e) => poner({ rubro: e.target.value })}>
                  {RUBROS.map((r) => (
                    <option key={r}>{r}</option>
                  ))}
                </select>
              </Campo>
              <Campo etiqueta="Región">
                <select className="campo" value={d.region} onChange={(e) => poner({ region: e.target.value })}>
                  {REGIONES.map((r) => (
                    <option key={r}>{r}</option>
                  ))}
                </select>
              </Campo>
            </div>
            <Campo etiqueta="¿Desde qué año vende?">
              <input className="campo num" type="number" inputMode="numeric" min={1950} max={hoy} value={d.desde || ''} onChange={(e) => poner({ desde: Number(e.target.value) })} />
            </Campo>
          </>
        )}

        {paso === 2 && (
          <>
            <div className="aparecer">
              <h2>Tus ventas</h2>
              <p className="nota">Más o menos está bien. Después lo comparamos con lo que informas al SII.</p>
            </div>
            <Campo etiqueta="¿Cuánto vendes al mes, más o menos?">
              <input
                className="campo num"
                inputMode="numeric"
                value={pesos(d.ventasMes)}
                onChange={(e) => poner({ ventasMes: Number(e.target.value.replace(/\D/g, '')) || 0 })}
                placeholder="$0"
              />
            </Campo>
            <fieldset className="entrar-opciones">
              <legend className="etiqueta">¿Cómo te pagan? Marca todas las que uses</legend>
              {MEDIOS.map((m) => (
                <label key={m} className="fuente-conectar" style={{ cursor: 'pointer' }}>
                  <span>{m}</span>
                  <input
                    type="checkbox"
                    className="casilla"
                    checked={d.medios.includes(m)}
                    onChange={() => poner({ medios: d.medios.includes(m) ? d.medios.filter((x) => x !== m) : [...d.medios, m] })}
                  />
                </label>
              ))}
            </fieldset>
            <fieldset className="entrar-opciones">
              <legend className="etiqueta">¿Dónde anotas tus ventas?</legend>
              {REGISTROS.map((r) => (
                <label key={r} className="fuente-conectar" style={{ cursor: 'pointer' }}>
                  <span>{r}</span>
                  <input type="radio" className="casilla" name="registro" checked={d.registro === r} onChange={() => poner({ registro: r })} />
                </label>
              ))}
            </fieldset>
          </>
        )}

        {paso === 3 && (
          <>
            <div className="aparecer">
              <h2>Tu pedido</h2>
              <p className="nota">Cuánto necesitas, en cuánto tiempo lo pagas y para qué.</p>
            </div>
            <div>
              <div className="etiqueta">¿Cuánto necesitas?</div>
              <div className="dato-valor">
                {millones(estado.monto, 0)} · {estado.plazoMeses} meses
              </div>
              <div className="opciones" role="group" aria-label="Monto">
                {config.montosM.map((m) => (
                  <button key={m} type="button" className="opcion" aria-pressed={!otro && estado.monto === m * 1_000_000} onClick={() => elegirMonto(m)}>
                    ${m} M
                  </button>
                ))}
                <button type="button" className="opcion" aria-pressed={otro} onClick={() => setOtro(true)}>
                  Otro
                </button>
              </div>
              {otro && (
                <>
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
                  <p className="nota" style={{ marginTop: 6 }}>
                    Entre ${config.montoOtroM.min} M y ${config.montoOtroM.max} M, en millones enteros.
                  </p>
                </>
              )}
            </div>
            <div>
              <div className="etiqueta">¿En cuántos meses lo pagas?</div>
              <div className="opciones" role="group" aria-label="Plazo" style={{ marginTop: 4 }}>
                {config.plazos.map((p) => (
                  <button key={p} type="button" className="opcion" aria-pressed={estado.plazoMeses === p} onClick={() => cambiar({ plazoMeses: p })}>
                    {p} meses
                  </button>
                ))}
              </div>
            </div>
            <Campo etiqueta="¿Para qué?">
              <input className="campo" value={d.paraQue} onChange={(e) => poner({ paraQue: e.target.value })} />
            </Campo>
          </>
        )}

        <div className="navegacion" style={{ marginTop: 4 }}>
          {paso > 0 ? (
            <button type="button" className="btn btn-fantasma" style={{ paddingLeft: 0 }} onClick={() => ir(paso - 1)}>
              ← Atrás
            </button>
          ) : (
            <span />
          )}
          <button type="submit" className="btn btn-primario" style={{ width: 'auto' }} disabled={!listo}>
            {paso < 3 ? 'Seguir →' : 'Conectar mis datos →'}
          </button>
        </div>
      </form>
    </Entrada>
  )
}
