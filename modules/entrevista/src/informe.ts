// El informe financiero de la pyme: todo lo que salió del cruce, la entrevista y los documentos, ordenado
// para el banco o el financista. Cada cifra trae su fuente. No hay texto escrito por un modelo: las frases
// salen de las mismas reglas que deciden las dudas, y lo leído en documentos va con su fuente (claude o grabado).
import type { DatosJuntados } from '../../senales/src/index.ts';
import type { Analisis } from './analisis.ts';
import { modoPrivado } from './caso-privado.ts';
import type { Pedido } from './caso-demo.ts';
import { caidaDeVentas, ventasErp } from './dudas.ts';
import type { Duda } from './dudas.ts';
import { cargarFinancistas, ordenarFinancistas, perfilFinancistas, segmentoDe } from './financistas.ts';
import type { Pendiente } from './pendientes.ts';
import { datosDe, recalcular, resumenDe } from './sesiones.ts';
import type { Sesion } from './sesiones.ts';
import { mesNombre, numero } from './texto.ts';

export const VERSION_INFORME = 'antesala-informe/1';

export interface SerieVentas {
  fuente: string;
  /** Qué mide: ventas totales, cobros con tarjeta, depósitos en efectivo... */
  mide: string;
  porMes: number[];
  promedio: number;
  /** Meses con dato (por ejemplo, si el sistema de ventas se empezó a usar hace poco). */
  mesesConDato: number;
}

export interface Informe {
  version: string;
  generado: string;
  sesion: string;
  /** true en la prueba privada con datos reales: no se comparte ni se muestra. */
  privado: boolean;
  resumen: { frase: string; listo: boolean | null; validadas: number; explicadas: number; abiertas: number; documentosSubidos: number; documentosPorSubir: number };
  /** La auditoría del analista: cada cuadre entre fuentes y si el informe está listo para compartir. null sin analista. */
  auditoria: {
    listo: boolean;
    cuadra: boolean;
    /** Por qué todavía no está listo, en simple. */
    motivos: string[];
    controles: { id: string; que: string; resultado: string; aclarado: string | null; detalle: string; fuentes: string[]; meses: string[] }[];
  } | null;
  /** Del modelo de riesgo, vía el analista. null si este caso no lo usa (la prueba privada). */
  calificacion: {
    inicial: { global: number | null; tramo: string | null; semaforo: string | null };
    final: { global: number | null; tramo: string | null; semaforo: string | null } | null;
    estadoFinal: string | null;
    filtro: { pasa: boolean; motivos: string[] } | null;
    areas: { area: string; puntaje: number | null }[];
    /** Quién escribió el guion: claude, grabado o plantilla. */
    guion: string | null;
    /** El resumen que hizo el analista al empezar. */
    analisis: string;
  } | null;
  empresa: { nombre: string; rubro: string; antiguedadMeses: number | null; tamano: string | null; ventasUfAnual: number | null; identidadVerificada: boolean };
  pedido: Pedido;
  ventas: {
    meses: string[];
    declaradoMes: number | null;
    series: SerieVentas[];
    ultimosTresMesesSii: number | null;
    caida: { antes: number; ultimos: number; hasta: string } | null;
  };
  obligaciones: { deudaTesoreriaSinConvenio: number | null; f29PeriodosFaltantes: number | null; observacionesSii: number | null };
  socios: { nombre: string; porcentaje: number; sancionesCmf: number; validadoEnCarpeta: boolean }[];
  dudas: (Pick<Duda, 'id' | 'titulo' | 'queNoCalza' | 'estado' | 'conQue' | 'loQueDijo' | 'actualizada'> & {
    documentos: string[];
    origen: 'modelo' | 'regla' | 'cruce';
    severidad: string | null;
    /** El dato técnico (del modelo o de la regla), tal cual. */
    dato: string | null;
  })[];
  documentos: {
    pendiente: string;
    titulo: string;
    tipo: string;
    archivo: string;
    subido: string;
    estado: string;
    leidoCon: Analisis['source'];
    resumen: string | null;
    datos: unknown;
    revision: string | null;
  }[];
  faltan: { pendiente: string; titulo: string; paraQue: string; obligatorio: boolean; estado: string }[];
  financistas: { nombre: string; porQue: string[]; ojo: string[]; documentos: string[] }[];
  fuentes: { nombre: string; ok: boolean; source: string; ms: number }[];
  conversaciones: string[];
  avisos: string[];
}

const coma = (n: number | null | undefined) => (n == null ? '-' : String(n).replace('.', ','));

const FUENTE: Record<string, string> = { ERP: 'sistema de ventas', FA: 'SII vía Fapro', PK: 'Payku', banco: 'banco vía Fintoc', DEC: 'lo que declaró', KYC: 'verificación de identidad' };
/** El informe no lleva RUT de personas, aunque venga en el detalle de un control. */
const sinRut = (texto: string) => texto.replace(/\b\d{1,2}\.?\d{3}\.?\d{3}-[\dkK]\b/g, '(RUT oculto)');

