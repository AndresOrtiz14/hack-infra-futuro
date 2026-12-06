// Lo común a todos los adaptadores: el resultado y el trace de shared/CONTRATOS.md,
// el modo (grabado o real) y la llamada con respaldo grabado (D-004).
import { AsyncLocalStorage } from 'node:async_hooks';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export type Fuente = 'fapro' | 'payku' | 'fintoc' | 'croma' | 'elevenlabs' | 'higestio';

/** Resultado de una integración (shared/CONTRATOS.md). `respaldo` dice por qué se usó lo grabado en vez de la API. */
export interface Resultado<T> {
  ok: boolean;
  data?: T;
  error?: string;
  source: string;
  ms: number;
  respaldo?: string;
}

/** Evento de trace (shared/CONTRATOS.md). */
export interface EventoTraza {
  t: string;
  kind: 'tool_call' | 'tool_result' | 'llm' | 'error';
  name: string;
  detail: unknown;
}

/** `apagado`: la fuente no se llama ni se usa lo grabado (una empresa real que no la conectó). */
export type ModoFuente = 'grabado' | 'real' | 'apagado';

/**
 * Modos de una sesión: pisan a MODO_<FUENTE> y USE_MOCKS mientras dura `conModos`. Sirven para una empresa real
 * (apta.higestio.com): solo lo que conectó, en real, sin mezclar con datos de ejemplo. `claude` lo leen el analista
 * y la lectura de documentos.
 */
export interface ModosDeSesion {
  modos: Partial<Record<Fuente | 'claude', ModoFuente>>;
  /** Si la API real falla o faltan claves, no se usa lo grabado: queda como error. */
  sinRespaldo?: boolean;
}

const modosDeSesion = new AsyncLocalStorage<ModosDeSesion>();

/** Corre `hacer` (y todo lo que parta desde ahí, aunque sea async) con los modos de la sesión. */
export function conModos<T>(m: ModosDeSesion, hacer: () => T): T {
  return modosDeSesion.run(m, hacer);
}

export function modosActuales(): ModosDeSesion | undefined {
  return modosDeSesion.getStore();
}

/** `grabado`: todo sale de los archivos. `real`: intenta la API y, si falla, usa lo grabado (salvo `sinRespaldo`). */
export function modo(fuente: Fuente): ModoFuente {
  const deSesion = modosDeSesion.getStore()?.modos[fuente];
  if (deSesion) return deSesion;
  const propio = process.env[`MODO_${fuente.toUpperCase()}`];
  if (propio === 'grabado' || propio === 'real') return propio;
  return process.env.USE_MOCKS === '1' ? 'grabado' : 'real';
}

export function faltan(...variables: string[]): string[] {
  return variables.filter((v) => !process.env[v]);
}

function carpetaGrabados(): string {
  return process.env.GRABADOS_DIR ?? fileURLToPath(new URL('../grabados', import.meta.url));
}

export function leerGrabado<T>(ruta: string): T | undefined {
  const archivo = join(carpetaGrabados(), `${ruta}.json`);
  if (!existsSync(archivo)) return undefined;
  return JSON.parse(readFileSync(archivo, 'utf8')) as T;
}

export function guardarGrabado(ruta: string, data: unknown): void {
  const archivo = join(carpetaGrabados(), `${ruta}.json`);
  mkdirSync(dirname(archivo), { recursive: true });
  writeFileSync(archivo, JSON.stringify(data, null, 2) + '\n');
}

export interface Llamada<T> {
  fuente: Fuente;
  /** Ruta en grabados/ sin `.json` (p. ej. `fapro/76543210-K/socios`), o una función que arma la respuesta simulada. */
  grabado?: string | (() => T);
  /** Variables de entorno que faltan para llamar de verdad. */
  faltan?: string[];
  /** false en acciones con plata: si la API real falla, no se finge que salió bien. */
  respaldoPermitido?: boolean;
  real: () => Promise<T>;
}

