// El lado del banco de Apta: la pyme decide qué fuentes comparte y un banco (con su correo de empresa y el código
// de la demo) ve fichas anónimas de las que compartieron. El nombre y el RUT salen solo si la pyme acepta la
// solicitud de ESA institución. Todo en memoria (un solo proceso), como las sesiones. Contrato: contrato-banco.md.
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { armarInforme } from './informe.ts';
import type { Informe } from './informe.ts';
import { ID_VALIDO, buscarSesion, todasLasSesiones } from './sesiones.ts';
import type { Sesion } from './sesiones.ts';
import { manejarCartera } from './banco-cartera.ts';

type Fuente = 'FA' | 'VENTAS' | 'CR';
const FUENTES: Fuente[] = ['FA', 'VENTAS', 'CR'];
type EstadoSolicitud = 'pedido' | 'aceptado' | 'rechazado';

interface Solicitud {
  id: string;
  institucion: string;
  estado: EstadoSolicitud;
  pedida: string;
}

interface Compartir {
  idAnonimo: string;
  compartido: boolean;
  fuentes: Fuente[];
  desde: string | null;
  solicitudes: Solicitud[];
}

const estados = new Map<string, Compartir>(); // por id de sesión
const tokens = new Map<string, { institucion: string; expira: number }>();
const DURACION_TOKEN = 12 * 60 * 60 * 1000;
const CORREO_PERSONAL = new Set(['gmail.com', 'googlemail.com', 'hotmail.com', 'hotmail.cl', 'outlook.com', 'outlook.cl', 'yahoo.com', 'yahoo.es', 'yahoo.cl', 'live.com', 'live.cl', 'icloud.com', 'me.com']);

const hex = (bytes: number) => randomBytes(bytes).toString('hex');

function json(res: ServerResponse, status: number, cuerpo: unknown): void {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }).end(JSON.stringify(cuerpo));
}

async function leer(req: IncomingMessage): Promise<Record<string, unknown>> {
  let crudo = '';
  for await (const c of req) {
    crudo += c;
    if (crudo.length > 50_000) throw new Error('cuerpo muy grande');
  }
  if (!crudo) return {};
  const v = JSON.parse(crudo);
  return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
}

/** Qué fuentes conectó la sesión. Croma (las sanciones de los socios) corre en toda empresa real con algo conectado. */
function conectadas(s: Sesion): Fuente[] {
  const real = s.caso.real;
  if (!real) return [];
  const f: Fuente[] = [];
  if (real.fapro) f.push('FA');
  if (real.higestio) f.push('VENTAS');
  if (f.length) f.push('CR');
  return FUENTES.filter((x) => f.includes(x));
}

function estadoDe(s: Sesion): Compartir {
  let e = estados.get(s.id);
  if (!e) {
    let id = '';
    do id = `PY-${randomBytes(3).toString('hex').toUpperCase()}`;
    while ([...estados.values()].some((x) => x.idAnonimo === id));
    e = { idAnonimo: id, compartido: false, fuentes: [], desde: null, solicitudes: [] };
    estados.set(s.id, e);
  }
  return e;
}

const vistaEstado = (s: Sesion) => {
  const e = estadoDe(s);
  return {
    compartido: e.compartido,
    fuentes: e.compartido ? e.fuentes : [],
    fuentesConectadas: conectadas(s),
    idAnonimo: e.idAnonimo,
    desde: e.desde,
    solicitudes: e.solicitudes.map((q) => ({ id: q.id, institucion: q.institucion, estado: q.estado, pedida: q.pedida })),
  };
};

/** La sesión que comparte y tiene ese id anónimo, o null (existe o no, el banco no lo distingue). */
function sesionCompartida(idAnonimo: string): { s: Sesion; e: Compartir } | null {
  for (const s of todasLasSesiones()) {
    const e = estados.get(s.id);
    if (e && e.compartido && e.idAnonimo === idAnonimo) return { s, e };
  }
  return null;
}

