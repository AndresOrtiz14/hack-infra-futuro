// PLANTILLA: pendiente de validación de Danilo.
//
// ÚNICO lugar donde la interfaz lee datos. Desde el 06-12 los lee del servidor del asistente financiero
// (modules/entrevista), en el mismo origen: en Dokploy ese servidor también sirve esta interfaz, y en local
// vite.config.ts pasa /api a http://localhost:8791. El servidor junta las fuentes (modules/senales), las cruza
// con el analista (modules/analista) y el modelo de riesgo (modules/riesgo) y conversa por voz con ElevenLabs.
// Si el servidor no responde, cada función cae a los datos de prueba de Andrés (datos-fixtures.ts).
// Todo es ficticio: la panadería Los Aromos, sus socios y sus cifras.

import type { CodigoFuente } from './config'
import * as fx from './datos-fixtures'
import type { AnalisisFuente, Area, Dato, Duda, Entrevista, EstadoDuda, EventoTrace, FaltanteModelo, Ficha, FilaBanco, FilaCruce, Fuente, Pedido, Perfil, Pyme, Socio } from './datos-fixtures'
import { millones } from './formato'

export type * from './datos-fixtures'
export { NOMBRE_FUENTE, estadoDuda, evidenciaSimple } from './datos-fixtures'

/** Los datos los da el servidor: ya no hace falta correr `npm run fixtures`. */
export const hayModelo = true

// ---------- Lo que responde el servidor (solo lo que usa la interfaz) ----------

interface CalServidor {
  global: number | null
  tramo: string | null
  semaforo: string | null
}

interface DudaServidor {
  id: string
  titulo: string
  queNoCalza: string
  estado: EstadoDuda
  conQue: string | null
  loQueDijo: string | null
  dato?: string | null
  guion?: { pregunta?: string; meses?: string[]; dato?: string } | null
}

interface VistaSesion {
  id: string
  dudas: DudaServidor[]
  calificacion: { inicial: CalServidor; final: CalServidor | null } | null
  informe: { listo: boolean; motivos: string[] } | null
}

interface InformeServidor {
  generado: string
  resumen: { frase: string; listo: boolean | null; abiertas: number }
  calificacion: { inicial: CalServidor; final: CalServidor | null; areas: { area: string; puntaje: number | null }[] } | null
  empresa: { nombre: string; rubro: string; antiguedadMeses: number | null }
  pedido: { monto: number; plazoMeses: number; para: string }
  ventas: { meses: string[]; series: { fuente: string; mide: string; promedio: number; mesesConDato: number }[] }
  obligaciones: { deudaTesoreriaSinConvenio: number | null }
  socios: { nombre: string; porcentaje: number; sancionesCmf: number; validadoEnCarpeta: boolean }[]
  dudas: DudaServidor[]
}

interface PasoGrabado {
  ms: number
  quien: 'agente' | 'carla' | 'herramienta'
  texto?: string
  nombre?: string
  ok?: boolean
  args?: Record<string, unknown>
  dudas?: { id: string; estado: EstadoDuda }[]
}

// ---------- La sesión de la pyme en el servidor ----------

const CLAVE_SESION = 'antesala-sesion-v1'
const CLAVE_DEMO = 'apta-demo-v1' // la de estado.tsx: de ahí salen el monto y el plazo elegidos

/** Lo que la pyme pide según la demo (las pantallas que no reciben el pedido lo leen de aquí). */
function pedidoDeLaDemo(): Pedido {
  try {
    const e = JSON.parse(localStorage.getItem(CLAVE_DEMO) ?? '{}')
    return { monto: Number(e.monto) || 15_000_000, plazoMeses: Number(e.plazoMeses) || 24 }
  } catch {
    return { monto: 15_000_000, plazoMeses: 24 }
  }
}

const claveDe = (p: Pedido) => `${p.monto}-${p.plazoMeses}`

function guardada(): { id: string; clave: string } | null {
  try {
    return JSON.parse(localStorage.getItem(CLAVE_SESION) ?? 'null')
  } catch {
    return null
  }
}
const guardar = (id: string, clave: string) => localStorage.setItem(CLAVE_SESION, JSON.stringify({ id, clave }))

