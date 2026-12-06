// PLANTILLA: pendiente de validación de Danilo.
//
// ÚNICO lugar donde la interfaz lee datos. Hoy todo sale de fixtures locales:
//   - fixtures/modelo/*.json  salida real del modelo de Marco (modules/riesgo v0.4.0), generada con
//                             `npm run fixtures` (no se sube al repo: pruebas ciegas).
//   - fixtures/pyme.json, entrevista.json, banco-pymes.json  escritos a mano (marcados _plantilla).
// Para conectar los adaptadores reales (juntarDatos, riesgo por HTTP, ElevenLabs), se cambia solo
// este archivo: las pantallas usan las funciones de abajo y sus tipos, nunca los JSON directo.

import type { CodigoFuente } from './config'
import { fechaCorta, rangoMeses } from './formato'
import pymeFx from './fixtures/pyme.json'
import entrevistaFx from './fixtures/entrevista.json'
import bancoFx from './fixtures/banco-pymes.json'

// ---------- Forma de la salida del modelo de Marco (solo lo que usa la interfaz) ----------
// Detalle completo en modules/riesgo/CLAUDE.md, "Formas que cruzan el módulo".

export interface VariableModelo {
  codigo: string
  area: string
  valor: number | string | null
  unidad: string
  fuente: string
  calidad: 'verificado' | 'declarado' | 'derivado'
}
export interface AreaModelo {
  area: string
  peso_global: number
  puntaje: number | null
  puntaje_ajustado: number | null
  confianza: number
}
export interface FaltanteModelo {
  id: string
  area: string
  tipo: string
  disparador: string
  severidad: string
  evidencia: { fuente: string; valor: string; referencia: string }
  pregunta_objetivo: string
  estado: 'abierta' | 'explicada' | 'contradicha' | 'sin_respuesta' | 'dato_aportado'
  resumen?: string
}
export interface InformeModelo {
  id: string
  area?: string
  fuente?: string
  tipo: string
  fecha?: string
  texto: string
}
export interface CalificacionModelo {
  global: number | null
  confianza_global: number
  pd: number | null
  tramo: 'bajo' | 'medio' | 'alto' | null
  semaforo: 'verde' | 'amarillo' | 'rojo'
}
export interface EvaluacionModelo {
  version_modelo: string
  expediente_id: string
  corte: string
  variables: VariableModelo[]
  areas: AreaModelo[]
  faltantes: FaltanteModelo[]
  informe: InformeModelo[]
  calificacion: CalificacionModelo
  requiere_entrevista: boolean
  salidas?: {
    pyme: { informe: InformeModelo[]; que_pulir: QuePulir[] }
    banco: FichaModelo | null
  }
}
export interface QuePulir {
  area: string
  codigo: string
  valor: number
  hacia: 'subir' | 'bajar'
  limite: number
  sube_puntos_area: number
}
export interface FichaModelo {
  expediente_id: string
  corte: string
  version_modelo: string
  calificacion: CalificacionModelo
  areas: AreaModelo[]
  dudas: FaltanteModelo[]
  informe: InformeModelo[]
  capacidad_pago: { dscr: number; prob_no_cubre_cuota: number; dscr_p10: number; dscr_p90: number } | null
  nota: string
}

// Los JSON del modelo pueden no existir (si no se corrió `npm run fixtures`): se cargan con glob.
const modelo = import.meta.glob<EvaluacionModelo>('./fixtures/modelo/*.json', { eager: true, import: 'default' })
const primera = modelo['./fixtures/modelo/evaluacion.json']
const segunda = modelo['./fixtures/modelo/segunda.json']
export const hayModelo = Boolean(primera && segunda)

// ---------- Lo que ven las pantallas ----------

export type EstadoDuda = 'validada' | 'explicada' | 'abierta'

export interface Fuente {
  codigo: CodigoFuente | string
  detalle: string // período o fecha
}

export interface Dato {
  etiqueta: string
  valor: number
  formato: 'millones' | 'veces' | 'meses' | 'pct' | 'texto'
  texto?: string
  fuente: Fuente
}

export interface Duda {
  id: string
  titulo: string
  /** En palabras de la pyme. */
  evidencia: string
  /** Tal como lo dejó el modelo (para el banco). */
  evidenciaTecnica: string
  fuente: Fuente
  estado: EstadoDuda
  respuesta?: string
  pregunta: string
}

export interface Area {
  id: string
  nombre: string
  puntaje: number
  falta: string | null
}

export interface Socio {
  nombre: string
  tipo: 'persona' | 'empresa'
  porcentaje: number
  fuente: Fuente
  alerta: { texto: string; fuente: Fuente } | null
}

export interface FilaCruce {
  fuente: CodigoFuente
  etiqueta: string
  monto: number
  detalle: string
}

