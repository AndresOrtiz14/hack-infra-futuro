// El analista, de punta a punta:
//   1. Los adaptadores juntan los datos de la pyme y arman el expediente.
//   2. El modelo de riesgo de Marco la califica.
//   3. El código decide qué hace ruido (ruido.ts).
//   4. Sin ruido: informe listo y sin entrevista. Con ruido: Claude escribe el informe y el guion en torno a eso (redactar.ts).
//   5. El agente de voz conversa con el guion; la pyme sube lo que falte; `cerrarEntrevista` saca la segunda calificación.
import { armarExpediente } from '../../senales/src/expediente.ts';
import type { ExpedienteRiesgo, OpcionesExpediente } from '../../senales/src/expediente.ts';
import { aplicarRespuestas, evaluar, respuestaDesdeEstado } from '../../senales/src/riesgo.ts';
import type { EvaluacionRiesgo } from '../../senales/src/riesgo.ts';
import type { EventoTraza } from '../../senales/src/base.ts';
import { auditar, auditarCierre, ruidoDeAuditoria } from './auditoria.ts';
import type { Auditoria, AuditoriaFinal } from './auditoria.ts';
import { detectarRuido } from './ruido.ts';
import type { Ruido } from './ruido.ts';
import { plantilla, redactar } from './redactar.ts';
import type { Contexto, Redaccion, Redactor, ResultadoRedaccion } from './redactar.ts';

export const VERSION = 'antesala-analista/1';

export interface OpcionesAnalisis extends OpcionesExpediente {
  /** Cómo la saluda el agente (por ejemplo "Carla"). */
  contacto: string;
  /** Para las pruebas: reemplaza la llamada a Claude. */
  redactor?: Redactor;
  /** Para las pruebas: reemplaza el modelo de riesgo. */
  evaluador?: typeof evaluar;
  /**
   * Se llama con la nota apenas el modelo de riesgo responde, cuando hay dudas y Claude todavía escribe el guion:
   * el texto va de la plantilla y `analizar` devuelve después el mismo resultado con el de Claude. Así la pantalla
   * no espera a Claude (de 30 s a 2 min) para mostrar la nota (Danilo, 06-12).
   */
  alCalificar?: (provisional: ResultadoAnalisis) => void;
}

/** Una duda del guion: lo que decidió el código (qué y con qué se cierra) más lo que escribió Claude (cómo se dice). */
export interface DudaGuion extends Ruido {
  porQueImporta: string;
  pregunta: string;
  repregunta: string;
  siCalza: string;
}

/** Lo que recibe el agente de voz y lo que ve la pyme. Sin el expediente ni la evaluación completa. */
export interface Analisis {
  version: typeof VERSION;
  generado_en: string;
  expediente_id: string;
  pyme: { rut: string; razon_social: string; contacto: string };
  pedido: { monto: number; plazoMeses: number; destino: string };
  calificacion: { global: number | null; tramo: string | null; semaforo: string | null; pd: number | null };
  areas: { area: string; puntaje: number | null }[];
  /** Cada cuadre entre fuentes, revisado antes de dar el informe por listo. */
  auditoria: Auditoria;
  /** false si todo calza: el agente no llama y no se pide nada. */
  requiereEntrevista: boolean;
  resumen: string;
  guion: { apertura: string; dudas: DudaGuion[]; cierre: string } | null;
  redaccion: Omit<ResultadoRedaccion, 'redaccion'> | null;
}

export interface ResultadoAnalisis {
  analisis: Analisis;
  /** Hacen falta para cerrar la entrevista (segunda calificación). Se quedan de nuestro lado. */
  expediente: ExpedienteRiesgo;
  evaluacion: EvaluacionRiesgo;
  traza: EventoTraza[];
}

const sinDato = (a: Auditoria) => {
  const n = a.controles.filter((c) => c.resultado === 'sin_dato');
  return n.length ? ` ${n.length === 1 ? 'Uno no se pudo revisar' : `${n.length} no se pudieron revisar`} por falta de datos: ${n.map((c) => c.que.charAt(0).toLowerCase() + c.que.slice(1)).join('; ')}.` : '';
};

