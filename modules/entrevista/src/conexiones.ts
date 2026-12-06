// Conectar las fuentes de una empresa real (contrato con el front, 06-12).
//   HiGestio: "su subdominio y un código" (Danilo). El dueño genera el código en HiGestio (Configuración → Negocio →
//     Conectar con Apta) y HiGestio lo verifica (POST /financiamiento/conexiones/verificar). Los negocios que están en
//     HIGESTIO_CODIGOS ("sub:codigo,…", lo de antes) se comparan aquí. Solo si calza se leen las ventas, siempre con
//     la llave de financiamiento, que nunca sale del servidor.
//   Fapro: la empresa acepta los términos (terminos.ts) y escribe su Clave SII en nuestra pantalla; el servidor la
//     manda a Fapro ("Vincular con Clave SII"), que la valida contra el SII en el momento (Danilo, 06-12). Eso también
//     prueba que la empresa es suya. La clave pasa por aquí y sigue: no se guarda, no va al trace ni a los errores.
//     La primera descarga del SII no es instantánea: la sesión queda "sincronizando" hasta que /estado diga conectada.
// Los códigos y las cuentas los pone Danilo en el entorno de Dokploy; nunca van en el código ni en el chat.
import { createHash, timingSafeEqual } from 'node:crypto';
import { conModos, fapro, higestio, mesAnterior, normalizarRut } from '../../senales/src/index.ts';
import { rutValido } from './caso-real.ts';
import { TERMINOS_SII } from './terminos.ts';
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