export interface Pyme {
  idAnonimo: string
  razonSocial: string
  rut: string
  rubro: string
  region: string
  periodo: string
  representante: { nombre: string; rut: string; fuente: Fuente }
  noRepresentante: { nombre: string; rut: string }
  contacto: { correo: string; telefono: string }
  socios: Socio[]
  pide: { monto: number; plazoMeses: number; paraQue: string; fuente: Fuente }
}

export interface Perfil {
  version: string
  corte: string
  global: number | null
  semaforo: CalificacionModelo['semaforo']
  areas: Area[]
  dudas: Duda[]
  datos: Dato[]
}

export interface Entrevista {
  audio: string | null
  duracion: number
  agente: string
  pyme: string
  turnos: { t: number; quien: 'agente' | 'pyme'; texto: string; repregunta?: boolean; duda?: string }[]
  trace: EventoTrace[]
}

export interface EventoTrace {
  t: number
  tipo: 'tool' | 'ok' | 'ojo'
  nombre?: string
  detalle: string
  /** Si el evento cambia una duda (marcar_duda): su id y el estado del modelo. */
  duda?: string
  estado?: FaltanteModelo['estado']
}

export interface FilaBanco {
  id: string
  rubro: string
  region: string
  ventasMes: number
  pide: number
  plazoMeses: number
  dudasAbiertas: number
  ejemplo: boolean
}

export interface Ficha {
  id: string
  version: string
  corte: string
  global: number | null
  tramo: string | null
  semaforo: CalificacionModelo['semaforo']
  rubro: string
  region: string
  datos: Dato[]
  areas: Area[]
  dudas: Duda[]
  socios: { tipo: string; porcentaje: number; alerta: string | null }[]
  capacidad: { dscr: number; probNoCubre: number; p10: number; p90: number } | null
  nota: string
  revelado: { razonSocial: string; rut: string; representante: string; correo: string; telefono: string }
}

// ---------- Traducciones del modelo a palabras de la pyme ----------

const NOMBRE_AREA: Record<string, string> = {
  flujo_de_caja: 'Flujo de caja',
  uso_de_fondos_y_capacidad_de_pago: 'Uso de la plata y capacidad de pago',
  industria_y_negocio: 'Industria y negocio',
  gestion_y_vision: 'Gestión y orden',
  identidad_y_socios: 'Identidad y socios',
}

/** "Lo que falta" en una línea, desde salidas.pyme.que_pulir. */
function textoQuePulir(q: QuePulir): string {
  switch (q.codigo) {
    case 'cobertura_cuota':
      return `Tu flujo cubre ${dec2(q.valor)} veces la cuota: llega a ${dec2(q.limite)} con otro monto, más plazo o tus contratos.`
    case 'concentracion_cliente_top1':
      return `Tu cliente más grande pesa ${pctTxt(q.valor)} de tus ventas: bájalo a ${pctTxt(q.limite)}.`
    case 'pct_capital_validado':
      return `Validamos el ${pctTxt(q.valor)} de tu capital: sube los papeles del socio que falta.`
    case 'top5_clientes':
      return `Tus 5 clientes más grandes son el ${pctTxt(q.valor)} de tus ventas.`
    case 'margen_ebitda':
      return `Tu margen operacional es ${pctTxt(q.valor, 1)}: súbelo a ${pctTxt(q.limite)}.`
    default:
      return `Mejora ${q.codigo.replaceAll('_', ' ')}.`
  }
}

const TITULO_DUDA: Record<string, string> = {
  T1: 'Payku cobró más de lo declarado al SII',
  T10: 'Cómo vas a pagar la cuota',
}

export /** La evidencia de una duda en palabras simples. */
function evidenciaSimple(f: FaltanteModelo): string {
  const v = f.evidencia.valor
  if (f.disparador === 'T1') {
    const m = v.match(/Payku ([\d,]+) M.*SII ([\d,]+) M/)
    if (m) return `Por Payku cobraste $${m[1]} M y al SII declaraste $${m[2]} M en esos meses`
  }
  if (f.disparador === 'T10') {
    const m = v.match(/DSCR = ([\d,]+)/)
    if (m) return `Con la cuota nueva, lo que te queda cada mes cubre ${m[1]} veces lo que pagarías`
  }
  return v.split(';')[0]
}

export function estadoDuda(e: FaltanteModelo['estado']): EstadoDuda {
  // Tres estados de la interfaz (corrección de Danilo, 06-12 02:00).
  if (e === 'dato_aportado') return 'validada'
  if (e === 'explicada') return 'explicada'
  return 'abierta' // abierta, sin_respuesta, contradicha
}

function fuenteDe(codigos: string, detalle: string): Fuente {
  return { codigo: codigos, detalle }
}