const sinAcentos = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
const RUT = /\b\d{1,2}\.?\d{3}\.?\d{3}-[\dkK]\b/g;
const escapar = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Un texto sin RUT ni el nombre de la empresa, para lo que sale antes de que la pyme acepte. */
function anonimo(s: Sesion, texto: string): string {
  let t = texto.replace(RUT, '(RUT oculto)');
  const nombres = [s.caso.empresa, s.caso.real?.declarado.empresaNombre, s.caso.real?.higestio?.negocio, s.caso.nombre].filter((n): n is string => Boolean(n && n.trim().length >= 3));
  for (const n of nombres) t = t.replace(new RegExp(escapar(n), 'gi'), 'la empresa');
  return t;
}

const NOMBRE_SERIE: Record<string, { fuente: Fuente; nombre: string }> = {
  'SII vía Fapro': { fuente: 'FA', nombre: 'SII (Fapro)' },
  'Sistema de ventas (ERP)': { fuente: 'VENTAS', nombre: 'Ventas (HiGestio)' },
};

/** Las series de ventas de las fuentes compartidas, nada más. */
function seriesCompartidas(inf: Informe, e: Compartir) {
  const out: { fuente: Fuente; nombre: string; promedioMes: number; meses: string[]; valores: number[] }[] = [];
  for (const x of inf.ventas.series) {
    const m = NOMBRE_SERIE[x.fuente];
    if (!m || !e.fuentes.includes(m.fuente)) continue;
    out.push({ fuente: m.fuente, nombre: m.nombre, promedioMes: x.promedio, meses: inf.ventas.meses, valores: x.porMes });
  }
  return out;
}

const solicitudDe = (e: Compartir, institucion: string) => e.solicitudes.find((q) => q.institucion === institucion) ?? null;

async function filaDe(s: Sesion, e: Compartir, institucion: string) {
  const d = s.caso.real?.declarado;
  let ventasMes: number | null = null;
  try {
    const series = seriesCompartidas(await armarInforme(s), e);
    ventasMes = (series.find((x) => x.fuente === 'FA') ?? series[0])?.promedioMes ?? null;
  } catch {
    ventasMes = null;
  }
  return {
    id: e.idAnonimo,
    rubro: d?.rubro ?? null,
    region: d?.region ?? null,
    ventasMes,
    pide: { monto: s.caso.pedido.monto, plazoMeses: s.caso.pedido.plazoMeses },
    dudasAbiertas: s.dudas.filter((x) => x.estado === 'abierta').length,
    solicitud: solicitudDe(e, institucion)?.estado ?? null,
  };
}

/** Las dudas de "fuente no conectada" (T12 del modelo) traen texto interno ("fallida (sin motivo)"): al banco se le dice en simple qué falta. */
const FUENTE_T12: Record<string, string> = {
  ERP: 'su sistema de ventas', FA: 'el SII', CR: 'los registros públicos (Croma)', PK: 'Payku', BA: 'su banco', 'PK+BA': 'Payku ni su banco', cobros: 'Payku ni su banco',
};
function resumenDuda(id: string): string | null {
  const m = /^T12-(.+)$/.exec(id);
  if (!m) return null;
  return `No conectó ${FUENTE_T12[m[1]] ?? m[1]} para esta revisión.`;
}

async function fichaDe(s: Sesion, e: Compartir, institucion: string) {
  const inf = await armarInforme(s);
  const d = s.caso.real?.declarado;
  const cal = inf.calificacion ? (inf.calificacion.final && inf.calificacion.final.global != null ? inf.calificacion.final : inf.calificacion.inicial) : null;
  const q = solicitudDe(e, institucion);
  const identidad = q?.estado === 'aceptado' && d
    ? { razonSocial: d.empresaNombre || null, rut: d.empresaRut || null, contacto: d.nombre || null, correo: d.correo }
    : null;
  return {
    id: e.idAnonimo,
    rubro: d?.rubro ?? null,
    region: d?.region ?? null,
    generado: inf.generado,
    pide: { monto: s.caso.pedido.monto, plazoMeses: s.caso.pedido.plazoMeses, paraQue: anonimo(s, d?.paraQue ?? s.caso.pedido.para) },
    // Sin puntaje global todavía (por ejemplo, el modelo no alcanzó a calificar) no se muestra un 0: va null.
    calificacion: cal && cal.global != null ? { global: cal.global, tramo: cal.tramo, semaforo: cal.semaforo } : null,
    areas: (inf.calificacion?.areas ?? []).filter((a) => a.puntaje != null).map((a) => ({ area: a.area, puntaje: a.puntaje })),
    ventas: seriesCompartidas(inf, e),
    dudas: inf.dudas.map((x) => ({ id: x.id, titulo: anonimo(s, x.titulo), estado: x.estado, resumen: resumenDuda(x.id) ?? anonimo(s, x.loQueDijo ?? x.conQue ?? x.queNoCalza) })),
    fuentesCompartidas: e.fuentes,
    fuentesNoCompartidas: conectadas(s).filter((f) => !e.fuentes.includes(f)),
    solicitud: q?.estado ?? null,
    identidad,
  };
}

