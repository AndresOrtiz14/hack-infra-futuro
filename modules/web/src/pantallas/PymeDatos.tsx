// Onboarding de la pyme, después de entrar con su correo: una pregunta a la vez (Danilo, 06-12:
// "pregunta a pregunta y no todas las preguntas de golpe"). Son cosas generales de la empresa: lo que
// la pyme declara. Después se cruza con el SII y su sistema de ventas, y el agente pregunta solo por lo
// que no cuadre. Parte vacío: la panadería de ejemplo salió de la demo (Danilo, 06-12).
// `?p=<id>` abre una pregunta (Conectar usa ?p=monto para cambiar lo que pide).
import { useState, type FormEvent } from 'react'
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom'
import { config } from '../config'
import { useDemo, type DatosPyme } from '../estado'
import { millones } from '../formato'
import { Entrada } from './Entrar'

const CARGOS: { id: DatosPyme['cargo']; texto: string }[] = [
  { id: 'representante', texto: 'Represento a la empresa' },
  { id: 'socio', texto: 'Soy socio, pero no la represento' },
  { id: 'trabajo', texto: 'Trabajo ahí' },
]
export const RUBROS = ['Almacén o minimarket', 'Panadería o pastelería', 'Restaurante o cafetería', 'Comercio', 'Servicios', 'Otro']
export const REGIONES = [
  'Arica y Parinacota', 'Tarapacá', 'Antofagasta', 'Atacama', 'Coquimbo', 'Valparaíso', 'Metropolitana', "O'Higgins", 'Maule', 'Ñuble',
  'Biobío', 'La Araucanía', 'Los Ríos', 'Los Lagos', 'Aysén', 'Magallanes',
]
const MEDIOS = ['Efectivo', 'Tarjeta o link de pago', 'Transferencia']
const REGISTROS = ['En un sistema de ventas, como HiGestio', 'En Excel o un cuaderno', 'No las anoto']
const PARA_QUE = ['Capital de trabajo', 'Comprar una máquina o equipo', 'Ampliar o arreglar el local', 'Ordenar deudas']

const VACIO: DatosPyme = {
  nombre: '', rut: '', cargo: 'representante', empresaRut: '', empresaNombre: '', rubro: '', region: '', desde: 0,
  ventasMes: 0, medios: [], registro: '', paraQue: '',
}

type Id = keyof DatosPyme | 'monto' | 'plazo'
interface Pregunta {
  id: Id
  titulo: string
  ayuda?: string
}

const PREGUNTAS: Pregunta[] = [
  { id: 'nombre', titulo: '¿Cómo te llamas?' },
  { id: 'rut', titulo: '¿Cuál es tu RUT?', ayuda: 'El tuyo, como persona.' },
  { id: 'cargo', titulo: '¿Qué eres en la empresa?', ayuda: 'Para pedir crédito a nombre de la empresa tiene que hacerlo quien la representa ante el SII.' },
  { id: 'empresaRut', titulo: '¿Cuál es el RUT de la empresa?', ayuda: 'Con él buscamos tu empresa en el SII cuando la conectes.' },
  { id: 'empresaNombre', titulo: '¿Cómo se llama la empresa?', ayuda: 'El nombre con que está en el SII.' },
  { id: 'rubro', titulo: '¿A qué se dedica?' },
  { id: 'region', titulo: '¿En qué región está?' },
  { id: 'desde', titulo: '¿Desde qué año vende?' },
  { id: 'ventasMes', titulo: '¿Cuánto vende al mes, más o menos?', ayuda: 'Más o menos está bien. Después lo comparamos con lo que informas al SII.' },
  { id: 'medios', titulo: '¿Cómo le pagan sus clientes?', ayuda: 'Marca todas las que uses.' },
  { id: 'registro', titulo: '¿Dónde anota sus ventas?' },
  { id: 'monto', titulo: '¿Cuánto necesitas?' },
  { id: 'plazo', titulo: '¿En cuántos meses lo pagarías?' },
  { id: 'paraQue', titulo: '¿Para qué es la plata?', ayuda: 'Elige una o escríbelo con tus palabras.' },
]

const pesos = (n: number) => (n > 0 ? `$${n.toLocaleString('es-CL')}` : '')
const soloNumero = (t: string) => Number(t.replace(/\D/g, '')) || 0

/** RUT chileno con su dígito verificador (módulo 11). Acepta puntos y guion. */
export function rutValido(rut: string): boolean {
  const limpio = rut.replace(/[.\s-]/g, '').toUpperCase()
  if (!/^\d{7,8}[\dK]$/.test(limpio)) return false
  const cuerpo = limpio.slice(0, -1)
  let suma = 0
  let factor = 2
  for (let i = cuerpo.length - 1; i >= 0; i--) {
    suma += Number(cuerpo[i]) * factor
    factor = factor === 7 ? 2 : factor + 1
  }
  const dv = 11 - (suma % 11)
  return limpio.slice(-1) === (dv === 11 ? '0' : dv === 10 ? 'K' : String(dv))
}