const dec2 = (n: number) => n.toLocaleString('es-CL', { maximumFractionDigits: 2 })
const pctTxt = (f: number, d = 0) => `${(f * 100).toLocaleString('es-CL', { maximumFractionDigits: d })}%`
const variable = (ev: EvaluacionModelo, codigo: string) => ev.variables.find((v) => v.codigo === codigo)

function pyme(): Pyme {
  const p = pymeFx
  return {
    idAnonimo: p.id_anonimo,
    razonSocial: p.razon_social,
    rut: p.rut,
    rubro: p.rubro,
    region: p.region,
    periodo: `${p.periodo.desde} a ${p.periodo.hasta}`,
    representante: { nombre: p.representante.nombre, rut: p.representante.rut, fuente: fuenteDe('KYC', p.representante.fecha) },
    noRepresentante: p.no_representante_de_prueba,
    contacto: p.contacto,
    socios: p.socios.map((s) => {
      const inf = s.alerta ? primera?.informe.find((i) => i.id === s.alerta) : undefined
      return {
        nombre: s.nombre,
        tipo: s.tipo as Socio['tipo'],
        porcentaje: s.porcentaje,
        fuente: fuenteDe('FA', 'socios vigentes'),
        alerta: inf ? { texto: `Tiene una sanción de la CMF (${inf.fecha ? fechaCorta(inf.fecha) : 'sin fecha'}). El banco te va a preguntar por ella.`, fuente: fuenteDe('CR', inf.fecha ? fechaCorta(inf.fecha) : '') } : null,
      }
    }),
    pide: { monto: p.pide.monto, plazoMeses: p.pide.plazo_meses, paraQue: p.pide.para_que, fuente: fuenteDe('DEC', 'hoy') },
  }
}

function dudas(ev: EvaluacionModelo): Duda[] {
  return ev.faltantes
    .filter((f) => f.tipo === 'duda')
    .map((f) => ({
      id: f.id,
      titulo: TITULO_DUDA[f.disparador] ?? f.pregunta_objetivo,
      evidencia: evidenciaSimple(f),
      evidenciaTecnica: f.evidencia.valor,
      fuente: fuenteDe(f.evidencia.fuente, rangoMeses(f.evidencia.referencia).replace('promedio 12 meses; ', 'prom. 12 meses; ')),
      estado: estadoDuda(f.estado),
      respuesta: f.resumen,
      pregunta: f.pregunta_objetivo,
    }))
}

function areas(ev: EvaluacionModelo, quePulir: QuePulir[]): Area[] {
  return ev.areas.map((a) => {
    const q = quePulir.find((x) => x.area === a.area)
    return {
      id: a.area,
      nombre: NOMBRE_AREA[a.area] ?? a.area,
      puntaje: Math.round(a.puntaje_ajustado ?? a.puntaje ?? 0),
      falta: q ? textoQuePulir(q) : null,
    }
  })
}

function datosClave(ev: EvaluacionModelo, p: Pyme): Dato[] {
  const per = p.periodo
  const v = (c: string) => Number(variable(ev, c)?.valor ?? 0)
  return [
    { etiqueta: 'Ventas al mes', valor: v('ventas_nivel'), formato: 'millones', fuente: fuenteDe('FA', `prom. ${per}`) },
    { etiqueta: 'Antigüedad', valor: v('antiguedad_meses') / 12, formato: 'texto', texto: `${Math.floor(v('antiguedad_meses') / 12)} años`, fuente: fuenteDe('FA', 'inicio de actividades') },
    { etiqueta: 'Cuota del crédito al mes', valor: v('cuota_estimada'), formato: 'millones', fuente: fuenteDe('DEC', `calculada con ${p.pide.plazoMeses} meses`) },
    { etiqueta: 'Lo que te queda cubre la cuota', valor: v('cobertura_cuota'), formato: 'veces', fuente: fuenteDe('ERP', `prom. ${per}`) },
  ]
}

// ---------- API para las pantallas (async, como lo serán los adaptadores reales) ----------

export async function leerPyme(): Promise<Pyme> {
  return pyme()
}

/** Cruce de fuentes: ventas al mes según cada fuente, promedio del período. */
export async function leerCruce(): Promise<{ filas: FilaCruce[]; duda: Duda | null }> {
  if (!primera) return { filas: [], duda: null }
  const sii = Number(variable(primera, 'ventas_nivel')?.valor ?? 0)
  const pk = Number(variable(primera, 'x_payku_vs_sii')?.valor ?? 0) * sii
  const erp = Number(variable(primera, 'x_erp_vs_sii')?.valor ?? 0) * sii
  const per = pyme().periodo
  const filas: FilaCruce[] = [
    { fuente: 'FA', etiqueta: 'SII', monto: sii, detalle: `boletas y facturas · prom. ${per}` },
    { fuente: 'ERP', etiqueta: 'Sistema de ventas', monto: erp, detalle: `prom. ${per}` },
    { fuente: 'PK', etiqueta: 'Payku', monto: pk, detalle: `cobros · prom. ${per}` },
  ]
  const duda = dudas(primera).find((d) => d.id.startsWith('T1-')) ?? null
  return { filas, duda }
}