export async function analizar(rut: string, o: OpcionesAnalisis): Promise<ResultadoAnalisis> {
  const { expediente, traza, banco } = await armarExpediente(rut, o);
  const r = await (o.evaluador ?? evaluar)(expediente);
  traza.push({ t: new Date().toISOString(), kind: r.ok ? 'tool_result' : 'error', name: 'riesgo_evaluar', detail: r.ok ? { ms: r.ms, global: r.data?.calificacion.global } : { error: r.error } });
  if (!r.ok || !r.data) throw new Error(`El modelo de riesgo no respondió: ${r.error}`);
  const e = r.data;
  const auditoria = auditar(expediente, banco, o.declarado);
  traza.push({ t: new Date().toISOString(), kind: 'tool_result', name: 'auditar', detail: { cuadra: auditoria.cuadra, controles: Object.fromEntries(auditoria.controles.map((c) => [c.id, c.resultado])) } });
  const delModelo = detectarRuido(e, expediente, o.declarado);
  const ORDEN = { alta: 0, media: 1, baja: 2 };
  const ruido = [...delModelo, ...ruidoDeAuditoria(auditoria, delModelo)].sort((a, b) => ORDEN[a.severidad] - ORDEN[b.severidad]);
  traza.push({ t: new Date().toISOString(), kind: 'tool_result', name: 'detectar_ruido', detail: { dudas: ruido.map((x) => x.id) } });

  const c = e.calificacion;
  const base = {
    version: VERSION,
    generado_en: new Date().toISOString(),
    expediente_id: expediente.id,
    pyme: { rut: expediente.pyme.rut, razon_social: o.razonSocial, contacto: o.contacto },
    pedido: { monto: o.declarado.montoSolicitado, plazoMeses: o.declarado.plazoMeses, destino: o.declarado.destinoFondos },
    calificacion: { global: c.global, tramo: c.tramo, semaforo: c.semaforo, pd: c.pd },
    areas: (e.areas as { area: string; puntaje: number | null }[]).map((a) => ({ area: a.area, puntaje: a.puntaje })),
    auditoria,
  } as const;

  if (!ruido.length) {
    const analisis: Analisis = {
      ...base,
      requiereEntrevista: false,
      resumen: `Revisamos ${auditoria.controles.filter((x) => x.resultado === 'cuadra').length} cuadres entre tus fuentes y todos calzan: no hay nada que aclarar.${sinDato(auditoria)} Tu calificación es ${String(c.global ?? '-').replace('.', ',')} de 100 (tramo ${c.tramo ?? '-'}) y tu perfil queda listo para compartir, sin entrevista ni documentos.`,
      guion: null,
      redaccion: null,
    };
    return { analisis, expediente, evaluacion: e, traza };
  }

  const contexto: Contexto = { slug: o.slug, empresa: o.razonSocial, contacto: o.contacto, rubro: o.declarado.rubro, pedido: base.pedido, calificacion: { global: c.global, tramo: c.tramo }, ruido };
  const conGuion = (redaccion: Redaccion, meta: Omit<ResultadoRedaccion, 'redaccion'>): Analisis => ({
    ...base,
    requiereEntrevista: true,
    resumen: redaccion.resumen,
    guion: {
      apertura: redaccion.apertura,
      dudas: ruido.map((x, i) => ({ ...x, ...redaccion.dudas[i], id: x.id })),
      cierre: redaccion.cierre,
    },
    redaccion: meta,
  });
  // La nota ya está: quien espera la pantalla la recibe con el texto de la plantilla mientras Claude escribe.
  o.alCalificar?.({ analisis: conGuion(plantilla(contexto), { source: 'plantilla', modelo: null, ms: 0, avisos: ['provisional: Claude todavía escribe el guion'] }), expediente, evaluacion: e, traza: [...traza] });

  const red = await redactar(contexto, { redactor: o.redactor });
  traza.push({ t: new Date().toISOString(), kind: 'llm', name: 'redactar_guion', detail: { source: red.source, modelo: red.modelo, ms: red.ms, avisos: red.avisos } });
  const { redaccion, ...meta } = red;
  return { analisis: conGuion(redaccion, meta), expediente, evaluacion: e, traza };
}

// ---------- después de la entrevista ----------

/** Cómo quedó cada duda al final de la conversación (y de lo que subió la pyme). Lo decide el código del agente de voz. */
export interface ResultadoDuda {
  id: string;
  estado: 'validada' | 'explicada' | 'abierta';
  resumen: string;
  /** Datos que aportó un documento: el modelo recalcula con ellos (por ejemplo, ventas de una cartola). */
  datos?: Record<string, unknown>;
}

export interface CierreEntrevista {
  estado: string;
  calificacion: { global: number | null; tramo: string | null; semaforo: string | null };
  filtro: { pasa: boolean; motivos: string[] } | null;
  dudas: { id: string; origen: Ruido['origen']; estado: ResultadoDuda['estado'] }[];
  /** Lo que falta subir: dudas abiertas que se cierran con un documento. */
  pendientes: { id: string; documento: string }[];
  /** La auditoría de nuevo: el informe queda listo cuando todo cuadra o quedó aclarado, y no falta nada. */
  auditoria: AuditoriaFinal;
  salidas: unknown;
}

/** Segunda calificación. Las dudas del modelo vuelven a él; las de nuestras reglas solo cambian su estado. */
export async function cerrarEntrevista(r: ResultadoAnalisis, resultados: ResultadoDuda[]): Promise<CierreEntrevista> {
  const dudas = r.analisis.guion?.dudas ?? [];
  const deDuda = (id: string): ResultadoDuda => resultados.find((x) => x.id === id) ?? { id, estado: 'abierta', resumen: 'no se conversó' };
  const respuestas = dudas.filter((d) => d.origen === 'modelo').map((d) => {
    const x = deDuda(d.id);
    return respuestaDesdeEstado(d.id, x.estado, x.resumen, x.datos);
  });
  const s = await aplicarRespuestas(r.evaluacion, respuestas, r.expediente);
  if (!s.ok || !s.data) throw new Error(`El modelo no aplicó las respuestas: ${s.error}`);
  const d = s.data as { estado: string; calificacion?: { global: number | null; tramo: string | null; semaforo: string | null }; filtro?: { pasa: boolean; motivos: string[] }; salidas?: unknown };
  const estados = dudas.map((x) => ({ id: x.id, origen: x.origen, estado: deDuda(x.id).estado }));
  const pendientes = dudas.filter((x) => deDuda(x.id).estado === 'abierta' && x.cierraCon.documento).map((x) => ({ id: x.id, documento: x.cierraCon.documento! }));
  return {
    estado: d.estado,
    calificacion: { global: d.calificacion?.global ?? null, tramo: d.calificacion?.tramo ?? null, semaforo: d.calificacion?.semaforo ?? null },
    filtro: d.filtro ?? null,
    dudas: estados,
    pendientes,
    auditoria: auditarCierre(r.analisis.auditoria, estados, pendientes.length),
    salidas: d.salidas ?? null,
  };
}