function iguales(a: string, b: string): boolean {
  return timingSafeEqual(createHash('sha256').update(a).digest(), createHash('sha256').update(b).digest());
}

/** El token del header, si es de una institución con sesión vigente. */
function institucionDe(req: IncomingMessage): string | null {
  const m = /^Bearer\s+(\S+)$/i.exec(String(req.headers.authorization ?? '').trim());
  const t = m ? tokens.get(m[1]) : undefined;
  if (!t) return null;
  if (t.expira < Date.now()) {
    tokens.delete(m![1]);
    return null;
  }
  return t.institucion;
}

async function entrar(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const codigo = process.env.BANCO_CODIGO_DEMO;
  if (!codigo) return json(res, 503, { error: 'El acceso para bancos no está activado en este servidor.' });
  const b = await leer(req).catch(() => ({}) as Record<string, unknown>);
  const correo = typeof b.correo === 'string' ? b.correo.trim().toLowerCase() : '';
  const m = /^[^\s@]{1,64}@([^\s@]{1,190}\.[a-z]{2,})$/.exec(correo);
  if (!m) return json(res, 400, { error: 'Escribe tu correo de la institución.' });
  if (CORREO_PERSONAL.has(m[1])) return json(res, 400, { error: 'Entra con tu correo de la institución, no con uno personal.' });
  if (typeof b.codigo !== 'string' || !iguales(b.codigo.trim(), codigo)) return json(res, 403, { error: 'Ese código no es correcto.' });
  const token = randomBytes(24).toString('hex');
  tokens.set(token, { institucion: m[1], expira: Date.now() + DURACION_TOKEN });
  json(res, 201, { token, institucion: m[1] });
}

/**
 * Atiende las rutas de compartir (pyme) y las del banco. Devuelve true si la ruta era suya; si no, el servidor sigue
 * con las suyas.
 */