/** "Reiniciar demo" la borra para que la pyme parta de cero. */
export function olvidarSesion(): void {
  localStorage.removeItem(CLAVE_SESION)
  localStorage.removeItem(CLAVE_PAGO_LOCAL)
  informes.clear()
}

async function api<T>(ruta: string, init?: RequestInit): Promise<T> {
  const r = await fetch(ruta, init)
  if (!r.ok) throw Object.assign(new Error(`${ruta} respondió ${r.status}`), { status: r.status })
  return (await r.json()) as T
}

let creando: { clave: string; id: Promise<string> } | null = null

/** La sesión de este monto y plazo. Si no hay, la crea: el servidor junta las fuentes y corre el analista. */
async function sesion(pd: Pedido = pedidoDeLaDemo()): Promise<string> {
  const clave = claveDe(pd)
  const g = guardada()
  if (g?.clave === clave) return g.id
  if (creando?.clave === clave) return creando.id
  const id = api<{ id: string }>('/api/sesion', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ monto: pd.monto, plazoMeses: pd.plazoMeses }),
  }).then((v) => {
    guardar(v.id, clave)
    return v.id
  })
  creando = { clave, id }
  id.finally(() => {
    if (creando?.id === id) creando = null
  }).catch(() => {})
  return id
}

/** Corre `fn` con la sesión; si el servidor se reinició y ya no la conoce (404), crea otra y reintenta. */
async function conSesion<T>(pd: Pedido | undefined, fn: (id: string) => Promise<T>): Promise<T> {
  const id = await sesion(pd)
  try {
    return await fn(id)
  } catch (e) {
    if ((e as { status?: number }).status !== 404) throw e
    olvidarSesion()
    return fn(await sesion(pd))
  }
}

const informes = new Map<string, { t: number; p: Promise<InformeServidor> }>()

/** El informe de la sesión. Varias pantallas lo piden a la vez: se guarda unos segundos. */
function informe(id: string, fresco = false): Promise<InformeServidor> {
  const c = informes.get(id)
  if (c && !fresco && Date.now() - c.t < 8000) return c.p
  const p = api<InformeServidor>(`/api/sesion/${id}/informe`)
  informes.set(id, { t: Date.now(), p })
  p.catch(() => informes.delete(id))
  return p
}

/** Lee del servidor; si falla, avisa en la consola y usa los datos de prueba. */
async function oRespaldo<T>(que: string, servidor: () => Promise<T>, respaldo: () => Promise<T>): Promise<T> {
  try {
    return await servidor()
  } catch (e) {
    console.warn(`[datos] ${que}: el servidor no respondió, uso los datos de prueba.`, e)
    return respaldo()
  }
}

// ---------- Del servidor a lo que ven las pantallas ----------

const FUENTE_SERIE: Record<string, { codigo: CodigoFuente; etiqueta: string }> = {
  'SII vía Fapro': { codigo: 'FA', etiqueta: 'SII' },
  Payku: { codigo: 'PK', etiqueta: 'Pasarela de pago' },
  'Banco vía Fintoc': { codigo: 'BANCO', etiqueta: 'Banco (efectivo)' },
  'Sistema de ventas (ERP)': { codigo: 'VENTAS', etiqueta: 'Sistema de ventas' },
}

const MES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']
/** "2025-12" → "dic-2025" */
const mesCorto = (m: string) => `${MES[Number(m.slice(5, 7)) - 1]}-${m.slice(0, 4)}`

function periodoDe(inf: InformeServidor): string {
  const m = inf.ventas.meses
  return m.length ? `${mesCorto(m[0])} a ${mesCorto(m[m.length - 1])}` : ''
}

const promedioDe = (inf: InformeServidor, codigo: CodigoFuente) => inf.ventas.series.find((s) => FUENTE_SERIE[s.fuente]?.codigo === codigo)?.promedio ?? 0

