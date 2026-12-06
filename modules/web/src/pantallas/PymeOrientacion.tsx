// PLANTILLA: pendiente de validación de Danilo.
// 4. Orientación: lo único que se paga (Danilo, 06-12; aclarar dudas con el agente es gratis).
// Antes de pagar: qué trae y cuánto cuesta. Después: cómo te ve un banco, qué tienes en regla, qué te
// falta y dónde tienes más chance (los 3 financistas que más calzan, del servidor). Desde el 06-12 cada
// financista trae su ficha completa (requisitos, documentos con cómo conseguirlos, montos, plazos, fuentes:
// demo/fixtures/requisitos-credito de Andrés) y la pyme se lleva su carpeta: la descarga o le llega al correo.
// El pago va por Payku; en la demo es simulado y queda pagado al tiro.
import { useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { Cargando, Chip, Contador, Navegacion, Pasos, Tarjeta } from '../componentes/piezas'
import {
  descargarCarpeta,
  enviarCarpeta,
  urlCarpeta,
  leerOrientacion,
  leerPerfil,
  leerPyme,
  NOMBRE_FUENTE,
  pagarOrientacion,
  subirDocumento,
  type Area,
  type FichaFinancista,
  type Financista,
  type GuiaDocumento,
  type Orientacion,
  type Perfil,
  type Pyme,
  type SubidaPendiente,
} from '../datos'
import { useDemo, type EstadoDemo } from '../estado'
import type { CodigoFuente } from '../config'
import { entero, millones, nota } from '../formato'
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
  { titulo: 'Dónde tienes más chance', texto: 'Los 3 créditos que más calzan contigo y todo lo que pide cada uno.' },
  { titulo: 'Tu carpeta', texto: 'Lo que pide el banco que elijas y cómo conseguir cada documento, para descargar o recibir en tu correo.' },
]

const SEMAFORO: Record<Perfil['semaforo'], string> = { verde: 'verde', amarillo: 'amarillo', rojo: 'rojo' }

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
  /** El espacio para subir el documento (orientación pagada). */
  subir?: SubidaPendiente
}

function enRegla(perfil: Perfil, pyme: Pyme, estado: EstadoDemo, deuda: number | null): Punto[] {
  const p: Punto[] = []
  const n = estado.conectadas.length
  const nombres = estado.conectadas.map((f) => NOMBRE_FUENTE[f]).filter(Boolean)
  if (n) p.push({ titulo: n === 1 ? 'Conectaste 1 fuente' : `Conectaste ${n} fuentes`, detalle: nombres.length ? `${nombres.join(', ')}.` : '' })
  for (const d of perfil.dudas.filter((d) => d.estado !== 'abierta'))
    p.push({ titulo: d.titulo, detalle: d.respuesta ? frase(d.respuesta) : 'Aclarado con el agente.', estado: d.estado === 'explicada' ? 'explicada' : 'validada' })
  if (pyme.socios.length && pyme.socios.every((s) => !s.alerta)) p.push({ titulo: 'Tus socios no tienen alertas', detalle: 'Sin sanciones de la CMF.' })
  if (deuda === 0) p.push({ titulo: 'Sin deuda con Tesorería', detalle: 'No tienes deudas sin convenio.' })
  const fuertes = perfil.areas.filter((a) => a.puntaje >= 70)
  if (fuertes.length) p.push({ titulo: `Tus áreas más fuertes: ${fuertes.map((a) => a.nombre.toLowerCase()).join(' y ')}`, detalle: 'Un banco las va a ver bien.' })
  return p
}

/**
 * Lo que se paga es orientación sobre la documentación, no la revisión otra vez: de cada duda abierta, el papel que
 * la respalda ante un banco, y lo que conviene ordenar antes de pedir. Lo que se aclara solo conversando va en una
 * línea hacia el agente, que es gratis (Danilo, 06-12: "muestra la misma pantalla de la consulta gratuita").
 */
