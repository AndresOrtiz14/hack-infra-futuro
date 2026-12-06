// PLANTILLA: pendiente de validación de Danilo.
// 4. Orientación: lo único que se paga (Danilo, 06-12; aclarar dudas con el agente es gratis).
// Antes de pagar: qué trae y cuánto cuesta. Después: cómo te ve un banco, qué tienes en regla, qué te
// falta, dónde tienes más chance (los 3 financistas que más calzan, del servidor) y qué documentos llevar.
// El pago va por Payku; en la demo es simulado y queda pagado al tiro.
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Cargando, Chip, Contador, Navegacion, Pasos, Tarjeta } from '../componentes/piezas'
import { leerOrientacion, leerPerfil, leerPyme, NOMBRE_FUENTE, pagarOrientacion, type Area, type Financista, type Perfil, type Pyme } from '../datos'
import { useDemo, type EstadoDemo } from '../estado'
import { entero, millones } from '../formato'
import { useCargar } from '../hooks'
import { PASOS_PYME, RUTAS_PYME } from './PymeRevision'

const plata = (n: number) => `$${entero(n)}`
/** Lo que dijo la pyme llega en minúscula y sin punto: "con el horno nuevo..." pasa a "Con el horno nuevo...." */
function frase(t: string): string {
  const x = t.trim()
  return x.charAt(0).toUpperCase() + x.slice(1) + (/[.!?]$/.test(x) ? '' : '.')
}

const LO_QUE_TRAE = [
  { titulo: 'Qué tienes en regla', texto: 'Lo que ya cuadra entre el SII, tus cobros, tu banco y tus ventas.' },
  { titulo: 'Qué te falta', texto: 'Lo que un banco te va a pedir y todavía no tienes, y cómo conseguirlo.' },
  { titulo: 'Cómo te ve un banco', texto: 'Tu puntaje por área y cuál conviene mejorar primero.' },
  { titulo: 'Dónde tienes más chance', texto: 'Los 3 créditos que más calzan contigo y los documentos que piden.' },
]

const ESTADO_GLOBAL: Record<Perfil['semaforo'], string> = {
  verde: 'Vas bien para pedir.',
  amarillo: 'Te falta poco: ordena lo de abajo antes de pedir.',
  rojo: 'Antes de pedir, ordena lo de abajo.',
}

/** Qué hacer cuando un área sale baja. Consejos generales, en simple. */
const CONSEJO_AREA: Record<string, string> = {
  flujo_de_caja: 'Que todas tus ventas pasen por boleta o factura y por tu cuenta del banco: así se ven completas.',
  uso_de_fondos_y_capacidad_de_pago: 'Revisa el monto o el plazo: la cuota tiene que caber con holgura en lo que te queda cada mes.',
  industria_y_negocio: 'Ten a mano lo que muestra que tu negocio es estable: años abierto, clientes fijos, contratos.',
  gestion_y_vision: 'Lleva tus ventas en un sistema y separa la plata de la empresa de la tuya.',
  identidad_y_socios: 'Ten al día la carpeta tributaria y los datos de tus socios.',
}

/** Los códigos de demo/fixtures/requisitos-credito/financistas.json, dichos en simple. */
const TIPO: Record<string, string> = {
  banco: 'Banco',
  banco_fogape: 'Banco con garantía del Estado',
  cooperativa: 'Cooperativa',
  crowdlending: 'Préstamo colectivo en línea',
  factoring: 'Factoring',
  fintech: 'Financiera en línea',
  ifnb_corfo: 'Financiera con fondos CORFO',
  sgr: 'Sociedad de garantía',
  subsidio: 'Apoyo del Estado',
}
const CANAL: Record<string, string> = {
  ejecutivo: 'con un ejecutivo',
  online: 'en línea',
  mixto: 'en línea o con un ejecutivo',
}

interface Punto {
  titulo: string
  /** Una duda explicada por la pyme no es lo mismo que una validada con documento. */
  estado?: 'validada' | 'explicada' | 'abierta'
  detalle?: string
  accion?: { a: string; texto: string }
}