export async function manejarBanco(req: IncomingMessage, res: ServerResponse, url: URL): Promise<boolean> {
  const ruta = url.pathname;
  const metodo = req.method ?? 'GET';

  const mSesion = /^\/api\/sesion\/([^/]+)\/(compartir|solicitudes\/([^/]+))$/.exec(ruta);
  if (mSesion) {
    const s = ID_VALIDO.test(mSesion[1]) ? buscarSesion(mSesion[1]) : null;
    if (mSesion[3] === undefined) {
      if (!['GET', 'PUT', 'DELETE'].includes(metodo)) return false;
      if (!s) return json(res, 404, { error: 'No existe esa sesión.' }), true;
      if (metodo === 'GET') return json(res, 200, vistaEstado(s)), true;
      const e = estadoDe(s);
      if (metodo === 'DELETE') {
        e.compartido = false;
        e.fuentes = [];
        return json(res, 200, vistaEstado(s)), true;
      }
      const b = await leer(req).catch(() => null);
      if (!b || b.acepta !== true) return json(res, 400, { error: 'Para compartir tienes que aceptar.' }), true;
      if (!Array.isArray(b.fuentes) || !b.fuentes.length) return json(res, 400, { error: 'Elige al menos una fuente para compartir.' }), true;
      const conectado = conectadas(s);
      if (!conectado.length) return json(res, 409, { error: 'Conecta tu SII o tu sistema de ventas antes de compartir.' }), true;
      const pedidas = [...new Set(b.fuentes)] as unknown[];
      if (!pedidas.every((f): f is Fuente => typeof f === 'string' && (conectado as string[]).includes(f))) {
        return json(res, 400, { error: 'Solo puedes compartir las fuentes que conectaste.' }), true;
      }
      e.fuentes = FUENTES.filter((f) => pedidas.includes(f));
      if (!e.compartido) e.desde = new Date().toISOString();
      e.compartido = true;
      return json(res, 200, vistaEstado(s)), true;
    }
    if (metodo !== 'POST') return false;
    if (!s) return json(res, 404, { error: 'No existe esa sesión.' }), true;
    const q = estadoDe(s).solicitudes.find((x) => x.id === mSesion[3]);
    if (!q) return json(res, 404, { error: 'No existe esa solicitud.' }), true;
    const b = await leer(req).catch(() => ({}) as Record<string, unknown>);
    if (b.respuesta !== 'aceptar' && b.respuesta !== 'rechazar') return json(res, 400, { error: 'La respuesta tiene que ser aceptar o rechazar.' }), true;
    q.estado = b.respuesta === 'aceptar' ? 'aceptado' : 'rechazado';
    return json(res, 200, vistaEstado(s)), true;
  }

  if (!ruta.startsWith('/api/banco/')) return false;

  if (metodo === 'POST' && ruta === '/api/banco/entrar') return await entrar(req, res), true;

  const institucion = institucionDe(req);
  if (!institucion) return json(res, 401, { error: 'Entra con tu correo de la institución.' }), true;

  if (ruta.startsWith('/api/banco/cartera') && manejarCartera(req, res, ruta)) return true; // el panel del Banco Simulado (banco-cartera.ts)

  if (metodo === 'GET' && ruta === '/api/banco/pymes') {
    const rubro = sinAcentos(url.searchParams.get('rubro') ?? '');
    const region = sinAcentos(url.searchParams.get('region') ?? '');
    const tope = Number(url.searchParams.get('montoMax'));
    const hayTope = (url.searchParams.get('montoMax') ?? '') !== '' && Number.isFinite(tope);
    const filas = [];
    for (const s of todasLasSesiones()) {
      const e = estados.get(s.id);
      if (!e?.compartido) continue;
      const d = s.caso.real?.declarado;
      if (rubro && sinAcentos(d?.rubro ?? '') !== rubro) continue;
      if (region && sinAcentos(d?.region ?? '') !== region) continue;
      if (hayTope && s.caso.pedido.monto > tope) continue;
      filas.push(await filaDe(s, e, institucion));
    }
    return json(res, 200, { pymes: filas }), true;
  }

  const mPyme = /^\/api\/banco\/pymes\/(PY-[0-9A-F]{6})(\/avanzar)?$/.exec(ruta);
  if (mPyme) {
    const r = sesionCompartida(mPyme[1]);
    if (!mPyme[2] && metodo === 'GET') {
      if (!r) return json(res, 404, { error: 'No existe esa pyme.' }), true;
      try {
        return json(res, 200, await fichaDe(r.s, r.e, institucion)), true;
      } catch {
        return json(res, 502, { error: 'No se pudo armar la ficha ahora. Intenta de nuevo.' }), true;
      }
    }
    if (mPyme[2] && metodo === 'POST') {
      if (!r) return json(res, 404, { error: 'No existe esa pyme.' }), true;
      const ya = solicitudDe(r.e, institucion);
      if (ya) return json(res, 200, { solicitud: ya.estado }), true;
      r.e.solicitudes.push({ id: `q_${hex(4)}`, institucion, estado: 'pedido', pedida: new Date().toISOString() });
      return json(res, 201, { solicitud: 'pedido' }), true;
    }
  }

  return json(res, 404, { error: 'No existe esa ruta.' }), true;
}

/** Solo para las pruebas. */
export function olvidarBanco(): void {
  estados.clear();
  tokens.clear();
}
