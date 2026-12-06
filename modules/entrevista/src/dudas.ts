// Las dudas que salen al cruzar las fuentes y las reglas con que se aclaran.
// El estado de una duda lo decide este código, nunca el modelo: el prompt se puede saltar, un if no.
//   validada  → la prueba una fuente o un documento
//   explicada → lo dijo la pyme y no hay cómo probarlo
//   abierta   → falta algo
import type { DatosJuntados } from '../../senales/src/index.ts';
import type { DeudaTgr, RepresentanteFapro } from '../../senales/src/fapro.ts';
import type { CasoPyme } from './caso-demo.ts';
import type { DudaGuion } from '../../analista/src/index.ts';
import { mesNombre, millones, nombrePropio, numero, plata, sinParentesisFinal } from './texto.ts';

export type EstadoDuda = 'abierta' | 'validada' | 'explicada';
/** `01` a `03` en el cruce de la prueba privada; `T10`, `T5-…` o `R-…` cuando las dudas salen del analista. */
export type IdDuda = string;
/** Qué regla la revisa. `modelo`: una duda del modelo de riesgo que se aclara con la explicación (o un documento). */
export type TemaDuda = 'ventas' | 'socio_con_sancion' | 'deuda_tesoreria' | 'uso_de_la_plata' | 'modelo';

/** Lo que trae el analista para cada duda: lo decidido por el código y cómo decirlo (Claude o la plantilla). */
export interface GuionDuda {
  origen: DudaGuion['origen'];
  area: string;
  severidad: DudaGuion['severidad'];
  /** El dato técnico del modelo o de la regla, tal cual (para el informe, no para leerlo en voz alta). */
  dato: string;
  fuente: string;
  objetivo: string;
  cierraCon: DudaGuion['cierraCon'];
  /** Los meses que hay que respaldar (AAAA-MM): los del id (T5-2025-12-2026-09) o los que no cuadran en la auditoría. */
  meses: string[];
  porQueImporta: string;
  pregunta: string;
  repregunta: string;
  siCalza: string;
}

export interface Duda {
  id: IdDuda;
  tema: TemaDuda;
  titulo: string;
  /** Qué no calzó, fuente contra fuente, en una o dos frases. */
  queNoCalza: string;
  estado: EstadoDuda;
  /** Con qué se aclaró (fuente o documento), o qué falta. */
  conQue: string | null;
  /** Lo que respondió la pyme. */
  loQueDijo: string | null;
  actualizada: string | null;
  /** Solo si salió del analista. */
  guion?: GuionDuda;
}

/** La regla que revisa cada duda del analista, por su id. */
export function temaDe(id: string): TemaDuda {
  if (id.startsWith('R-VENTAS')) return 'ventas';
  if (id.startsWith('R-SANCION')) return 'socio_con_sancion';
  if (id.startsWith('R-COTIZACION')) return 'uso_de_la_plata';
  if (/^T6(\b|-)/.test(id)) return 'deuda_tesoreria';
  return 'modelo';
}

/** Lo que dice la pregunta antes de preguntar: el dato en palabras simples, para la pantalla. */
function enSimple(d: DudaGuion): string {
  const antes = d.pregunta.split('¿')[0].trim();
  return antes.length >= 20 ? antes : d.queNoCalza;
}

/**
 * Cuando Claude termina el guion, las dudas que ya salieron con el texto de la plantilla toman el suyo. Cambia solo
 * cómo se dice cada una, en el mismo objeto: su estado y lo que la pyme ya aclaró se quedan como estaban.
 */
export function ponerTextoDelGuion(dudas: Duda[], guion: DudaGuion[]): void {
  for (const d of dudas) {
    const g = guion.find((x) => x.id === d.id);
    if (!g || !d.guion) continue;
    d.queNoCalza = enSimple(g);
    Object.assign(d.guion, { porQueImporta: g.porQueImporta, pregunta: g.pregunta, repregunta: g.repregunta, siCalza: g.siCalza });
  }
}

/** Las dudas del guion del analista, en el formato de la pantalla y las herramientas. Quedan en el orden del guion. */
/** De qué control de la auditoría nace cada duda de cuadre. */
export const CONTROL_DE_DUDA: Record<string, string> = {
  'R-CUADRE-VENTAS': 'C-VENTAS',
  'R-CUADRE-TARJETA': 'C-TARJETA',
  'R-CUADRE-EFECTIVO': 'C-EFECTIVO',
  'R-CUADRE-PAYKU': 'C-PAYKU-BANCO',
  'R-CUADRE-SOCIOS': 'C-SOCIOS',
};

interface AuditoriaMeses {
  controles: { id: string; meses: { mes: string }[] }[];
}

