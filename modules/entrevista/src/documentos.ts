// Recibir un documento para un pendiente, leerlo (analisis.ts) y decidir con reglas si calza y si cierra la duda.
// Claude extrae; el estado de la duda lo decide este código, igual que en dudas.ts.
import { createHash } from 'node:crypto';
import type { DatosJuntados } from '../../senales/src/index.ts';
import { TIPOS_MIME, analizarDocumento } from './analisis.ts';
import type { Analisis, DatosDocumento } from './analisis.ts';
import type { EstadoDuda } from './dudas.ts';
import { TIPOS } from './pendientes.ts';
import type { EstadoPendiente, Pendiente } from './pendientes.ts';
import { anotar, datosDe, recalcular } from './sesiones.ts';
import type { Sesion } from './sesiones.ts';
import { millones, mesNombre, plata, resumir } from './texto.ts';

export const MAX_BYTES = 10 * 1024 * 1024;
/** Una cotización con más de esto de antigüedad ya no sirve. */
export const COTIZACION_MAX_DIAS = 120;

export interface Revision {
  estado: EstadoPendiente;
  revision: string;
  /** Si el documento cambia la duda que cierra. */
  duda?: { estado: EstadoDuda; conQue: string };
}

const PALABRAS_VACIAS = new Set(['spa', 'ltda', 'limitada', 'sociedad', 'empresa', 'compania', 'comercial', 'don', 'dona', 'de', 'del', 'la', 'los', 'las', 'el', 'y', 'eirl']);
const palabras = (t: string) =>
  t
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 4 && !PALABRAS_VACIAS.has(w));

/** ¿El documento está a nombre de la empresa? Si no dice a nombre de quién, no se puede saber (null). */
export function aNombreDeLaEmpresa(aNombreDe: string | null, empresa: string, nombre: string): boolean | null {
  if (!aNombreDe) return null;
  const propias = new Set([...palabras(empresa), ...palabras(nombre)]);
  return palabras(aNombreDe).some((w) => propias.has(w));
}

/** '2026-11-28' → '28 de noviembre de 2026'. Si no viene en ese formato, queda tal cual. */
const fechaLarga = (f: string) => (/^\d{4}-\d{2}-\d{2}$/.test(f) ? `${Number(f.slice(8, 10))} de ${mesNombre(f.slice(0, 7))} de ${f.slice(0, 4)}` : f);
const mesLargo = (m: string) => `${mesNombre(m)} de ${m.slice(0, 4)}`;
const dias = (desde: string, hasta: string) => Math.round((Date.parse(hasta) - Date.parse(desde)) / 86_400_000);

