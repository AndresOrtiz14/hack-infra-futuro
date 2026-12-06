// PLANTILLA: pendiente de validación de Danilo.
// Respaldo: los datos de prueba de Andrés. datos.ts los usa solo si el servidor de modules/entrevista no responde.
//
// ÚNICO lugar donde la interfaz lee datos. Hoy todo sale de fixtures locales:
//   - fixtures/modelo/*.json  salida real del modelo de Marco, un escenario por monto y plazo (modules/riesgo v0.4.0), generada con
//                             `npm run fixtures` (no se sube al repo: pruebas ciegas).
//   - fixtures/pyme.json, entrevista.json, banco-pymes.json, fuentes-ejemplo.json  escritos a mano (marcados _plantilla).
// Para conectar los adaptadores reales (juntarDatos, riesgo por HTTP, ElevenLabs), se cambia solo
// este archivo: las pantallas usan las funciones de abajo y sus tipos, nunca los JSON directo.

import type { CodigoFuente } from './config'
import { fechaCorta, millones, pct, rangoMeses } from './formato'
import pymeFx from './fixtures/pyme.json'
import entrevistaFx from './fixtures/entrevista.json'
import bancoFx from './fixtures/banco-pymes.json'
import extraFx from './fixtures/fuentes-ejemplo.json'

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
// Hay un escenario por monto y plazo (scripts/generar_fixtures.py): m<millones>-p<meses>-primera|segunda.json.
// Son 90 escenarios (~8 MB): se cargan solo cuando se piden. El base ($15 M a 24 meses) va en la página.
const modelo = import.meta.glob<EvaluacionModelo>('./fixtures/modelo/*.json', { import: 'default' })
const base = Object.values(import.meta.glob<EvaluacionModelo>('./fixtures/modelo/m15-p24-primera.json', { eager: true, import: 'default' }))[0]
export const hayModelo = Boolean(base)
/** La versión del modelo de Marco con que se generaron (la misma que corre el servidor en la imagen de Dokploy). */
export const versionModelo: string | null = base?.version_modelo ?? null

/** Lo que la pyme pide: elige el escenario del modelo. */
export interface Pedido {
  monto: number
  plazoMeses: number
}

async function escenario(pd: Pedido): Promise<{ primera: EvaluacionModelo; segunda: EvaluacionModelo }> {
  const k = `./fixtures/modelo/m${Math.round(pd.monto / 1_000_000)}-p${pd.plazoMeses}`
  const [primera, segunda] = await Promise.all([modelo[`${k}-primera.json`]?.(), modelo[`${k}-segunda.json`]?.()])
  if (!primera || !segunda) throw new Error(`No hay escenario del modelo para ${pd.monto} a ${pd.plazoMeses} meses: corre npm run fixtures.`)
  return { primera, segunda }
}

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

export interface AnalisisFuente {
  fuente: CodigoFuente
  /** Lo más importante que encontramos, en una línea. */
  resumen: string
  filas: { etiqueta: string; valor: string }[]
  /** true si los datos no vienen del modelo de Marco (ej.: Fintoc). */
  ejemplo: boolean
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
  T1: 'Tu pasarela de pago cobró más de lo declarado al SII',
  T10: 'Cómo vas a pagar la cuota',
}