function auditoriaDe(s: Sesion): Informe['auditoria'] {
  const a = s.analisis?.analisis;
  if (!a) return null;
  // Al cerrar la entrevista se audita de nuevo con cómo quedaron las dudas; sin entrevista, vale la primera.
  const fin = s.cierre?.auditoria;
  const controles = fin?.controles ?? a.auditoria.controles.map((c) => ({ ...c, aclarado: null }));
  const listo = fin ? fin.listo : a.auditoria.cuadra && !a.requiereEntrevista;
  const motivos = fin ? fin.motivos : listo ? [] : ['falta cerrar la entrevista'];
  return {
    listo,
    cuadra: fin ? fin.cuadra : a.auditoria.cuadra,
    motivos,
    controles: controles.map((c) => ({
      id: c.id,
      que: c.que,
      resultado: c.resultado,
      aclarado: c.aclarado,
      detalle: sinRut(c.detalle),
      fuentes: c.fuentes.map((f) => FUENTE[f] ?? f),
      meses: c.meses.map((m) => m.mes),
    })),
  };
}
const prom = (xs: number[]) => (xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : 0);

function serie(fuente: string, mide: string, porMes: number[] | null): SerieVentas | null {
  if (!porMes || !porMes.some((x) => x > 0)) return null;
  const conDato = porMes.filter((x) => x > 0);
  return { fuente, mide, porMes, promedio: prom(conDato), mesesConDato: conDato.length };
}

function frase(dudas: Duda[], faltan: Pendiente[], cal: Informe['calificacion'], aud: Informe['auditoria']): string {
  const n = (e: Duda['estado']) => dudas.filter((d) => d.estado === e).length;
  const una = (c: { global: number | null; semaforo: string | null }, de100: boolean) => (c.global == null ? `sin nota (${c.semaforo ?? '-'})` : `${coma(c.global)}${de100 ? ' de 100' : ''} (${c.semaforo ?? '-'})`);
  const nota = !cal
    ? ''
    : cal.inicial.global == null && (!cal.final || cal.final.global == null)
      ? `El modelo de riesgo no dio calificación${cal.filtro && !cal.filtro.pasa ? ' porque no pasó su filtro (el detalle va en la calificación)' : ''}. `
      : `Calificación ${una(cal.inicial, true)}${cal.final ? ` y, con lo aclarado, ${una(cal.final, false)}` : ''}. `;
  const estado = !aud ? '' : aud.listo ? ' Está listo para compartir.' : ` Todavía no está listo: ${aud.motivos.join('; ')}.`;
  if (!dudas.length) return `${nota}Sus fuentes dicen lo mismo: no hubo nada que aclarar.${estado}`;
  const partes = [`${nota}${numero(n('validada'))} de ${numero(dudas.length)} dudas validadas con una fuente o un documento`];
  if (n('explicada')) partes.push(`${numero(n('explicada'))} explicada${n('explicada') > 1 ? 's' : ''} por la pyme sin respaldo`);
  if (n('abierta')) partes.push(`${numero(n('abierta'))} abierta${n('abierta') > 1 ? 's' : ''}`);
  const obligatorios = faltan.filter((p) => p.obligatorio);
  const falta = obligatorios.length ? ` Falta subir: ${obligatorios.map((p) => p.titulo.charAt(0).toLowerCase() + p.titulo.slice(1)).join('; ')}.` : '';
  return `${partes.join(', ')}.${falta}${estado}`;
}