function mesesDe(id: string, auditoria: AuditoriaMeses | null): string[] {
  const control = auditoria?.controles.find((c) => c.id === CONTROL_DE_DUDA[id]);
  if (control) return control.meses.map((m) => m.mes);
  return id.match(/\d{4}-\d{2}/g) ?? [];
}

export function dudasDelGuion(dudas: DudaGuion[], auditoria: AuditoriaMeses | null = null): Duda[] {
  return dudas.map((d) => ({
    id: d.id,
    tema: temaDe(d.id),
    titulo: d.titulo,
    queNoCalza: enSimple(d),
    estado: 'abierta',
    conQue: null,
    loQueDijo: null,
    actualizada: null,
    guion: {
      origen: d.origen,
      area: d.area,
      severidad: d.severidad,
      dato: d.queNoCalza,
      fuente: d.fuente,
      objetivo: d.objetivo,
      cierraCon: d.cierraCon,
      meses: mesesDe(d.id, auditoria),
      porQueImporta: d.porQueImporta,
      pregunta: d.pregunta,
      repregunta: d.repregunta,
      siCalza: d.siCalza,
    },
  }));
}

/** Diferencia entre lo declarado y lo cobrado por Payku sobre la que se pregunta (p03 de preguntas_entrevista: ~15%). */
export const UMBRAL_DUDA_VENTAS = 0.15;
/** Cuánto puede separarse lo declarado de lo que dice el SII para darlo por validado. */
export const TOLERANCIA_SII = 0.05;

const prom = (xs: number[]) => (xs.length ? Math.round(xs.reduce((s, x) => s + x, 0) / xs.length) : 0);

/** Las ventas del SII de los últimos 3 meses cayeron a menos del 60% de los meses anteriores. */
export function caidaDeVentas(d: DatosJuntados): { antes: number; ultimos: number; hasta: string } | null {
  const sii = d.cruce.sii;
  if (sii.length < 6) return null;
  const antes = prom(sii.slice(0, -3));
  const ultimos = prom(sii.slice(-3));
  return antes > 0 && ultimos < antes * 0.6 ? { antes, ultimos, hasta: d.cruce.meses[d.cruce.meses.length - 4] ?? '' } : null;
}

/** Lo que registra su sistema de ventas, solo en los meses en que lo usó. */
export function ventasErp(d: DatosJuntados): { promedio: number; desde: string; meses: number } | null {
  const erp = d.cruce.erp;
  if (!erp) return null;
  const idx = erp.map((x, i) => (x > 0 ? i : -1)).filter((i) => i >= 0);
  if (!idx.length) return null;
  return { promedio: prom(idx.map((i) => erp[i])), desde: d.cruce.meses[idx[0]], meses: idx.length };
}

/** Deuda con la Tesorería que no está en un convenio de pago. */
export const deudaSinConvenio = (deudas: DeudaTgr[]): number =>
  deudas.filter((x) => !x.has_tgr_agreement).reduce((s, x) => s + (Number(x.total) || 0), 0);

export function dudasIniciales(d: DatosJuntados, caso: CasoPyme): Duda[] {
  const dudas: Omit<Duda, 'id'>[] = [];
  const base = { estado: 'abierta' as const, conQue: null, loQueDijo: null, actualizada: null };
  const p = d.cruce.promedio;
  const declarado = d.cruce.declaradoMes;
  const caida = p.payku ? null : caidaDeVentas(d);
  const erp = ventasErp(d);

  if (caida) {
    // Sin Payku: lo que se pregunta es por qué bajaron las ventas en el SII.
    dudas.push({
      ...base,
      tema: 'ventas',
      titulo: 'Ventas al mes',
      queNoCalza:
        `En el SII, vía Fapro, vendías ${millones(caida.antes)} al mes hasta ${mesNombre(caida.hasta)} y en los últimos tres meses ${millones(caida.ultimos)} al mes.` +
        (declarado ? ` Declaraste ${plata(declarado)} al mes.` : '') +
        (erp ? ` En tu sistema de ventas registras ${millones(erp.promedio)} al mes desde ${mesNombre(erp.desde)}.` : ''),
    });
  } else if (declarado && !p.payku && p.sii && Math.abs(declarado - p.sii) / declarado > UMBRAL_DUDA_VENTAS) {
    dudas.push({ ...base, tema: 'ventas', titulo: 'Ventas al mes', queNoCalza: `Declaraste ${plata(declarado)} al mes y el SII, vía Fapro, muestra ${plata(p.sii)}.` });
  } else if (declarado && p.payku && Math.abs(declarado - p.payku) / declarado > UMBRAL_DUDA_VENTAS) {
    dudas.push({
      ...base,
      tema: 'ventas',
      titulo: 'Ventas al mes',
      queNoCalza: p.sii
        ? `Declaraste ${plata(declarado)} al mes. El SII, vía Fapro, dice ${millones(p.sii)} y tus cobros en Payku ${millones(p.payku)}: ${plata(p.sinPayku)} al mes no pasan por Payku.`
        : `Declaraste ${plata(declarado)} al mes y tus cobros en Payku suman ${plata(p.payku)}.`,
    });
  }

  const sancionado = d.perfil.accionistas.find((a) => a.sanciones > 0);
  if (sancionado) {
    const id = d.identidades[sancionado.id];
    const s = id?.sancionesCmf[0];
    dudas.push({
      ...base,
      tema: 'socio_con_sancion',
      titulo: 'Socio con sanción',
      queNoCalza: `${nombrePropio(id?.nombre ?? 'Un socio')}, socia con ${numero(sancionado.porcentaje)}%, tiene una sanción de la CMF${s ? ` de ${s.year}: ${sinParentesisFinal(s.subject).toLowerCase()}` : ''}. La encontró Croma.`,
    });
  }

  const tgr = d.hechos.deuda_tgr_sin_convenio_clp;
  if (typeof tgr === 'number' && tgr > 0) {
    dudas.push({
      ...base,
      tema: 'deuda_tesoreria',
      titulo: 'Deuda con la Tesorería',
      queNoCalza: `Tienes ${plata(tgr)} en deudas con la Tesorería sin convenio de pago. Lo vio Fapro.`,
    });
  }

  if (!caso.pedido.cotizacion) {
    dudas.push({
      ...base,
      tema: 'uso_de_la_plata',
      titulo: 'Uso de la plata',
      queNoCalza: `Pides ${plata(caso.pedido.monto)} a ${numero(caso.pedido.plazoMeses)} meses para ${caso.pedido.para} y no hay cotización.`,
    });
  }
  // Las herramientas aceptan las dudas 01 a 03: se numeran en orden y quedan las tres primeras.
  return dudas.slice(0, 3).map((x, i) => ({ ...x, id: `0${i + 1}` }));
}