function porOrdenar(o: Orientacion, perfil: Perfil, pyme: Pyme, deuda: number | null, conectadas: CodigoFuente[]): Punto[] {
  const p: Punto[] = o.porConseguir.map((x) => ({
    titulo: x.titulo,
    detalle: `${x.paraQue.replace(/\.?\s*$/, '.')} Responde a: ${x.duda.charAt(0).toLowerCase()}${x.duda.slice(1)}.`,
    ...(x.pendiente ? { subir: x.pendiente } : {}),
  }))
  // La sanción de un socio ya viene como duda (fuente CR): no se repite.
  const sancionEnDudas = perfil.dudas.some((d) => d.fuente.codigo === 'CR')
  for (const s of pyme.socios.filter((s) => s.alerta && !sancionEnDudas))
    p.push({ titulo: `Un socio (${s.porcentaje}%) tiene una sanción de la CMF`, detalle: 'Lleva por escrito qué pasó y cómo se resolvió: el banco te lo va a pedir.' })
  if (deuda && deuda > 0 && !o.porConseguir.some((x) => /tesorer/i.test(x.titulo)))
    p.push({ titulo: `Debes ${millones(deuda)} a Tesorería sin convenio`, detalle: 'Haz un convenio de pago antes de pedir: con deuda sin convenio es difícil que te presten.' })
  const bajas: Area[] = [...perfil.areas].filter((a) => !a.falta && a.puntaje < 60).sort((a, b) => a.puntaje - b.puntaje)
  // Quien ya conectó su sistema de ventas no necesita que le digan que lleve uno.
  const consejo = (a: Area) =>
    a.id === 'gestion_y_vision' && conectadas.includes('ERP')
      ? 'Ya llevas tus ventas en un sistema. Lo que falta es separar la plata de la empresa de la tuya: que todo entre y salga por una cuenta a nombre de la empresa.'
      : CONSEJO_AREA[a.id] ?? 'Es tu área más baja: conviene mejorarla primero.'
  for (const a of bajas) p.push({ titulo: `${a.nombre}: ${a.puntaje} de 100`, detalle: consejo(a) })
  const sinPuntaje = perfil.areas.filter((a) => a.falta)
  if (sinPuntaje.length)
    p.push({
      titulo: sinPuntaje.length === perfil.areas.length ? 'Tus áreas todavía no tienen puntaje' : sinPuntaje.length === 1 ? `${sinPuntaje[0].nombre}: todavía sin puntaje` : `${sinPuntaje.length} áreas sin puntaje todavía`,
      detalle: 'Con más fuentes conectadas (tu sistema de ventas o tu banco), el banco ve tu negocio completo.',
      accion: { a: '/pyme', texto: 'Conectar otra fuente' },
    })
  if (o.soloConversando > 0)
    p.push({
      titulo: o.soloConversando === 1 ? 'Una cosa se aclara conversando' : `${o.soloConversando} cosas se aclaran conversando`,
      detalle: 'No necesitan un papel: cuéntale al agente qué pasó y queda en tu perfil.',
      accion: { a: '/pyme/revision', texto: 'Aclararlo gratis con el agente' },
    })
  return p
}

const CHIP: Record<NonNullable<Punto['estado']>, string> = { validada: 'En regla', explicada: 'Explicado', abierta: 'Por ordenar' }

const ESTADO_SUBIDA: Record<string, string> = {
  por_subir: '',
  analizando: 'Lo estamos revisando…',
  revisado: 'Revisado: calza.',
  no_calza: 'No calza con lo que se pidió.',
  por_revisar: 'Lo recibimos: lo revisa una persona.',
}

/** Subir el documento al espacio que quedó marcado en la cuenta (PDF o foto). */
function Subir({ inicial, alSubir }: { inicial: SubidaPendiente; alSubir?: () => void }) {
  const [p, setP] = useState(inicial)
  const [subiendo, setSubiendo] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const elegir = async (archivo: File | undefined) => {
    if (!archivo) return
    setSubiendo(true)
    setError(null)
    try {
      setP(await subirDocumento(p.id, archivo))
      alSubir?.()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No pudimos subir el documento.')
    } finally {
      setSubiendo(false)
    }
  }
  const estado = p.estado === 'por_subir' ? null : `${p.archivo ? `${p.archivo}: ` : ''}${p.revision ?? ESTADO_SUBIDA[p.estado] ?? ''}`
  return (
    <div style={{ marginTop: 6 }}>
      {estado && <p className="nota">{estado}</p>}
      <label className="btn btn-fantasma" style={{ paddingLeft: 0, cursor: subiendo ? 'wait' : 'pointer' }}>
        {subiendo ? 'Subiendo…' : p.estado === 'por_subir' ? 'Subir el documento (PDF o foto) →' : 'Subir otro →'}
        <input type="file" accept="application/pdf,image/*" hidden disabled={subiendo} onChange={(e) => void elegir(e.target.files?.[0])} />
      </label>
      {error && <p className="conexion-error" role="alert">{error}</p>}
    </div>
  )
}

