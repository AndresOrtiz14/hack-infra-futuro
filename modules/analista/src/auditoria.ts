// La auditoría del informe: antes de darlo por listo, se revisa dato por dato que todo cuadre, fuente contra fuente.
// Es código, sin Claude. Lo que no cuadra pasa a ser ruido (la entrevista pregunta por eso), y al cerrar la entrevista
// se vuelve a auditar: el informe queda listo cuando cada cosa cuadra o quedó aclarada, y no falta nada por subir.
import type { Declarado, ExpedienteRiesgo } from '../../senales/src/expediente.ts';
import type { MovimientoFintoc } from '../../senales/src/fintoc.ts';
import { ultimosMeses } from '../../senales/src/base.ts';
import { UMBRAL_DECLARADO_SII, ventasSiiPromedio } from './ruido.ts';
import type { Ruido } from './ruido.ts';

export type ResultadoControl = 'cuadra' | 'no_cuadra' | 'sin_dato';

export interface Control {
  id: string;
  /** Qué se revisa, en simple. */
  que: string;
  resultado: ResultadoControl;
  /** Con qué cifras. */
  detalle: string;
  fuentes: string[];
  /** Los meses que no cuadran, con lo que dice cada fuente. */
  meses: { mes: string; a: number; b: number }[];
}

export interface Auditoria {
  revisado_en: string;
  /** true si ningún control da "no cuadra". Lo que no tiene dato se dice aparte, pero no cuenta como descuadre. */
  cuadra: boolean;
  controles: Control[];
}

/** Cuánto se pueden separar dos fuentes en un mes y seguir cuadrando. */
export const TOLERANCIA = { ventas: 0.02, tarjeta: 0.03, efectivo: 0.03 } as const;
/** Payku deposita lo cobrado menos su comisión: lo abonado en el banco tiene que estar entre estos dos. */
export const PAYKU_AL_BANCO = { min: 0.9, max: 1.005 } as const;

const millones = (n: number) => `${(n / 1e6).toFixed(1).replace('.', ',')} M`;
const sumar = (m: Map<string, number>, mes: string, monto: number) => m.set(mes, (m.get(mes) ?? 0) + monto);
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const nombreMes = (mes: string) => `${MESES[Number(mes.slice(5, 7)) - 1]} de ${mes.slice(0, 4)}`;

/** Compara dos series mes a mes con una tolerancia relativa. */
function mesAMes(id: string, que: string, fuentes: string[], meses: string[], a: Map<string, number> | null, b: Map<string, number> | null, tolerancia: number, nombres: [string, string], nota = ''): Control {
  if (!a?.size || !b?.size) return { id, que, resultado: 'sin_dato', detalle: `Falta ${!a?.size ? nombres[0] : nombres[1]}.`, fuentes, meses: [] };
  const fuera = meses
    .map((mes) => ({ mes, a: Math.round(a.get(mes) ?? 0), b: Math.round(b.get(mes) ?? 0) }))
    .filter((x) => Math.abs(x.a - x.b) > tolerancia * Math.max(x.a, x.b, 1));
  const ta = meses.reduce((s, m) => s + (a.get(m) ?? 0), 0);
  const tb = meses.reduce((s, m) => s + (b.get(m) ?? 0), 0);
  return {
    id, que, fuentes, meses: fuera,
    resultado: fuera.length ? 'no_cuadra' : 'cuadra',
    detalle: `${meses.length - fuera.length} de ${meses.length} meses cuadran. En ${meses.length} meses: ${nombres[0]} ${millones(ta)}, ${nombres[1]} ${millones(tb)}.${nota}`,
  };
}

