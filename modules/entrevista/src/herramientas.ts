// Las herramientas del asistente financiero. Cada una se define UNA vez aquí y sale por dos lados:
//   - el servidor la atiende en POST /tools/:nombre (webhook de ElevenLabs);
//   - scripts/armar-config.ts la convierte en la configuración de la tool en ElevenLabs.
// Todas responden con el formato de shared/CONTRATOS.md ({ ok, data, error, source, ms }) más `texto`,
// que es lo que lee el modelo, con las cifras ya escritas: así cada cifra que dice sale de aquí.
import { conTraza, fapro } from '../../senales/src/index.ts';
import type { Resultado } from '../../senales/src/index.ts';
import type { BoletasMes } from '../../senales/src/fapro.ts';
import { revisarSocio, revisarTesoreria, revisarUso, revisarVentas, ventasErp } from './dudas.ts';
import type { Duda, EstadoDuda, IdDuda, Revision } from './dudas.ts';
import { cargarFinancistas, ordenarFinancistas, perfilFinancistas } from './financistas.ts';
import { fraseMarcado, marcarPendienteDeDuda, pedirDocumento } from './pendientes.ts';
import { anotar, datosDe, recalcular, resumenDe } from './sesiones.ts';
import type { Sesion } from './sesiones.ts';
import { mesNombre, millones, numero, plata, resumir } from './texto.ts';

export interface Parametro {
  type: 'string' | 'integer';
  description: string;
  enum?: string[];
  minimum?: number;
  maximum?: number;
}

export interface Salida {
  texto: string;
  data?: Record<string, unknown>;
  error?: string;
  source: string;
}

/** Respuesta del webhook: el contrato del equipo más `texto` (igual que kit/agente-produccion). */
export interface Respuesta {
  ok: boolean;
  data?: Record<string, unknown>;
  error?: string;
  source: string;
  ms: number;
  texto: string;
}

export interface Herramienta {
  nombre: string;
  /** Qué hace y CUÁNDO usarla. La lee el modelo de ElevenLabs. */
  descripcion: string;
  riesgo: 'lectura' | 'escritura';
  parametros: Record<string, Parametro>;
  requeridos: string[];
  /** Segundos que ElevenLabs espera la respuesta. */
  esperaSegundos: number;
  run: (args: Record<string, unknown>, s: Sesion) => Promise<Salida>;
}

const DUDA: Parametro = { type: 'string', description: 'El id de la duda, tal como lo trae cruzar_fuentes. Ejemplos: "T10", "R-COTIZACION".' };
const ESTADO: Record<EstadoDuda, string> = { validada: 'validada', explicada: 'explicada por la pyme', abierta: 'abierta' };

function origen(...fuentes: string[]): string {
  const distintas = [...new Set(fuentes.filter(Boolean))];
  return distintas.length === 1 ? distintas[0] : distintas.join('+') || 'antesala';
}

function listaDudas(dudas: Duda[]): string {
  return dudas.map((d) => `Duda ${d.id}, ${d.titulo.toLowerCase()}, ${ESTADO[d.estado]}: ${d.estado === 'abierta' ? d.queNoCalza : d.conQue ?? d.queNoCalza}`).join(' ');
}

/** El guion del analista: para las abiertas, qué preguntar; para las demás, cómo quedaron. */
function guionDudas(dudas: Duda[]): string {
  return dudas
    .map((d) => {
      const g = d.guion;
      if (!g || d.estado !== 'abierta') return `Duda ${d.id}, ${d.titulo.toLowerCase()}, ${ESTADO[d.estado]}: ${d.conQue ?? d.queNoCalza}`;
      const cierra = g.cierraCon.documento ? '' : g.cierraCon.fuente ? ` Se revisa con ${g.cierraCon.fuente}.` : ' Se cierra con su explicación.';
      return `Duda ${d.id}, ${d.titulo.toLowerCase()}, abierta. Por qué importa: ${g.porQueImporta} Pregunta: ${g.pregunta} Si no responde claro: ${g.repregunta} Si calza: ${g.siCalza}${cierra}`;
    })
    .join(' ');
}

/** El agente puede mandar el id con otras mayúsculas o espacios. */
function buscarDuda(s: Sesion, id: string): Duda | undefined {
  const limpio = id.trim().toUpperCase().replace(/\s+/g, '-');
  return s.dudas.find((x) => x.id.toUpperCase() === limpio);
}

