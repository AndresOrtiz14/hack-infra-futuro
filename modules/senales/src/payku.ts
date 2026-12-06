// Payku: los cobros de la pyme (señales) y el cobro por aclarar dudas (PayIn), en sandbox.
// Payku no deja crear cobros con fecha pasada, así que la historia de 12 meses de la demo
// sale siempre de grabados/ (`historialCobros`). `listarCobros` lee la cuenta sandbox de verdad.
// Muchos errores vienen con HTTP 200 y `status: "failed"`.
import { createHmac } from 'node:crypto';
import { faltan, leerGrabado, llamar, mesDe, modo, normalizarRut, ultimosMeses } from './base.ts';
import type { Resultado } from './base.ts';
import { pedirJson } from './http.ts';

export interface CobroPayku {
  id: string;
  status: string;
  created_at: string;
  email: string;
  amount: number;
  order: string;
  subject: string;
  payment?: Record<string, unknown> | null;
  nullify?: { status: string | null } | null;
  gateway_response?: { status?: string; message?: string } | null;
}

const base = () => process.env.PAYKU_BASE_URL ?? 'https://des.payku.cl/api';
const auth = () => ({ Authorization: `Bearer ${process.env.PAYKU_TOKEN_PUBLICO}` });

/** Firma `Sign` (HMAC-SHA256 con el token privado). Solo la piden suscripciones, anulaciones, mall y pagos a terceros. */
export function firmaPayku(ruta: string, body: Record<string, unknown>, privado: string): string {
  const planos = Object.keys(body).sort()
    .filter((k) => body[k] === null || typeof body[k] !== 'object')
    .map((k) => [k, String(body[k])] as [string, string]);
  return createHmac('sha256', privado).update(encodeURIComponent(ruta) + '&' + new URLSearchParams(planos).toString()).digest('hex');
}

export function sinRegistros(json: any): boolean {
  return json?.status === 'failed' && /no records/i.test(String(json.message_error ?? json.message ?? ''));
}

function revisar(json: any, que: string): any {
  if (json?.status === 'failed' || json?.status === 'error') {
    throw new Error(`Payku ${que}: ${JSON.stringify(json.message_error ?? json.message ?? json.status).slice(0, 160)}`);
  }
  return json;
}

/** La historia de cobros de la demo (12 meses). Siempre grabada: es ficticia por regla de Payku. */
export async function historialCobros(rut: string): Promise<Resultado<CobroPayku[]>> {
  // Una empresa real sin Payku conectado (modos de sesión): nada, ni lo grabado.
  if (modo('payku') === 'apagado') return { ok: false, error: 'no está conectada', source: 'payku', ms: 0 };
  const t0 = performance.now();
  const ruta = `payku/${normalizarRut(rut)}/cobros`;
  const data = leerGrabado<CobroPayku[]>(ruta);
  const ms = Math.round(performance.now() - t0);
  return data ? { ok: true, data, source: 'mock', ms } : { ok: false, error: `no hay respuesta grabada en grabados/${ruta}.json`, source: 'mock', ms };
}

/** Cobros exitosos de la cuenta sandbox entre dos fechas (`AAAA-MM-DD`). Pide de a 4.000 por página. */
export async function listarCobros(rut: string, desde: string, hasta: string): Promise<Resultado<CobroPayku[]>> {
  const r = await llamar<CobroPayku[]>({
    fuente: 'payku',
    grabado: `payku/${normalizarRut(rut)}/cobros`,
    faltan: faltan('PAYKU_TOKEN_PUBLICO'),
    real: async () => {
      const todos: CobroPayku[] = [];
      for (let pagina = 1; pagina <= 25; pagina++) {
        const params = new URLSearchParams({ date_init: desde, date_end: hasta, success: 'true', page: String(pagina), per_page: '4000' });
        const { json } = await pedirJson(`${base()}/transaction?${params}`, { headers: auth(), quien: 'Payku' });
        // Sin cobros en el rango, Payku responde status "failed" con "there are no records": no es un error.
        if (sinRegistros(json)) break;
        const lote: CobroPayku[] = revisar(json, 'listar')?.transaction ?? json?.data ?? [];
        todos.push(...lote);
        if (lote.length < 4000) break;
      }
      return todos;
    },
  });
  if (r.ok && r.data) r.data = r.data.filter((c) => c.created_at.slice(0, 10) >= desde && c.created_at.slice(0, 10) <= hasta);
  return r;
}

export interface CobroCreado {
  id: string;
  url: string | null;
  status: string;
  simulado?: boolean;
}

/**
 * Crea el cobro (PayIn) y devuelve la URL de pago de Payku. Si la API real falla, falla:
 * con plata no se finge que salió bien. En modo grabado devuelve un cobro simulado y lo dice.
 */