export async function llamar<T>(l: Llamada<T>): Promise<Resultado<T>> {
  const t0 = performance.now();
  const ms = () => Math.round(performance.now() - t0);

  const desdeGrabado = (motivo?: string): Resultado<T> => {
    const data = typeof l.grabado === 'function' ? l.grabado() : l.grabado ? leerGrabado<T>(l.grabado) : undefined;
    if (data !== undefined) return { ok: true, data, source: 'mock', ms: ms(), ...(motivo ? { respaldo: motivo } : {}) };
    const sinArchivo = typeof l.grabado === 'string' ? `no hay respuesta grabada en grabados/${l.grabado}.json` : 'no hay respuesta grabada';
    return { ok: false, error: motivo ?? sinArchivo, source: motivo ? l.fuente : 'mock', ms: ms() };
  };

  const m = modo(l.fuente);
  if (m === 'apagado') return { ok: false, error: 'no está conectada', source: l.fuente, ms: ms() };
  if (m === 'grabado') return desdeGrabado();
  const sinRespaldo = l.respaldoPermitido === false || modosDeSesion.getStore()?.sinRespaldo === true;
  if (l.faltan?.length) {
    const motivo = `faltan ${l.faltan.join(', ')}`;
    return sinRespaldo ? { ok: false, error: motivo, source: l.fuente, ms: ms() } : desdeGrabado(motivo);
  }
  try {
    const data = await l.real();
    // Lo de una sesión con modos propios (una empresa real) nunca se graba.
    if (process.env.GRABAR === '1' && typeof l.grabado === 'string' && !modosDeSesion.getStore()) guardarGrabado(l.grabado, data);
    return { ok: true, data, source: l.fuente, ms: ms() };
  } catch (e) {
    const motivo = e instanceof Error ? e.message : String(e);
    return sinRespaldo ? { ok: false, error: motivo, source: l.fuente, ms: ms() } : desdeGrabado(motivo);
  }
}

/** Anota en el trace la llamada y su resultado, sin los datos completos (van resumidos). */
export async function conTraza<T>(
  traza: EventoTraza[],
  nombre: string,
  args: Record<string, unknown>,
  hacer: () => Promise<Resultado<T>>,
  resumir: (data: T) => unknown = () => undefined,
): Promise<Resultado<T>> {
  traza.push({ t: new Date().toISOString(), kind: 'tool_call', name: nombre, detail: args });
  const r = await hacer();
  traza.push({
    t: new Date().toISOString(),
    kind: r.ok ? 'tool_result' : 'error',
    name: nombre,
    detail: r.ok
      ? { source: r.source, ms: r.ms, ...(r.respaldo ? { respaldo: r.respaldo } : {}), resumen: r.data === undefined ? undefined : resumir(r.data) }
      : { source: r.source, ms: r.ms, error: r.error },
  });
  return r;
}

/** `76.543.210-k` → `76543210-K`. No valida el dígito: los RUT de la demo son ficticios. */
export function normalizarRut(rut: string): string {
  const limpio = rut.replace(/[.\s]/g, '').toUpperCase();
  return limpio.includes('-') ? limpio : `${limpio.slice(0, -1)}-${limpio.slice(-1)}`;
}

/** `INVERSIONES DEL SUR LTDA.` → `inversiones-del-sur-ltda`. */
export function slug(texto: string): string {
  return texto.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

/** `AAAA-MM` de una fecha `AAAA-MM-DD…` o de un periodo `AAAAMM`. */
export function mesDe(fecha: string | number): string {
  const s = String(fecha);
  return /^\d{6}$/.test(s) ? `${s.slice(0, 4)}-${s.slice(4, 6)}` : s.slice(0, 7);
}

/** Los `n` meses que terminan en `hasta` (`AAAA-MM`), del más antiguo al más nuevo. */
export function ultimosMeses(hasta: string, n = 12): string[] {
  const [a, m] = hasta.split('-').map(Number);
  return Array.from({ length: n }, (_, i) => {
    const d = new Date(Date.UTC(a, m - 1 - (n - 1 - i), 1));
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
  });
}

/** El mes anterior a `fecha` (`AAAA-MM-DD`), como `AAAA-MM`. */
export function mesAnterior(fecha: string): string {
  return ultimosMeses(fecha.slice(0, 7), 2)[0];
}