/** "CARLA MUÑOZ REYES" → "Carla Muñoz Reyes" */
const nombrePropio = (n: string) => n.toLowerCase().replace(/(^|[\s.(-])(\p{L})/gu, (_, a: string, b: string) => a + b.toUpperCase())

const esEmpresa = (n: string) => /\b(spa|ltda|s\.?a\.?|eirl|inversiones|sociedad)\b/i.test(n)

/** De qué fuente sale cada duda, y de qué meses si los tiene. */
function fuenteDeDuda(d: DudaServidor): Fuente {
  const id = d.id
  const codigo = /^T5|^R-CUADRE-(VENTAS|SOCIOS)/.test(id)
    ? 'FA'
    : /^R-CUADRE-(TARJETA|PAYKU)/.test(id)
      ? 'PK'
      : /^R-CUADRE-EFECTIVO/.test(id)
        ? 'BANCO'
        : /^R-SANCION/.test(id)
          ? 'CR'
          : /^R-(COTIZACION|VENTAS-DECLARADAS)/.test(id)
            ? 'DEC'
            : 'CALC'
  const delId = id.match(/(\d{4}-\d{2})-(\d{4}-\d{2})$/)
  const meses = d.guion?.meses?.length ? [...d.guion.meses].sort() : delId ? [delId[1], delId[2]] : []
  const detalle = meses.length ? (meses.length === 1 ? meses[0] : `${meses[0]} a ${meses[meses.length - 1]}`) : codigo === 'CALC' ? 'modelo de riesgo' : 'hoy'
  return { codigo, detalle }
}

function dudaDe(d: DudaServidor): Duda {
  return {
    id: d.id,
    titulo: d.titulo,
    evidencia: d.queNoCalza.replace(/\.\s*$/, ''),
    evidenciaTecnica: d.dato ?? d.guion?.dato ?? d.queNoCalza,
    fuente: fuenteDeDuda(d),
    estado: d.estado,
    respuesta: d.loQueDijo ?? d.conQue ?? undefined,
    pregunta: d.guion?.pregunta ?? d.titulo,
  }
}

function pymeDe(inf: InformeServidor, base: Pyme): Pyme {
  const personas = inf.socios.filter((s) => !esEmpresa(s.nombre)).sort((a, b) => b.porcentaje - a.porcentaje)
  const socios: Socio[] = inf.socios.map((s) => ({
    nombre: nombrePropio(s.nombre),
    tipo: esEmpresa(s.nombre) ? 'empresa' : 'persona',
    porcentaje: s.porcentaje,
    fuente: { codigo: 'FA', detalle: s.validadoEnCarpeta ? 'carpeta tributaria' : 'socios vigentes' },
    alerta: s.sancionesCmf > 0 ? { texto: 'Tiene una sanción de la CMF. El banco te va a preguntar por ella.', fuente: { codigo: 'CR', detalle: 'sanciones CMF' } } : null,
  }))
  const para = inf.pedido.para
  return {
    ...base,
    razonSocial: inf.empresa.nombre,
    periodo: periodoDe(inf) || base.periodo,
    representante: personas[0] ? { ...base.representante, nombre: nombrePropio(personas[0].nombre) } : base.representante,
    noRepresentante: personas[1] ? { ...base.noRepresentante, nombre: nombrePropio(personas[1].nombre) } : base.noRepresentante,
    socios: socios.length ? socios : base.socios,
    pide: { monto: inf.pedido.monto, plazoMeses: inf.pedido.plazoMeses, paraQue: para.charAt(0).toUpperCase() + para.slice(1), fuente: { codigo: 'DEC', detalle: 'hoy' } },
  }
}

const NOMBRE_AREA: Record<string, string> = {
  flujo_de_caja: 'Flujo de caja',
  uso_de_fondos_y_capacidad_de_pago: 'Uso de la plata y capacidad de pago',
  industria_y_negocio: 'Industria y negocio',
  gestion_y_vision: 'Gestión y orden',
  identidad_y_socios: 'Identidad y socios',
}

function areasDe(inf: InformeServidor): Area[] {
  return (inf.calificacion?.areas ?? []).map((a) => ({
    id: a.area,
    nombre: NOMBRE_AREA[a.area] ?? a.area.replaceAll('_', ' '),
    puntaje: Math.round(a.puntaje ?? 0),
    falta: a.puntaje == null ? 'Todavía faltan datos para puntuar esta área.' : null,
  }))
}

function datosDe(inf: InformeServidor, pd: Pedido): Dato[] {
  const per = periodoDe(inf)
  const datos: Dato[] = [
    { etiqueta: 'Ventas al mes', valor: promedioDe(inf, 'FA'), formato: 'millones', fuente: { codigo: 'FA', detalle: `prom. ${per}` } },
    { etiqueta: 'Pides', valor: pd.monto, formato: 'texto', texto: `${millones(pd.monto, 0)} · ${pd.plazoMeses} m`, fuente: { codigo: 'DEC', detalle: 'hoy' } },
    { etiqueta: 'Cobros con tarjeta', valor: promedioDe(inf, 'PK'), formato: 'millones', fuente: { codigo: 'PK', detalle: `prom. ${per}` } },
    { etiqueta: 'Efectivo al banco', valor: promedioDe(inf, 'BANCO'), formato: 'millones', fuente: { codigo: 'BANCO', detalle: `prom. ${per}` } },
  ]
  return datos.filter((d) => d.formato === 'texto' || d.valor > 0)
}

const semaforoDe = (c: CalServidor | null | undefined) => (c?.semaforo ?? 'amarillo') as Perfil['semaforo']

// ---------- API para las pantallas (las mismas funciones y tipos que datos-fixtures.ts) ----------

export function leerPyme(): Promise<Pyme> {
  return oRespaldo(
    'leerPyme',
    async () => pymeDe(await conSesion(undefined, (id) => informe(id)), await fx.leerPyme()),
    fx.leerPyme,
  )
}

/** Cruce de fuentes: ventas al mes según cada fuente, promedio de 12 meses. */
export function leerCruce(): Promise<{ filas: FilaCruce[]; duda: Duda | null }> {
  return oRespaldo(
    'leerCruce',
    async () => {
      const inf = await conSesion(undefined, (id) => informe(id))
      const per = periodoDe(inf)
      const filas: FilaCruce[] = []
      for (const codigo of ['FA', 'VENTAS', 'BANCO', 'PK'] as CodigoFuente[]) {
        const s = inf.ventas.series.find((x) => FUENTE_SERIE[x.fuente]?.codigo === codigo)
        if (s) filas.push({ fuente: codigo, etiqueta: FUENTE_SERIE[s.fuente].etiqueta, monto: s.promedio, detalle: `${s.mide} · prom. ${per}` })
      }
      const ventas = inf.dudas.find((d) => /^(R-CUADRE|R-VENTAS|T5)/.test(d.id))
      return { filas, duda: ventas ? dudaDe(ventas) : null }
    },
    fx.leerCruce,
  )
}

/** Lo que encontramos en cada fuente conectada (pantalla Revisión). */
export function leerAnalisisFuentes(): Promise<AnalisisFuente[]> {
  return oRespaldo(
    'leerAnalisisFuentes',
    async () => {
      const inf = await conSesion(undefined, (id) => informe(id))
      const sii = promedioDe(inf, 'FA')
      const pk = promedioDe(inf, 'PK')
      const banco = promedioDe(inf, 'BANCO')
      const caja = promedioDe(inf, 'VENTAS')
      const anios = inf.empresa.antiguedadMeses == null ? null : Math.floor(inf.empresa.antiguedadMeses / 12)
      const tgr = inf.obligaciones.deudaTesoreriaSinConvenio ?? 0
      const lista: AnalisisFuente[] = [
        {
          fuente: 'FA',
          resumen: `Vendes ${millones(sii)} al mes${anios != null ? ` y llevas ${anios} años` : ''}.`,
          filas: [
            { etiqueta: 'Ventas al mes', valor: millones(sii) },
            ...(anios != null ? [{ etiqueta: 'Antigüedad', valor: `${anios} años` }] : []),
            { etiqueta: 'Deuda con Tesorería', valor: tgr ? millones(tgr) : '$0' },
          ],
          ejemplo: false,
        },
        {
          fuente: 'PK',
          resumen: `Cobras ${millones(pk)} al mes con tarjeta y en línea.`,
          filas: [{ etiqueta: 'Cobros al mes', valor: millones(pk) }],
          ejemplo: false,
        },
        {
          fuente: 'BANCO',
          resumen: `Depositas ${millones(banco)} en efectivo al mes.`,
          filas: [{ etiqueta: 'Efectivo al mes', valor: millones(banco) }],
          ejemplo: false,
        },
        {
          fuente: 'VENTAS',
          resumen: `Tu caja registra ${millones(caja)} al mes.`,
          filas: [{ etiqueta: 'Ventas al mes', valor: millones(caja) }],
          ejemplo: false,
        },
      ]
      return lista.filter((a) => a.filas.some((f) => f.valor !== '$0 mil'))
    },
    fx.leerAnalisisFuentes,
  )
}

/** Perfil de la pyme. 'primera' = antes de aclarar las dudas; 'segunda' = con lo que quedó después. */
export function leerPerfil(momento: 'primera' | 'segunda', pd: Pedido): Promise<Perfil> {
  return oRespaldo(
    'leerPerfil',
    () =>
      conSesion(pd, async (id) => {
        // GET /api/sesion/:id vuelve a calificar si cambió alguna duda: va primero.
        const v = await api<VistaSesion>(`/api/sesion/${id}`)
        const inf = await informe(id, momento === 'segunda')
        const c = momento === 'segunda' ? (v.calificacion?.final ?? v.calificacion?.inicial) : v.calificacion?.inicial
        return {
          version: fx.versionModelo ?? '—',
          corte: inf.generado.slice(0, 10),
          global: c?.global ?? null,
          semaforo: semaforoDe(c),
          areas: areasDe(inf),
          dudas: v.dudas.map(dudaDe),
          datos: datosDe(inf, pd),
        }
      }),
    () => fx.leerPerfil(momento, pd),
  )
}

const ESTADO_MODELO: Record<EstadoDuda, FaltanteModelo['estado']> = { validada: 'dato_aportado', explicada: 'explicada', abierta: 'abierta' }

/** La entrevista grabada de respaldo (respaldo/entrevista.json del servidor), para cuando no hay voz en vivo. */
export function leerEntrevista(pd: Pedido): Promise<Entrevista> {
  return oRespaldo(
    'leerEntrevista',
    async () => {
      const g = await api<{ duracionMs: number; pasos: PasoGrabado[] }>('/api/grabacion')
      const turnos: Entrevista['turnos'] = g.pasos
        .filter((p) => p.quien !== 'herramienta' && p.texto)
        .map((p) => ({ t: p.ms / 1000, quien: p.quien === 'agente' ? 'agente' : 'pyme', texto: p.texto! }))
      const trace: EventoTrace[] = g.pasos
        .filter((p) => p.quien === 'herramienta')
        .map((p) => {
          const id = typeof p.args?.duda === 'string' ? p.args.duda : undefined
          const estado = id ? p.dudas?.find((d) => d.id === id)?.estado : undefined
          return { t: p.ms / 1000, tipo: p.ok === false ? 'ojo' : 'tool', nombre: p.nombre, detalle: (p.texto ?? '').slice(0, 200), ...(id && estado ? { duda: id, estado: ESTADO_MODELO[estado] } : {}) }
        })
      return { audio: null, duracion: g.duracionMs / 1000, agente: 'Asistente financiero', pyme: 'Carla', turnos, trace }
    },
    () => fx.leerEntrevista(pd),
  )
}

/**
 * Al ver la entrevista grabada, el perfil pasa a la sesión del servidor con esas mismas respuestas ya
 * registradas (POST /api/sesion/grabada): así Mi perfil y el banco ven cómo quedó cada duda.
 */
export async function usarEntrevistaGrabada(pd: Pedido): Promise<void> {
  try {
    const v = await api<{ id: string }>('/api/sesion/grabada', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ monto: pd.monto, plazoMeses: pd.plazoMeses }),
    })
    guardar(v.id, claveDe(pd))
  } catch (e) {
    console.warn('[datos] no se pudo crear la sesión de la entrevista grabada', e)
  }
}