/** Las reglas. Puras: reciben lo leído y el contexto, y dicen qué pasa con el pendiente y con la duda. */
export function revisarDocumento(p: Pendiente, a: Analisis, s: Pick<Sesion, 'caso' | 'dudas'>, d: DatosJuntados | null): Revision {
  if (a.source === 'sin_analizar' || !a.datos) {
    return { estado: 'por_revisar', revision: `Quedó subido. No se pudo leer solo, así que lo revisa una persona${a.error ? `: ${a.error}` : '.'}` };
  }
  const x = a.datos;
  if (!x.es_lo_que_se_pidio) return { estado: 'no_calza', revision: `No parece ${TIPOS[p.tipo]}: ${x.resumen}` };
  const suyo = aNombreDeLaEmpresa(x.a_nombre_de, s.caso.empresa, s.caso.nombre);
  if (suyo === false) return { estado: 'no_calza', revision: `Está a nombre de ${x.a_nombre_de}, no de ${s.caso.empresa}.` };

  switch (p.tipo) {
    case 'cotizacion': {
      const c = x as DatosDocumento<'cotizacion'>;
      if (!c.total_clp) return { estado: 'por_revisar', revision: 'Es una cotización, pero no se lee el total: lo revisa una persona.' };
      if (c.fecha && dias(c.fecha, s.caso.hoy) > COTIZACION_MAX_DIAS) {
        return { estado: 'no_calza', revision: `La cotización es del ${fechaLarga(c.fecha)}: tiene más de ${COTIZACION_MAX_DIAS} días. Pide una nueva.` };
      }
      const pedido = s.caso.pedido.monto;
      if (c.total_clp < pedido * 0.5) {
        return { estado: 'no_calza', revision: `La cotización suma ${plata(c.total_clp)} y pides ${plata(pedido)}: pides más del doble de lo que cuesta.` };
      }
      const de = `${c.proveedor ? ` de ${c.proveedor}` : ''} por ${millones(c.total_clp)}${c.fecha ? ` del ${fechaLarga(c.fecha)}` : ''}`;
      return { estado: 'revisado', revision: `Calza: cotización${de}; pides ${millones(pedido)}.`, duda: { estado: 'validada', conQue: `Cotización${de}.` } };
    }
    case 'convenio_tesoreria': {
      const c = x as DatosDocumento<'convenio_tesoreria'>;
      if (c.clase === 'convenio_de_pago') {
        const cuotas = c.cuotas && c.cuota_clp ? `: ${c.cuotas} cuotas de ${millones(c.cuota_clp)}` : '';
        return { estado: 'revisado', revision: `Calza: convenio de pago con la Tesorería${cuotas}.`, duda: { estado: 'validada', conQue: `Convenio de pago con la Tesorería${cuotas}.` } };
      }
      if (c.clase === 'certificado_de_deuda' && c.deuda_sin_convenio_clp === 0) {
        return { estado: 'revisado', revision: 'Calza: el certificado de la Tesorería no muestra deuda sin convenio.', duda: { estado: 'validada', conQue: 'Certificado de la Tesorería sin deuda fuera de convenio.' } };
      }
      return { estado: 'revisado', revision: `Se leyó, pero no muestra un convenio de pago: la duda sigue. ${c.resumen}` };
    }
    case 'respaldo_ventas': {
      const c = x as DatosDocumento<'respaldo_ventas'>;
      const que = c.clase === 'cartola_bancaria' ? 'La cartola' : c.clase === 'libro_de_ventas' ? 'El libro de ventas' : 'El documento';
      const duda = s.dudas.find((y) => y.id === p.duda);
      const atipicos = duda?.guion?.meses ?? p.duda?.match(/\d{4}-\d{2}/g) ?? [];
      // Tarjeta, efectivo o abonos de Payku que no cuadran: ver cuál fuente tiene razón no es una regla simple.
      if (p.duda && /^R-CUADRE-(TARJETA|EFECTIVO|PAYKU)/.test(p.duda)) {
        const trae = atipicos.filter((m) => c.meses.some((y) => y.mes === m));
        const cuales = trae.length ? ` Trae ${trae.map(mesLargo).join(', ')}.` : '';
        return { estado: 'por_revisar', revision: `Quedó subido.${cuales} Para ver cuál fuente tiene razón, lo revisa una persona.` };
      }
      // Un mes atípico del modelo (T5-2025-12-2026-09) o las ventas que no cuadran con el sistema (R-CUADRE-VENTAS):
      // el documento tiene que mostrar esos meses, como el SII (±15%).
      if (atipicos.length && d) {
        const filas = atipicos.map((m) => ({ m, doc: c.meses.find((y) => y.mes === m)?.monto_clp, sii: d.cruce.sii[d.cruce.meses.indexOf(m)] }));
        const faltan = filas.filter((f) => f.doc === undefined);
        if (faltan.length) return { estado: 'revisado', revision: `Se leyó, pero no trae ${faltan.map((f) => mesLargo(f.m)).join(' ni ')}: la duda sigue.` };
        const lista = filas.map((f) => `${mesLargo(f.m)} ${millones(f.doc ?? 0)}`).join(' y ');
        const calzan = filas.every((f) => f.sii && Math.abs((f.doc ?? 0) - f.sii) / f.sii <= 0.15);
        return calzan
          ? { estado: 'revisado', revision: `Calza: ${que.toLowerCase()} muestra ${lista}, como el SII.`, duda: { estado: 'validada', conQue: `${que} muestra ${lista}, como el SII.` } }
          : { estado: 'revisado', revision: `${que} muestra ${lista} y no calza con el SII: la duda sigue.` };
      }
      const ultimos = [...c.meses].sort((m, n) => m.mes.localeCompare(n.mes)).slice(-3);
      if (!ultimos.length) return { estado: 'por_revisar', revision: 'Se leyó, pero no trae montos por mes: lo revisa una persona.' };
      const prom = Math.round(ultimos.reduce((t, m) => t + m.monto_clp, 0) / ultimos.length);
      const declarado = s.caso.declaradoMes;
      const periodo = `${mesNombre(ultimos[0].mes)} a ${mesNombre(ultimos[ultimos.length - 1].mes)}`;
      if (declarado > 0 && Math.abs(prom - declarado) / declarado <= 0.15) {
        return { estado: 'revisado', revision: `Calza: ${que.toLowerCase()} muestra ${millones(prom)} al mes de ${periodo}.`, duda: { estado: 'validada', conQue: `${que} muestra ${millones(prom)} al mes de ${periodo}.` } };
      }
      return { estado: 'revisado', revision: `${que} muestra ${millones(prom)} al mes de ${periodo} y declaraste ${millones(declarado)}: no alcanza para validarlo.` };
    }
    case 'escritura_sociedad': {
      const c = x as DatosDocumento<'escritura_sociedad'>;
      if (p.duda?.startsWith('R-CUADRE-SOCIOS')) {
        // Los socios no suman 100 % en el SII: la escritura dice quiénes son hoy y con cuánto.
        const conPorcentaje = c.socios.filter((y) => y.porcentaje != null);
        if (!c.socios.length || conPorcentaje.length < c.socios.length) return { estado: 'por_revisar', revision: 'Se leyó, pero no trae el porcentaje de cada socio: lo revisa una persona.' };
        const suma = conPorcentaje.reduce((t, y) => t + (y.porcentaje ?? 0), 0);
        const lista = c.socios.map((y) => `${y.nombre} ${String(y.porcentaje).replace('.', ',')} %`).join(', ');
        return Math.abs(suma - 100) <= 0.5
          ? { estado: 'revisado', revision: `Calza: según la escritura, los socios son ${lista}.`, duda: { estado: 'validada', conQue: `Escritura: los socios son ${lista}.` } }
          : { estado: 'revisado', revision: `La escritura suma ${String(suma).replace('.', ',')} %: la duda sigue.` };
      }
      const sancionado = d?.perfil.accionistas.find((acc) => acc.sanciones > 0);
      const nombre = sancionado ? d?.identidades[sancionado.id]?.nombre : undefined;
      if (!nombre) return { estado: 'revisado', revision: `Se leyó: ${c.resumen}` };
      const administra = c.administradores.some((adm) => aNombreDeLaEmpresa(adm, nombre, nombre));
      return administra
        ? { estado: 'revisado', revision: `La escritura muestra que ${nombre} administra la sociedad: la duda sigue abierta.` }
        : { estado: 'revisado', revision: `Calza: según la escritura, ${nombre} no administra la sociedad.`, duda: { estado: 'validada', conQue: `Escritura: ${nombre} es socia y no administra la sociedad.` } };
    }
    case 'otro':
      return { estado: 'revisado', revision: `Se leyó: ${x.resumen}` };
  }
}