/** Perfil de la pyme. momento 'primera' = antes de aclarar dudas; 'segunda' = después. */
export async function leerPerfil(momento: 'primera' | 'segunda'): Promise<Perfil | null> {
  const ev = momento === 'segunda' ? segunda : primera
  if (!ev || !segunda) return null
  const p = pyme()
  return {
    version: ev.version_modelo,
    corte: ev.corte ?? primera!.corte, // aplicar_respuestas no trae corte
    global: ev.calificacion.global,
    semaforo: ev.calificacion.semaforo,
    areas: areas(ev, segunda.salidas?.pyme.que_pulir ?? []),
    dudas: dudas(ev),
    datos: datosClave(primera!, p),
  }
}

export async function leerEntrevista(): Promise<Entrevista> {
  const e = entrevistaFx
  return { audio: e.audio, duracion: e.duracion_s, agente: e.agente, pyme: e.pyme, turnos: e.turnos as Entrevista['turnos'], trace: e.trace as EventoTrace[] }
}

/** Pymes que aceptaron compartir. `compartida` = si la panadería ya compartió en esta demo. */
export async function buscarPymes(filtro: { rubro: string; region: string; montoMax: number }, compartida: boolean): Promise<FilaBanco[]> {
  const p = pyme()
  const filas: FilaBanco[] = bancoFx.pymes.flatMap((f): FilaBanco[] => {
    if ('desde_modelo' in f) {
      if (!compartida || !primera) return []
      return [{ id: p.idAnonimo, rubro: p.rubro, region: p.region, ventasMes: Number(variable(primera, 'ventas_nivel')?.valor ?? 0), pide: p.pide.monto, plazoMeses: p.pide.plazoMeses, dudasAbiertas: (segunda ? dudas(segunda) : []).filter((d) => d.estado === 'abierta').length, ejemplo: false }]
    }
    return [{ id: f.id, rubro: f.rubro!, region: f.region!, ventasMes: f.ventas_mes!, pide: f.pide!, plazoMeses: f.plazo_meses!, dudasAbiertas: f.dudas_abiertas!, ejemplo: true }]
  })
  return filas.filter(
    (f) => (filtro.rubro === 'Todos' || f.rubro === filtro.rubro) && (filtro.region === 'Todas' || f.region === filtro.region) && f.pide <= filtro.montoMax,
  )
}

export async function leerFicha(id: string): Promise<Ficha | null> {
  const p = pyme()
  const f = segunda?.salidas?.banco
  if (id !== p.idAnonimo || !f || !segunda || !primera) return null
  return {
    id,
    version: f.version_modelo,
    corte: f.corte,
    global: f.calificacion.global,
    tramo: f.calificacion.tramo,
    semaforo: f.calificacion.semaforo,
    rubro: p.rubro,
    region: p.region,
    datos: [
      ...datosClave(primera, p).map((d) => (d.formato === 'veces' ? { ...d, etiqueta: 'Cobertura de la cuota (DSCR)' } : d)),
      { etiqueta: 'Pide', valor: p.pide.monto, formato: 'millones', fuente: p.pide.fuente },
    ],
    areas: areas({ ...segunda, areas: f.areas }, segunda.salidas?.pyme.que_pulir ?? []),
    dudas: dudas({ ...segunda, faltantes: f.dudas.map((d) => ({ ...d, tipo: 'duda' })) as FaltanteModelo[] }),
    socios: p.socios.map((s) => ({ tipo: s.tipo === 'empresa' ? 'Empresa' : 'Persona', porcentaje: s.porcentaje, alerta: s.alerta ? 'Sanción CMF' : null })),
    capacidad: f.capacidad_pago ? { dscr: f.capacidad_pago.dscr, probNoCubre: f.capacidad_pago.prob_no_cubre_cuota, p10: f.capacidad_pago.dscr_p10, p90: f.capacidad_pago.dscr_p90 } : null,
    nota: f.nota,
    revelado: { razonSocial: p.razonSocial, rut: p.rut, representante: p.representante.nombre, correo: p.contacto.correo, telefono: p.contacto.telefono },
  }
}

export const NOMBRE_FUENTE: Record<string, string> = {
  FA: 'SII',
  PK: 'Payku',
  ERP: 'Sistema de ventas',
  BANCO: 'Banco',
  CR: 'CMF (Croma)',
  KYC: 'ClaveÚnica',
  DEC: 'Declarado por la pyme',
}
