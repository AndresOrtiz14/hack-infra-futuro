// Conectar las fuentes de una empresa real (contrato con el front, 06-12).
//   HiGestio: "su subdominio y un código" (Danilo). El código se compara con HIGESTIO_CODIGOS ("sub:codigo,…") y
//     recién ahí se llama a HiGestio con la llave de financiamiento, que nunca sale del servidor.
//   Fapro: si la empresa ya está en la cartera de Fapro, se usan sus datos del SII solo si se prueba que es suya:
//     el mismo RUT que trae su negocio de HiGestio, o su código en FAPRO_CODIGOS ("rut:codigo,…"). Si no está,
//     se devuelve la página de enrolamiento de Fapro (FAPRO_ENROLAMIENTO_URL), donde la empresa pone su clave del
//     SII y firma el mandato: Apta nunca ve la clave.
// Los códigos los pone Danilo en el entorno de Dokploy; nunca van en el código ni en el chat.
import { createHash, timingSafeEqual } from 'node:crypto';
import { conModos, fapro, higestio, mesAnterior, normalizarRut } from '../../senales/src/index.ts';
import { rutValido } from './caso-real.ts';
import { anotar, reiniciar } from './sesiones.ts';
import type { Sesion } from './sesiones.ts';

export class ErrorConexion extends Error {
  status: number;
  extra: Record<string, unknown>;
  constructor(status: number, mensaje: string, extra: Record<string, unknown> = {}) {
    super(mensaje);
    this.status = status;
    this.extra = extra;
  }
}

/** "a:1,b:2" → Map { a → 1, b → 2 }. La clave pasa por `clave` (minúsculas, RUT normalizado). */
function mapa(variable: string, clave: (k: string) => string): Map<string, string> {
  const m = new Map<string, string>();
  for (const par of (process.env[variable] ?? '').split(',')) {
    const i = par.lastIndexOf(':');
    if (i <= 0) continue;
    const k = par.slice(0, i).trim();
    const v = par.slice(i + 1).trim();
    if (k && v) m.set(clave(k), v);
  }
  return m;
}

const huella = (t: string) => createHash('sha256').update(t).digest();
/** Compara sin filtrar por el tiempo cuánto del código calzó. */
function codigoCalza(esperado: string | undefined, dado: string): boolean {
  if (!esperado || !dado) return false;
  return timingSafeEqual(huella(esperado), huella(dado));
}

// Intentos fallidos por negocio o empresa: 8 en 15 minutos y se bloquea hasta que pasen.
const VENTANA_MS = 15 * 60_000;
const MAX_FALLOS = 8;
const fallos = new Map<string, { n: number; desde: number }>();
function bloqueado(clave: string): boolean {
  const f = fallos.get(clave);
  if (!f) return false;
  if (Date.now() - f.desde > VENTANA_MS) {
    fallos.delete(clave);
    return false;
  }
  return f.n >= MAX_FALLOS;
}
function fallo(clave: string): void {
  const f = fallos.get(clave);
  if (!f || Date.now() - f.desde > VENTANA_MS) fallos.set(clave, { n: 1, desde: Date.now() });
  else f.n += 1;
}

/** Solo para las pruebas. */
export function olvidarIntentos(): void {
  fallos.clear();
}

function exigirReal(s: Sesion): NonNullable<Sesion['caso']['real']> {
  if (!s.caso.real) throw new ErrorConexion(409, 'Esto es para una empresa real: la sesión de ejemplo no se conecta.');
  return s.caso.real;
}

const SOLO_REAL = { sinRespaldo: true } as const;
const prom = (xs: number[]) => (xs.length ? Math.round(xs.reduce((a, x) => a + x, 0) / xs.length) : 0);