export /** La evidencia de una duda en palabras simples. */
function evidenciaSimple(f: FaltanteModelo): string {
  const v = f.evidencia.valor
  if (f.disparador === 'T1') {
    const m = v.match(/Payku ([\d,]+) M.*SII ([\d,]+) M/)
    if (m) return `Por tu pasarela de pago cobraste $${m[1]} M y al SII declaraste $${m[2]} M en esos meses`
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
      const inf = s.alerta ? base?.informe.find((i) => i.id === s.alerta) : undefined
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
      evidenciaTecnica: f.evidencia.valor.replaceAll('Payku', 'la pasarela de pago'),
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

function datosClave(ev: EvaluacionModelo, p: Pyme, pd: Pedido): Dato[] {
  const per = p.periodo
  const v = (c: string) => Number(variable(ev, c)?.valor ?? 0)
  return [
    { etiqueta: 'Ventas al mes', valor: v('ventas_nivel'), formato: 'millones', fuente: fuenteDe('FA', `prom. ${per}`) },
    { etiqueta: 'Pides', valor: pd.monto, formato: 'texto', texto: `${millones(pd.monto, 0)} · ${pd.plazoMeses} m`, fuente: fuenteDe('DEC', 'hoy') },
    { etiqueta: 'Cuota al mes', valor: v('cuota_estimada'), formato: 'millones', fuente: fuenteDe('CALC', `modelo de riesgo, ${pd.plazoMeses} meses`) },
    { etiqueta: 'Cubres la cuota', valor: v('cobertura_cuota'), formato: 'veces', fuente: fuenteDe('ERP', `prom. ${per}`) },
  ]
}

// ---------- API para las pantallas (async, como lo serán los adaptadores reales) ----------

export async function leerPyme(): Promise<Pyme> {
  return pyme()
}

/** Cruce de fuentes: ventas al mes según cada fuente, promedio del período. No depende del monto. */
export async function leerCruce(): Promise<{ filas: FilaCruce[]; duda: Duda | null }> {
  if (!base) return { filas: [], duda: null }
  const sii = Number(variable(base, 'ventas_nivel')?.valor ?? 0)
  const pk = Number(variable(base, 'x_payku_vs_sii')?.valor ?? 0) * sii
  const ventas = Number(variable(base, 'x_erp_vs_sii')?.valor ?? 0) * sii
  const per = pyme().periodo
  const filas: FilaCruce[] = [
    { fuente: 'FA', etiqueta: 'SII', monto: sii, detalle: `boletas y facturas · prom. ${per}` },
    { fuente: 'VENTAS', etiqueta: 'Sistema de ventas', monto: ventas, detalle: `prom. ${per}` },
    { fuente: 'BANCO', etiqueta: 'Banco (abonos)', monto: extraFx.banco.abonos_mes, detalle: `prom. ${per} · ejemplo` },
    { fuente: 'PK', etiqueta: 'Pasarela de pago', monto: pk, detalle: `cobros · prom. ${per}` },
  ]
  const duda = dudas(base).find((d) => d.id.startsWith('T1-')) ?? null
  return { filas, duda }
}

/** Lo que encontramos en cada fuente conectada (pantalla Revisión). */
export async function leerAnalisisFuentes(): Promise<AnalisisFuente[]> {
  if (!base) return []
  const v = (c: string) => Number(variable(base, c)?.valor ?? 0)
  const sii = v('ventas_nivel')
  const t1 = dudas(base).find((d) => d.id.startsWith('T1-'))
  const b = extraFx.banco
  return [
    {
      fuente: 'FA',
      resumen: `Vendes ${millones(sii)} al mes y llevas ${Math.floor(v('antiguedad_meses') / 12)} años.`,
      filas: [
        { etiqueta: 'Ventas al mes', valor: millones(sii) },
        { etiqueta: 'Antigüedad', valor: `${Math.floor(v('antiguedad_meses') / 12)} años` },
        { etiqueta: 'Deuda con Tesorería', valor: millones(v('deuda_tgr')).replace('$0 mil', '$0') },
      ],
      ejemplo: false,
    },
    {
      fuente: 'PK',
      resumen: t1 ? `Cobra más de lo declarado al SII de ${t1.fuente.detalle}.` : 'Calza con el SII.',
      filas: [
        { etiqueta: 'Cobros al mes', valor: millones(v('x_payku_vs_sii') * sii) },
        { etiqueta: 'Anulaciones', valor: pct(v('tasa_anulacion'), 1) },
      ],
      ejemplo: false,
    },
    {
      fuente: 'BANCO',
      resumen: `Depositas ${millones(b.efectivo_mes)} en efectivo al mes y no usas sobregiro.`,
      filas: [
        { etiqueta: 'Abonos al mes', valor: millones(b.abonos_mes) },
        { etiqueta: 'Saldo promedio', valor: millones(b.saldo_promedio) },
        { etiqueta: 'Meses con sobregiro', valor: String(b.meses_sobregiro) },
      ],
      ejemplo: true,
    },
    {
      fuente: 'VENTAS',
      resumen: `Registra ${pct(v('x_erp_vs_sii') - 1)} más ventas que el SII.`,
      filas: [
        { etiqueta: 'Ventas al mes', valor: millones(v('x_erp_vs_sii') * sii) },
        { etiqueta: 'Meses sin ventas', valor: String(v('meses_sin_ventas')) },
      ],
      ejemplo: false,
    },
    {
      fuente: 'ERP',
      resumen: `Te quedan ${millones(v('flujo_neto_mes'))} al mes después de tus gastos.`,
      filas: [
        { etiqueta: 'Margen bruto', valor: pct(v('margen_bruto')) },
        { etiqueta: 'Caja hoy', valor: millones(v('caja_hoy')) },
        { etiqueta: 'Días para cobrar', valor: String(Math.round(v('dso'))) },
      ],
      ejemplo: false,
    },
  ]
}

/** Perfil de la pyme. momento 'primera' = antes de aclarar dudas; 'segunda' = después. */
export async function leerPerfil(momento: 'primera' | 'segunda', pd: Pedido): Promise<Perfil> {
  const { primera, segunda } = await escenario(pd)
  const ev = momento === 'segunda' ? segunda : primera
  return {
    version: ev.version_modelo,
    corte: ev.corte ?? primera.corte, // aplicar_respuestas no trae corte
    global: ev.calificacion.global,
    semaforo: ev.calificacion.semaforo,
    areas: areas(ev, segunda.salidas?.pyme.que_pulir ?? []),
    dudas: dudas(ev),
    datos: datosClave(primera, pyme(), pd),
  }
}

/**
 * La entrevista grabada del caso. Deja solo los turnos de las dudas que hay con este monto
 * (y junta los tiempos), y llena {cuota}, {vigentes} y {cubre} con lo que calcula el modelo.
 */
export async function leerEntrevista(pd: Pedido): Promise<Entrevista> {
  const e = entrevistaFx
  const { primera } = await escenario(pd)
  const ids = new Set(dudas(primera).map((d) => d.id))
  const v = (c: string) => Number(variable(primera, c)?.valor ?? 0)
  const llenar = (t: string) =>
    t
      .replace('{cuota}', millones(v('cuota_estimada')).replace('$', '').replace(' mil', ' mil pesos').replace(' M', ' millones'))
      .replace('{vigentes}', millones(v('servicio_deuda_vigente')).replace('$', '').replace(' mil', ' mil'))
      .replace('{cosas}', ids.size === 1 ? 'una cosa' : 'dos cosas')
      .replace('{cubre}', v('cobertura_cuota').toLocaleString('es-CL', { maximumFractionDigits: 1 }))
  type Ev = { t: number; duda?: string }
  const queda = (x: Ev) => !x.duda || ids.has(x.duda)
  // Cada instante se quita solo si todo lo que pasa en él se quita; el tramo quitado va hasta
  // el instante siguiente. Lo que viene después se corre hacia atrás.
  const todos: Ev[] = [...e.turnos, ...e.trace]
  const instantes = [...new Set(todos.map((x) => x.t))].sort((a, b) => a - b)
  const tramos = instantes.flatMap((t, i) => {
    const quitado = todos.filter((x) => x.t === t).every((x) => !queda(x))
    return quitado ? [[t, instantes[i + 1] ?? e.duracion_s] as const] : []
  })
  const corrimiento = (t: number) => t - tramos.filter(([, hasta]) => hasta <= t).reduce((s, [desde, hasta]) => s + (hasta - desde), 0)
  return {
    audio: ids.size === 2 ? e.audio : null, // el audio grabado es del caso con las dos dudas
    duracion: corrimiento(e.duracion_s),
    agente: e.agente,
    pyme: e.pyme,
    turnos: (e.turnos as Entrevista['turnos']).filter(queda).map((x) => ({ ...x, t: corrimiento(x.t), texto: llenar(x.texto) })),
    trace: (e.trace as EventoTrace[]).filter(queda).map((x) => ({ ...x, t: corrimiento(x.t), detalle: llenar(x.detalle) })),
  }
}

/** Pymes que aceptaron compartir. `compartida` = si la panadería ya compartió en esta demo. */
export async function buscarPymes(filtro: { rubro: string; region: string; montoMax: number }, compartida: boolean, pd: Pedido): Promise<FilaBanco[]> {
  const p = pyme()
  const esc = compartida ? await escenario(pd) : null
  const filas: FilaBanco[] = bancoFx.pymes.flatMap((f): FilaBanco[] => {
    if ('desde_modelo' in f) {
      if (!esc) return []
      const { primera, segunda } = esc
      return [{ id: p.idAnonimo, rubro: p.rubro, region: p.region, ventasMes: Number(variable(primera, 'ventas_nivel')?.valor ?? 0), pide: pd.monto, plazoMeses: pd.plazoMeses, dudasAbiertas: dudas(segunda).filter((d) => d.estado === 'abierta').length, ejemplo: false }]
    }
    return [{ id: f.id, rubro: f.rubro!, region: f.region!, ventasMes: f.ventas_mes!, pide: f.pide!, plazoMeses: f.plazo_meses!, dudasAbiertas: f.dudas_abiertas!, ejemplo: true }]
  })
  return filas.filter(
    (f) => (filtro.rubro === 'Todos' || f.rubro === filtro.rubro) && (filtro.region === 'Todas' || f.region === filtro.region) && f.pide <= filtro.montoMax,
  )
}

export async function leerFicha(id: string, pd: Pedido): Promise<Ficha | null> {
  const p = pyme()
  if (id !== p.idAnonimo) return null
  const { primera, segunda } = await escenario(pd)
  const f = segunda.salidas?.banco
  if (!f) return null
  return {
    id,
    version: f.version_modelo,
    corte: f.corte,
    global: f.calificacion.global,
    tramo: f.calificacion.tramo,
    semaforo: f.calificacion.semaforo,
    rubro: p.rubro,
    region: p.region,
    datos: datosClave(primera, p, pd).map((d) => (d.formato === 'veces' ? { ...d, etiqueta: 'Cobertura de la cuota (DSCR)' } : d)),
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
  PK: 'Pasarela de pago',
  BANCO: 'Banco (Fintoc)',
  VENTAS: 'Sistema de ventas',
  ERP: 'HiGestio',
  CR: 'CMF (Croma)',
  KYC: 'Representantes del SII',
  DEC: 'Declarado por la pyme',
  CALC: 'Calculada',
}
