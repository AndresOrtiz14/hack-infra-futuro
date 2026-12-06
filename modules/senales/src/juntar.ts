// "Juntar datos", el primer paso del flujo: llama a todas las fuentes, cruza lo que dicen
// y arma el `perfil` para `riesgo.evaluarPyme` (sin RUT ni nombres), los datos del checklist
// de requisitos y el cruce de ventas que ve la pyme ($8 M declarados, SII, Payku, banco y, si lo usa,
// su sistema de ventas HiGestio).
import { conTraza, mesAnterior, normalizarRut, ultimosMeses } from './base.ts';
import type { EventoTraza, Resultado } from './base.ts';
import * as fapro from './fapro.ts';
import type { Accionista, Identidad } from './fapro.ts';
import * as payku from './payku.ts';
import * as fintoc from './fintoc.ts';
import * as croma from './croma.ts';
import * as higestio from './higestio.ts';
import { negocioPorRut } from './negocios-de-prueba.ts';
import { bancoDePrueba, cobrosDePrueba } from './cobros-de-prueba.ts';

export interface OpcionesJuntar {
  /** Fecha de hoy `AAAA-MM-DD` (fija en las pruebas). */
  hoy?: string;
  /** Id anónimo para `riesgo`. */
  perfilId?: string;
  /** RUT de quien entró con ClaveÚnica: se compara con los representantes del SII. */
  quienEntra?: string;
  /** Lo que la pyme dijo que vende al mes (CLP con IVA). */
  declaradoMes?: number;
  /** Valor de la UF para `ventas_uf_anual` (mindicador.cl). Sin él, queda en null. */
  valorUf?: number;
  /** La conexión de Fintoc. Sin ella, en modo real el banco queda sin leer. */
  banco?: { linkToken: string; cuentaId: string };
  /** El subdominio del negocio en HiGestio, si lo usa y su dueño dio permiso. Sin él, no se lee. */
  subdominioHigestio?: string;
}

export interface DatosJuntados {
  perfil: {
    id: string;
    rubro: string;
    antiguedadMeses: number | null;
    kyc: { ok: boolean };
    accionistas: Accionista[];
    cobros: { ventasMes: number[]; tasaAnulacion: number; pctRecurrentes: number; concentracionTop1: number } | null;
  };
  /** Quién es cada `acc_N`. No se manda a `riesgo` ni al financista antes del doble consentimiento. */
  identidades: Record<string, Identidad & { sancionesCmf: croma.SancionCmf[] }>;
  cruce: {
    meses: string[];
    declaradoMes: number | null;
    sii: number[];
    payku: number[];
    efectivoBanco: number[] | null;
    /** Lo vendido según HiGestio (con IVA, menos lo devuelto) y lo cobrado ahí en efectivo. null = no usa HiGestio o no se pudo leer. */
    erp: number[] | null;
    efectivoErp: number[] | null;
    promedio: { sii: number; payku: number; sinPayku: number; efectivoBanco: number | null; erp: number | null; efectivoErp: number | null };
  };
  /** Campos de demo/fixtures/requisitos-credito/checklist.json que salen de las fuentes; null = no se sabe. */
  hechos: Record<string, number | boolean | null>;
  fuentes: Record<string, { ok: boolean; source: string; ms: number; respaldo?: string; error?: string }>;
  traza: EventoTraza[];
  /**
   * Lo que entregó cada fuente, tal cual, para la carpeta que se lleva la empresa (sus propios datos, mes a mes).
   * null = esa fuente no se conectó o no respondió. Opcional para no romper a quien arma DatosJuntados a mano.
   */
  crudos?: {
    /** Ventas y compras declaradas al SII por mes (Fapro, resumen consolidado). */
    siiConsolidado: fapro.FilaConsolidada[] | null;
    carpetaTributaria: fapro.ResumenCarpeta | null;
    deudaTgr: fapro.DeudaTgr[] | null;
    socios: fapro.SocioFapro[] | null;
    representantes: fapro.RepresentanteFapro[] | null;
    higestio: higestio.VentasHiGestio | null;
    banco: fintoc.MesBanco[] | null;
    /** Cobros con tarjeta por Payku, mes a mes (solo los pagados; los anulados aparte). Opcional por lo mismo que crudos. */
    payku?: { mes: string; cobros: number; monto: number; anulados: number }[] | null;
  };
}

/** Los cobros de Payku agrupados por mes, del más antiguo al más nuevo. */
function paykuPorMes(cobros: payku.CobroPayku[]) {
  const porMes = new Map<string, { mes: string; cobros: number; monto: number; anulados: number }>();
  for (const c of cobros) {
    const mes = String(c.created_at).slice(0, 7);
    const m = porMes.get(mes) ?? { mes, cobros: 0, monto: 0, anulados: 0 };
    if (c.status === 'nullified' || c.nullify?.status === 'complete') m.anulados += 1;
    else if (c.status === 'success') { m.cobros += 1; m.monto += Number(c.amount) || 0; }
    porMes.set(mes, m);
  }
  return [...porMes.values()].filter((m) => m.cobros || m.anulados).sort((a, b) => a.mes.localeCompare(b.mes));
}

