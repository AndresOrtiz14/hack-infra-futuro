// El expediente que pide el modelo de riesgo de Marco (`modules/riesgo` del repo del equipo), armado con
// nuestros adaptadores. Cada fuente va como la entrega su API ("crudo"), con su estado:
//   DEC lo que declara la pyme · KYC quién es · ERP su sistema de ventas · PK Payku · FA Fapro (SII) · CR Croma.
// Forma: modules/riesgo/CLAUDE.md ("armar_expediente") y modules/riesgo/normalizar.py (qué lee de cada parte).
import { conTraza, mesAnterior, normalizarRut, ultimosMeses } from './base.ts';
import type { EventoTraza, Resultado } from './base.ts';
import * as fapro from './fapro.ts';
import * as payku from './payku.ts';
import * as fintoc from './fintoc.ts';
import * as croma from './croma.ts';
import * as higestio from './higestio.ts';
import { negocioPorRut } from './negocios-de-prueba.ts';
import { bancoDePrueba, cobrosDePrueba } from './cobros-de-prueba.ts';

type Estado = 'conectada' | 'vacia' | 'fallida';

export interface FuenteRiesgo {
  estado: Estado;
  motivo: string | null;
  obtenido_en: string;
  periodo: { desde: string | null; hasta: string | null };
  partes: Record<string, Estado>;
  mock: boolean;
  crudo: unknown;
}

export interface ExpedienteRiesgo {
  id: string;
  version: string;
  corte: string;
  periodo: { desde: string; hasta: string };
  pyme: { rut: string; razon_social: string; slug: string };
  consentimiento: { alcance: string[]; aceptado_en: string };
  fuentes: Record<'DEC' | 'KYC' | 'ERP' | 'PK' | 'FA' | 'CR', FuenteRiesgo>;
  trace: EventoTraza[];
}

export interface Declarado {
  montoSolicitado: number;
  plazoMeses: number;
  /** inversion | capital_de_trabajo | refinanciamiento… */
  destinoFondos: string;
  rubro: string;
  deudaFinanciera?: number;
  cuotasVigentesMes?: number;
  /** Lo que la pyme dice que vende al mes (con IVA). El modelo todavía no lo usa: va para el cruce. */
  ventasMes?: number;
  /** ¿Subió la cotización (o el respaldo) de lo que va a comprar? */
  cotizacion?: boolean;
}

export interface OpcionesExpediente {
  /** Fecha del corte `AAAA-MM-DD`. Entran los 13 meses cerrados anteriores. */
  hoy?: string;
  razonSocial: string;
  slug: string;
  declarado: Declarado;
  /** El subdominio en HiGestio, si lo usa y su dueño dio permiso. Sin él, el ERP queda "fallida". */
  subdominioHigestio?: string;
  /** La conexión de Fintoc (en modo grabado no hace falta). */
  banco?: { linkToken: string; cuentaId: string };
}

const ESTADO_OK = (r: Resultado<unknown>, vacio: boolean): Estado => (!r.ok ? 'fallida' : vacio ? 'vacia' : 'conectada');
const envolver = (data: unknown) => ({ status: 'success', data });
const finDeMes = (mes: string) => new Date(Date.UTC(Number(mes.slice(0, 4)), Number(mes.slice(5, 7)), 0)).toISOString().slice(0, 10);

function fuente(estado: Estado, crudo: unknown, o: { motivo?: string | null; partes?: Record<string, Estado>; desde?: string | null; hasta?: string | null; mock?: boolean } = {}): FuenteRiesgo {
  return {
    estado,
    motivo: o.motivo ?? null,
    obtenido_en: new Date().toISOString(),
    periodo: { desde: o.desde ?? null, hasta: o.hasta ?? null },
    partes: o.partes ?? {},
    mock: o.mock ?? false,
    crudo,
  };
}

/** `02/03/2020` → `2020-03-02 00:00:00`, como `start_activities_date` del perfil de Fapro. */
function inicioDesdeCarpeta(c: fapro.CarpetaTributaria | undefined): string | null {
  const texto = (c as Record<string, Record<string, unknown>> | undefined)?.['Datos del Contribuyente']?.['Fecha de Inicio de Actividades'];
  const m = typeof texto === 'string' ? texto.match(/^(\d{2})\/(\d{2})\/(\d{4})$/) : null;
  return m ? `${m[3]}-${m[2]}-${m[1]} 00:00:00` : null;
}