export interface Revision {
  estado: EstadoDuda;
  conQue: string;
  /** Lo que lee el agente: el resultado en una o dos frases, con las cifras ya escritas. */
  texto: string;
  data: Record<string, unknown>;
}

/** ¿El efectivo de cada mes es parejo? (variación menor a 15% respecto del promedio) */
function parejo(xs: number[]): boolean {
  if (xs.length < 3) return false;
  const m = xs.reduce((s, x) => s + x, 0) / xs.length;
  if (m <= 0) return false;
  const desv = Math.sqrt(xs.reduce((s, x) => s + (x - m) ** 2, 0) / xs.length);
  return desv / m < 0.15;
}

/** Duda 01: lo declarado se valida con el SII (boletas y facturas). El banco y el ERP suman testigos del efectivo. */
export function revisarVentas(d: DatosJuntados): Revision {
  const p = d.cruce.promedio;
  const declarado = d.cruce.declaradoMes ?? 0;
  const caida = p.payku ? null : caidaDeVentas(d);
  if (caida) {
    // Se valida si lo de los últimos tres meses en el SII calza con lo declarado; si no, lo explica la pyme.
    const data = { declarado, siiAntes: caida.antes, siiUltimos: caida.ultimos, hasta: caida.hasta };
    if (declarado > 0 && Math.abs(declarado - caida.ultimos) / declarado <= UMBRAL_DUDA_VENTAS) {
      return {
        estado: 'validada',
        conQue: `SII vía Fapro: ${millones(caida.ultimos)} al mes en los últimos tres meses, como declaraste.`,
        texto: `Validada con documento. En el SII tus ventas de los últimos tres meses suman ${plata(caida.ultimos)} al mes, como declaraste.`,
        data,
      };
    }
    return {
      estado: 'explicada',
      conQue: `Lo dijo la pyme. El SII, vía Fapro, confirma la baja: ${millones(caida.ultimos)} al mes en los últimos tres meses.`,
      texto: `No la puedo validar con un documento: el SII muestra ${plata(caida.ultimos)} al mes en los últimos tres meses${declarado ? ` y declaraste ${plata(declarado)}` : ''}. Queda como explicada por ti, y el banco verá la baja.`,
      data,
    };
  }
  const calzaSii = declarado > 0 && p.sii > 0 && Math.abs(declarado - p.sii) / declarado <= TOLERANCIA_SII && p.sii > p.payku;
  const porMes = d.cruce.sii.map((x, i) => x - (d.cruce.payku[i] ?? 0));
  const esParejo = parejo(porMes);
  const testigos: string[] = [];
  if (p.efectivoBanco) testigos.push(`tu banco, vía Fintoc, muestra depósitos en efectivo por ${plata(p.efectivoBanco)} al mes`);
  if (p.efectivoErp) testigos.push(`tu sistema de ventas registra ${plata(p.efectivoErp)} al mes cobrados en efectivo`);
  const data = { declarado, sii: p.sii, payku: p.payku, sinPayku: p.sinPayku, efectivoBanco: p.efectivoBanco ?? null, efectivoErp: p.efectivoErp ?? null, parejo: esParejo };

  if (calzaSii) {
    return {
      estado: 'validada',
      conQue: `SII vía Fapro: boletas y facturas por ${millones(p.sii)} al mes en 12 meses${testigos.length ? `; además ${testigos.join(' y ')}` : ''}.`,
      texto: `Validada con documento. En el SII tus boletas y facturas suman ${plata(p.sii)} al mes${p.payku ? `; sin Payku quedan ${plata(p.sinPayku)}` : ''}${esParejo ? ', parejo cada mes' : ''}.${testigos.length ? ` Además, ${testigos.join(' y ')}.` : ''}`,
      data,
    };
  }
  return {
    estado: 'explicada',
    conQue: `Lo dijo la pyme. El SII, vía Fapro, muestra ${millones(p.sii)} al mes y no alcanza a respaldar lo declarado.`,
    texto: `No la puedo validar: declaraste ${plata(declarado)} al mes y el SII muestra ${plata(p.sii)}. Queda como explicada por ti, y el banco verá la diferencia.`,
    data,
  };
}