export class ErrorDocumento extends Error {
  readonly status: number;
  constructor(status: number, mensaje: string) {
    super(mensaje);
    this.status = status;
  }
}

/**
 * Recibe el archivo de un pendiente, lo lee y aplica las reglas. Deja todo en el trace de la sesión.
 * Lanza ErrorDocumento (con status HTTP) si el pendiente no existe o el archivo no sirve.
 */
export async function recibirDocumento(s: Sesion, pendienteId: string, bytes: Buffer, tipoMime: string, nombre: string): Promise<Pendiente> {
  const p = s.pendientes.find((x) => x.id === pendienteId);
  if (!p) throw new ErrorDocumento(404, 'No hay ese pendiente en esta cuenta.');
  if (p.estado === 'analizando') throw new ErrorDocumento(409, 'Ya se está leyendo un documento para esto.');
  const mime = tipoMime.split(';')[0].trim().toLowerCase();
  if (!(TIPOS_MIME as readonly string[]).includes(mime)) throw new ErrorDocumento(415, 'Sube un PDF o una foto (PNG, JPG o WEBP).');
  if (!bytes.length) throw new ErrorDocumento(400, 'El archivo viene vacío.');
  if (bytes.length > MAX_BYTES) throw new ErrorDocumento(413, 'El archivo pesa más de 10 MB.');

  const sha256 = createHash('sha256').update(bytes).digest('hex');
  const limpio = nombre.replace(/[^\p{L}\p{N} ._-]/gu, '').slice(0, 120) || 'documento';
  s.archivos.set(p.id, bytes);
  p.documento = { nombre: limpio, tipoMime: mime, bytes: bytes.length, sha256, subido: new Date().toISOString() };
  p.estado = 'analizando';
  p.analisis = null;
  p.revision = null;
  p.actualizado = new Date().toISOString();

  anotar(s, { kind: 'tool_call', name: 'analizar_documento', detail: { pendiente: p.id, tipo: p.tipo, archivo: limpio, bytes: bytes.length } });
  const d = await datosDe(s).catch(() => null);
  const contexto = `La pyme es ${s.caso.empresa}. Pide ${plata(s.caso.pedido.monto)} a ${s.caso.pedido.plazoMeses} meses para ${s.caso.pedido.para}.`;
  const a = await analizarDocumento(p.tipo, { bytes, tipoMime: mime, nombre: limpio, sha256 }, contexto, p.titulo);
  const r = revisarDocumento(p, a, s, d);

  p.analisis = a;
  p.estado = r.estado;
  p.revision = r.revision;
  p.actualizado = new Date().toISOString();
  const duda = p.duda ? s.dudas.find((x) => x.id === p.duda) : undefined;
  if (duda && r.duda && duda.estado !== 'validada') {
    Object.assign(duda, { estado: r.duda.estado, conQue: r.duda.conQue, actualizada: new Date().toISOString() });
    if (p.tipo === 'cotizacion') s.caso.pedido = { ...s.caso.pedido, cotizacion: true };
  }
  // Con el analista, la segunda calificación toma en cuenta el documento.
  if (s.analisis) await recalcular(s);
  anotar(s, {
    kind: a.source === 'sin_analizar' ? 'error' : 'tool_result',
    name: 'analizar_documento',
    detail: { source: a.source, ms: a.ms, estado: p.estado, ...(a.error ? { error: a.error } : {}), texto: resumir(r.revision) },
  });
  return p;
}
