// PLANTILLA: pendiente de validación de Danilo.
//
// ÚNICO lugar donde la interfaz lee datos. Desde el 06-12 los lee del servidor del asistente financiero
// (modules/entrevista), en el mismo origen: en Dokploy ese servidor también sirve esta interfaz, y en local
// vite.config.ts pasa /api a http://localhost:8791. El servidor junta las fuentes (modules/senales), las cruza
// con el analista (modules/analista) y el modelo de riesgo (modules/riesgo) y conversa por voz con ElevenLabs.
// Desde el 06-12 la demo corre con un negocio real (don Claudio) y sin la panadería de ejemplo (Danilo:
// "elimina la panaderia ficticia por ahora"). Con config.respaldoFicticio en false, si el servidor no
// responde la pantalla lo dice; con true, cae a los datos de prueba de Andrés (datos-fixtures.ts).

import { config, type CodigoFuente } from './config'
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

/** Lo que la pyme contó en el onboarding (/pyme/datos) y su correo. El servidor lo cruza con sus fuentes. */
function declarado(): Record<string, unknown> | null {
  try {
    const e = JSON.parse(localStorage.getItem(CLAVE_DEMO) ?? '{}')
    return e.datos ? { ...e.datos, correo: e.correo ?? null } : null
  } catch {
    return null
  }
}

const claveDe = (p: Pedido) => `${p.monto}-${p.plazoMeses}-${String(declarado()?.empresaRut ?? '')}`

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

/** Un error que el servidor escribió para la pyme ({error} en español simple): se muestra tal cual. */
export interface ErrorDelServidor extends Error {
  status: number
  paraLaPyme: boolean
}

/** El {error} del servidor, si es para la pyme ("ruta no existe" es de un servidor sin la ruta todavía). */
const errorSimple = (j: { error?: string }) => (j.error && !/ruta no existe/i.test(j.error) ? j.error : null)

async function api<T>(ruta: string, init?: RequestInit): Promise<T> {
  const r = await fetch(ruta, init)
  if (!r.ok) {
    const simple = errorSimple((await r.json().catch(() => ({}))) as { error?: string })
    throw Object.assign(new Error(simple ?? `${ruta} respondió ${r.status}`), { status: r.status, paraLaPyme: Boolean(simple) })
  }
  return (await r.json()) as T
}

const paraLaPyme = (e: unknown): e is ErrorDelServidor => Boolean((e as ErrorDelServidor | null)?.paraLaPyme)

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
    body: JSON.stringify({ monto: pd.monto, plazoMeses: pd.plazoMeses, declarado: declarado() }),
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
    if (!config.respaldoFicticio) {
      console.error(`[datos] ${que}: el servidor no respondió.`, e)
      // Ej.: "Conecta al menos una fuente…" (409). Si no vino nada para la pyme, una frase general.
      throw new Error(paraLaPyme(e) ? e.message : 'No pudimos leer tus datos. Revisa tu conexión y vuelve a intentar.', { cause: e })
    }
    console.warn(`[datos] ${que}: el servidor no respondió, uso los datos de prueba.`, e)
    return respaldo()
  }
}