function Lista({ puntos, estado, vacio, alSubir }: { puntos: Punto[]; estado: 'validada' | 'abierta'; vacio: string; alSubir?: () => void }) {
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
            {x.subir && <Subir inicial={x.subir} alSubir={alSubir} />}
          </div>
          <Chip estado={x.estado ?? estado} texto={CHIP[x.estado ?? estado]} />
        </div>
      ))}
    </div>
  )
}

// ---------- La ficha de cada financista ----------

/** Lo que viene de la investigación y no es para la pyme: notas de cómo se encontró cada dato. */
const NOTA_INTERNA =
  /snippet|no verificad|no le[ií]d[oa]|conflicto|tasas\.cl|andr[eé]s|se quit[óo]|investigaci[óo]n previa|buscador|fuente secundaria|no se carg[óo]|ficha anterior|\b[a-z]+_[a-z_]+\b/i
const JERGA: [RegExp, string][] = [
  [/\bEl IFNB\b/g, 'La financiera'],
  [/\bal IFNB\b/g, 'a la financiera'],
  [/\bIFNB\b/g, 'financiera no bancaria'],
]

/** "Carpeta tributaria al día (secundaria)" → "Carpeta tributaria al día". */
function limpiar(t: string): string {
  let x = t
    .replace(/\s*\([^)]*(secundaria|snippet|conflicto|no verificad)[^)]*\)/gi, '')
    .replace(/^secundaria:\s*/i, '')
    .trim()
  for (const [re, por] of JERGA) x = x.replace(re, por)
  return x.charAt(0).toUpperCase() + x.slice(1)
}

const comoTiempo = (m: number) => (m % 12 === 0 ? `${m / 12} ${m === 12 ? 'año' : 'años'}` : `${m} meses`)
const uf = (n: number) => `UF ${entero(n)}`

interface Linea {
  texto: string
  porConfirmar?: boolean
}

function requisitos(fi: FichaFinancista): Linea[] {
  const r = fi.requisitos ?? {}
  const dudoso = (campo: string) => fi.campos_no_verificados?.includes(campo) ?? false
  const otros = (r.otros ?? []).filter((o) => !NOTA_INTERNA.test(o)).map((o) => ({ texto: limpiar(o) }))
  // Ficha nueva (06-12, con "en simple"): "otros" ya es la lista completa en simple y los campos sueltos la repetirían.
  if (fi.en_simple && otros.length) return otros
  const l: Linea[] = []
  if (r.inicio_actividades) l.push({ texto: 'Tener inicio de actividades en el SII' })
  if (r.antiguedad_meses_min) l.push({ texto: `Al menos ${comoTiempo(r.antiguedad_meses_min)} funcionando`, porConfirmar: dudoso('antiguedad_meses_min') })
  if (r.antiguedad_rubro_meses_min) l.push({ texto: `Al menos ${comoTiempo(r.antiguedad_rubro_meses_min)} en el rubro`, porConfirmar: dudoso('antiguedad_rubro_meses_min') })
  // Si una nota de "otros" ya dice el tope de ventas con más detalle, no se repite.
  const yaDicho = (n: number) => (r.otros ?? []).some((o) => o.includes(`UF ${entero(n)}`))
  if (r.ventas_uf_min && r.ventas_uf_max) l.push({ texto: `Vender entre ${uf(r.ventas_uf_min)} y ${uf(r.ventas_uf_max)} al año` })
  else if (r.ventas_uf_max && !yaDicho(r.ventas_uf_max)) l.push({ texto: `Vender hasta ${uf(r.ventas_uf_max)} al año` })
  else if (r.ventas_uf_min) l.push({ texto: `Vender al menos ${uf(r.ventas_uf_min)} al año` })
  if (r.ventas_clp_mes_min) l.push({ texto: `Vender al menos ${plata(r.ventas_clp_mes_min)} al mes` })
  if (r.ser_cliente === true) l.push({ texto: 'Ser cliente del banco' })
  if (r.ser_cliente === false) l.push({ texto: 'No necesitas ser cliente' })
  if (r.sin_morosidad) l.push({ texto: limpiar(r.sin_morosidad), porConfirmar: dudoso('sin_morosidad') })
  if (r.edad_min_socios) l.push({ texto: `Tener al menos ${r.edad_min_socios} años` })
  return [...l, ...otros]
}