// ---------- La orientación pagada (lo único que se cobra: Danilo, 06-12) ----------

export interface Cobro {
  id: string
  url: string | null
  monto: number
  simulado: boolean
  estado: string
}

/** Un financista donde la pyme tiene chance, con los requisitos públicos de cada uno (modules/entrevista/src/financistas.ts). */
export interface Financista {
  id: string
  nombre: string
  producto: string
  corto: string
  tipo: string
  puntos: number
  porQue: string[]
  ojo: string[]
  documentos: string[]
  canal: string | null
}

export interface Orientacion {
  pagado: boolean
  precio: number
  cobro: Cobro | null
  /** Los tres que más calzan. Vacío si no está pagada o si el servidor no la trae. */
  financistas: Financista[]
  /** Deuda con Tesorería sin convenio, según el informe. null = no se sabe. */
  deudaTesoreria: number | null
  /** El servidor todavía no tiene la orientación (o no respondió): el pago se simula aquí y no hay financistas. */
  enLaInterfaz: boolean
}

/** Precio por defecto del servidor (PRECIO_ORIENTACION_CLP); solo se usa si el servidor no responde. */
const PRECIO_RESPALDO = 50_000
const CLAVE_PAGO_LOCAL = 'apta-orientacion-v1'

interface OrientacionServidor {
  pagado: boolean
  precio: number
  cobro: Cobro | null
  contenido: { segmento?: string; financistas: Financista[] } | null
}