function guardar(s: Sesion, id: IdDuda, cambio: Pick<Duda, 'estado' | 'conQue'> & { loQueDijo: string | null }): Duda | null {
  const d = s.dudas.find((x) => x.id === id);
  if (!d) return null;
  Object.assign(d, cambio, { actualizada: new Date().toISOString() });
  // La segunda calificación se recalcula por detrás: la pantalla la muestra apenas el modelo responde.
  if (s.analisis) void recalcular(s);
  return d;
}

// ---------------------------------------------------------------------------------------------

const cruzarFuentes: Herramienta = {
  nombre: 'cruzar_fuentes',
  descripcion:
    'Lee el análisis de la pyme: lo que pide, sus ventas según cada fuente, su calificación, las dudas con su estado y el guion para cada duda abierta (por qué importa, la pregunta, la repregunta y qué decir si calza). Si todo calza, lo dice y no hay nada que preguntar. Úsala al empezar, antes de decir cualquier cifra, y cada vez que necesites una cifra o el estado de las dudas.',
  riesgo: 'lectura',
  parametros: {},
  requeridos: [],
  esperaSegundos: 25,
  run: async (_args, s) => {
    const d = await datosDe(s);
    const p = d.cruce.promedio;
    const fuentesUsadas = Object.values(d.fuentes).map((f) => f.source);
    const conRespaldo = Object.entries(d.fuentes).filter(([, f]) => f.respaldo).map(([n]) => n);
    const banco = p.efectivoBanco ? ` Tu banco muestra ${millones(p.efectivoBanco)} al mes en depósitos en efectivo.` : '';
    const usoErp = ventasErp(d);
    const erp =
      usoErp && usoErp.meses < d.cruce.meses.length
        ? ` Tu sistema de ventas registra ${millones(usoErp.promedio)} al mes desde ${mesNombre(usoErp.desde)}, cuando empezaste a usarlo.`
        : p.efectivoErp
          ? ` Tu sistema de ventas registra ${millones(p.efectivoErp)} al mes cobrados en efectivo.`
          : '';
    const tgr = typeof d.hechos.deuda_tgr_sin_convenio_clp === 'number' && d.hechos.deuda_tgr_sin_convenio_clp > 0 ? ` Deuda con la Tesorería sin convenio: ${millones(d.hechos.deuda_tgr_sin_convenio_clp)}.` : '';
    const ultimos = d.cruce.sii.length >= 6 && !p.payku ? `; últimos tres meses ${millones(Math.round(d.cruce.sii.slice(-3).reduce((a, b) => a + b, 0) / 3))}` : '';
    const abiertas = s.dudas.filter((x) => x.estado === 'abierta').length;
    const pedido = `${s.caso.empresa}. Pide ${plata(s.caso.pedido.monto)} a ${numero(s.caso.pedido.plazoMeses)} meses para ${s.caso.pedido.para}. `;
    const ventas = `Ventas al mes, promedio de 12 meses: declaró ${millones(d.cruce.declaradoMes ?? 0)}; SII vía Fapro ${millones(p.sii)}${ultimos}${p.payku ? `; Payku ${millones(p.payku)}; sin Payku quedan ${millones(p.sinPayku)}` : '; no usa Payku'}.${banco}${erp}${tgr} `;
    const a = s.analisis?.analisis;
    const sinNota = a && a.calificacion.global == null ? ' El modelo de riesgo no dio una nota: no digas ningún número de calificación.' : '';
    const texto = !a
      ? `${pedido}${ventas}Hay ${numero(s.dudas.length)} dudas, ${numero(abiertas)} abiertas. ${listaDudas(s.dudas)}`
      : !a.requiereEntrevista
        ? `${pedido}${resumenDe(s)}${sinNota} No hay nada que preguntar ni que subir: díselo en una frase, despídete y termina la llamada.`
        : `${pedido}${ventas}${resumenDe(s)}${sinNota} Hay ${numero(s.dudas.length)} dudas, ${numero(abiertas)} abiertas, en este orden. ${guionDudas(s.dudas)} Cierre: ${a.guion?.cierre ?? ''}`;
    return {
      texto,
      source: origen(...fuentesUsadas),
      data: {
        declarado: d.cruce.declaradoMes,
        promedio: p,
        pedido: s.caso.pedido,
        dudas: s.dudas.map(({ id, titulo, estado, tema, guion }) => ({ id, titulo, estado, tema, ...(guion ? { pregunta: guion.pregunta, repregunta: guion.repregunta, siCalza: guion.siCalza } : {}) })),
        ...(a ? { requiereEntrevista: a.requiereEntrevista, calificacion: a.calificacion, apertura: a.guion?.apertura ?? null, cierre: a.guion?.cierre ?? null } : {}),
        ...(conRespaldo.length ? { usoLoGrabado: conRespaldo } : {}),
      },
    };
  },
};