/** La pyme según lo que declaró, para lo que el informe no trae (sin la panadería de ejemplo). */
function pymeDeclarada(): Pyme {
  const d = (declarado() ?? {}) as Record<string, string>
  const pd = pedidoDeLaDemo()
  return {
    idAnonimo: 'pyme',
    razonSocial: d.empresaNombre ?? '',
    rut: d.empresaRut ?? '',
    rubro: d.rubro ?? '',
    region: d.region ?? '',
    periodo: '',
    representante: { nombre: d.nombre ?? '', rut: d.rut ?? '', fuente: { codigo: 'DEC', detalle: 'lo que contaste' } },
    noRepresentante: { nombre: '', rut: '' },
    contacto: { correo: d.correo ?? '', telefono: '' },
    socios: [],
    pide: { monto: pd.monto, plazoMeses: pd.plazoMeses, paraQue: d.paraQue ?? '', fuente: { codigo: 'DEC', detalle: 'hoy' } },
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

export const NOMBRE_AREA: Record<string, string> = {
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
    async () => pymeDe(await conSesion(undefined, (id) => informe(id)), config.respaldoFicticio ? await fx.leerPyme() : pymeDeclarada()),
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
    async () => (config.respaldoFicticio ? fx.leerEntrevista(pd) : { audio: null, duracion: 0, agente: 'Asistente financiero', pyme: '', turnos: [], trace: [] }),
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
  /** La ficha completa (requisitos, documentos con cómo conseguirlos, montos, plazos, fuentes). */
  ficha?: FichaFinancista
}

/** Cómo conseguir un documento (fuentes_documentos.json de Andrés). */
export interface GuiaDocumento {
  id?: string
  documento: string
  quien_lo_emite: string | null
  como_obtenerlo: string | null
  costo: string | null
  vigencia: string | null
  /** Cuánto tarda en llegar ("Se genera en línea en el momento"). */
  plazo_entrega?: string | null
  /** Qué es, en una frase simple. */
  en_simple?: string | null
  /** Cómo sacarlo, paso a paso. Vacía si no se pudo armar. */
  pasos?: string[]
}

/** La ficha de un financista tal como está en financistas.json. Los campos que no se encontraron vienen null. */
export interface FichaFinancista {
  requisitos?: {
    inicio_actividades?: boolean | null
    antiguedad_meses_min?: number | null
    antiguedad_rubro_meses_min?: number | null
    ventas_uf_min?: number | null
    ventas_uf_max?: number | null
    ventas_clp_mes_min?: number | null
    ser_cliente?: boolean | null
    sin_morosidad?: string | null
    edad_min_socios?: number | null
    otros?: string[]
  }
  /** Texto, o el texto con cómo conseguirlo. */
  documentos?: (string | { nombre: string; como: GuiaDocumento | null })[] | null
  monto_uf_max?: number | null
  plazo_meses_max?: number | null
  garantias?: string | string[] | null
  tiempo_aprobacion?: string | null
  canal?: string | null
  /** tipo: oficial, oficial_navegador, oficial_snippet, comparador o blog. url null = documento sin enlace. */
  fuentes?: { url: string | null; tipo?: string }[]
  verificado?: boolean
  /** Campos que salieron de una fuente secundaria: en pantalla van "por confirmar". */
  campos_no_verificados?: string[]
  /** Qué es, en una o dos frases simples. */
  en_simple?: string | null
  /** Lo que publica sobre el costo (casi nunca la tasa). null = no publica nada. */
  costo?: string | null
  /** Lo que no se pudo confirmar o conviene preguntar. Trae notas de la investigación: se filtran en pantalla. */
  notas?: string[]
}

export interface PorConseguir {
  /** El documento, en simple ("Cartola del banco o libro de ventas de los últimos 3 meses"). */
  titulo: string
  paraQue: string
  /** La duda que respalda. */
  duda: string
  /** Dónde subirlo: el pendiente de la cuenta. null = el servidor no lo manda (anterior al 06-12). */
  pendiente?: SubidaPendiente | null
}

export interface SubidaPendiente {
  id: string
  /** por_subir, analizando, revisado, no_calza o por_revisar. */
  estado: string
  /** Por qué calza o no, en una frase. */
  revision: string | null
  archivo: string | null
}

/** Sube un documento (PDF o foto) al espacio que quedó marcado en la cuenta. Devuelve cómo quedó. */
export async function subirDocumento(pendienteId: string, archivo: File): Promise<SubidaPendiente> {
  const id = await sesionParaAccion()
  const r = await fetch(`/api/sesion/${encodeURIComponent(id)}/pendientes/${encodeURIComponent(pendienteId)}/documento`, {
    method: 'POST',
    headers: { 'content-type': archivo.type || 'application/octet-stream', 'x-nombre-archivo': encodeURIComponent(archivo.name) },
    body: archivo,
  })
  const j = (await r.json().catch(() => ({}))) as { error?: string; pendiente?: { id: string; estado: string; revision: string | null; documento?: { nombre: string } | null } }
  if (!r.ok || !j.pendiente) throw new Error(j.error ?? 'No pudimos subir el documento. Vuelve a intentar en un rato.')
  informes.clear()
  return { id: j.pendiente.id, estado: j.pendiente.estado, revision: j.pendiente.revision, archivo: j.pendiente.documento?.nombre ?? archivo.name }
}

export interface Orientacion {
  pagado: boolean
  precio: number
  cobro: Cobro | null
  /** Los tres que más calzan. Vacío si no está pagada o si el servidor no la trae. */
  financistas: Financista[]
  /** Cómo conseguir cada documento, si el servidor la manda aparte de la ficha. */
  guiaDocumentos: (GuiaDocumento & { id?: string })[]
  /** "Es una guía según requisitos públicos…": va junto a los financistas. null = el servidor no lo mandó. */
  aviso: string | null
  /** De cada duda abierta, el documento que la respalda ante un banco (lo que se paga: orientación sobre la documentación). */
  porConseguir: PorConseguir[]
  /** Dudas abiertas que se aclaran solo conversando, sin documento: van al agente, que es gratis. */
  soloConversando: number
  /** Deuda con Tesorería sin convenio, según el informe. null = no se sabe. */
  deudaTesoreria: number | null
  /** El servidor todavía no tiene la orientación (o no respondió): el pago se simula aquí y no hay financistas. */
  enLaInterfaz: boolean
}

/** Precio de la consulta con el asesor (Danilo, 06-12: $10.000, más 1 % del crédito solo si se lo adjudican); el que manda es el del servidor. Este, solo si no responde. */
const PRECIO_RESPALDO = 10_000
const CLAVE_PAGO_LOCAL = 'apta-orientacion-v1'

interface OrientacionServidor {
  pagado: boolean
  precio: number
  cobro: Cobro | null
  contenido: {
    segmento?: string
    financistas: Financista[]
    guiaDocumentos?: (GuiaDocumento & { id?: string })[]
    aviso?: string
    porConseguir?: PorConseguir[]
    soloConversando?: number
  } | null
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
    guiaDocumentos: [],
    aviso: null,
    porConseguir: [],
    soloConversando: 0,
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
          guiaDocumentos: o.contenido?.guiaDocumentos ?? [],
          aviso: o.contenido?.aviso ?? null,
          porConseguir: o.contenido?.porConseguir ?? [],
          soloConversando: o.contenido?.soloConversando ?? 0,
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

// ---------- Conectar las fuentes de verdad (06-12) ----------

/** Lo que trae una fuente al conectarla, dicho en una línea ("28 meses · vende $4,1 M al mes según el SII"). */
export interface Conexion {
  ok: boolean
  detalle: string
}

interface RespuestaConexion {
  ok?: boolean
  conectada?: boolean
  sincronizando?: boolean
  negocio?: string
  empresa?: string
  meses?: number
  ventasMes?: number
  versionTerminos?: string
  pideTerminos?: boolean
  pideClave?: boolean
  error?: string
}

/** Llama a una ruta de conexión. Si el servidor se reinició y ya no conoce la sesión, abre otra y reintenta. */
async function llamarConexion(ruta: string, init?: RequestInit): Promise<{ status: number; j: RespuestaConexion; id: string }> {
  for (let vuelta = 0; ; vuelta++) {
    const id = await sesionParaAccion()
    const r = await fetch(`/api/sesion/${id}/conexion/${ruta}`, init)
    const j = (await r.json().catch(() => ({}))) as RespuestaConexion
    if (r.status === 404 && /no existe esa sesi/i.test(j.error ?? '') && vuelta === 0) {
      olvidarSesion()
      continue
    }
    if (r.status === 404 && !errorSimple(j)) throw new Error('Esta conexión todavía no está lista en el servidor.')
    return { status: r.status, j, id }
  }
}

/** "Panadería X · 24 meses · vende $4,1 M al mes según el SII" */
function detalleDe(j: RespuestaConexion, fuente: string): string {
  const partes = [j.negocio ?? j.empresa, j.meses ? `${j.meses} meses` : null, j.ventasMes ? `vende ${millones(j.ventasMes)} al mes según ${fuente}` : null].filter(Boolean)
  return partes.join(' · ') || 'Conectado.'
}

/** La sesión para una acción de la pantalla: si el servidor no la abre, el error se dice en simple. */
async function sesionParaAccion(): Promise<string> {
  try {
    return await sesion()
  } catch (e) {
    console.error('[datos] no se pudo abrir la sesión', e)
    // Ej.: "El RUT de la empresa no es válido" (400): se dice tal cual.
    throw new Error(paraLaPyme(e) ? e.message : 'No pudimos hablar con el servidor. Vuelve a intentar en un rato.', { cause: e })
  }
}

const POST_JSON = (cuerpo: unknown): RequestInit => ({ method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(cuerpo) })

/** HiGestio en tiempo real: el subdominio del negocio y su código de conexión. La llave la pone el servidor. */
export async function conectarHiGestio(subdominio: string, codigo: string): Promise<Conexion> {
  const { status, j, id } = await llamarConexion('higestio', POST_JSON({ subdominio: subdominio.trim().toLowerCase(), codigo: codigo.trim() }))
  if (status >= 400) throw new Error(errorSimple(j) ?? 'No pudimos conectar tu sistema de ventas. Vuelve a intentar en un rato.')
  informes.delete(id)
  return { ok: true, detalle: detalleDe(j, 'tu sistema de ventas') }
}

/** Lo que la empresa acepta antes de dar su Clave SII. Se muestra tal cual; el servidor exige la misma versión. */
export interface TerminosSii {
  version: string
  titulo: string
  puntos: string[]
}

export function leerTerminosSii(): Promise<TerminosSii> {
  return api<TerminosSii>('/api/terminos/sii').catch((e) => {
    throw new Error(paraLaPyme(e) ? e.message : 'No pudimos traer los términos para conectar el SII. Vuelve a intentar en un rato.', { cause: e })
  })
}

/** Cómo va el SII: conectado, o Fapro todavía bajando los datos (puede tardar). */
export interface EstadoSii {
  conectada: boolean
  sincronizando: boolean
  detalle: string
  /** El servidor pide aceptar de nuevo (los términos cambiaron de versión). */
  pideTerminos?: boolean
}

const estadoSiiDe = (j: RespuestaConexion): EstadoSii => ({
  conectada: Boolean(j.conectada),
  sincronizando: Boolean(j.sincronizando),
  detalle: j.conectada ? detalleDe(j, 'el SII') : '',
})

/**
 * Conecta el SII por Fapro con la Clave SII de la empresa, después de aceptar los términos. La clave va una
 * sola vez en el cuerpo: aquí no se guarda en ningún lado. Sin clave solo sirve si ya conectó HiGestio con el
 * mismo RUT. 200 = conectada; 202 = la clave sirve y Fapro está bajando los datos (se sigue con estadoSii).
 */
export async function conectarSii(clave: string, versionTerminos: string): Promise<EstadoSii> {
  const cuerpo: Record<string, unknown> = { acepta: true, versionTerminos }
  if (clave) cuerpo.clave = clave
  const { status, j, id } = await llamarConexion('fapro', POST_JSON(cuerpo))
  if (status === 400 && j.pideTerminos) return { conectada: false, sincronizando: false, detalle: '', pideTerminos: true }
  if (status >= 400) throw new Error(errorSimple(j) ?? 'No pudimos conectar tu SII. Vuelve a intentar en un rato.')
  informes.delete(id)
  return estadoSiiDe(j)
}

/** Pregunta cómo va la conexión del SII (mientras Fapro baja los datos, o al volver a la pantalla). */
export async function estadoSii(): Promise<EstadoSii> {
  const { status, j, id } = await llamarConexion('fapro')
  if (status >= 400) throw new Error(errorSimple(j) ?? 'No pudimos saber cómo va tu SII.')
  if (j.conectada) informes.delete(id)
  return estadoSiiDe(j)
}

/** La carpeta para un banco: requisitos, lo que ya juntamos y cómo conseguir lo que falta. */
export async function urlCarpeta(financista: string): Promise<string> {
  return `/api/sesion/${await sesionParaAccion()}/carpeta?financista=${encodeURIComponent(financista)}`
}

/** Baja la carpeta y la guarda en el computador. Si el servidor no la tiene, lo dice en simple. */
export async function descargarCarpeta(financista: string): Promise<string> {
  const r = await fetch(`${await urlCarpeta(financista)}&descargar=1`)
  if (!r.ok) {
    const j = (await r.json().catch(() => ({}))) as { error?: string }
    if (r.status === 404 && (!j.error || /ruta no existe/i.test(j.error))) throw new Error('La descarga todavía no está lista en el servidor.')
    throw new Error(j.error ?? 'No pudimos armar tu carpeta. Vuelve a intentar en un rato.')
  }
  const nombre = /filename="?([^";]+)"?/i.exec(r.headers.get('content-disposition') ?? '')?.[1] ?? `carpeta-apta-${financista}.zip`
  const url = URL.createObjectURL(await r.blob())
  const a = document.createElement('a')
  a.href = url
  a.download = nombre
  document.body.append(a)
  a.click()
  a.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000)
  return nombre
}