function enRegla(perfil: Perfil, pyme: Pyme, estado: EstadoDemo, deuda: number | null): Punto[] {
  const p: Punto[] = []
  if (estado.conectadas.length) p.push({ titulo: `Conectaste ${estado.conectadas.length} fuentes`, detalle: estado.conectadas.map((f) => NOMBRE_FUENTE[f]).join(', ') + '.' })
  for (const d of perfil.dudas.filter((d) => d.estado !== 'abierta'))
    p.push({ titulo: d.titulo, detalle: d.respuesta ? frase(d.respuesta) : 'Aclarado con el agente.', estado: d.estado === 'explicada' ? 'explicada' : 'validada' })
  if (pyme.socios.length && pyme.socios.every((s) => !s.alerta)) p.push({ titulo: 'Tus socios no tienen alertas', detalle: 'Sin sanciones de la CMF.' })
  if (deuda === 0) p.push({ titulo: 'Sin deuda con Tesorería', detalle: 'No tienes deudas sin convenio.' })
  const fuertes = perfil.areas.filter((a) => a.puntaje >= 70)
  if (fuertes.length) p.push({ titulo: `Tus áreas más fuertes: ${fuertes.map((a) => a.nombre.toLowerCase()).join(' y ')}`, detalle: 'Un banco las va a ver bien.' })
  return p
}

function porOrdenar(perfil: Perfil, pyme: Pyme, deuda: number | null): Punto[] {
  const p: Punto[] = []
  for (const d of perfil.dudas.filter((d) => d.estado === 'abierta'))
    p.push({ titulo: d.titulo, detalle: `${d.evidencia}.`, accion: { a: '/pyme/revision', texto: 'Aclararlo gratis con el agente' } })
  // La sanción de un socio ya viene como duda (fuente CR): no se repite.
  const sancionEnDudas = perfil.dudas.some((d) => d.fuente.codigo === 'CR')
  for (const s of pyme.socios.filter((s) => s.alerta && !sancionEnDudas))
    p.push({ titulo: `Un socio (${s.porcentaje}%) tiene una sanción de la CMF`, detalle: 'Lleva por escrito qué pasó y cómo se resolvió: el banco te lo va a pedir.' })
  if (deuda && deuda > 0) p.push({ titulo: `Debes ${millones(deuda)} a Tesorería sin convenio`, detalle: 'Haz un convenio de pago antes de pedir: con deuda sin convenio es difícil que te presten.' })
  const bajas: Area[] = [...perfil.areas].filter((a) => a.puntaje < 60 || a.falta).sort((a, b) => a.puntaje - b.puntaje)
  for (const a of bajas)
    p.push({
      titulo: a.falta ? `${a.nombre}: sin puntaje todavía` : `${a.nombre}: ${a.puntaje} de 100`,
      detalle: a.falta ?? CONSEJO_AREA[a.id] ?? 'Es tu área más baja: conviene mejorarla primero.',
    })
  return p
}

const CHIP: Record<NonNullable<Punto['estado']>, string> = { validada: 'En regla', explicada: 'Explicado', abierta: 'Por ordenar' }

function Lista({ puntos, estado, vacio }: { puntos: Punto[]; estado: 'validada' | 'abierta'; vacio: string }) {
  if (!puntos.length) return <p className="nota">{vacio}</p>
  return (
    <div>
      {puntos.map((x) => (
        <div key={x.titulo} className="duda">
          <div>
            <b>{x.titulo}</b>
            {x.detalle && <p>{x.detalle}</p>}
            {x.accion && (
              <Link to={x.accion.a} className="btn btn-fantasma" style={{ paddingLeft: 0, marginTop: 4 }}>
                {x.accion.texto} →
              </Link>
            )}
          </div>
          <Chip estado={x.estado ?? estado} texto={CHIP[x.estado ?? estado]} />
        </div>
      ))}
    </div>
  )
}