const faproVentasYBoletas: Herramienta = {
  nombre: 'fapro_ventas_y_boletas',
  descripcion:
    'Revisa en el SII, vía Fapro, las ventas de la pyme de los últimos meses: cuánto fue con boletas, cuánto con facturas y cuántas boletas emitió. Úsala cuando la pyme diga que parte de sus ventas no pasa por Payku (por ejemplo, efectivo en el mesón), antes de llamar a validar_dato con la duda de ventas.',
  riesgo: 'lectura',
  parametros: { meses: { type: 'integer', minimum: 1, maximum: 12, description: 'Cuántos meses revisar, del más reciente hacia atrás. Normalmente 12.' } },
  requeridos: [],
  esperaSegundos: 20,
  run: async (args, s) => {
    const d = await datosDe(s);
    const n = Math.min(12, Math.max(1, Number(args.meses) || 12));
    const meses = d.cruce.meses.slice(-n);
    const rut = s.caso.rut;
    const lecturas: Resultado<BoletasMes[]>[] = [];
    await conTraza(
      s.traza,
      'fapro_boletas_mes',
      { meses: n, desde: meses[0], hasta: meses[meses.length - 1] },
      async () => {
        const t0 = performance.now();
        const rs = await Promise.all(meses.map((m) => fapro.boletasMes(rut, m.replace('-', ''))));
        lecturas.push(...rs);
        const ok = rs.every((r) => r.ok);
        return { ok, data: rs, source: origen(...rs.map((r) => r.source)), ms: Math.round(performance.now() - t0), ...(ok ? {} : { error: rs.find((r) => !r.ok)?.error }) };
      },
      (rs) => ({ meses: rs.length }),
    );
    const leidos = lecturas.filter((r) => r.ok);
    if (!leidos.length) {
      return { texto: 'No pude leer las boletas del SII en este momento. Deja la duda abierta con marcar_duda y sigue.', error: lecturas[0]?.error ?? 'sin respuesta de Fapro', source: 'fapro' };
    }
    const porMes = leidos.map((r) => (r.data ?? []).filter((b) => b.operacion === 'VENTA'));
    const boletasMonto = porMes.map((bs) => bs.reduce((x, b) => x + (Number(b.monto_total) || 0), 0));
    const boletasCantidad = porMes.map((bs) => bs.reduce((x, b) => x + (Number(b.total_documentos) || 0), 0));
    const prom = (xs: number[]) => Math.round(xs.reduce((a, b) => a + b, 0) / xs.length);
    const sii = d.cruce.sii.slice(-n);
    const payku = d.cruce.payku.slice(-n);
    const promSii = prom(sii);
    const promBoletas = prom(boletasMonto);
    const promFacturas = Math.max(0, promSii - promBoletas);
    const sinPayku = prom(sii.map((x, i) => x - (payku[i] ?? 0)));
    return {
      texto:
        `SII vía Fapro, últimos ${numero(n)} meses: ventas por ${plata(promSii)} al mes en promedio. ` +
        `De eso, ${millones(promBoletas)} son boletas (unas ${numero(prom(boletasCantidad))} al mes) y ${millones(promFacturas)} facturas. ` +
        (prom(payku)
          ? `Payku cobra ${millones(prom(payku))} al mes, así que ${plata(sinPayku)} al mes se venden sin pasar por Payku.`
          : `Mes a mes, los últimos: ${meses.slice(-3).map((m, i) => `${mesNombre(m)} ${millones(sii.slice(-3)[i] ?? 0)}`).join(', ')}.`),
      source: origen(...leidos.map((r) => r.source)),
      data: { meses, sii: promSii, boletas: promBoletas, boletasCantidad: prom(boletasCantidad), facturas: promFacturas, payku: prom(payku), sinPayku },
    };
  },
};

