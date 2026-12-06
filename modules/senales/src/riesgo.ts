// El modelo de riesgo de Marco, llamado desde aquí. Corre en Python (`riesgo/puente.py`) y recibe el
// expediente que arma `armarExpediente`. No usa la red: todo lo que necesita va en el expediente.
import { spawn } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Resultado } from './base.ts';
import type { ExpedienteRiesgo } from './expediente.ts';

const PUENTE = join(dirname(fileURLToPath(import.meta.url)), '..', 'riesgo', 'puente.py');

/** Lo que más se usa de la evaluación. El resto viene tal cual del modelo. */
export interface EvaluacionRiesgo {
  version_modelo: string;
  expediente_id: string;
  calificacion: { global: number | null; pd: number | null; tramo: string | null; semaforo: string | null; motivos: string[]; [otro: string]: unknown };
  areas: Record<string, unknown>[];
  disparadores: { id: string; activo: boolean; [otro: string]: unknown }[];
  faltantes: { id: string; pregunta_objetivo?: string; prioridad?: number; [otro: string]: unknown }[];
  requiere_entrevista: boolean;
  [otro: string]: unknown;
}

/** Cómo cierra el modelo cada duda después de la entrevista. */
export type EstadoRespuesta = 'explicada' | 'contradicha' | 'sin_respuesta' | 'dato_aportado';
export interface RespuestaRiesgo {
  id: string;
  estado: EstadoRespuesta;
  resumen: string;
  /** Solo con `dato_aportado`: el dato nuevo, que hace recalcular las variables. */
  datos?: Record<string, unknown>;
}

/** Los tres estados de la pantalla (validada, explicada, abierta) en el idioma del modelo. */
export function respuestaDesdeEstado(id: string, estado: 'validada' | 'explicada' | 'abierta', resumen: string, datos?: Record<string, unknown>): RespuestaRiesgo {
  const e: EstadoRespuesta = estado === 'validada' ? 'dato_aportado' : estado === 'explicada' ? 'explicada' : 'sin_respuesta';
  return { id, estado: e, resumen, ...(e === 'dato_aportado' && datos ? { datos } : {}) };
}

function correr<T>(pedido: Record<string, unknown>, timeoutMs = 60_000): Promise<Resultado<T>> {
  const inicio = Date.now();
  return new Promise((listo) => {
    const py = spawn(process.env.PYTHON ?? 'python3', ['-I', PUENTE], { stdio: ['pipe', 'pipe', 'pipe'] });
    let salida = '';
    let errores = '';
    const reloj = setTimeout(() => py.kill('SIGKILL'), timeoutMs);
    py.stdout.on('data', (b) => (salida += b));
    py.stderr.on('data', (b) => (errores += b));
    py.on('error', (e) => {
      clearTimeout(reloj);
      listo({ ok: false, error: `no se pudo correr Python: ${e.message}`, source: 'riesgo', ms: Date.now() - inicio });
    });
    py.on('close', (codigo) => {
      clearTimeout(reloj);
      const ms = Date.now() - inicio;
      try {
        const r = JSON.parse(salida) as { ok: boolean; data?: T; error?: string };
        listo(r.ok ? { ok: true, data: r.data, source: 'riesgo', ms } : { ok: false, error: r.error, source: 'riesgo', ms });
      } catch {
        listo({ ok: false, error: `el modelo terminó con código ${codigo}: ${(errores || salida).trim().slice(-500)}`, source: 'riesgo', ms });
      }
    });
    py.stdin.end(JSON.stringify(pedido));
  });
}

/** Primera calificación, disparadores y las dudas para el agente (`faltantes`). */
export function evaluar(expediente: ExpedienteRiesgo): Promise<Resultado<EvaluacionRiesgo>> {
  return correr({ accion: 'evaluar', expediente });
}

/** Segunda calificación con lo que respondió la pyme. Con el expediente, recalcula si hay datos aportados. */
export function aplicarRespuestas(evaluacion: EvaluacionRiesgo, respuestas: RespuestaRiesgo[], expediente: ExpedienteRiesgo): Promise<Resultado<Record<string, unknown>>> {
  return correr({ accion: 'aplicar', evaluacion, respuestas, expediente });
}

/** Lo que el agente de voz necesita de cada duda: qué preguntar y con qué dato a la vista. */
export interface DudaParaElAgente {
  id: string;
  area: string;
  severidad: string;
  pregunta: string;
  evidencia: string;
  fuente: string;
}

export function dudasParaElAgente(e: EvaluacionRiesgo): DudaParaElAgente[] {
  return e.faltantes
    .filter((f) => f.estado === undefined || f.estado === 'abierta')
    .map((f) => {
      const ev = (f.evidencia ?? {}) as { fuente?: string; valor?: string; referencia?: string };
      return {
        id: f.id,
        area: String(f.area ?? ''),
        severidad: String(f.severidad ?? ''),
        pregunta: f.pregunta_objetivo ?? '',
        evidencia: [ev.valor, ev.referencia].filter(Boolean).join(' · '),
        fuente: ev.fuente ?? '',
      };
    });
}