export function auditar(x: ExpedienteRiesgo, banco: MovimientoFintoc[], declarado: Declarado): Auditoria {
  const meses = ultimosMeses(x.periodo.hasta.slice(0, 7), 12);
  const dentro = (fecha: string) => meses.includes(String(fecha).slice(0, 7));
  const erp = x.fuentes.ERP.estado === 'conectada' ? (x.fuentes.ERP.crudo as { documentos: any[]; pagos: any[] }) : null;
  const fa = x.fuentes.FA.crudo as Record<string, any> | null;
  const pk = x.fuentes.PK.estado === 'conectada' ? ((x.fuentes.PK.crudo as any)?.transacciones ?? []) as any[] : null;

  // Las series de cada fuente, por mes (con IVA).
  let ventasErp: Map<string, number> | null = null;
  let tarjetaErp: Map<string, number> | null = null;
  let efectivoErp: Map<string, number> | null = null;
  if (erp) {
    ventasErp = new Map(); tarjetaErp = new Map(); efectivoErp = new Map();
    for (const d of erp.documentos.filter((d) => dentro(d.fecha))) sumar(ventasErp, d.fecha.slice(0, 7), d.tipo === 'nota_credito' ? -d.total : d.tipo === 'venta' ? d.total : 0);
    for (const p of erp.pagos.filter((p) => dentro(p.fecha))) {
      if (p.medio === 'efectivo') sumar(efectivoErp, p.fecha.slice(0, 7), p.monto);
      if (p.medio === 'debito' || p.medio === 'credito') sumar(tarjetaErp, p.fecha.slice(0, 7), p.monto);
    }
  }
  // El sistema de ventas se mide desde el primer mes en que registra ventas: antes, la pyme no lo usaba.
  // Sin ningún mes con ventas, es como si no estuviera.
  const desde = ventasErp ? meses.find((m) => (ventasErp!.get(m) ?? 0) > 0) : undefined;
  if (!desde) ventasErp = tarjetaErp = efectivoErp = null;
  const mesesErp = desde ? meses.filter((m) => m >= desde) : meses;
  const nota = desde && mesesErp.length < meses.length ? ` Se mide desde ${nombreMes(desde)}, cuando empezó a usar el sistema de ventas.` : '';
  const filasSii = (fa?.resumen_mensual?.data?.data ?? []) as { operacion: string; periodo: string; total_neto: string }[];
  const ventasSii = new Map<string, number>();
  for (const f of filasSii) {
    const mes = `${String(f.periodo).slice(0, 4)}-${String(f.periodo).slice(4, 6)}`;
    if (f.operacion === 'VENTA' && meses.includes(mes)) sumar(ventasSii, mes, Number(f.total_neto) * 1.19);
  }
  let payku: Map<string, number> | null = null;
  if (pk) {
    payku = new Map();
    for (const t of pk) if (t.status === 'success' && t.nullify?.status !== 'complete' && dentro(t.created_at)) sumar(payku, t.created_at.slice(0, 7), Number(t.amount));
  }
  const depositos = new Map<string, number>();
  let abonosPayku = 0;
  for (const m of banco.filter((m) => dentro(m.post_date) && m.amount > 0)) {
    if (/DEP[OÓ]SITO.*EFECTIVO/i.test(m.description)) sumar(depositos, m.post_date.slice(0, 7), m.amount);
    if (/PAYKU/i.test(m.description)) abonosPayku += m.amount;
  }

  const controles: Control[] = [
    mesAMes('C-VENTAS', 'Lo vendido en el sistema de ventas, menos lo devuelto, es lo que se informó al SII', ['ERP', 'FA'], mesesErp, ventasErp, ventasSii, TOLERANCIA.ventas, ['el sistema de ventas', 'el SII'], nota),
    mesAMes('C-TARJETA', 'Lo cobrado con tarjeta en el sistema de ventas es lo que pasó por Payku', ['ERP', 'PK'], mesesErp, tarjetaErp, payku, TOLERANCIA.tarjeta, ['tarjeta en el sistema', 'Payku'], nota),
    mesAMes('C-EFECTIVO', 'El efectivo del sistema de ventas se depositó en el banco', ['ERP', 'banco'], mesesErp, efectivoErp, banco.length ? depositos : null, TOLERANCIA.efectivo, ['efectivo en el sistema', 'depósitos en efectivo'], nota),
  ];

  // Payku → banco, en el total del periodo (Payku abona días después: un cobro de fin de mes cae al mes siguiente).
  const cobrado = payku ? [...payku.values()].reduce((a, b) => a + b, 0) : 0;
  controles.push(!payku || !banco.length
    ? { id: 'C-PAYKU-BANCO', que: 'Lo cobrado por Payku llegó al banco', resultado: 'sin_dato', detalle: `Falta ${!payku ? 'Payku' : 'el banco'}.`, fuentes: ['PK', 'banco'], meses: [] }
    : {
      id: 'C-PAYKU-BANCO', que: 'Lo cobrado por Payku llegó al banco', fuentes: ['PK', 'banco'], meses: [],
      resultado: cobrado && abonosPayku / cobrado >= PAYKU_AL_BANCO.min && abonosPayku / cobrado <= PAYKU_AL_BANCO.max ? 'cuadra' : 'no_cuadra',
      detalle: `Payku cobró ${millones(cobrado)} y abonó ${millones(abonosPayku)} en el banco (${String(cobrado ? Math.round((abonosPayku / cobrado) * 1000) / 10 : 0).replace('.', ',')} %, después de su comisión).`,
    });

  // Lo que declara contra el SII.
  const sii = ventasSiiPromedio(x);
  controles.push(!declarado.ventasMes || !sii
    ? { id: 'C-DECLARADO', que: 'Lo que declara la pyme calza con el SII', resultado: 'sin_dato', detalle: !declarado.ventasMes ? 'No declaró sus ventas.' : 'Falta el SII.', fuentes: ['DEC', 'FA'], meses: [] }
    : {
      id: 'C-DECLARADO', que: 'Lo que declara la pyme calza con el SII', fuentes: ['DEC', 'FA'], meses: [],
      resultado: Math.abs(declarado.ventasMes / sii - 1) <= UMBRAL_DECLARADO_SII ? 'cuadra' : 'no_cuadra',
      detalle: `Declara ${millones(declarado.ventasMes)} al mes; el SII, ${millones(sii)} en promedio.`,
    });

  // Los socios vigentes suman el 100 %.
  const socios = ((fa?.socios?.data?.Socios ?? []) as { vigente: string; porcentaje_capital: string }[]).filter((s) => s.vigente === '1');
  const suma = socios.reduce((s, x) => s + Number(x.porcentaje_capital), 0);
  controles.push(!socios.length
    ? { id: 'C-SOCIOS', que: 'Los socios suman el 100 %', resultado: 'sin_dato', detalle: 'El SII no entregó socios.', fuentes: ['FA'], meses: [] }
    : { id: 'C-SOCIOS', que: 'Los socios suman el 100 %', fuentes: ['FA'], meses: [], resultado: Math.abs(suma - 100) <= 0.5 ? 'cuadra' : 'no_cuadra', detalle: `${socios.length} socios vigentes suman ${String(Math.round(suma * 10) / 10).replace('.', ',')} %.` });

  // Quien entra representa a la empresa.
  const reps = ((fa?.representantes?.data?.representantes ?? []) as { rut_representante: string; dv_representante: string; vigente: string }[]).filter((r) => r.vigente === '1').map((r) => `${r.rut_representante}-${r.dv_representante}`);
  const entra = (x.fuentes.KYC.crudo as any)?.representante?.rut as string | undefined;
  const personaNatural = Number(x.pyme.rut.split('-')[0]) < 50_000_000;
  controles.push(personaNatural
    ? { id: 'C-REPRESENTANTE', que: 'Quien entra representa a la empresa', resultado: 'cuadra', detalle: 'Es persona natural: entra el mismo titular.', fuentes: ['KYC'], meses: [] }
    : { id: 'C-REPRESENTANTE', que: 'Quien entra representa a la empresa', fuentes: ['KYC', 'FA'], meses: [], resultado: !reps.length || !entra ? 'sin_dato' : reps.includes(entra) ? 'cuadra' : 'no_cuadra', detalle: entra ? `Entró ${entra}; representantes vigentes en el SII: ${reps.join(', ') || 'ninguno'}.` : 'Sin verificación de identidad.' });

  return { revisado_en: new Date().toISOString(), cuadra: !controles.some((c) => c.resultado === 'no_cuadra'), controles };
}