const validarDato: Herramienta = {
  nombre: 'validar_dato',
  descripcion:
    'Revisa con las fuentes lo que la pyme te explicó sobre una duda y la deja en su perfil. El servidor decide el estado: validada (la prueba una fuente o un documento), explicada (lo dijo la pyme y no hay cómo probarlo) o abierta (falta algo). Úsala apenas la pyme responda una duda. Nunca digas que una duda quedó validada si esta herramienta no lo dice.',
  riesgo: 'escritura',
  parametros: {
    duda: DUDA,
    lo_que_dice_la_pyme: { type: 'string', description: 'Lo que respondió la pyme, en una frase y con sus palabras. Ejemplo: "mucha gente paga en efectivo en el mesón".' },
  },
  requeridos: ['duda', 'lo_que_dice_la_pyme'],
  esperaSegundos: 15,
  run: async (args, s) => {
    const d = await datosDe(s);
    const dice = String(args.lo_que_dice_la_pyme).trim().slice(0, 300);
    const duda = buscarDuda(s, String(args.duda));
    if (!duda) return { texto: `No hay duda ${String(args.duda)} en este perfil. Llama a cruzar_fuentes para ver las dudas que hay.`, error: `no existe la duda ${String(args.duda)}`, source: 'antesala' };
    const id = duda.id;
    if (duda.estado === 'validada') return { texto: `La duda ${id} ya estaba validada: ${duda.conQue}`, source: 'antesala', data: { duda: id, estado: duda.estado } };

    let r: Revision;
    let source = 'antesala';
    if (duda.tema === 'ventas') {
      r = revisarVentas(d);
      source = origen(...['fapro_ventas_por_mes', 'payku_historial_cobros', 'fintoc_movimientos', 'higestio_ventas'].map((k) => d.fuentes[k]?.source ?? ''));
    } else if (duda.tema === 'socio_con_sancion') {
      const reps = await conTraza(s.traza, 'fapro_representantes', { empresa: s.caso.empresa }, () => fapro.representantes(s.caso.rut), (x) => ({ filas: x.length }));
      if (!reps.ok) {
        return { texto: 'No pude revisar a los representantes en el SII ahora. Deja la duda abierta con marcar_duda y sigue.', error: reps.error, source: reps.source };
      }
      r = revisarSocio(d, reps.data ?? []);
      source = reps.source;
    } else if (duda.tema === 'deuda_tesoreria') {
      const deudas = await conTraza(s.traza, 'fapro_deuda_tgr', { empresa: s.caso.empresa }, () => fapro.deudaTgr(s.caso.rut), (x) => ({ filas: x.length }));
      if (!deudas.ok) {
        return { texto: 'No pude revisar la deuda con la Tesorería ahora. Deja la duda abierta con marcar_duda y sigue.', error: deudas.error, source: deudas.source };
      }
      r = revisarTesoreria(deudas.data ?? []);
      source = deudas.source;
    } else if (duda.tema === 'modelo') {
      // Una duda del modelo de riesgo (capacidad de pago, un mes atípico…): ninguna fuente nuestra la prueba,
      // así que con la respuesta queda explicada; un documento la puede validar después.
      r = { estado: 'explicada', conQue: `Lo explicó la pyme: ${dice}.`, texto: 'Tu explicación queda en el perfil; el banco verá que todavía no tiene un documento que la respalde.', data: {} };
    } else {
      r = revisarUso(s.caso);
    }
    const guardada = guardar(s, id, { estado: r.estado, conQue: r.conQue, loQueDijo: dice });
    const p = guardada ? marcarPendienteDeDuda(s.pendientes, guardada, s.caso) : null;
    const siCalza = duda.guion && r.estado !== 'abierta' ? ` ${duda.guion.siCalza}` : '';
    return {
      texto: `Duda ${id}: ${ESTADO[r.estado]}. ${r.texto}${siCalza}${p ? ` ${fraseMarcado(p)}` : ''}`,
      source,
      data: { duda: id, estado: r.estado, conQue: r.conQue, ...r.data, ...(p ? { pendiente: { id: p.id, titulo: p.titulo, obligatorio: p.obligatorio } } : {}) },
    };
  },
};