async function deudaTesoreria(id: string): Promise<number | null> {
  try {
    return (await informe(id)).obligaciones.deudaTesoreriaSinConvenio
  } catch {
    return null
  }
}

function orientacionLocal(): Orientacion {
  const pagado = localStorage.getItem(CLAVE_PAGO_LOCAL) === '1'
  return {
    pagado,
    precio: PRECIO_RESPALDO,
    cobro: pagado ? { id: 'demo-local', url: null, monto: PRECIO_RESPALDO, simulado: true, estado: 'success' } : null,
    financistas: [],
    deudaTesoreria: null,
    enLaInterfaz: true,
  }
}

/** GET /api/sesion/:id/orientacion: si está pagada, trae dónde tiene más chance. */
export function leerOrientacion(pd: Pedido): Promise<Orientacion> {
  return oRespaldo(
    'leerOrientacion',
    () =>
      conSesion(pd, async (id) => {
        let o: OrientacionServidor
        try {
          o = await api<OrientacionServidor>(`/api/sesion/${id}/orientacion`)
        } catch (e) {
          // Un servidor anterior al 06-12 no tiene la ruta (404 de la sesión o de la ruta): se simula aquí.
          if ((e as { status?: number }).status === 404) return { ...orientacionLocal(), deudaTesoreria: await deudaTesoreria(id) }
          throw e
        }
        return {
          pagado: o.pagado,
          precio: o.precio,
          cobro: o.cobro,
          financistas: o.contenido?.financistas ?? [],
          deudaTesoreria: await deudaTesoreria(id),
          enLaInterfaz: false,
        }
      }),
    async () => orientacionLocal(),
  )
}