/** HiGestio entrega totales por mes: cada mes queda como un documento de venta por tipo y un pago por medio. */
function erpDesdeHigestio(v: higestio.VentasHiGestio, movimientos: fintoc.MovimientoFintoc[], rut: string, razonSocial: string, meses: string[]) {
  const documentos: Record<string, unknown>[] = [];
  const pagos: Record<string, unknown>[] = [];
  for (const m of v.meses.filter((x) => meses.includes(x.mes))) {
    const fecha = `${m.mes}-15`;
    const idsDelMes: string[] = [];
    for (const [tipo, t] of Object.entries(m.porDocumento)) {
      if (!t.total) continue;
      const id = `V-${m.mes}-${tipo}`;
      const neto = Math.round(t.total / 1.19);
      documentos.push({ id, tipo: 'venta', contraparte: `C-${tipo}`, fecha, neto, impuesto: t.total - neto, total: t.total, estado: 'pagado', vencimiento: null, numero_fiscal: null, costo: null, cantidad: t.ventas });
      idsDelMes.push(id);
    }
    if (m.devuelto) {
      const neto = Math.round(m.devuelto / 1.19);
      documentos.push({ id: `NC-${m.mes}`, tipo: 'nota_credito', contraparte: 'C-boleta', fecha, neto, impuesto: m.devuelto - neto, total: m.devuelto, estado: 'pagado', vencimiento: null, numero_fiscal: null });
    }
    // Los pagos no traen a qué documento van (son totales por medio): se cuelgan del primero del mes.
    for (const [medio, monto] of Object.entries(m.porMedio)) {
      if (monto) pagos.push({ id: `P-${m.mes}-${medio}`, documento: idsDelMes[0] ?? null, contraparte: 'C-boleta', fecha: finDeMes(m.mes), monto, medio, cuenta: medio === 'efectivo' ? 'caja' : 'banco' });
    }
  }
  return {
    adaptador: 'higestio-financiamiento',
    empresa: { id_fiscal: rut, pais: 'CL', razon_social: razonSocial, actividad: null, inicio: null },
    contrapartes: ['boleta', 'factura', 'ticket'].map((t) => ({ id: `C-${t}`, tipo: 'cliente', id_fiscal: null, nombre: `Ventas con ${t}` })),
    documentos,
    pagos,
    // Sin saldos: la ruta de HiGestio no los entrega y Fintoc solo da movimientos.
    cuentas: [],
    // El banco de la pyme, visto por Fintoc: el flujo de cada mes y sus egresos por concepto.
    movimientos: movimientos
      .filter((x) => meses.includes(x.post_date.slice(0, 7)))
      .map((x) => ({ cuenta: 'banco', fecha: x.post_date.slice(0, 10), monto: x.amount, concepto: x.description, referencia: x.id })),
  };
}