const marcarDuda: Herramienta = {
  nombre: 'marcar_duda',
  descripcion:
    'Deja una duda como explicada por la pyme o como abierta, cuando no hay fuente con qué revisarla o la pyme prefiere responder después. No puede dejar una duda validada: eso lo hace solo validar_dato, con una fuente.',
  riesgo: 'escritura',
  parametros: {
    duda: DUDA,
    estado: { type: 'string', enum: ['explicada', 'abierta'], description: '"explicada" si la pyme lo explicó y no hay cómo probarlo; "abierta" si falta algo.' },
    explicacion: { type: 'string', description: 'Lo que dijo la pyme o lo que falta, en una frase. Ejemplo: "la cotización la sube después".' },
  },
  requeridos: ['duda', 'estado', 'explicacion'],
  esperaSegundos: 10,
  run: async (args, s) => {
    await datosDe(s);
    const estado = String(args.estado) as EstadoDuda;
    const explicacion = String(args.explicacion).trim().slice(0, 300);
    const duda = buscarDuda(s, String(args.duda));
    if (!duda) return { texto: `No hay duda ${String(args.duda)} en este perfil.`, error: `no existe la duda ${String(args.duda)}`, source: 'antesala' };
    const id = duda.id;
    if (duda.estado === 'validada') {
      return { texto: `La duda ${id} ya está validada con documento y no se cambia: ${duda.conQue}`, error: 'la duda ya está validada', source: 'antesala' };
    }
    const conQue = estado === 'explicada' ? 'Lo dijo la pyme; no hay fuente que lo pruebe.' : `Falta: ${explicacion}`;
    const guardada = guardar(s, id, { estado, conQue, loQueDijo: explicacion });
    const p = guardada ? marcarPendienteDeDuda(s.pendientes, guardada, s.caso) : null;
    const como = estado === 'explicada' ? 'Queda como explicada por ti; el banco verá que no tiene respaldo.' : 'Queda abierta hasta que subas lo que falta.';
    return {
      texto: `Duda ${id}: ${ESTADO[estado]}. ${como}${p ? ` ${fraseMarcado(p)}` : ''}`,
      source: 'antesala',
      data: { duda: id, estado, ...(p ? { pendiente: { id: p.id, titulo: p.titulo, obligatorio: p.obligatorio } } : {}) },
    };
  },
};

const pedirDocumentoH: Herramienta = {
  nombre: 'pedir_documento',
  descripcion:
    'Deja marcado en la cuenta de la pyme un documento para que lo suba después, cuando la pyme mencione algo que lo respaldaría (un contrato, una factura grande, un permiso) y no esté ya pedido. Las dudas abiertas ya dejan marcado su documento solas: no lo pidas dos veces.',
  riesgo: 'escritura',
  parametros: {
    que: { type: 'string', description: 'Qué documento, en pocas palabras. Ejemplo: "contrato con el casino de la empresa".' },
    para_que: { type: 'string', description: 'Para qué sirve, en una frase. Ejemplo: "respalda ventas fijas de 1,2 millones al mes".' },
    duda: { ...DUDA, description: 'La duda que ayuda a cerrar, si hay una, con el id que trae cruzar_fuentes. Ejemplo: "T10".' },
  },
  requeridos: ['que', 'para_que'],
  esperaSegundos: 10,
  run: async (args, s) => {
    await datosDe(s);
    const duda = args.duda ? (buscarDuda(s, String(args.duda))?.id ?? null) : null;
    if (args.duda && !duda) return { texto: `No hay duda ${String(args.duda)} en este perfil.`, error: `no existe la duda ${String(args.duda)}`, source: 'antesala' };
    const p = pedirDocumento(s.pendientes, String(args.que).slice(0, 120), String(args.para_que).slice(0, 200), duda);
    return { texto: `Listo. Te lo dejé marcado en tu cuenta para subirlo: ${p.titulo}.`, source: 'antesala', data: { pendiente: { id: p.id, titulo: p.titulo } } };
  },
};

const verFinancistas: Herramienta = {
  nombre: 'ver_financistas',
  descripcion:
    'Dice en qué bancos o financistas calza mejor la pyme según los requisitos públicos de cada uno (tamaño, antigüedad, ventas, monto, plazo y para qué es la plata). Úsala cuando ya revisaste las dudas o la pyme pregunta dónde pedir. Es una guía, no una aprobación.',
  riesgo: 'lectura',
  parametros: {},
  requeridos: [],
  esperaSegundos: 10,
  run: async (_args, s) => {
    const d = await datosDe(s);
    const { segmento, opciones, descartados } = ordenarFinancistas(cargarFinancistas(), perfilFinancistas(d, s.caso));
    const top = opciones.slice(0, 3);
    if (!top.length) return { texto: 'Con tus requisitos no encontré un financista que calce. Lo mejor es aclarar las dudas abiertas y volver a revisar.', source: 'requisitos-credito', data: { opciones: [] } };
    const lineas = top.map((o, i) => `${i + 1}. ${o.corto}: ${o.porQue.slice(0, 2).join('; ') || 'calza con tus requisitos'}${o.ojo.length ? `; ojo: ${o.ojo[0]}` : ''}.`);
    return {
      texto:
        `Por tamaño eres ${segmento ?? 'una pyme'}. De ${numero(opciones.length + descartados)} financistas, calzas con ${numero(opciones.length)}; los que más calzan: ${lineas.join(' ')} ` +
        'Es una guía según requisitos públicos: cada institución decide y nadie puede asegurar el crédito. La lista no depende de quién le paga a Antesala.',
      source: 'requisitos-credito',
      data: { segmento, calzan: opciones.length, descartados, opciones: top.map(({ id, nombre, producto, corto, porQue, ojo, documentos }) => ({ id, nombre, producto, corto, porQue, ojo, documentos })) },
    };
  },
};