export function PymeDatos() {
  const { estado, cambiar } = useDemo()
  const navegar = useNavigate()
  const [params, setParams] = useSearchParams()
  const [d, setD] = useState<DatosPyme>({ ...VACIO, ...estado.datos })
  const [textoMonto, setTextoMonto] = useState(pesos(estado.monto))

  if (!estado.entro) return <Navigate to="/pyme/entrar" replace />

  const i = Math.max(0, PREGUNTAS.findIndex((p) => p.id === params.get('p')))
  const p = PREGUNTAS[i]
  const ir = (n: number) => setParams(n > 0 ? { p: PREGUNTAS[n].id } : {}, { replace: true })
  const poner = (parcial: Partial<DatosPyme>) => setD((x) => ({ ...x, ...parcial }))
  const hoy = new Date().getFullYear()

  const valido: Record<Id, boolean> = {
    nombre: d.nombre.trim().length > 1,
    rut: rutValido(d.rut),
    cargo: d.cargo === 'representante',
    empresaRut: rutValido(d.empresaRut),
    empresaNombre: d.empresaNombre.trim().length > 1,
    rubro: Boolean(d.rubro),
    region: Boolean(d.region),
    desde: d.desde >= 1950 && d.desde <= hoy,
    ventasMes: d.ventasMes > 0,
    medios: d.medios.length > 0,
    registro: Boolean(d.registro),
    monto: estado.monto >= 500_000,
    plazo: estado.plazoMeses > 0,
    paraQue: d.paraQue.trim().length > 2,
  }
  const ultimo = i === PREGUNTAS.length - 1
  const ejemplo = config.datosDeEjemplo
  const seguir = (e?: FormEvent) => {
    e?.preventDefault()
    let listos = d
    if (!valido[p.id]) {
      // Demo rápido: la pregunta vacía se rellena con el dato de ejemplo (config.datosDeEjemplo) y se avanza.
      if (!ejemplo || p.id === 'cargo' || p.id === 'monto' || p.id === 'plazo') return
      listos = { ...d, [p.id]: ejemplo[p.id] }
      setD(listos)
    }
    if (!ultimo) return ir(i + 1)
    cambiar({ datos: listos })
    navegar('/pyme')
  }
  /** Las preguntas de una sola opción avanzan solas al elegir. */
  const elegirYSeguir = (parcial: Partial<DatosPyme>, avanza = true) => {
    poner(parcial)
    if (avanza) window.setTimeout(() => ir(i + 1), 180)
  }

  const rutMalo = (rut: string) => rut.replace(/[.\s-]/g, '').length >= 8 && !rutValido(rut)

  return (
    <Entrada
      titulo="Cuéntanos de tu pyme."
      puntos={['Una pregunta a la vez: son cosas generales de tu empresa.', 'Después conectas tu SII y tu sistema de ventas, y lo cruzamos.', 'Tus datos no salen de aquí sin tu permiso.']}
      otroLado={config.ladoBanco ? { a: '/banco/entrar', texto: '¿Eres un banco? Entra aquí' } : undefined}
    >
      <form className="entrar-caja pregunta" onSubmit={seguir}>
        <div className="pregunta-avance" aria-label={`Pregunta ${i + 1} de ${PREGUNTAS.length}`}>
          <span className="num">
            {i + 1} de {PREGUNTAS.length}
          </span>
          <span className="pregunta-barra">
            <span style={{ width: `${((i + 1) / PREGUNTAS.length) * 100}%` }} />
          </span>
        </div>

        <div key={p.id} className="aparecer">
          <h2 className="pregunta-titulo">{p.titulo}</h2>
          {p.ayuda && <p className="nota">{p.ayuda}</p>}
        </div>

        <div key={`${p.id}-campo`} className="aparecer" style={{ ['--i' as string]: 1, display: 'grid', gap: 12 }}>
          {p.id === 'nombre' && <input className="campo" autoFocus value={d.nombre} onChange={(e) => poner({ nombre: e.target.value })} autoComplete="name" placeholder="Tu nombre y apellido" />}

          {(p.id === 'rut' || p.id === 'empresaRut') && (
            <>
              <input
                className="campo num"
                autoFocus
                value={d[p.id]}
                onChange={(e) => (p.id === 'rut' ? poner({ rut: e.target.value.toUpperCase() }) : poner({ empresaRut: e.target.value.toUpperCase() }))}
                placeholder={p.id === 'rut' ? '12.345.678-9' : '76.543.210-K'}
                autoComplete="off"
                spellCheck={false}
              />
              {rutMalo(d[p.id]) && <p className="nota" role="alert" style={{ margin: 0 }}>Revisa el RUT: el dígito verificador no calza.</p>}
            </>
          )}

          {p.id === 'cargo' && (
            <>
              <div className="pregunta-opciones">
                {CARGOS.map((c) => (
                  <button key={c.id} type="button" className="opcion" aria-pressed={d.cargo === c.id} onClick={() => elegirYSeguir({ cargo: c.id }, c.id === 'representante')}>
                    {c.texto}
                  </button>
                ))}
              </div>
              {d.cargo !== 'representante' && (
                <div className="diferencia aparecer" role="alert" style={{ marginTop: 0 }}>
                  <b>Esto lo tiene que hacer quien representa a la empresa.</b> Pídele que cree su cuenta con su correo. Al conectar el SII revisamos quién la representa.
                </div>
              )}
            </>
          )}

          {p.id === 'empresaNombre' && <input className="campo" autoFocus value={d.empresaNombre} onChange={(e) => poner({ empresaNombre: e.target.value })} autoComplete="organization" placeholder="Como aparece en el SII" />}

          {p.id === 'rubro' && (
            <div className="pregunta-opciones">
              {RUBROS.map((r) => (
                <button key={r} type="button" className="opcion" aria-pressed={d.rubro === r} onClick={() => elegirYSeguir({ rubro: r })}>
                  {r}
                </button>
              ))}
            </div>
          )}

          {p.id === 'region' && (
            <select className="campo" autoFocus value={d.region} onChange={(e) => poner({ region: e.target.value })}>
              <option value="" disabled>
                Elige la región
              </option>
              {REGIONES.map((r) => (
                <option key={r}>{r}</option>
              ))}
            </select>
          )}

          {p.id === 'desde' && (
            <input className="campo num" autoFocus type="number" inputMode="numeric" min={1950} max={hoy} value={d.desde || ''} onChange={(e) => poner({ desde: Number(e.target.value) })} placeholder={String(hoy - 5)} />
          )}

          {p.id === 'ventasMes' && (
            <input className="campo num" autoFocus inputMode="numeric" value={pesos(d.ventasMes)} onChange={(e) => poner({ ventasMes: soloNumero(e.target.value) })} placeholder="$0" />
          )}

          {p.id === 'medios' && (
            <div className="pregunta-opciones">
              {MEDIOS.map((m) => (
                <button
                  key={m}
                  type="button"
                  className="opcion"
                  aria-pressed={d.medios.includes(m)}
                  onClick={() => poner({ medios: d.medios.includes(m) ? d.medios.filter((x) => x !== m) : [...d.medios, m] })}
                >
                  {d.medios.includes(m) ? '✓ ' : ''}
                  {m}
                </button>
              ))}
            </div>
          )}

          {p.id === 'registro' && (
            <div className="pregunta-opciones">
              {REGISTROS.map((r) => (
                <button key={r} type="button" className="opcion" aria-pressed={d.registro === r} onClick={() => elegirYSeguir({ registro: r })}>
                  {r}
                </button>
              ))}
            </div>
          )}

          {p.id === 'monto' && (
            <>
              <input
                className="campo num"
                autoFocus
                inputMode="numeric"
                value={textoMonto}
                onChange={(e) => {
                  const n = soloNumero(e.target.value)
                  setTextoMonto(pesos(n))
                  if (n > 0) cambiar({ monto: n })
                }}
                placeholder="$0"
              />
              <div className="pregunta-opciones fila">
                {config.montosM.map((m) => (
                  <button
                    key={m}
                    type="button"
                    className="opcion"
                    aria-pressed={estado.monto === m * 1_000_000}
                    onClick={() => {
                      setTextoMonto(pesos(m * 1_000_000))
                      cambiar({ monto: m * 1_000_000 })
                    }}
                  >
                    {millones(m * 1_000_000, 0)}
                  </button>
                ))}
              </div>
            </>
          )}

          {p.id === 'plazo' && (
            <div className="pregunta-opciones fila">
              {config.plazos.map((m) => (
                <button
                  key={m}
                  type="button"
                  className="opcion"
                  aria-pressed={estado.plazoMeses === m}
                  onClick={() => {
                    cambiar({ plazoMeses: m })
                    window.setTimeout(() => ir(i + 1), 180)
                  }}
                >
                  {m} meses
                </button>
              ))}
            </div>
          )}

          {p.id === 'paraQue' && (
            <>
              <div className="pregunta-opciones fila">
                {PARA_QUE.map((t) => (
                  <button key={t} type="button" className="opcion" aria-pressed={d.paraQue === t} onClick={() => poner({ paraQue: t })}>
                    {t}
                  </button>
                ))}
              </div>
              <input className="campo" value={d.paraQue} onChange={(e) => poner({ paraQue: e.target.value })} placeholder="Por ejemplo: un segundo horno" />
            </>
          )}
        </div>

        <div className="navegacion" style={{ marginTop: 4 }}>
          {i > 0 ? (
            <button type="button" className="btn btn-fantasma" style={{ paddingLeft: 0 }} onClick={() => ir(i - 1)}>
              ← Atrás
            </button>
          ) : (
            <span />
          )}
          <button type="submit" className="btn btn-primario" style={{ width: 'auto' }} disabled={!valido[p.id] && (!ejemplo || p.id === 'cargo' || p.id === 'monto' || p.id === 'plazo')}>
            {ultimo ? 'Conectar mis datos →' : 'Seguir →'}
          </button>
        </div>
      </form>
    </Entrada>
  )
}