/** Manda la carpeta al correo de la pyme (Resend, de verdad). Si falla, falla: no se finge el envío. */
export async function enviarCarpeta(financista: string, correo: string): Promise<{ a: string }> {
  const id = await sesionParaAccion()
  const r = await fetch(`/api/sesion/${id}/carpeta/enviar`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ financista, correo }) })
  const j = (await r.json().catch(() => ({}))) as { enviado?: boolean; a?: string; error?: string }
  if (r.status === 404 && (!j.error || /ruta no existe/i.test(j.error))) throw new Error('El envío por correo todavía no está listo en el servidor.')
  if (!r.ok || !j.enviado) throw new Error(j.error ?? 'No pudimos mandar el correo.')
  return { a: j.a ?? correo }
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
  const t = await api<{ token: string | null; variables?: Record<string, string | number | boolean>; vozApagada?: boolean; motivo?: string }>(`/api/token?sesion=${id}`)
  // Empresa real: la voz queda apagada hasta que Danilo la prenda (VOZ_CON_DATOS_REALES). El motivo es para la pyme.
  if (!t.token && t.vozApagada) throw Object.assign(new Error(t.motivo ?? 'La entrevista por voz todavía no está disponible.'), { sinVoz: true })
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

// ---------- Compartir con bancos (el servidor es la fuente de verdad) ----------