/** Lo que no cuadra y no está ya entre las dudas pasa a ser ruido: la entrevista pregunta por eso. */
export function ruidoDeAuditoria(a: Auditoria, yaHay: Ruido[]): Ruido[] {
  const hay = (prefijo: string) => yaHay.some((r) => r.id === prefijo || r.id.startsWith(`${prefijo}-`));
  const meses = (c: Control) => c.meses.length ? ` Meses que no cuadran: ${c.meses.map((m) => `${m.mes} (${millones(m.a)} contra ${millones(m.b)})`).join(', ')}.` : '';
  const nuevo: Ruido[] = [];
  for (const c of a.controles.filter((c) => c.resultado === 'no_cuadra')) {
    const base = { origen: 'regla' as const, fuente: c.fuentes.join('+'), titulo: c.que };
    if (c.id === 'C-VENTAS' && !hay('T2'))
      nuevo.push({ ...base, id: 'R-CUADRE-VENTAS', area: 'gestion_y_vision', severidad: 'alta', queNoCalza: `${c.detalle}${meses(c)}`, objetivo: 'explicar por qué lo que registra su sistema de ventas no es lo que informa al SII', cierraCon: { documento: 'respaldo_ventas', fuente: null } });
    if (c.id === 'C-TARJETA')
      nuevo.push({ ...base, id: 'R-CUADRE-TARJETA', area: 'flujo_de_caja', severidad: 'media', queNoCalza: `${c.detalle}${meses(c)}`, objetivo: 'explicar si cobra con tarjeta por otra máquina además de Payku', cierraCon: { documento: 'respaldo_ventas', fuente: null } });
    if (c.id === 'C-EFECTIVO')
      nuevo.push({ ...base, id: 'R-CUADRE-EFECTIVO', area: 'flujo_de_caja', severidad: 'alta', queNoCalza: `${c.detalle}${meses(c)}`, objetivo: 'explicar qué pasa con el efectivo que no se deposita, o de dónde sale el que se deposita de más', cierraCon: { documento: 'respaldo_ventas', fuente: null } });
    if (c.id === 'C-PAYKU-BANCO')
      nuevo.push({ ...base, id: 'R-CUADRE-PAYKU', area: 'flujo_de_caja', severidad: 'media', queNoCalza: c.detalle, objetivo: 'explicar a qué cuenta le abona Payku', cierraCon: { documento: 'respaldo_ventas', fuente: null } });
    if (c.id === 'C-SOCIOS')
      nuevo.push({ ...base, id: 'R-CUADRE-SOCIOS', area: 'identidad_y_socios', severidad: 'media', queNoCalza: c.detalle, objetivo: 'saber quiénes son los dueños hoy y con qué porcentaje', cierraCon: { documento: 'escritura_sociedad', fuente: null } });
    // C-DECLARADO ya es la regla R-VENTAS-DECLARADAS. C-REPRESENTANTE no se conversa: sin eso no se entra.
  }
  return nuevo;
}