/** `banco` son los movimientos de Fintoc del periodo, aparte del ERP: la auditoría los cruza aunque no haya sistema de ventas. */
export async function armarExpediente(rutEmpresa: string, o: OpcionesExpediente): Promise<{ expediente: ExpedienteRiesgo; traza: EventoTraza[]; banco: fintoc.MovimientoFintoc[] }> {
  const rut = normalizarRut(rutEmpresa);
  const hoy = o.hoy ?? new Date().toISOString().slice(0, 10);
  const hasta = mesAnterior(hoy);
  const meses = ultimosMeses(hasta, 13);
  const periodo = { desde: `${meses[0]}-01`, hasta: finDeMes(hasta) };
  const traza: EventoTraza[] = [];
  const cuantos = (xs: unknown[]) => ({ filas: xs.length });
  const mock = (...rs: Resultado<unknown>[]) => rs.every((r) => r.source === 'mock');

  let [socios, reps, carpeta, ventas, tgr, cat, cobros, banco, erp, empresas] = await Promise.all([
    conTraza(traza, 'fapro_socios', { rut }, () => fapro.socios(rut), cuantos),
    conTraza(traza, 'fapro_representantes', { rut }, () => fapro.representantes(rut), cuantos),
    conTraza(traza, 'fapro_carpeta_tributaria', { rut }, () => fapro.carpetaTributaria(rut), () => ({})),
    conTraza(traza, 'fapro_ventas_por_mes', { rut }, () => fapro.ventasPorMes(rut), cuantos),
    conTraza(traza, 'fapro_deuda_tgr', { rut }, () => fapro.deudaTgr(rut), cuantos),
    conTraza(traza, 'fapro_categoria', { rut }, () => fapro.categoria(rut), () => ({})),
    conTraza(traza, 'payku_historial_cobros', { rut }, () => payku.historialCobros(rut), cuantos),
    conTraza(traza, 'fintoc_movimientos', { desde: periodo.desde, hasta: hoy }, () => fintoc.movimientos({ rut, desde: periodo.desde, hasta: hoy, ...o.banco }), cuantos),
    o.subdominioHigestio
      ? conTraza(traza, 'higestio_ventas', { subdominio: o.subdominioHigestio }, () => higestio.ventasDelNegocio(o.subdominioHigestio!, 13), (d) => ({ meses: d.meses.length }))
      : Promise.resolve(null),
    // El nombre con que la empresa está en el SII. Sin él (modo grabado), se usa el que dio la pyme.
    fapro.listarEmpresas(),
  ]);
  // Un negocio de prueba (negocios-de-prueba.ts) no tiene Payku ni banco: se arman desde lo que registró HiGestio.
  if (negocioPorRut(rut) && erp?.ok && erp.data) {
    const v = erp.data;
    cobros = { ok: true, data: cobrosDePrueba(v, meses), source: 'mock', ms: 0 };
    banco = { ok: true, data: bancoDePrueba(v, meses), source: 'mock', ms: 0 };
    traza.push({ t: new Date().toISOString(), kind: 'tool_result', name: 'cobros_de_prueba', detail: { payku: cobros.data!.length, banco: banco.data!.length, nota: 'negocio de prueba: Payku y banco armados desde HiGestio' } });
  }
  const enSii = empresas.ok ? empresas.data?.find((e) => normalizarRut(e.identifier) === normalizarRut(rut))?.business_name?.trim() : undefined;
  const razonSocial = enSii || o.razonSocial;

  // ---- FA: Fapro, con el envoltorio `{status, data}` de su API ----
  // Sin `boletas_*`: el resumen mensual (consolidated_summaries_month_closed) ya las incluye; con un mes real,
  // las boletas fueron el 83 % del resumen. Sumarlas encima, como hace normalizar.fapro, las cuenta dos veces.
  const inicio = inicioDesdeCarpeta(carpeta.data);
  const partesFa: Record<string, Estado> = {
    socios: ESTADO_OK(socios, !socios.data?.length),
    representantes: ESTADO_OK(reps, !reps.data?.length),
    carpeta_tributaria: ESTADO_OK(carpeta, false),
    resumen_mensual: ESTADO_OK(ventas, !ventas.data?.length),
    tgr_deuda: ESTADO_OK(tgr, !tgr.data?.length),
    categoria: ESTADO_OK(cat, false),
    // El perfil no se pide: sale de la carpeta (inicio de actividades) y de la categoría (mipyme).
    perfil: inicio ? 'conectada' : 'fallida',
  };
  const fa = fuente(Object.values(partesFa).includes('conectada') ? 'conectada' : 'fallida', {
    perfil: envolver({ company: { authentication: 'password', business_name: razonSocial, connected: 1, rut, start_activities_date: inicio, es_mipyme: cat.data ? (/micro|peque/i.test(cat.data.categoria) ? '1' : '0') : null } }),
    categoria: envolver(cat.data ?? null),
    socios: envolver({ Socios: socios.data ?? [] }),
    representantes: envolver({ representantes: reps.data ?? [] }),
    carpeta_tributaria: envolver(carpeta.data ?? null),
    resumen_mensual: envolver({ data: ventas.data ?? [] }),
    tgr_deuda: envolver({ tgr_certificate_debt_agreements: tgr.data ?? [] }),
  }, { partes: partesFa, desde: periodo.desde, hasta: periodo.hasta, mock: mock(socios, reps, carpeta, ventas, tgr, cat) });

  // ---- PK: Payku ----
  const pk = fuente(ESTADO_OK(cobros, !cobros.data?.length), { transacciones: cobros.data ?? [], conciliaciones: [] }, {
    motivo: cobros.ok ? null : cobros.error ?? null, desde: periodo.desde, hasta: periodo.hasta, mock: mock(cobros),
  });

  // ---- CR: Croma, una búsqueda de sanciones CMF por nombre (la empresa, su representante y sus socios) ----
  const vigentes = (reps.data ?? []).filter((r) => r.vigente === '1');
  const nombresRep = vigentes.map((r) => (r.razon_social ?? [r.nombres_representante, r.apellido_paterno_representante, r.apellido_materno_representante].filter(Boolean).join(' ')).trim());
  const aBuscar: { nombre: string; rol: string }[] = [
    { nombre: razonSocial, rol: 'razon_social' },
    ...nombresRep.map((nombre) => ({ nombre, rol: 'representante' })),
    ...(socios.data ?? []).filter((s) => s.vigente === '1').map((s) => ({ nombre: fapro.nombreSocio(s), rol: 'socio' })),
  ];
  const busquedas = await Promise.all(aBuscar.map(async (b) => {
    const r = await conTraza(traza, 'croma_sanciones_cmf', { nombre: b.nombre }, () => croma.buscarSanciones(b.nombre), (d) => ({ total: d.total }));
    // El puente normaliza `nombre` con normalizar_nombre de riesgo (mayúsculas, sin tildes ni puntos).
    return { nombre: b.nombre, rol: b.rol, tipo: 'sancion_cmf', estado: r.ok ? 'consultada' : 'fallida', resultados: r.data?.results ?? [], mock: r.source === 'mock' };
  }));
  const cr = fuente(busquedas.some((b) => b.estado === 'consultada') ? 'conectada' : 'fallida', { busquedas }, { mock: busquedas.every((b) => b.mock) });

  // ---- KYC: quién entra (simulado en la demo: ClaveÚnica y cara) ----
  const rep = vigentes[0];
  const personaNatural = Number(rut.split('-')[0]) < 50_000_000;
  const kyc = fuente('conectada', {
    kyc_ok: true,
    verificado_en: hoy,
    representante: personaNatural ? { rut, nombre: razonSocial } : rep ? { rut: `${rep.rut_representante}-${rep.dv_representante}`, nombre: nombresRep[0] } : null,
    simulado: true,
  }, { mock: true });

  // ---- DEC: lo que declara la pyme en pantalla ----
  const d = o.declarado;
  const dec = fuente('conectada', {
    monto_solicitado: d.montoSolicitado, plazo_meses: d.plazoMeses, destino_fondos: d.destinoFondos, rubro: d.rubro,
    ...(d.deudaFinanciera !== undefined ? { deuda_financiera: d.deudaFinanciera } : {}),
    ...(d.cuotasVigentesMes !== undefined ? { cuotas_vigentes_mes: d.cuotasVigentesMes } : {}),
    ...(d.ventasMes !== undefined ? { ventas_declaradas_mes: d.ventasMes } : {}),
    ...(d.cotizacion !== undefined ? { respaldo_destino: d.cotizacion } : {}),
  });

  // ---- ERP: el sistema de ventas (HiGestio) más el banco (Fintoc) ----
  let erpFuente: FuenteRiesgo;
  if (!erp) erpFuente = fuente('fallida', null, { motivo: 'sin_sistema_de_ventas_conectado' });
  else if (!erp.ok || !erp.data) erpFuente = fuente('fallida', null, { motivo: erp.error ?? 'sin_respuesta' });
  else {
    const crudo = erpDesdeHigestio(erp.data, banco.ok ? banco.data ?? [] : [], rut, razonSocial, meses);
    erpFuente = fuente(crudo.documentos.length ? 'conectada' : 'vacia', crudo, {
      motivo: crudo.documentos.length ? null : 'sin_documentos', desde: periodo.desde, hasta: periodo.hasta, mock: mock(erp, banco),
    });
  }

  const expediente: ExpedienteRiesgo = {
    id: `exp-${o.slug}-${hoy}`,
    version: 'antesala-1',
    corte: hoy,
    periodo,
    pyme: { rut, razon_social: razonSocial, slug: o.slug },
    consentimiento: { alcance: ['DEC', 'KYC', 'ERP', 'PK', 'FA', 'CR'], aceptado_en: new Date().toISOString() },
    fuentes: { DEC: dec, KYC: kyc, ERP: erpFuente, PK: pk, FA: fa, CR: cr },
    trace: traza,
  };
  const movimientosDelPeriodo = (banco.ok ? banco.data ?? [] : []).filter((x) => meses.includes(x.post_date.slice(0, 7)));
  return { expediente, traza, banco: movimientosDelPeriodo };
}