export async function conectarHigestio(s: Sesion, b: Record<string, unknown>) {
  const real = exigirReal(s);
  const sub = String(b.subdominio ?? '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\.higestio\.com.*$/, '');
  if (!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(sub)) throw new ErrorConexion(400, 'Escribe el subdominio de tu negocio en HiGestio, por ejemplo "minimarketsanpedro".');
  const codigo = String(b.codigo ?? '').trim();
  if (!codigo) throw new ErrorConexion(400, 'Falta el código de conexión.');
  const clave = `higestio:${sub}`;
  if (bloqueado(clave)) throw new ErrorConexion(429, 'Demasiados intentos con ese negocio. Espera unos minutos y vuelve a probar.');
  const codigos = mapa('HIGESTIO_CODIGOS', (k) => k.toLowerCase());
  if (!codigos.size) throw new ErrorConexion(503, 'La conexión con HiGestio todavía no está configurada en el servidor.');
  if (!codigoCalza(codigos.get(sub), codigo)) {
    fallo(clave);
    anotar(s, { kind: 'error', name: 'conectar_higestio', detail: { subdominio: sub, error: 'código que no calza' } });
    throw new ErrorConexion(403, 'Ese código no calza con ese negocio.');
  }

  const r = await conModos({ modos: { higestio: 'real' }, ...SOLO_REAL }, () => higestio.ventasDelNegocio(sub));
  anotar(s, { kind: r.ok ? 'tool_result' : 'error', name: 'conectar_higestio', detail: { subdominio: sub, source: r.source, ms: r.ms, ...(r.ok ? { meses: r.data?.meses.length } : { error: r.error }) } });
  if (!r.ok || !r.data) {
    const e = r.error ?? '';
    if (/^faltan/.test(e)) throw new ErrorConexion(503, 'La llave de HiGestio todavía no está configurada en el servidor.');
    if (/respondió 404/.test(e)) throw new ErrorConexion(404, 'No hay un negocio con ese subdominio en HiGestio.');
    if (/respondió 403/.test(e)) throw new ErrorConexion(403, 'Ese negocio todavía no da permiso para compartir sus ventas con Apta.');
    if (/respondió 503/.test(e)) throw new ErrorConexion(503, 'HiGestio tiene apagada la lectura para financiamiento.');
    throw new ErrorConexion(502, `HiGestio no respondió: ${e}`);
  }
  const v = r.data;
  real.higestio = { subdominio: sub, negocio: v.negocio.nombre, rut: v.negocio.rut ? normalizarRut(v.negocio.rut) : null };
  s.caso.subdominioHigestio = sub;
  reiniciar(s);
  return {
    ok: true as const,
    negocio: v.negocio.nombre,
    meses: v.meses.length,
    // Con IVA, menos lo devuelto: lo mismo que el informe muestra como sistema de ventas.
    ventasMes: prom(v.meses.map((m) => m.total - m.devuelto)),
    desde: v.desde,
    hasta: v.hasta,
  };
}

/** Fapro no documenta la forma de /estado: se acepta `conectada`, `connected` o un estado que lo diga. */
function estaConectada(d: unknown): boolean {
  if (!d || typeof d !== 'object') return false;
  const x = d as Record<string, unknown>;
  if (typeof x.conectada === 'boolean') return x.conectada;
  if (x.connected !== undefined) return x.connected === true || x.connected === 1 || x.connected === '1' || x.connected === 'true';
  return /^(conectad|connected|activ)/i.test(String(x.estado ?? x.status ?? ''));
}

export async function conectarFapro(s: Sesion, b: Record<string, unknown>) {
  const real = exigirReal(s);
  const dado = String(b.rut ?? '').trim() || s.caso.rut;
  if (!rutValido(dado)) throw new ErrorConexion(400, 'El RUT de la empresa no es válido. Escríbelo con guion y dígito verificador.');
  const rut = normalizarRut(dado);
  const clave = `fapro:${rut}`;
  if (bloqueado(clave)) throw new ErrorConexion(429, 'Demasiados intentos con esa empresa. Espera unos minutos y vuelve a probar.');

  const enFapro = <T>(hacer: () => T) => conModos({ modos: { fapro: 'real' }, ...SOLO_REAL }, hacer);
  const e = await enFapro(() => fapro.estado(rut));
  anotar(s, { kind: e.ok ? 'tool_result' : 'error', name: 'fapro_estado', detail: { source: e.source, ms: e.ms, ...(e.ok ? { conectada: estaConectada(e.data) } : { error: e.error }) } });
  if (!e.ok && /^faltan/.test(e.error ?? '')) throw new ErrorConexion(503, 'La conexión con Fapro todavía no está configurada en el servidor.');
  // Una empresa que Fapro no conoce responde con error: es lo mismo que no estar conectada.
  const desconocida = !e.ok && /\b404\b|no existe|not found|no encontrad/i.test(e.error ?? '');
  if (!e.ok && !desconocida) throw new ErrorConexion(502, `Fapro no respondió: ${e.error}`);
  if (desconocida || !estaConectada(e.data)) return { conectada: false as const, enrolamientoUrl: process.env.FAPRO_ENROLAMIENTO_URL ?? null };

  // Está en la cartera: hay que probar que es suya (cualquiera puede saber un RUT).
  const codigo = String(b.codigo ?? '').trim();
  const suya = real.higestio?.rut === rut || codigoCalza(mapa('FAPRO_CODIGOS', normalizarRut).get(rut), codigo);
  if (!suya) {
    if (codigo) {
      fallo(clave);
      throw new ErrorConexion(403, 'Ese código no calza con la empresa.');
    }
    throw new ErrorConexion(403, 'Esa empresa ya está conectada a Fapro. Para usar sus datos, escribe su código de conexión.', { pideCodigo: true });
  }

  const [ventas, cartera] = await enFapro(() => Promise.all([fapro.ventasPorMes(rut), fapro.listarEmpresas()]));
  if (!ventas.ok) throw new ErrorConexion(502, `Fapro no entregó las ventas del SII: ${ventas.error}`);
  const meses = fapro.ventasSii(ventas.data ?? [], mesAnterior(s.caso.hoy), 12);
  const empresa = (cartera.ok ? cartera.data?.find((x) => normalizarRut(x.identifier) === rut)?.business_name?.trim() : undefined) || s.caso.empresa;
  anotar(s, { kind: 'tool_result', name: 'conectar_fapro', detail: { source: ventas.source, ms: ventas.ms, meses: meses.filter((m) => m.bruto > 0).length } });

  s.caso.rut = rut;
  real.fapro = true;
  reiniciar(s);
  return {
    conectada: true as const,
    empresa,
    meses: meses.filter((m) => m.bruto > 0).length,
    // Boletas y facturas con IVA, promedio de los últimos 12 meses cerrados (como el informe).
    ventasMes: prom(meses.map((m) => m.bruto)),
  };
}