/**
 * Crea el cobro de Payku (uno por sesión: apretar dos veces no cobra dos veces). En la demo Payku está
 * simulado y queda pagado al tiro; con Payku real devuelve la url del pago y la pantalla espera.
 * Solo se simula aquí si el servidor no tiene la orientación (`enLaInterfaz`): si Payku falla, falla.
 */
export async function pagarOrientacion(pd: Pedido, enLaInterfaz: boolean): Promise<{ pagado: boolean; cobro: Cobro | null }> {
  if (enLaInterfaz) {
    localStorage.setItem(CLAVE_PAGO_LOCAL, '1')
    return { pagado: true, cobro: orientacionLocal().cobro }
  }
  return conSesion(pd, (id) => api<{ pagado: boolean; cobro: Cobro | null }>(`/api/sesion/${id}/orientacion`, { method: 'POST' }))
}

// ---------- Voz en vivo con ElevenLabs ----------

/** El cliente de ElevenLabs, igual que en la pantalla de prueba del servidor (sin instalarlo con npm). */
const CLIENTE_ELEVENLABS = 'https://cdn.jsdelivr.net/npm/@elevenlabs/client@1.39.1/+esm'

export interface Llamada {
  colgar: () => Promise<void>
}

export interface AvisosLlamada {
  turno: (quien: 'agente' | 'pyme', texto: string) => void
  modo: (m: 'conectando' | 'escucha' | 'habla') => void
  /** Cómo va quedando cada duda mientras conversan (lo decide el código del servidor, no el modelo). */
  dudas: (estados: Record<string, EstadoDuda>) => void
  fin: () => void
  error: (texto: string) => void
}

/**
 * Conversa en vivo con el agente (gratis: lo pagado es la orientación). Devuelve null si no hay voz
 * disponible: la pantalla muestra la grabada.
 */