export type FuenteCompartible = 'FA' | 'VENTAS' | 'CR'

export interface SolicitudBanco {
  id: string
  institucion: string
  estado: 'pedido' | 'aceptado' | 'rechazado'
  pedida: string
}

export interface EstadoCompartir {
  compartido: boolean
  fuentes: FuenteCompartible[]
  fuentesConectadas: FuenteCompartible[]
  idAnonimo: string | null
  desde: string | null
  solicitudes: SolicitudBanco[]
}

const JSON_H = { 'content-type': 'application/json' }

/** El estado de compartir de esta sesión. Si el servidor no la tiene o no conectó nada, el error trae `status`. */
export const leerCompartir = (): Promise<EstadoCompartir> => conSesion(undefined, (id) => api<EstadoCompartir>(`/api/sesion/${id}/compartir`))

export const compartirPerfil = (fuentes: FuenteCompartible[]): Promise<EstadoCompartir> =>
  conSesion(undefined, (id) =>
    api<EstadoCompartir>(`/api/sesion/${id}/compartir`, { method: 'PUT', headers: JSON_H, body: JSON.stringify({ fuentes, acepta: true }) }),
  )

export const dejarDeCompartir = (): Promise<EstadoCompartir> =>
  conSesion(undefined, (id) => api<EstadoCompartir>(`/api/sesion/${id}/compartir`, { method: 'DELETE' }))

export const responderSolicitud = (solicitudId: string, respuesta: 'aceptar' | 'rechazar'): Promise<EstadoCompartir> =>
  conSesion(undefined, (id) =>
    api<EstadoCompartir>(`/api/sesion/${id}/solicitudes/${solicitudId}`, { method: 'POST', headers: JSON_H, body: JSON.stringify({ respuesta }) }),
  )