export function crearCobro(p: { orden: string; asunto: string; monto: number; email: string; urlRetorno?: string; urlAviso?: string }): Promise<Resultado<CobroCreado>> {
  return llamar<CobroCreado>({
    fuente: 'payku',
    respaldoPermitido: false,
    faltan: faltan('PAYKU_TOKEN_PUBLICO'),
    grabado: () => ({ id: `demo_${p.orden}`, url: null, status: 'register', simulado: true }),
    real: async () => {
      const body = {
        email: p.email, order: p.orden, subject: p.asunto, amount: p.monto, currency: 'CLP', payment: 99,
        // Sin PAYKU_URL_RETORNO, vuelve a /pago-listo del sitio publicado (URL_PUBLICA), que lleva a la orientación.
        urlreturn: p.urlRetorno ?? process.env.PAYKU_URL_RETORNO ?? `${(process.env.URL_PUBLICA || 'http://localhost:5173').replace(/\/+$/, '')}/pago-listo`,
        ...((p.urlAviso ?? process.env.PAYKU_URL_AVISO) ? { urlnotify: p.urlAviso ?? process.env.PAYKU_URL_AVISO } : {}),
      };
      const { json } = await pedirJson(`${base()}/transaction`, { method: 'POST', headers: auth(), body, quien: 'Payku' });
      const t = revisar(json, 'crear cobro');
      if (!t?.id || !t?.url) throw new Error('Payku crear cobro: no devolvió id y url');
      return { id: String(t.id), url: String(t.url), status: String(t.status ?? 'register') };
    },
  });
}

/** Estado de un cobro (`register`, `pending`, `success`, `failed`…). */
export function estadoCobro(id: string): Promise<Resultado<{ id: string; status: string; simulado?: boolean }>> {
  return llamar({
    fuente: 'payku',
    respaldoPermitido: false,
    faltan: faltan('PAYKU_TOKEN_PUBLICO'),
    grabado: () => ({ id, status: 'success', simulado: true }),
    real: async () => {
      const { json } = await pedirJson(`${base()}/transaction/${encodeURIComponent(id)}`, { headers: auth(), quien: 'Payku' });
      const t = revisar(json, 'estado');
      return { id: String(t.id ?? id), status: String(t.status) };
    },
  });
}

// ---------- Señales para `riesgo` (contrato `cobros`) ----------

export interface SenalesCobros {
  ventasMes: number[];
  tasaAnulacion: number;
  pctRecurrentes: number;
  concentracionTop1: number;
  detalle: { meses: string[]; cobros: number; anulados: number; clientes: number; clientesRecurrentes: number };
}

// Payku marca la anulación en `nullify.status` con `complete` (ver docs/referencias de Payku, status_nullify).
const anulado = (c: CobroPayku) => c.nullify?.status === 'complete' || c.status === 'nullified';
const redondear = (x: number) => Math.round(x * 10_000) / 10_000;

/**
 * - `ventasMes`: 12 montos (CLP con IVA) que terminan en `hasta` (`AAAA-MM`), sin anulados.
 * - `tasaAnulacion`: cobros anulados / cobros exitosos.
 * - `pctRecurrentes`: parte de la plata que viene de clientes que pagaron en 3 meses distintos o más.
 * - `concentracionTop1`: parte de la plata que viene del cliente que más paga.
 * Las dos últimas son definiciones nuestras: si Marco las define distinto, se cambian aquí.
 */
export function senalesDeCobros(cobros: CobroPayku[], hasta: string): SenalesCobros {
  const meses = ultimosMeses(hasta, 12);
  const enRango = cobros.filter((c) => c.status === 'success' || c.status === 'nullified').filter((c) => meses.includes(mesDe(c.created_at)));
  const validos = enRango.filter((c) => !anulado(c));
  const ventasMes = meses.map((m) => validos.filter((c) => mesDe(c.created_at) === m).reduce((s, c) => s + c.amount, 0));
  const total = ventasMes.reduce((s, x) => s + x, 0);

  const porCliente = new Map<string, { monto: number; meses: Set<string> }>();
  for (const c of validos) {
    const k = c.email.toLowerCase();
    const x = porCliente.get(k) ?? { monto: 0, meses: new Set<string>() };
    x.monto += c.amount;
    x.meses.add(mesDe(c.created_at));
    porCliente.set(k, x);
  }
  const recurrentes = [...porCliente.values()].filter((x) => x.meses.size >= 3);
  const top1 = Math.max(0, ...[...porCliente.values()].map((x) => x.monto));

  return {
    ventasMes,
    tasaAnulacion: enRango.length ? redondear(enRango.filter(anulado).length / enRango.length) : 0,
    pctRecurrentes: total ? redondear(recurrentes.reduce((s, x) => s + x.monto, 0) / total) : 0,
    concentracionTop1: total ? redondear(top1 / total) : 0,
    detalle: { meses, cobros: validos.length, anulados: enRango.length - validos.length, clientes: porCliente.size, clientesRecurrentes: recurrentes.length },
  };
}