export const HERRAMIENTAS: Herramienta[] = [cruzarFuentes, faproVentasYBoletas, validarDato, marcarDuda, pedirDocumentoH, verFinancistas];

export function buscarHerramienta(nombre: string): Herramienta | undefined {
  return HERRAMIENTAS.find((h) => h.nombre === nombre);
}

/** Revisa los argumentos contra la definición: el modelo puede mandar cualquier cosa. Devuelve el error o null. */
export function revisarArgs(h: Herramienta, args: Record<string, unknown>): string | null {
  for (const r of h.requeridos) {
    if (args[r] === undefined || args[r] === null || args[r] === '') return `falta ${r}`;
  }
  for (const [k, p] of Object.entries(h.parametros)) {
    const v = args[k];
    if (v === undefined || v === null) continue;
    if (p.type === 'string' && typeof v !== 'string') return `${k} tiene que ser texto`;
    if (p.type === 'integer' && !Number.isInteger(Number(v))) return `${k} tiene que ser un número entero`;
    if (p.enum && !p.enum.includes(String(v))) return `${k} tiene que ser uno de: ${p.enum.join(', ')}`;
    if (typeof v === 'string' && v.length > 500) return `${k} es muy largo`;
  }
  return null;
}

/**
 * La única puerta: valida, ejecuta con tiempo máximo y anota todo en el trace de la sesión.
 * Nunca lanza: si algo falla, responde ok: false con un `texto` que el agente puede leer.
 */
export async function ejecutar(nombre: string, cuerpo: Record<string, unknown>, s: Sesion, conversacionId?: string | null): Promise<Respuesta> {
  const t0 = performance.now();
  const ms = () => Math.round(performance.now() - t0);
  const h = buscarHerramienta(nombre);
  const args = Object.fromEntries(Object.entries(cuerpo).filter(([k]) => k in (h?.parametros ?? {})));
  if (conversacionId && !s.conversaciones.includes(conversacionId)) s.conversaciones.push(conversacionId);
  anotar(s, { kind: 'tool_call', name: nombre, detail: Object.fromEntries(Object.entries(args).map(([k, v]) => [k, typeof v === 'string' ? resumir(v, 80) : v])) });

  const terminar = (r: Respuesta): Respuesta => {
    anotar(s, { kind: r.ok ? 'tool_result' : 'error', name: nombre, detail: { source: r.source, ms: r.ms, ...(r.error ? { error: r.error } : {}), texto: resumir(r.texto) } });
    return r;
  };

  if (!h) return terminar({ ok: false, error: 'herramienta no existe', texto: `No existe la herramienta ${nombre}.`, source: 'antesala', ms: ms() });
  const malo = revisarArgs(h, args);
  if (malo) return terminar({ ok: false, error: malo, texto: `Parámetros inválidos para ${nombre}: ${malo}. Corrige y vuelve a intentar.`, source: 'antesala', ms: ms() });

  const tope = h.esperaSegundos * 1000 - 500;
  let reloj: NodeJS.Timeout | undefined;
  try {
    const salida = await Promise.race([
      h.run(args, s),
      new Promise<never>((_, no) => {
        reloj = setTimeout(() => no(new Error(`tardó más de ${Math.round(tope / 1000)} s`)), tope);
      }),
    ]);
    return terminar({ ok: !salida.error, data: salida.data, ...(salida.error ? { error: salida.error } : {}), texto: salida.texto, source: salida.source, ms: ms() });
  } catch (e) {
    const m = e instanceof Error ? e.message : String(e);
    return terminar({ ok: false, error: m, texto: `${nombre} falló (${m}). Dilo una vez, deja la duda abierta con marcar_duda y sigue.`, source: 'antesala', ms: ms() });
  } finally {
    clearTimeout(reloj);
  }
}