function TarjetaFinancista({ f, n }: { f: Financista; n: number }) {
  return (
    <Tarjeta i={n + 4} style={{ display: 'grid', gap: 8, alignContent: 'start' }}>
      <div className="etiqueta">
        {n + 1} · {TIPO[f.tipo] ?? f.tipo}
      </div>
      <b style={{ fontSize: 'var(--text-lg)' }}>{f.corto}</b>
      <ul className="orientacion-lista">
        {f.porQue.map((t) => (
          <li key={t}>{t}</li>
        ))}
      </ul>
      {f.ojo.length > 0 && (
        <ul className="orientacion-lista orientacion-ojo">
          {f.ojo.map((t) => (
            <li key={t}>Ojo: {t}</li>
          ))}
        </ul>
      )}
      {f.canal && <span className="fuente-tinta">Se pide {CANAL[f.canal] ?? f.canal}</span>}
    </Tarjeta>
  )
}

export function PymeOrientacion() {
  const { estado } = useDemo()
  const pd = { monto: estado.monto, plazoMeses: estado.plazoMeses }
  const clave = `${pd.monto}-${pd.plazoMeses}`
  const [vuelta, setVuelta] = useState(0)
  const [pagando, setPagando] = useState(false)
  const [esperando, setEsperando] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const o = useCargar(() => leerOrientacion(pd), [clave, vuelta])
  const perfil = useCargar(() => leerPerfil(estado.entrevistaVista ? 'segunda' : 'primera', pd), [clave, estado.entrevistaVista])
  const pyme = useCargar(leerPyme)

  // Con Payku de verdad el pago se hace en otra pestaña: se pregunta cada 3 segundos hasta que esté pagado.
  useEffect(() => {
    if (!esperando || o?.pagado) return
    const t = window.setInterval(() => setVuelta((v) => v + 1), 3000)
    return () => window.clearInterval(t)
  }, [esperando, o?.pagado])

  if (!o || !perfil || !pyme) return <Cargando texto="Preparando tu orientación" />

  const pagar = async () => {
    if (pagando) return
    setPagando(true)
    setError(null)
    try {
      const r = await pagarOrientacion(pd, o.enLaInterfaz)
      if (!r.pagado && r.cobro?.url) {
        window.open(r.cobro.url, '_blank', 'noopener')
        setEsperando(r.cobro.url)
      }
      setVuelta((v) => v + 1)
    } catch {
      setError('No pudimos crear el cobro en Payku. No se cobró nada: vuelve a intentar en un rato.')
    } finally {
      setPagando(false)
    }
  }

  const deuda = o.deudaTesoreria
  const bien = enRegla(perfil, pyme, estado, deuda)
  const falta = porOrdenar(perfil, pyme, deuda)
  // Los documentos vienen con notas de la lista de requisitos ("(secundaria)"): en pantalla van limpios.
  const documentos = [...new Set(o.financistas.flatMap((f) => f.documentos).map((d) => d.replace(/\s*\(secundaria\)/i, '').trim()))].slice(0, 8)

  return (
    <div style={{ display: 'grid', gap: 24 }}>
      <Pasos actual={3} nombres={PASOS_PYME} rutas={RUTAS_PYME} />

      <div className="aparecer">
        <h1 style={{ fontSize: 'var(--text-3xl)' }}>{o.pagado ? 'Tu orientación' : 'Orientación sobre tu documentación financiera'}</h1>
        <p className="nota">
          {pyme.razonSocial} · pides {millones(pd.monto, 0)} a {pd.plazoMeses} meses
        </p>
      </div>

      {!o.pagado ? (
        <Tarjeta i={1}>
          <div className="orientacion-oferta">
            <div>
              <h2 style={{ fontSize: 'var(--text-xl)' }}>Lo que recibes</h2>
              <ol className="orientacion-trae">
                {LO_QUE_TRAE.map((x, i) => (
                  <li key={x.titulo}>
                    <span className="num">{String(i + 1).padStart(2, '0')}</span>
                    <span>
                      <b>{x.titulo}.</b> {x.texto}
                    </span>
                  </li>
                ))}
              </ol>
              <p className="nota" style={{ margin: 0 }}>
                Se arma con lo que ya conectaste{estado.conectadas.length ? `: ${estado.conectadas.map((f) => NOMBRE_FUENTE[f]).join(', ')}` : ''}.
              </p>
            </div>
            <div className="orientacion-precio">
              <div className="etiqueta">Pago único</div>
              <div className="orientacion-monto num">{plata(o.precio)}</div>
              <button className="btn btn-primario" onClick={pagar} disabled={pagando || Boolean(esperando)}>
                {pagando ? 'Abriendo Payku…' : esperando ? 'Esperando tu pago…' : 'Pagar con Payku'}
              </button>
              {esperando && (
                <p className="nota" style={{ margin: 0 }}>
                  Te abrimos Payku en otra pestaña. Cuando pagues, esto se actualiza solo. <a href={esperando} target="_blank" rel="noreferrer">Abrir Payku de nuevo</a>
                </p>
              )}
              {error && (
                <p className="nota" role="alert" style={{ margin: 0, color: 'var(--color-abierta)' }}>
                  {error}
                </p>
              )}
              <span className="marca-simulado">Pago simulado en la demo: no se cobra nada</span>
              <p className="nota" style={{ margin: 0 }}>Aclarar con el agente lo que no cuadra sigue siendo gratis.</p>
            </div>
          </div>
        </Tarjeta>
      ) : (
        <>
          <div className="aviso aviso-validado aparecer">
            <span>
              <b>Pagado.</b> {plata(o.cobro?.monto ?? o.precio)} con Payku{o.cobro?.simulado ? ' (simulado en la demo)' : ''}.
            </span>
          </div>

          <div style={{ display: 'grid', gap: 16, gridTemplateColumns: 'repeat(auto-fit, minmax(min(360px, 100%), 1fr))' }}>
            <Tarjeta i={1}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 12 }}>
                <div className="etiqueta">Cómo te ve un banco</div>
                {perfil.global != null && (
                  <span className="area-pts">
                    <Contador valor={perfil.global} formato={(n) => `${Math.round(n)} / 100`} />
                  </span>
                )}
              </div>
              <p style={{ margin: '4px 0 0' }}>
                <b>{ESTADO_GLOBAL[perfil.semaforo]}</b>
              </p>
              {perfil.areas.map((a, i) => (
                <div key={a.id} className="area">
                  <div className="area-top">
                    <span className="area-nombre">{a.nombre}</span>
                    <span className="area-pts">{a.falta ? '—' : a.puntaje}</span>
                  </div>
                  <div className="area-barra">
                    <span className="crecer" style={{ width: `${a.falta ? 0 : a.puntaje}%`, ['--i' as string]: i }} />
                  </div>
                  {a.falta && <div className="area-falta">{a.falta}</div>}
                </div>
              ))}
            </Tarjeta>

            <Tarjeta i={2}>
              <div className="etiqueta">Lo que tienes en regla</div>
              <Lista puntos={bien} estado="validada" vacio="Todavía no hay nada que podamos dar por bueno." />
            </Tarjeta>
          </div>

          <Tarjeta i={3}>
            <div className="etiqueta">Lo que te falta, en orden</div>
            <Lista puntos={falta} estado="abierta" vacio="No encontramos nada que ordenar: puedes pedir." />
          </Tarjeta>

          <section style={{ display: 'grid', gap: 12 }}>
            <div>
              <h2 style={{ fontSize: 'var(--text-xl)' }}>Dónde tienes más chance</h2>
              <p className="nota" style={{ margin: 0 }}>
                Es una guía con los requisitos públicos de cada uno: ninguno te aprobó nada todavía, y la lista no depende de quién nos paga.
              </p>
            </div>
            {o.financistas.length ? (
              <div style={{ display: 'grid', gap: 16, gridTemplateColumns: 'repeat(auto-fit, minmax(min(280px, 100%), 1fr))' }}>
                {o.financistas.map((f, n) => (
                  <TarjetaFinancista key={f.id} f={f} n={n} />
                ))}
              </div>
            ) : (
              <p className="nota">La lista la arma el servidor y ahora no respondió. Vuelve a entrar en un rato.</p>
            )}
          </section>

          {documentos.length > 0 && (
            <Tarjeta i={8}>
              <div className="etiqueta">Qué documentos llevar</div>
              <ul className="orientacion-lista orientacion-docs">
                {documentos.map((d) => (
                  <li key={d}>{d}</li>
                ))}
              </ul>
            </Tarjeta>
          )}
        </>
      )}

      <Navegacion atras={{ a: '/pyme/perfil', texto: '3. Mi perfil' }} />
    </div>
  )
}