interface Documento {
  nombre: string
  como: GuiaDocumento | null
}

function documentosDe(f: Financista): Documento[] | null {
  const lista = f.ficha?.documentos ?? (f.documentos.length ? f.documentos : null)
  if (!lista) return null
  return lista.map((d) => (typeof d === 'string' ? { nombre: limpiar(d), como: null } : { nombre: limpiar(d.nombre), como: d.como }))
}

const TIPO_FUENTE = (tipo?: string) => (tipo?.startsWith('oficial') ? 'Sitio oficial' : tipo === 'comparador' ? 'Comparador' : 'Artículo')
const sitio = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return url
  }
}

function PorConfirmar() {
  return <span className="ficha-confirmar">por confirmar</span>
}

function Carpeta({ f, correoInicial }: { f: Financista; correoInicial: string }) {
  const [correo, setCorreo] = useState(correoInicial)
  const [bajando, setBajando] = useState(false)
  const [enviando, setEnviando] = useState(false)
  const [aviso, setAviso] = useState<{ ok: boolean; texto: string } | null>(null)
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    let vivo = true
    urlCarpeta(f.id).then((u) => vivo && setUrl(u), () => {})
    return () => {
      vivo = false
    }
  }, [f.id])

  const bajar = async () => {
    setBajando(true)
    setAviso(null)
    try {
      const nombre = await descargarCarpeta(f.id)
      setAviso({ ok: true, texto: `Listo: quedó en tus descargas como ${nombre}.` })
    } catch (e) {
      setAviso({ ok: false, texto: e instanceof Error ? e.message : String(e) })
    } finally {
      setBajando(false)
    }
  }
  const enviar = async (e: FormEvent) => {
    e.preventDefault()
    setEnviando(true)
    setAviso(null)
    try {
      const r = await enviarCarpeta(f.id, correo.trim())
      setAviso({ ok: true, texto: `Te la mandamos a ${r.a}. Si no la ves, revisa la carpeta de spam.` })
    } catch (e) {
      setAviso({ ok: false, texto: e instanceof Error ? e.message : String(e) })
    } finally {
      setEnviando(false)
    }
  }

  return (
    <div className="ficha-carpeta">
      <div>
        <b>Llévate tu carpeta para {f.nombre}</b>
        <p className="nota" style={{ margin: '4px 0 0' }}>
          Tus datos de verdad, listos para el banco: el informe en PDF, una planilla Excel con todo mes a mes y los documentos que subiste, en un zip.
        </p>
      </div>
      <div className="ficha-acciones">
        <button className="btn btn-primario" onClick={bajar} disabled={bajando || enviando}>
          {bajando ? 'Armando tu carpeta…' : 'Descargar mi carpeta'}
        </button>
        {url && (
          <a className="btn btn-fantasma" href={url} target="_blank" rel="noreferrer">
            Ver lo que pide el banco ↗
          </a>
        )}
        <form className="ficha-correo" onSubmit={enviar}>
          <input
            className="campo"
            type="email"
            required
            value={correo}
            onChange={(e) => setCorreo(e.target.value)}
            placeholder="tu@empresa.cl"
            aria-label="Tu correo"
            autoComplete="email"
            spellCheck={false}
          />
          <button type="submit" className="btn btn-secundario" disabled={enviando || bajando || !correo.includes('@')}>
            {enviando ? 'Enviando…' : 'Enviar a mi correo'}
          </button>
        </form>
      </div>
      {aviso && (
        <p className={aviso.ok ? 'ficha-ok' : 'conexion-error'} role={aviso.ok ? 'status' : 'alert'}>
          {aviso.texto}
        </p>
      )}
    </div>
  )
}