export function armarInformeCon(s: Sesion, d: DatosJuntados): Informe {
  const c = d.cruce;
  const a = s.analisis?.analisis;
  const calificacion: Informe['calificacion'] = a
    ? {
        inicial: { global: a.calificacion.global, tramo: a.calificacion.tramo, semaforo: a.calificacion.semaforo },
        final: s.cierre?.calificacion ?? null,
        estadoFinal: s.cierre?.estado ?? null,
        filtro: s.cierre?.filtro ?? null,
        areas: a.areas,
        guion: a.redaccion?.source ?? null,
        analisis: resumenDe(s) ?? '',
      }
    : null;
  const auditoria = auditoriaDe(s);
  const faltan = s.pendientes.filter((p) => p.estado === 'por_subir' || p.estado === 'no_calza');
  const subidos = s.pendientes.filter((p) => p.documento);
  const erp = ventasErp(d);
  const series = [
    serie('SII vía Fapro', 'ventas con boletas y facturas (con IVA)', c.sii),
    serie('Payku', 'cobros en línea y con tarjeta', c.payku.length ? c.payku : null),
    serie('Banco vía Fintoc', 'depósitos en efectivo', c.efectivoBanco),
    serie('Sistema de ventas (ERP)', 'ventas registradas en la caja', c.erp),
  ].filter((x): x is SerieVentas => x !== null);
  const tgr = d.hechos.deuda_tgr_sin_convenio_clp;
  const ventasUf = typeof d.hechos.ventas_uf_anual === 'number' ? d.hechos.ventas_uf_anual : null;
  const { opciones } = ordenarFinancistas(cargarFinancistas(), perfilFinancistas(d, s.caso));

  return {
    version: VERSION_INFORME,
    generado: new Date().toISOString(),
    sesion: s.id,
    privado: modoPrivado(),
    resumen: {
      frase: frase(s.dudas, faltan, calificacion, auditoria),
      listo: auditoria?.listo ?? null,
      validadas: s.dudas.filter((x) => x.estado === 'validada').length,
      explicadas: s.dudas.filter((x) => x.estado === 'explicada').length,
      abiertas: s.dudas.filter((x) => x.estado === 'abierta').length,
      documentosSubidos: subidos.length,
      documentosPorSubir: faltan.length,
    },
    calificacion,
    auditoria,
    empresa: {
      nombre: s.caso.empresa,
      rubro: d.perfil.rubro,
      antiguedadMeses: d.perfil.antiguedadMeses,
      tamano: (() => {
        const seg = segmentoDe(ventasUf);
        return seg === 'pequena' ? 'pequeña empresa' : seg === 'micro' ? 'microempresa' : seg === 'mediana' ? 'mediana empresa' : seg === 'grande' ? 'empresa grande' : null;
      })(),
      ventasUfAnual: ventasUf,
      identidadVerificada: d.perfil.kyc.ok,
    },
    pedido: s.caso.pedido,
    ventas: {
      meses: c.meses,
      declaradoMes: c.declaradoMes,
      series,
      ultimosTresMesesSii: c.sii.length >= 3 ? prom(c.sii.slice(-3)) : null,
      caida: c.promedio.payku ? null : caidaDeVentas(d),
    },
    obligaciones: {
      deudaTesoreriaSinConvenio: typeof tgr === 'number' ? tgr : null,
      f29PeriodosFaltantes: typeof d.hechos.f29_periodos_faltantes === 'number' ? d.hechos.f29_periodos_faltantes : null,
      observacionesSii: typeof d.hechos.sii_observaciones_vigentes === 'number' ? d.hechos.sii_observaciones_vigentes : null,
    },
    socios: d.perfil.accionistas.map((a) => ({
      nombre: d.identidades[a.id]?.nombre ?? a.id,
      porcentaje: a.porcentaje,
      sancionesCmf: a.sanciones,
      validadoEnCarpeta: a.validado,
    })),
    dudas: s.dudas.map((x) => ({
      id: x.id,
      titulo: x.titulo,
      queNoCalza: x.queNoCalza,
      estado: x.estado,
      conQue: x.conQue,
      loQueDijo: x.loQueDijo,
      actualizada: x.actualizada,
      documentos: s.pendientes.filter((p) => p.duda === x.id && p.documento).map((p) => p.id),
      origen: x.guion?.origen ?? 'cruce',
      severidad: x.guion?.severidad ?? null,
      dato: x.guion?.dato ?? null,
    })),
    documentos: subidos.map((p) => {
      const a = p.analisis as Analisis | null;
      return {
        pendiente: p.id,
        titulo: p.titulo,
        tipo: p.tipo,
        archivo: p.documento?.nombre ?? '',
        subido: p.documento?.subido ?? '',
        estado: p.estado,
        leidoCon: a?.source ?? 'sin_analizar',
        resumen: (a?.datos as { resumen?: string } | null)?.resumen ?? null,
        datos: a?.datos ?? null,
        revision: p.revision,
      };
    }),
    faltan: faltan.map((p) => ({ pendiente: p.id, titulo: p.titulo, paraQue: p.paraQue, obligatorio: p.obligatorio, estado: p.estado })),
    financistas: opciones.slice(0, 3).map((o) => ({ nombre: o.corto, porQue: o.porQue, ojo: o.ojo, documentos: o.documentos })),
    fuentes: Object.entries(d.fuentes).map(([nombre, f]) => ({ nombre, ok: f.ok, source: f.source, ms: f.ms })),
    conversaciones: s.conversaciones,
    avisos: [
      ...(a ? ['La calificación la calcula el modelo de riesgo con los datos de las fuentes; la segunda suma lo que se aclaró en la entrevista y en los documentos.'] : []),
      ...(auditoria ? ['Antes de darlo por listo se revisa que cada fuente cuadre con las demás; lo que no cuadra se conversa o se respalda con un documento.'] : []),
      'Es una guía para preparar la conversación con el banco: la decisión de prestar la toma siempre una persona del banco o del financista.',
      'Cada cifra viene de la fuente que se indica; lo que dijo la pyme y no tiene respaldo queda como "explicada".',
      'Los financistas se ordenan solo por sus requisitos públicos; la lista no depende de quién le paga a Antesala.',
      ...(erp && erp.meses < c.meses.length ? [`El sistema de ventas tiene datos desde ${mesNombre(erp.desde)}: su promedio es solo de esos meses.`] : []),
      ...(typeof tgr === 'number' && tgr > 0 && s.dudas.every((x) => x.tema !== 'deuda_tesoreria') ? ['Hay deuda con la Tesorería que no alcanzó a ser una duda de la entrevista.'] : []),
    ],
  };
}

export async function armarInforme(s: Sesion): Promise<Informe> {
  const d = await datosDe(s);
  if (s.analisis) await recalcular(s);
  return armarInformeCon(s, d);
}