export async function hablarConElAgente(pd: Pedido, avisos: AvisosLlamada): Promise<Llamada | null> {
  const id = await sesion(pd)
  const t = await api<{ token: string | null; variables?: Record<string, string | number | boolean> }>(`/api/token?sesion=${id}`)
  if (!t.token) return null
  avisos.modo('conectando')
  const url: string = CLIENTE_ELEVENLABS
  const { Conversation } = await import(/* @vite-ignore */ url)
  const vigilar = async () => {
    try {
      const v = await api<VistaSesion>(`/api/sesion/${id}`)
      avisos.dudas(Object.fromEntries(v.dudas.map((d) => [d.id, d.estado])))
    } catch {
      // se reintenta en la próxima vuelta
    }
  }
  let reloj = 0
  const conv = await Conversation.startSession({
    conversationToken: t.token,
    connectionType: 'webrtc',
    dynamicVariables: t.variables,
    onConnect: () => avisos.modo('escucha'),
    onModeChange: ({ mode }: { mode: string }) => avisos.modo(mode === 'speaking' ? 'habla' : 'escucha'),
    onMessage: (m: { source: string; message: string }) => avisos.turno(m.source === 'ai' ? 'agente' : 'pyme', m.message),
    onError: (msg: unknown) => avisos.error(String(msg)),
    onDisconnect: () => {
      window.clearInterval(reloj)
      informes.delete(id)
      void vigilar().then(avisos.fin)
    },
  })
  reloj = window.setInterval(vigilar, 2500)
  return {
    colgar: async () => {
      await conv.endSession().catch(() => {})
    },
  }
}

// ---------- El banco ----------

/** Pymes que aceptaron compartir. `compartida` = si la panadería ya compartió en esta demo. */
export async function buscarPymes(filtro: { rubro: string; region: string; montoMax: number }, compartida: boolean, pd: Pedido): Promise<FilaBanco[]> {
  const ejemplos = await fx.buscarPymes(filtro, false, pd)
  if (!compartida) return ejemplos
  return oRespaldo(
    'buscarPymes',
    async () => {
      const [p, inf] = await Promise.all([leerPyme(), conSesion(pd, (id) => informe(id, true))])
      const fila: FilaBanco = {
        id: p.idAnonimo,
        rubro: p.rubro,
        region: p.region,
        ventasMes: promedioDe(inf, 'FA'),
        pide: pd.monto,
        plazoMeses: pd.plazoMeses,
        dudasAbiertas: inf.dudas.filter((d) => d.estado === 'abierta').length,
        ejemplo: false,
      }
      const pasa = (filtro.rubro === 'Todos' || fila.rubro === filtro.rubro) && (filtro.region === 'Todas' || fila.region === filtro.region) && fila.pide <= filtro.montoMax
      return pasa ? [fila, ...ejemplos] : ejemplos
    },
    () => fx.buscarPymes(filtro, compartida, pd),
  )
}

export async function leerFicha(id: string, pd: Pedido): Promise<Ficha | null> {
  const p = await leerPyme()
  if (id !== p.idAnonimo) return null
  return oRespaldo(
    'leerFicha',
    () =>
      conSesion(pd, async (sid) => {
        const v = await api<VistaSesion>(`/api/sesion/${sid}`)
        const inf = await informe(sid, true)
        const c = v.calificacion?.final ?? v.calificacion?.inicial
        return {
          id,
          version: fx.versionModelo ?? '—',
          corte: inf.generado.slice(0, 10),
          global: c?.global ?? null,
          tramo: c?.tramo ?? null,
          semaforo: semaforoDe(c),
          rubro: p.rubro,
          region: p.region,
          datos: datosDe(inf, pd),
          areas: areasDe(inf),
          dudas: inf.dudas.map(dudaDe),
          socios: p.socios.map((s) => ({ tipo: s.tipo === 'empresa' ? 'Empresa' : 'Persona', porcentaje: s.porcentaje, alerta: s.alerta ? 'Sanción CMF' : null })),
          capacidad: null,
          nota: `${inf.resumen.frase} Informe completo: /informe?sesion=${sid}`,
          revelado: { razonSocial: p.razonSocial, rut: p.rut, representante: p.representante.nombre, correo: p.contacto.correo, telefono: p.contacto.telefono },
        }
      }),
    () => fx.leerFicha(id, pd),
  )
}