function FichaCompleta({ f, correo }: { f: Financista; correo: string }) {
  const fi = f.ficha ?? {}
  const dudoso = (campo: string) => fi.campos_no_verificados?.includes(campo) ?? false
  const req = requisitos(fi)
  const docs = documentosDe(f)
  const garantias = (Array.isArray(fi.garantias) ? fi.garantias : fi.garantias ? [fi.garantias] : []).map(limpiar)
  const canal = fi.canal ?? f.canal
  const notas = (fi.notas ?? []).filter((n) => !NOTA_INTERNA.test(n)).map(limpiar)
  const esBanco = f.tipo === 'banco' || f.tipo === 'banco_fogape'
  const conQuien = esBanco ? 'el banco' : 'ellos'
  const datos: { etiqueta: string; valor: string; campo: string }[] = [
    fi.monto_uf_max ? { etiqueta: 'Monto máximo', valor: `Hasta ${uf(fi.monto_uf_max)}`, campo: 'monto_uf_max' } : null,
    fi.plazo_meses_max ? { etiqueta: 'Plazo máximo', valor: `${fi.plazo_meses_max} meses (${comoTiempo(fi.plazo_meses_max)})`, campo: 'plazo_meses_max' } : null,
    fi.tiempo_aprobacion ? { etiqueta: 'Te responden en', valor: limpiar(fi.tiempo_aprobacion), campo: 'tiempo_aprobacion' } : null,
    canal ? { etiqueta: 'Cómo se pide', valor: CANAL[canal] ? CANAL[canal].charAt(0).toUpperCase() + CANAL[canal].slice(1) : canal, campo: 'canal' } : null,
  ].filter((x): x is { etiqueta: string; valor: string; campo: string } => x !== null)

  return (
    <Tarjeta i={7} className="ficha" key={f.id}>
      <div className="ficha-cabeza">
        <div>
          <div className="etiqueta">{TIPO[f.tipo] ?? f.tipo}</div>
          <h2 style={{ fontSize: 'var(--text-2xl)', margin: '4px 0 2px' }}>{f.nombre}</h2>
          <p className="nota" style={{ margin: 0 }}>
            {limpiar(f.producto)}
          </p>
        </div>
        {fi.verificado !== undefined && (
          <Chip estado={fi.verificado ? 'validada' : 'abierta'} texto={fi.verificado ? 'Revisado en su sitio oficial' : 'Por confirmar con ellos'} />
        )}
      </div>

      {fi.en_simple && <p className="ficha-simple">{limpiar(fi.en_simple)}</p>}

      {datos.length > 0 && (
        <dl className="ficha-datos">
          {datos.map((d) => (
            <div key={d.etiqueta}>
              <dt className="etiqueta">{d.etiqueta}</dt>
              <dd>
                {d.valor} {dudoso(d.campo) && <PorConfirmar />}
              </dd>
            </div>
          ))}
        </dl>
      )}

      {fi.costo !== undefined && (
        <div className="ficha-bloque">
          <h3>Cuánto cuesta</h3>
          <p style={{ margin: 0 }}>{fi.costo ? limpiar(fi.costo) : `No publica la tasa: pregúntale ${esBanco ? 'al banco' : 'a ellos'} cuánto vas a pagar en total, con gastos y seguros.`}</p>
        </div>
      )}

      <div className="ficha-bloque">
        <h3>Lo que pide</h3>
        {req.length ? (
          <ul className="orientacion-lista">
            {req.map((x) => (
              <li key={x.texto}>
                {x.texto} {x.porConfirmar && <PorConfirmar />}
              </li>
            ))}
          </ul>
        ) : (
          <p className="nota">No publica sus requisitos: pregúntalos a tu ejecutivo.</p>
        )}
      </div>

      {garantias.length > 0 && (
        <div className="ficha-bloque">
          <h3>Garantías</h3>
          <ul className="orientacion-lista">
            {garantias.map((g) => (
              <li key={g}>
                {g} {dudoso('garantias') && <PorConfirmar />}
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="ficha-bloque">
        <h3>
          Documentos que tienes que llevar {docs && dudoso('documentos') && <PorConfirmar />}
        </h3>
        {docs ? (
          <ol className="ficha-docs">
            {docs.map((d) => (
              <li key={d.nombre}>
                <b>{d.nombre}</b>
                {d.como?.en_simple && <p className="ficha-doc-simple">{d.como.en_simple}</p>}
                {d.como ? (
                  <dl>
                    {d.como.quien_lo_emite && (
                      <>
                        <dt>Lo da</dt>
                        <dd>{d.como.quien_lo_emite}</dd>
                      </>
                    )}
                    {d.como.pasos?.length ? (
                      <>
                        <dt>Cómo sacarlo</dt>
                        <dd>
                          <ol className="ficha-pasos">
                            {d.como.pasos.map((p) => (
                              <li key={p}>{p}</li>
                            ))}
                          </ol>
                        </dd>
                      </>
                    ) : (
                      d.como.como_obtenerlo && (
                        <>
                          <dt>Cómo sacarlo</dt>
                          <dd>{d.como.como_obtenerlo}</dd>
                        </>
                      )
                    )}
                    {d.como.plazo_entrega && (
                      <>
                        <dt>Te lo entregan</dt>
                        <dd>{d.como.plazo_entrega}</dd>
                      </>
                    )}
                    {d.como.costo && (
                      <>
                        <dt>Cuesta</dt>
                        <dd>{d.como.costo}</dd>
                      </>
                    )}
                    {d.como.vigencia && (
                      <>
                        <dt>Vale por</dt>
                        <dd>{d.como.vigencia}</dd>
                      </>
                    )}
                  </dl>
                ) : (
                  <p className="nota" style={{ margin: '2px 0 0' }}>
                    Lo tienes tú o te lo pide el ejecutivo.
                  </p>
                )}
              </li>
            ))}
          </ol>
        ) : (
          <p className="nota">No publica la lista de documentos: pídesela a tu ejecutivo antes de ir.</p>
        )}
      </div>

      {notas.length > 0 && (
        <details className="ficha-bloque ficha-notas">
          <summary>
            Para confirmar con {conQuien} ({notas.length})
          </summary>
          <ul className="orientacion-lista">
            {notas.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
        </details>
      )}

      {fi.fuentes && fi.fuentes.length > 0 && (
        <div className="ficha-bloque">
          <h3>De dónde sacamos esto</h3>
          <ul className="ficha-fuentes">
            {fi.fuentes.map((x, i) => (
              <li key={i}>
                {TIPO_FUENTE(x.tipo)}:{' '}
                {x.url ? (
                  <a href={x.url} target="_blank" rel="noreferrer">
                    {sitio(x.url)} ↗
                  </a>
                ) : (
                  'ficha del banco, sin enlace'
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      <Carpeta f={f} correoInicial={correo} />
    </Tarjeta>
  )
}

function TarjetaFinancista({ f, n, elegido, elegir }: { f: Financista; n: number; elegido: boolean; elegir: () => void }) {
  return (
    <Tarjeta i={n + 4} className={elegido ? 'financista-elegido' : undefined} style={{ display: 'grid', gap: 8, alignContent: 'start' }}>
      <div className="etiqueta">
        {n + 1} · {TIPO[f.tipo] ?? f.tipo}
      </div>
      <b style={{ fontSize: 'var(--text-lg)' }}>{f.corto}</b>
      <ul className="orientacion-lista">
        {f.porQue.map((t) => (
          <li key={t}>{t.charAt(0).toUpperCase() + t.slice(1)}</li>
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
      <button className={`btn ${elegido ? 'btn-secundario' : 'btn-fantasma'}`} style={elegido ? undefined : { paddingLeft: 0 }} onClick={elegir} aria-pressed={elegido}>
        {elegido ? 'Viendo todo lo que pide ↓' : 'Ver todo lo que pide →'}
      </button>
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
  const [elegido, setElegido] = useState<string | null>(null)
  const o = useCargar(() => leerOrientacion(pd), [clave, vuelta])
  // La nota de hoy: sube cuando un documento que subiste calza y cierra una duda (se vuelve a pedir en cada vuelta).
  const perfil = useCargar(() => leerPerfil('segunda', pd), [clave, vuelta])
  // La nota con la que partiste, para mostrar cuánto subió con lo que subiste o aclaraste.
  const antes = useCargar(() => leerPerfil('primera', pd), [clave])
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
  const falta = porOrdenar(o, perfil, pyme, deuda, estado.conectadas)
  // Parte mostrando el primero: así la ficha completa se ve sin buscarla.
  const ficha = o.financistas.find((f) => f.id === elegido) ?? o.financistas[0]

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
              <div className="etiqueta">La consulta</div>
              <div className="orientacion-monto num">{plata(o.precio)}</div>
              <p className="nota" style={{ margin: 0 }}>
                <b>Y 1 % del crédito, solo si te lo adjudican.</b> Si no te lo dan, no pagas nada más.
              </p>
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
                    <Contador valor={perfil.global} formato={(n) => `${nota(n)} / 100`} />
                  </span>
                )}
              </div>
              <p style={{ margin: '4px 0 0' }}>
                <b>{ESTADO_GLOBAL[perfil.semaforo]}</b>
              </p>
              {antes?.global != null && perfil.global != null && perfil.global > antes.global && (
                <p className="nota" style={{ margin: '4px 0 0' }}>
                  Subió de {nota(antes.global)} a {nota(perfil.global)} con lo que subiste
                  {antes.semaforo !== perfil.semaforo ? `: pasaste de ${SEMAFORO[antes.semaforo]} a ${SEMAFORO[perfil.semaforo]}` : ''}.
                </p>
              )}
              {perfil.global != null && antes?.global != null && perfil.global === antes.global && falta.some((x) => x.subir) && (
                <p className="nota" style={{ margin: '4px 0 0' }}>Sube los documentos de abajo: si calzan, tu nota sube aquí mismo.</p>
              )}
              {perfil.areas.every((a) => a.falta) && (
                <p className="nota" style={{ margin: '8px 0 0' }}>Todavía no hay puntaje por área: abajo te decimos cómo conseguirlo.</p>
              )}
              {perfil.areas.some((a) => !a.falta) && perfil.areas.map((a, i) => (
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
            <div className="etiqueta">Lo que te falta para pedir, en orden</div>
            <Lista puntos={falta} estado="abierta" vacio="No encontramos nada que ordenar: puedes pedir." alSubir={() => setVuelta((v) => v + 1)} />
          </Tarjeta>

          <section style={{ display: 'grid', gap: 12 }}>
            <div>
              <h2 style={{ fontSize: 'var(--text-xl)' }}>Dónde tienes más chance</h2>
              <p className="nota" style={{ margin: 0 }}>
                {o.aviso ?? 'Es una guía con los requisitos públicos de cada uno: ninguno te aprobó nada todavía, y la lista no depende de quién nos paga.'}{' '}
                Elige uno para ver todo lo que pide y llevarte tu carpeta.
              </p>
            </div>
            {o.financistas.length ? (
              <div style={{ display: 'grid', gap: 16, gridTemplateColumns: 'repeat(auto-fit, minmax(min(280px, 100%), 1fr))' }}>
                {o.financistas.map((f, n) => (
                  <TarjetaFinancista key={f.id} f={f} n={n} elegido={f.id === ficha?.id} elegir={() => setElegido(f.id)} />
                ))}
              </div>
            ) : (
              <p className="nota">La lista la arma el servidor y ahora no respondió. Vuelve a entrar en un rato.</p>
            )}
          </section>

          {ficha && <FichaCompleta f={ficha} correo={estado.correo ?? ''} />}
        </>
      )}

      <Navegacion atras={{ a: '/pyme/perfil', texto: '3. Mi perfil' }} />
    </div>
  )
}