/**
 * Duda 02: el socio sancionado "solo puso capital". Danilo decidió (06-12, 04:00) que se valida con el SII:
 * si no figura como representante vigente, queda validada. Si figura, no calza y queda abierta.
 */
export function revisarSocio(d: DatosJuntados, representantes: RepresentanteFapro[]): Revision {
  const sancionado = d.perfil.accionistas.find((a) => a.sanciones > 0);
  const id = sancionado ? d.identidades[sancionado.id] : undefined;
  if (!sancionado || !id) {
    return { estado: 'abierta', conQue: 'No hay socio con sanción en el cruce.', texto: 'En el cruce no hay un socio con sanción: no hay nada que revisar en esta duda.', data: {} };
  }
  const nombre = nombrePropio(id.nombre);
  const rutSocio = id.rut.replace(/[.\s]/g, '').toUpperCase();
  const esRepresentante = representantes.some(
    (r) => r.vigente === '1' && !r.fecha_termino_representante && `${r.rut_representante}-${r.dv_representante}`.toUpperCase() === rutSocio,
  );
  const data = { porcentaje: sancionado.porcentaje, sanciones: sancionado.sanciones, esRepresentante, representantesVigentes: representantes.filter((r) => r.vigente === '1').length };
  if (!esRepresentante) {
    return {
      estado: 'validada',
      conQue: `SII vía Fapro: ${nombre} no figura como representante de la empresa; tiene ${numero(sancionado.porcentaje)}% del capital.`,
      texto: `Validada con documento. En el SII, ${nombre} no figura como representante de la empresa: es socia con ${numero(sancionado.porcentaje)}% del capital, sin poder para representarla.`,
      data,
    };
  }
  return {
    estado: 'abierta',
    conQue: `SII vía Fapro: ${nombre} figura como representante vigente.`,
    texto: `No calza: en el SII, ${nombre} figura como representante de la empresa. Queda abierta; pregúntale cómo participa en la administración.`,
    data,
  };
}

/** La deuda con la Tesorería se valida si ya no queda deuda sin convenio; si sigue, la explica la pyme. */
export function revisarTesoreria(deudas: DeudaTgr[]): Revision {
  const sinConvenio = deudaSinConvenio(deudas);
  const data = { sinConvenio, filas: deudas.length };
  if (sinConvenio === 0) {
    return { estado: 'validada', conQue: 'Tesorería vía Fapro: no quedan deudas sin convenio.', texto: 'Validada con documento: la Tesorería ya no muestra deudas sin convenio de pago.', data };
  }
  return {
    estado: 'explicada',
    conQue: `Lo dijo la pyme. La Tesorería, vía Fapro, sigue mostrando ${millones(sinConvenio)} sin convenio.`,
    texto: `La Tesorería sigue mostrando ${plata(sinConvenio)} sin convenio de pago. Queda como explicada por ti, y el banco la va a ver.`,
    data,
  };
}

/** Duda del uso de la plata: no tiene fuente directa. Sin cotización subida, queda abierta. */
export function revisarUso(caso: CasoPyme): Revision {
  if (caso.pedido.cotizacion) {
    return { estado: 'validada', conQue: 'Cotización subida por la pyme.', texto: 'Validada con documento: la cotización ya está en tu perfil.', data: { cotizacion: true } };
  }
  return {
    estado: 'abierta',
    conQue: 'Falta la cotización.',
    texto: 'No hay fuente que lo pruebe todavía: queda abierta hasta que subas la cotización en la pantalla.',
    data: { cotizacion: false },
  };
}