// ---------- al cerrar la entrevista ----------

/** Qué duda nace de cada control que no cuadra. */
const DUDA_DE_CONTROL: Record<string, string[]> = {
  'C-VENTAS': ['R-CUADRE-VENTAS', 'T2'], 'C-TARJETA': ['R-CUADRE-TARJETA'], 'C-EFECTIVO': ['R-CUADRE-EFECTIVO'],
  'C-PAYKU-BANCO': ['R-CUADRE-PAYKU'], 'C-SOCIOS': ['R-CUADRE-SOCIOS'], 'C-DECLARADO': ['R-VENTAS-DECLARADAS'],
};

export interface AuditoriaFinal {
  /** Todo cuadra entre las fuentes, o lo que no cuadraba quedó aclarado en la entrevista. */
  cuadra: boolean;
  /** El informe se puede compartir: cuadra, no hay dudas abiertas y no falta nada por subir. */
  listo: boolean;
  controles: (Control & { aclarado: 'validada' | 'explicada' | 'abierta' | null })[];
  dudas: { validadas: number; explicadas: number; abiertas: number };
  /** Por qué todavía no está listo, en simple. */
  motivos: string[];
}

export function auditarCierre(a: Auditoria, estados: { id: string; estado: 'validada' | 'explicada' | 'abierta' }[], pendientes: number): AuditoriaFinal {
  const estadoDe = (ids: string[]) => {
    const e = estados.find((x) => ids.some((id) => x.id === id || x.id.startsWith(`${id}-`)));
    return e ? e.estado : null;
  };
  const controles = a.controles.map((c) => ({ ...c, aclarado: c.resultado === 'no_cuadra' ? estadoDe(DUDA_DE_CONTROL[c.id] ?? []) ?? 'abierta' : null }));
  const contar = (e: string) => estados.filter((x) => x.estado === e).length;
  const dudas = { validadas: contar('validada'), explicadas: contar('explicada'), abiertas: contar('abierta') };
  const motivos: string[] = [];
  for (const c of controles) {
    if (c.id === 'C-REPRESENTANTE' && c.resultado === 'no_cuadra') motivos.push('quien entró no aparece como representante de la empresa en el SII');
    else if (c.aclarado === 'abierta') motivos.push(`no cuadra y no se aclaró: ${c.que.charAt(0).toLowerCase()}${c.que.slice(1)}`);
  }
  if (dudas.abiertas) motivos.push(`${dudas.abiertas === 1 ? 'queda una duda abierta' : `quedan ${dudas.abiertas} dudas abiertas`}`);
  if (pendientes) motivos.push(`${pendientes === 1 ? 'falta subir un documento' : `faltan ${pendientes} documentos por subir`}`);
  const cuadra = !controles.some((c) => (c.id === 'C-REPRESENTANTE' && c.resultado === 'no_cuadra') || c.aclarado === 'abierta');
  return { cuadra, listo: cuadra && !dudas.abiertas && !pendientes, controles, dudas, motivos };
}