const prom = (xs: number[]) => (xs.length ? Math.round(xs.reduce((s, x) => s + x, 0) / xs.length) : 0);

function rubroDe(codigos: string[]): string {
  if (codigos.some((c) => /^1[01]/.test(c) || /^56/.test(c))) return 'alimentos';
  if (codigos.some((c) => /^4[5-7]/.test(c))) return 'comercio';
  if (codigos.some((c) => /^4[1-3]/.test(c))) return 'construccion';
  return 'otros';
}

export async function juntarDatos(rutEmpresa: string, o: OpcionesJuntar = {}): Promise<DatosJuntados> {
  const rut = normalizarRut(rutEmpresa);
  const hoy = o.hoy ?? new Date().toISOString().slice(0, 10);
  const hasta = mesAnterior(hoy);
  const meses = ultimosMeses(hasta, 12);
  const desde = `${meses[0]}-01`;
  const traza: EventoTraza[] = [];
  const fuentes: DatosJuntados['fuentes'] = {};
  const anotar = <T>(nombre: string, r: Resultado<T>) => {
    fuentes[nombre] = { ok: r.ok, source: r.source, ms: r.ms, ...(r.respaldo ? { respaldo: r.respaldo } : {}), ...(r.error ? { error: r.error } : {}) };
    return r;
  };
  const cuantos = (xs: unknown[]) => ({ filas: xs.length });

  const sub = o.subdominioHigestio;
  let [socios, reps, carpeta, ventas, tgr, cobros, banco, erp] = await Promise.all([
    conTraza(traza, 'fapro_socios', { rut }, () => fapro.socios(rut), cuantos).then((r) => anotar('fapro_socios', r)),
    conTraza(traza, 'fapro_representantes', { rut }, () => fapro.representantes(rut), cuantos).then((r) => anotar('fapro_representantes', r)),
    conTraza(traza, 'fapro_carpeta_tributaria', { rut }, () => fapro.carpetaTributaria(rut), (c) => ({ f29: (c.F29 ?? []).length })).then((r) => anotar('fapro_carpeta_tributaria', r)),
    conTraza(traza, 'fapro_ventas_por_mes', { rut }, () => fapro.ventasPorMes(rut), cuantos).then((r) => anotar('fapro_ventas_por_mes', r)),
    conTraza(traza, 'fapro_deuda_tgr', { rut }, () => fapro.deudaTgr(rut), cuantos).then((r) => anotar('fapro_deuda_tgr', r)),
    conTraza(traza, 'payku_historial_cobros', { rut }, () => payku.historialCobros(rut), cuantos).then((r) => anotar('payku_historial_cobros', r)),
    conTraza(traza, 'fintoc_movimientos', { desde, hasta: hoy }, () => fintoc.movimientos({ rut, desde, hasta: hoy, ...o.banco }), cuantos).then((r) => anotar('fintoc_movimientos', r)),
    sub
      ? conTraza(traza, 'higestio_ventas', { subdominio: sub }, () => higestio.ventasDelNegocio(sub), (d) => ({ meses: d.meses.length })).then((r) => anotar('higestio_ventas', r))
      : Promise.resolve(null),
  ]);

  // Un negocio de prueba no tiene Payku ni banco: se arman desde lo que registró HiGestio (cobros-de-prueba.ts),
  // igual que en el expediente del analista, para que la carpeta y el cruce los muestren.
  if (negocioPorRut(rut) && erp?.ok && erp.data) {
    const mesesPrueba = ultimosMeses(hasta, 13);
    cobros = anotar('payku_historial_cobros', { ok: true, data: cobrosDePrueba(erp.data, mesesPrueba), source: 'prueba', ms: 0 });
    banco = anotar('fintoc_movimientos', { ok: true, data: bancoDePrueba(erp.data, mesesPrueba), source: 'prueba', ms: 0 });
  }

  // Socios: Fapro (registro del SII) y la carpeta tributaria tienen que decir lo mismo.
  const carpetaResumen = carpeta.ok && carpeta.data ? fapro.resumenCarpeta(carpeta.data, hoy) : null;
  const { accionistas, identidades: ids } = fapro.aAccionistas(socios.data ?? []);
  const identidades: DatosJuntados['identidades'] = {};
  await Promise.all(accionistas.map(async (a) => {
    const id = ids[a.id];
    const enCarpeta = carpetaResumen?.socios.find((s) => normalizarRut(s.rut) === normalizarRut(id.rut));
    a.validado = carpetaResumen ? Boolean(enCarpeta && Math.abs(enCarpeta.capital - a.porcentaje) < 0.01) : socios.ok;
    const b = await conTraza(traza, 'croma_sanciones_cmf', { nombre: id.nombre }, () => croma.buscarSanciones(id.nombre), (d) => ({ total: d.total }));
    anotar(`croma_${a.id}`, b);
    const propias = b.ok && b.data ? croma.sancionesDe(id.nombre, b.data) : [];
    a.sanciones = propias.length;
    // `causas` (juicios) todavía no tiene fuente: queda en 0 y se dice en el README.
    identidades[a.id] = { ...id, sancionesCmf: propias };
  }));

  const siiMeses = ventas.ok ? fapro.ventasSii(ventas.data ?? [], hasta).map((x) => x.bruto) : [];
  const senales = cobros.ok ? payku.senalesDeCobros(cobros.data ?? [], hasta) : null;
  const resumenBanco = banco.ok && banco.data ? fintoc.resumenBanco(banco.data, hasta) : null;
  const representantes = reps.data ?? [];
  const entra = o.quienEntra ? normalizarRut(o.quienEntra) : null;
  // Una persona natural con giro (RUT bajo 50 millones) no tiene socios ni representantes: es ella misma.
  const personaNatural = Number(rut.split('-')[0]) < 50_000_000;
  const kycOk = personaNatural
    ? !entra || entra === rut
    : representantes.some((r) => r.vigente === '1' && (!entra || `${r.rut_representante}-${r.dv_representante}`.toUpperCase() === entra));

  const erpDatos = erp?.ok && erp.data ? erp.data : null;
  const erpMeses = erpDatos ? higestio.cruzarConSii(erpDatos, [], meses).map((m) => m.erp) : null;
  const efectivoErp = erpDatos ? higestio.efectivoPorMes(erpDatos, meses) : null;
  const promSii = prom(siiMeses);
  const promPayku = senales ? prom(senales.ventasMes) : 0;
  const netoAnual = ventas.ok ? fapro.ventasSii(ventas.data ?? [], hasta).reduce((s, x) => s + x.neto, 0) : null;

  return {
    perfil: {
      id: o.perfilId ?? 'pyme_demo',
      rubro: rubroDe(carpetaResumen?.actividades.map((a) => a.codigo) ?? []),
      antiguedadMeses: carpetaResumen?.antiguedadMeses ?? null,
      kyc: { ok: kycOk },
      accionistas,
      cobros: senales ? { ventasMes: senales.ventasMes, tasaAnulacion: senales.tasaAnulacion, pctRecurrentes: senales.pctRecurrentes, concentracionTop1: senales.concentracionTop1 } : null,
    },
    identidades,
    cruce: {
      meses,
      declaradoMes: o.declaradoMes ?? null,
      sii: siiMeses,
      payku: senales?.ventasMes ?? [],
      efectivoBanco: resumenBanco ? resumenBanco.meses.map((m) => m.efectivo) : null,
      erp: erpMeses,
      efectivoErp,
      promedio: {
        sii: promSii,
        payku: promPayku,
        sinPayku: promSii - promPayku,
        efectivoBanco: resumenBanco ? resumenBanco.promedio.efectivo : null,
        erp: erpMeses ? prom(erpMeses) : null,
        efectivoErp: efectivoErp ? prom(efectivoErp) : null,
      },
    },
    hechos: {
      inicio_actividades: carpetaResumen ? Boolean(carpetaResumen.inicioActividades) : null,
      antiguedad_meses: carpetaResumen?.antiguedadMeses ?? null,
      f29_meses_declarados: carpetaResumen?.f29MesesDeclarados ?? null,
      f29_periodos_faltantes: carpetaResumen ? carpetaResumen.f29PeriodosFaltantes.length : null,
      sii_observaciones_vigentes: carpetaResumen ? (carpetaResumen.tieneObservaciones ? 1 : 0) : null,
      deuda_tgr_sin_convenio_clp: tgr.ok ? (tgr.data ?? []).filter((d) => !d.has_tgr_agreement).reduce((s, d) => s + (Number(d.total) || 0), 0) : null,
      ventas_uf_anual: netoAnual !== null && o.valorUf ? Math.round(netoAnual / o.valorUf) : null,
      tiene_bien_raiz: carpetaResumen ? carpetaResumen.tieneBienRaiz : null,
      cuenta_corriente_meses: resumenBanco ? resumenBanco.mesesConMovimientos : null,
      finanzas_separadas: resumenBanco ? true : null,
    },
    fuentes,
    traza,
    crudos: {
      siiConsolidado: ventas.ok ? ventas.data ?? [] : null,
      carpetaTributaria: carpetaResumen,
      deudaTgr: tgr.ok ? tgr.data ?? [] : null,
      socios: socios.ok ? socios.data ?? [] : null,
      representantes: reps.ok ? reps.data ?? [] : null,
      higestio: erpDatos,
      banco: resumenBanco ? resumenBanco.meses : null,
      payku: cobros.ok ? paykuPorMes(cobros.data ?? []) : null,
    },
  };
}