// Intentos fallidos por negocio o empresa, en 15 minutos: 8 con el código de HiGestio y 3 con la Clave SII (varios
// intentos fallidos pueden bloquear la clave en el SII). Pasado el máximo, se bloquea hasta que pase la ventana.
const VENTANA_MS = 15 * 60_000;
const MAX_FALLOS_CODIGO = 8;
const MAX_FALLOS_CLAVE_SII = 3;
const fallos = new Map<string, { n: number; desde: number }>();
function bloqueado(clave: string, max: number): boolean {
  const f = fallos.get(clave);
  if (!f) return false;
  if (Date.now() - f.desde > VENTANA_MS) {
    fallos.delete(clave);
    return false;
  }
  return f.n >= max;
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
  if (bloqueado(clave, MAX_FALLOS_CODIGO)) throw new ErrorConexion(429, 'Demasiados intentos con ese negocio. Espera unos minutos y vuelve a probar.');
  const noCalza = (por: string) => {
    fallo(clave);
    anotar(s, { kind: 'error', name: 'conectar_higestio', detail: { subdominio: sub, error: 'código que no calza', por } });
    return new ErrorConexion(403, 'Ese código no calza con ese negocio. Revisa que sea el último que generaste en HiGestio, en Configuración → Negocio → Conectar con Apta.');
  };
  const codigos = mapa('HIGESTIO_CODIGOS', (k) => k.toLowerCase());
  if (codigos.has(sub) && codigoCalza(codigos.get(sub), codigo)) {
    // Lo de antes: el código lo puso Danilo en el entorno.
  } else {
    // El dueño generó el código en HiGestio: HiGestio dice si calza. Vale también para un negocio que sigue en
    // HIGESTIO_CODIGOS (don Claudio, 06-12): si no, el código que el dueño acaba de generar no le serviría.
    if (!process.env.HIGESTIO_FINANCIAMIENTO_LLAVE) {
      if (codigos.has(sub)) throw noCalza('HIGESTIO_CODIGOS');
      throw new ErrorConexion(503, 'La conexión con HiGestio todavía no está configurada en el servidor.');
    }
    let v: Awaited<ReturnType<typeof higestio.verificarCodigo>>;
    try {
      v = await higestio.verificarCodigo(sub, codigo);
    } catch (e) {
      const texto = e instanceof Error ? e.message : String(e);
      anotar(s, { kind: 'error', name: 'conectar_higestio', detail: { subdominio: sub, error: texto } });
      if (/respondió 503/.test(texto)) throw new ErrorConexion(503, 'HiGestio tiene apagada la lectura para financiamiento.');
      if (/respondió 401/.test(texto)) throw new ErrorConexion(503, 'La llave de HiGestio del servidor no es la correcta.');
      throw new ErrorConexion(502, `HiGestio no respondió: ${texto}`);
    }
    if (v.resultado === 'bloqueado') throw new ErrorConexion(429, 'Demasiados códigos malos para ese negocio. Espera unos minutos y vuelve a probar.');
    if (v.resultado !== 'calza') throw noCalza('HiGestio');
  }

  const r = await conModos({ modos: { higestio: 'real' }, ...SOLO_REAL }, () => higestio.ventasDelNegocio(sub));
  anotar(s, { kind: r.ok ? 'tool_result' : 'error', name: 'conectar_higestio', detail: { subdominio: sub, source: r.source, ms: r.ms, ...(r.ok ? { meses: r.data?.meses.length } : { error: r.error }) } });
  if (!r.ok || !r.data) {
    const e = r.error ?? '';
    if (/^faltan/.test(e)) throw new ErrorConexion(503, 'La llave de HiGestio todavía no está configurada en el servidor.');
    if (/respondió 404/.test(e)) throw new ErrorConexion(404, 'No hay un negocio con ese subdominio en HiGestio.');
    if (/respondió 403/.test(e)) throw new ErrorConexion(403, 'Ese negocio todavía no da permiso para compartir sus ventas con Apta. El dueño lo da en HiGestio, en Configuración → Negocio → Conectar con Apta.');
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


/** Saca la clave de cualquier texto que vaya al trace o a la pantalla, por si una API la repitiera. */
const sinClave = (texto: string, clave: string) => (clave.length >= 3 ? texto.split(clave).join('•••') : texto);
const enFapro = <T>(hacer: () => T) => conModos({ modos: { fapro: 'real' }, ...SOLO_REAL }, hacer);

export async function conectarFapro(s: Sesion, b: Record<string, unknown>) {
  const real = exigirReal(s);
  const dado = String(b.rut ?? '').trim() || s.caso.rut;
  if (!rutValido(dado)) throw new ErrorConexion(400, 'El RUT de la empresa no es válido. Escríbelo con guion y dígito verificador.');
  const rut = normalizarRut(dado);
  if (b.acepta !== true || b.versionTerminos !== TERMINOS_SII.version) {
    throw new ErrorConexion(400, 'Para conectar el SII, primero acepta los términos.', { pideTerminos: true, versionTerminos: TERMINOS_SII.version });
  }
  const llave = `fapro:${rut}`;
  const clave = typeof b.clave === 'string' ? b.clave : '';
  if (clave.length > 100) throw new ErrorConexion(400, 'Esa clave es demasiado larga.');
  real.terminosSii = { version: TERMINOS_SII.version, aceptadoEn: new Date().toISOString() };
  anotar(s, { kind: 'tool_result', name: 'terminos_sii', detail: { version: TERMINOS_SII.version, aceptado: true } });

  if (!clave) {
    // Sin clave solo si su negocio de HiGestio ya probó que es suya y Fapro ya la tiene conectada.
    if (real.higestio?.rut !== rut) throw new ErrorConexion(400, 'Escribe la Clave SII de la empresa.', { pideClave: true });
    real.faproVinculando = rut;
    const r = await revisarFapro(s);
    if (r.conectada) return r;
    real.faproVinculando = null;
    throw new ErrorConexion(400, 'Escribe la Clave SII de la empresa.', { pideClave: true });
  }

  // Solo cuenta lo que va al SII con una clave: sin clave no se le pregunta nada al SII.
  if (bloqueado(llave, MAX_FALLOS_CLAVE_SII)) throw new ErrorConexion(429, 'Demasiados intentos con esa empresa. Espera 15 minutos antes de probar otra vez, para que el SII no bloquee tu clave.');
  const v = await enFapro(() => fapro.vincularConClave(rut, clave, real.declarado.empresaNombre));
  if (!v.ok || !v.data) {
    const e = sinClave(v.error ?? '', clave);
    anotar(s, { kind: 'error', name: 'fapro_vincular', detail: { source: v.source, ms: v.ms, error: /clave tributaria|no es correcta/i.test(e) ? 'clave que no calza' : e } });
    if (/^faltan/.test(e)) throw new ErrorConexion(503, 'La conexión con Fapro todavía no está configurada en el servidor.');
    if (/clave tributaria|no es correcta/i.test(e)) {
      fallo(llave);
      throw new ErrorConexion(403, 'La Clave SII no es correcta. Revísala con calma: después de varios intentos fallidos el SII puede bloquearla.');
    }
    if (/no autorizado|no se encuentra/i.test(e)) {
      fallo(llave);
      throw new ErrorConexion(404, 'El SII no reconoce ese RUT. Revisa que sea el de la empresa.');
    }
    if (/HTTP 422/.test(e)) throw new ErrorConexion(400, 'Fapro no aceptó el RUT o la clave. Revisa que estén completos.');
    throw new ErrorConexion(502, `Fapro no respondió: ${e}`);
  }
  anotar(s, { kind: 'tool_result', name: 'fapro_vincular', detail: { source: v.source, ms: v.ms, empresa: v.data.business_name } });
  real.faproVinculando = rut;
  return revisarFapro(s);
}

/**
 * Cómo va la conexión con el SII (GET …/conexion/fapro): el front la consulta mientras Fapro baja los datos.
 * Recién cuando /estado dice conectada se leen las ventas y la empresa queda conectada.
 */
export async function revisarFapro(s: Sesion) {
  const real = exigirReal(s);
  if (real.fapro && real.faproResumen) return { conectada: true as const, sincronizando: false, ...real.faproResumen };
  const rut = real.faproVinculando;
  if (!rut) return { conectada: false as const, sincronizando: false, versionTerminos: TERMINOS_SII.version };

  const e = await enFapro(() => fapro.estado(rut));
  if (!e.ok) {
    anotar(s, { kind: 'error', name: 'fapro_estado', detail: { source: e.source, ms: e.ms, error: e.error } });
    if (/^faltan/.test(e.error ?? '')) throw new ErrorConexion(503, 'La conexión con Fapro todavía no está configurada en el servidor.');
    throw new ErrorConexion(502, `Fapro no respondió: ${e.error}`);
  }
  if (e.data?.conectada !== true) return { conectada: false as const, sincronizando: true, versionTerminos: TERMINOS_SII.version };

  const [ventas, cartera] = await enFapro(() => Promise.all([fapro.ventasPorMes(rut), fapro.listarEmpresas()]));
  if (!ventas.ok) throw new ErrorConexion(502, `Fapro no entregó las ventas del SII: ${ventas.error}`);
  const meses = fapro.ventasSii(ventas.data ?? [], mesAnterior(s.caso.hoy), 12);
  const empresa = (cartera.ok ? cartera.data?.find((x) => normalizarRut(x.identifier) === rut)?.business_name?.trim() : undefined) || s.caso.empresa;
  const conVentas = meses.filter((m) => m.bruto > 0).length;
  anotar(s, { kind: 'tool_result', name: 'conectar_fapro', detail: { source: ventas.source, ms: ventas.ms, meses: conVentas } });

  s.caso.rut = rut;
  real.fapro = true;
  real.faproVinculando = null;
  // Boletas y facturas con IVA, promedio de los últimos 12 meses cerrados (como el informe).
  real.faproResumen = { empresa, meses: conVentas, ventasMes: prom(meses.map((m) => m.bruto)) };
  reiniciar(s);
  return { conectada: true as const, sincronizando: false, ...real.faproResumen };
}
