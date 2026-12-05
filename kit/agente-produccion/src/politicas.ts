// La única puerta por la que pasa cualquier acción del agente (agente propio, MCP o webhook).
// Orden fijo: apagado → validación → riesgo/aprobación → idempotencia → ejecución con timeout → auditoría y trace.
// Los límites viven aquí y en cada herramienta, en código: el prompt se puede saltar, un if no.
import { randomUUID } from 'node:crypto';
import { auditar, enmascarar } from './auditoria.ts';
import type { Contexto, Evento, Herramienta, Resultado, Salida } from './herramientas/tipos.ts';

export type Llamada = { herramienta: string; args: unknown; resultado: Resultado; pendiente?: string };
export type Pendiente = { id: string; herramienta: Herramienta; args: unknown; motivo: string; ctx: Contexto; creada: string };
/** Lo que junta una conversación: las llamadas (para evals) y el trace (para la interfaz). */
export type Registro = { llamadas: Llamada[]; trace: Evento[] };

// En memoria para la hackatón. En producción real: tabla en Postgres/Redis (sobrevive reinicios y réplicas).
const pendientes = new Map<string, Pendiente>();
const hechas = new Map<string, Resultado>();

const apagadas = () => new Set((process.env.HERRAMIENTAS_APAGADAS ?? '').split(',').map((s) => s.trim()).filter(Boolean));
const resumen = (v: unknown) => JSON.parse(enmascarar(JSON.stringify(v ?? {}))) as Record<string, unknown>;

export async function ejecutar(h: Herramienta, argsCrudos: unknown, ctx: Contexto, registro?: Registro): Promise<Resultado> {
  const inicio = Date.now();
  registro?.trace.push({ t: new Date().toISOString(), kind: 'tool_call', name: h.nombre, detail: resumen(argsCrudos) });

  const fin = (s: Salida, extra: { pendiente?: string; idempotente?: boolean } = {}): Resultado => {
    const r: Resultado = { ok: !s.error, data: s.data, error: s.error, texto: s.texto,
      source: s.source ?? (ctx.mock ? 'mock' : h.source), ms: Date.now() - inicio };
    auditar({ tipo: 'herramienta', sessionId: ctx.sessionId, herramienta: h.nombre, riesgo: h.riesgo, origen: ctx.origen, mock: ctx.mock,
      aprobadoPor: ctx.aprobadoPor, args: argsCrudos, ok: r.ok, source: r.source, ms: r.ms, texto: r.texto.slice(0, 300), ...extra });
    registro?.llamadas.push({ herramienta: h.nombre, args: argsCrudos, resultado: r, pendiente: extra.pendiente });
    registro?.trace.push({ t: new Date().toISOString(), kind: r.ok ? 'tool_result' : 'error', name: h.nombre,
      detail: { ok: r.ok, source: r.source, ms: r.ms, ...(extra.pendiente ? { pendiente: extra.pendiente } : {}), texto: enmascarar(r.texto.slice(0, 200)) } });
    return r;
  };
  const falla = (mensaje: string): Salida => ({ error: mensaje, texto: mensaje, source: 'politicas' });

  // 1. Interruptor de emergencia: HERRAMIENTAS_APAGADAS=anular_cobro,crear_link_de_pago
  if (apagadas().has(h.nombre)) return fin(falla(`La herramienta ${h.nombre} está desactivada por operación. Ofrece derivar a una persona.`));

  // 2. Validación: el modelo puede mandar cualquier cosa.
  const v = h.inputSchema.safeParse(argsCrudos);
  if (!v.success) {
    const detalle = v.error.issues.map((i) => `${i.path.join('.') || '(raíz)'}: ${i.message}`).join('; ');
    return fin(falla(`Parámetros inválidos para ${h.nombre}: ${detalle}. Corrige y vuelve a intentar.`));
  }
  const args = v.data;

  // 3. Riesgo: lo irreversible y lo que pasa un límite espera a una persona.
  const motivo = h.riesgo === 'irreversible' ? 'acción irreversible' : h.sobreLimite?.(args) ?? null;
  if (motivo && !ctx.aprobadoPor) {
    const id = `apr_${randomUUID().slice(0, 8)}`;
    pendientes.set(id, { id, herramienta: h, args, motivo, ctx, creada: new Date().toISOString() });
    auditar({ tipo: 'aprobacion_pedida', sessionId: ctx.sessionId, id, herramienta: h.nombre, motivo, args });
    return fin({ source: 'politicas', data: { pendiente: id },
      texto: `Requiere aprobación humana (${motivo}). Quedó pendiente con el código ${id}. Dile a la persona que un encargado la aprobará; no la ejecutes por otra vía.` },
      { pendiente: id });
  }

  // 4. Idempotencia: la misma intención no se ejecuta dos veces (los agentes reintentan).
  const llave = h.idempotencia?.(args, ctx);
  if (llave && hechas.has(llave)) {
    const previo = hechas.get(llave)!;
    return fin({ ...previo, texto: `Ya estaba hecho (no se repitió): ${previo.texto}` }, { idempotente: true });
  }

  // 5. Ejecución con tiempo máximo.
  const control = new AbortController();
  const tope = h.timeoutMs ?? 15_000;
  const reloj = setTimeout(() => control.abort(), tope);
  try {
    const s = await Promise.race([
      h.run(args, { ...ctx, signal: control.signal }),
      new Promise<never>((_, no) => control.signal.addEventListener('abort', () => no(new Error(`tardó más de ${tope / 1000} s`)))),
    ]);
    const r = fin(s);
    if (llave && r.ok) hechas.set(llave, r);
    return r;
  } catch (e) {
    const m = `${h.nombre} falló: ${(e as Error).message}. Puedes reintentar una vez o derivar a una persona.`;
    return fin({ error: m, texto: m });
  } finally {
    clearTimeout(reloj);
  }
}

export const listarPendientes = () =>
  [...pendientes.values()].map(({ id, herramienta, args, motivo, ctx, creada }) => ({ id, herramienta: herramienta.nombre, args, motivo, sessionId: ctx.sessionId, creada }));

/** Una persona aprueba (o rechaza) una acción pendiente. Solo se llama desde la ruta de administración. */
export async function resolver(id: string, quien: string, aprobar: boolean): Promise<Resultado> {
  const p = pendientes.get(id);
  if (!p) return { ok: false, error: `No existe la aprobación ${id} (o ya se resolvió).`, texto: `No existe la aprobación ${id} (o ya se resolvió).`, source: 'politicas', ms: 0 };
  pendientes.delete(id);
  auditar({ tipo: 'aprobacion_dada', sessionId: p.ctx.sessionId, id, herramienta: p.herramienta.nombre, quien, aprobar });
  if (!aprobar) return { ok: true, texto: `Rechazada por ${quien}.`, source: 'politicas', ms: 0 };
  return ejecutar(p.herramienta, p.args, { ...p.ctx, origen: 'humano', aprobadoPor: quien });
}
