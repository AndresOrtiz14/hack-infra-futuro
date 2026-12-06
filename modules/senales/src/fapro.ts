// Fapro: el SII de la pyme (docs.fapro.app). Entra con la cuenta de la plataforma (email y clave),
// no hay API key. El token dura 9 horas: se guarda en memoria y se renueva 10 minutos antes.
// Ojo: Fapro responde algunos errores con HTTP 200 y `status: "error"`; por eso se revisa `status` siempre.
import { faltan, llamar, mesDe, normalizarRut, ultimosMeses } from './base.ts';
import type { Resultado } from './base.ts';
import { ErrorHttp, pedirJson } from './http.ts';

export interface SocioFapro {
  rut_socio: string;
  dv_socio: string;
  razon_social: string | null;
  nombres_socio: string | null;
  apellido_paterno_socio: string | null;
  apellido_materno_socio: string | null;
  porcentaje_utilidad: string;
  porcentaje_capital: string;
  fecha_incorporacion_socio: string;
  fecha_termino_socio: string | null;
  capital_enterado: string;
  vigente: string;
  [otro: string]: unknown;
}

export interface RepresentanteFapro {
  rut_representante: string;
  dv_representante: string;
  razon_social: string | null;
  nombres_representante: string | null;
  apellido_paterno_representante: string | null;
  apellido_materno_representante: string | null;
  fecha_incorporacion_representante: string;
  fecha_termino_representante: string | null;
  vigente: string;
}

export interface FilaConsolidada {
  rut: string;
  company_id: string;
  operacion: 'COMPRA' | 'VENTA';
  periodo: string;
  monto_neto: string;
  monto_exento: string;
  total_neto: string;
}

export interface BoletasMes {
  operacion: string;
  estado: string;
  periodo: number;
  tipo_documento: number;
  nombre_tipo_documento: string;
  total_documentos: number;
  monto_exento: number;
  monto_neto: number;
  iva_recuperable: number;
  monto_total: number;
  [otro: string]: unknown;
}

export interface DeudaTgr {
  folio: string;
  form: string;
  expiration_date: string;
  total: string;
  debt_amount: string;
  has_tgr_agreement: boolean;
  [otro: string]: unknown;
}

export interface CategoriaSii {
  categoria: string;
  tramo: number;
  tramo_label: string;
  anio: number;
}

/** La carpeta tributaria trae llaves con espacios y tildes, tal como las entrega el SII. */
export type CarpetaTributaria = Record<string, any>;

const base = () => process.env.FAPRO_BASE_URL ?? 'https://api.fapro.app';
let sesion: { token: string; vence: number } | null = null;

/** Para las pruebas: olvida el token guardado y lo que Fapro ya respondió. */
export function olvidarSesion(): void {
  sesion = null;
  recientes.clear();
}

// Lo que Fapro ya respondió bien, por cuenta y ruta, durante unos minutos. Una revisión pide lo mismo dos veces
// seguidas (juntar los datos y después armar el expediente del analista) y la carpeta tributaria sola tarda de 20 a
// 60 s: la segunda vez sale de acá (Danilo, 06-12). Dos pedidos iguales al mismo tiempo comparten la llamada. Un
// error no se guarda, y vincular una empresa borra todo. Solo los datos de una empresa: el estado de la conexión y
// la cartera cambian justo después de vincular y se piden siempre.
const RECIENTE_MS = 5 * 60_000;
const recientes = new Map<string, { vence: number; valor: Promise<unknown> }>();

async function reciente(ruta: string, timeoutMs: number): Promise<any> {
  const clave = `${process.env.FAPRO_EMAIL ?? ''} ${base()}${ruta}`;
  const ahora = Date.now();
  const hay = recientes.get(clave);
  // Cada uno recibe su copia: si alguien ordena o cambia lo que recibió, la siguiente vuelta no lo ve.
  if (hay && hay.vence > ahora) return structuredClone(await hay.valor);
  const valor = get(ruta, timeoutMs);
  recientes.set(clave, { vence: ahora + RECIENTE_MS, valor });
  try {
    return structuredClone(await valor);
  } catch (e) {
    if (recientes.get(clave)?.valor === valor) recientes.delete(clave);
    throw e;
  }
}

function revisar(json: any, que: string): any {
  if (!json || (json.status !== undefined && json.status !== 'success')) {
    throw new Error(`Fapro ${que}: ${json?.message ?? 'la respuesta no trae status success'}`);
  }
  return json.data;
}

async function token(): Promise<string> {
  if (sesion && sesion.vence - Date.now() > 10 * 60_000) return sesion.token;
  const { json } = await pedirJson(`${base()}/api/v1.0/login`, {
    method: 'POST',
    body: { email: process.env.FAPRO_EMAIL, password: process.env.FAPRO_PASSWORD },
    quien: 'Fapro',
  });
  const d = revisar(json, 'login') ?? {};
  if (!d.accessToken) throw new Error('Fapro login: no devolvió accessToken');
  sesion = { token: d.accessToken, vence: Date.parse(d.token?.expires_at ?? '') || Date.now() + 9 * 3600_000 };
  return sesion.token;
}

async function get(ruta: string, timeoutMs = 20_000): Promise<any> {
  for (let intento = 0; ; intento++) {
    const t = await token();
    try {
      const { json } = await pedirJson(`${base()}${ruta}`, { headers: { Authorization: `Bearer ${t}` }, timeoutMs, quien: 'Fapro' });
      return revisar(json, ruta.split('?')[0]);
    } catch (e) {
      // Token vencido o revocado: se pide uno nuevo una vez.
      if (e instanceof ErrorHttp && e.status === 401 && intento === 0) {
        sesion = null;
        continue;
      }
      // Fapro se cayó un momento (5xx o 429): se vuelve a preguntar, hasta dos veces más. Sin esto, un 500 suelto en el representante
      // o en los socios dejaba a la pyme rechazada sin nota (G1/G2), y así quedaba (simular-carga.ts, 06-12).
      if (e instanceof ErrorHttp && (e.status >= 500 || e.status === 429) && intento < 2) {
        await new Promise((ok) => setTimeout(ok, ESPERA_REINTENTO_MS));
        continue;
      }
      throw e;
    }
  }
}

/** Cuánto esperar antes de volver a preguntarle a Fapro después de un 5xx. */
const ESPERA_REINTENTO_MS = 700;

async function post(ruta: string, cuerpo: unknown, timeoutMs = 20_000): Promise<any> {
  // Vincular cambia lo que Fapro tiene de la empresa: lo guardado ya no vale.
  recientes.clear();
  for (let intento = 0; ; intento++) {
    const t = await token();
    try {
      const { json } = await pedirJson(`${base()}${ruta}`, { method: 'POST', body: cuerpo, headers: { Authorization: `Bearer ${t}` }, timeoutMs, quien: 'Fapro' });
      return revisar(json, ruta);
    } catch (e) {
      if (e instanceof ErrorHttp && e.status === 401 && intento === 0) {
        sesion = null;
        continue;
      }
      throw e;
    }
  }
}

const credenciales = () => faltan('FAPRO_EMAIL', 'FAPRO_PASSWORD');
const q = (rut: string) => encodeURIComponent(normalizarRut(rut));

/** Solo prueba la cuenta: entra y dice hasta cuándo dura el token (sin mostrarlo). */
export function probarCuenta(): Promise<Resultado<{ venceEn: string }>> {
  return llamar({
    fuente: 'fapro', faltan: credenciales(),
    real: async () => {
      await token();
      return { venceEn: new Date(sesion!.vence).toISOString() };
    },
  });
}

export interface EmpresaCartera {
  identifier: string;
  business_name: string;
  connected: string | boolean;
  authentication: string;
  es_mipyme: string;
  [otro: string]: unknown;
}

/** Las empresas vinculadas a la cuenta (la cartera), de a 500. Esta respuesta no trae `status`. */
export function listarEmpresas(soloConectadas = true): Promise<Resultado<EmpresaCartera[]>> {
  return llamar<EmpresaCartera[]>({
    fuente: 'fapro', faltan: credenciales(),
    real: async () => {
      const todas: EmpresaCartera[] = [];
      for (let pagina = 0; pagina < 20; pagina++) {
        const lote: EmpresaCartera[] = (await get(`/api/v2/companies?page=${pagina}&page_size=500${soloConectadas ? '&connected=1' : ''}`)) ?? [];
        todas.push(...lote);
        if (lote.length < 500) break;
      }
      return todas;
    },
  });
}

/**
 * Vincula una empresa a la cartera con su Clave SII ("Vincular con Clave SII", docs.fapro.app). Fapro la valida
 * contra el SII en el momento: si no es correcta responde 400. Si la empresa ya estaba en la cartera, no es error:
 * actualiza la clave. La vinculación no es instantánea: la primera descarga del SII viene después (ver `estado`).
 * La clave viaja solo en el cuerpo, por HTTPS y desde el servidor; nunca se graba ni va en los errores.
 */
export function vincularConClave(rut: string, clave: string, razonSocial?: string): Promise<Resultado<{ id: number; business_name: string; rut: string }>> {
  const r = normalizarRut(rut);
  const rz = razonSocial && razonSocial.trim().length >= 3 ? razonSocial.trim().slice(0, 160) : undefined;
  return llamar({
    fuente: 'fapro', faltan: credenciales(),
    // Sin respuesta grabada y sin respaldo: con la clave de una empresa nunca se finge que se vinculó.
    respaldoPermitido: false,
    real: () => post('/api/v1.0/company/create_from_password', { rut: r, password: clave, ...(rz ? { rz } : {}) }, 60_000),
  });
}

/** ¿La empresa ya conectó su SII en Fapro? */
export function estado(rut: string): Promise<Resultado<{ conectada: boolean }>> {
  const r = normalizarRut(rut);
  return llamar({ fuente: 'fapro', grabado: `fapro/${r}/estado`, faltan: credenciales(), real: () => get(`/api/v2/empresas/${q(r)}/estado`) });
}

export function socios(rut: string): Promise<Resultado<SocioFapro[]>> {
  const r = normalizarRut(rut);
  return llamar({
    fuente: 'fapro', grabado: `fapro/${r}/socios`, faltan: credenciales(),
    real: async () => (await reciente(`/api/v1.0/company/socios?rut=${q(r)}`, 20_000))?.Socios ?? [],
  });
}

export function representantes(rut: string): Promise<Resultado<RepresentanteFapro[]>> {
  const r = normalizarRut(rut);
  return llamar({
    fuente: 'fapro', grabado: `fapro/${r}/representantes`, faltan: credenciales(),
    real: async () => (await reciente(`/api/v1.0/company/representante?rut=${q(r)}`, 20_000))?.representantes ?? [],
  });
}

/** Tarda unos 20 s: el tiempo máximo es 60 s. Trae actividades, socios con %, representantes, F29 y bienes raíces. */
export function carpetaTributaria(rut: string): Promise<Resultado<CarpetaTributaria>> {
  const r = normalizarRut(rut);
  return llamar({
    fuente: 'fapro', grabado: `fapro/${r}/carpeta-tributaria`, faltan: credenciales(),
    real: () => reciente(`/api/20240319/sii/carpeta-tributaria?rut=${q(r)}`, 60_000),
  });
}

/** Compras y ventas netas por mes cerrado (unos 28 meses). */
export function ventasPorMes(rut: string): Promise<Resultado<FilaConsolidada[]>> {
  const r = normalizarRut(rut);
  return llamar({
    fuente: 'fapro', grabado: `fapro/${r}/ventas-por-mes`, faltan: credenciales(),
    real: async () => (await reciente(`/api/v1.0/company/consolidated_summaries_month_closed?rut=${q(r)}`, 20_000))?.data ?? [],
  });
}

/** Total de boletas de un mes (`AAAAMM`). Solo totales, no boleta por boleta. */
export function boletasMes(rut: string, periodo: string): Promise<Resultado<BoletasMes[]>> {
  const r = normalizarRut(rut);
  return llamar({
    fuente: 'fapro', grabado: `fapro/${r}/boletas-${periodo}`, faltan: credenciales(),
    real: async () => (await reciente(`/api/v1.0/company/boletas_venta?rut=${q(r)}&periodo=${encodeURIComponent(periodo)}`, 20_000)) ?? [],
  });
}

/** Certificado de deuda de la Tesorería. Lista vacía = sin deudas. */
export function deudaTgr(rut: string): Promise<Resultado<DeudaTgr[]>> {
  const r = normalizarRut(rut);
  return llamar({
    fuente: 'fapro', grabado: `fapro/${r}/deuda-tgr`, faltan: credenciales(),
    real: async () => (await reciente(`/api/v1.0/tgr/debt_certificate?rut=${q(r)}`, 20_000))?.tgr_certificate_debt_agreements ?? [],
  });
}

/** Categoría y tramo de ventas (dato público del SII). */
export function categoria(rut: string): Promise<Resultado<CategoriaSii>> {
  const r = normalizarRut(rut);
  return llamar({ fuente: 'fapro', grabado: `fapro/${r}/categoria`, faltan: credenciales(), real: () => reciente(`/api/v2/empresas/${q(r)}/categoria/sii`, 20_000) });
}

// ---------- De la respuesta de Fapro a lo que usan las pantallas y `riesgo` ----------

export interface Accionista {
  id: string;
  porcentaje: number;
  tipo: 'persona' | 'empresa';
  validado: boolean;
  sanciones: number;
  causas: number;
}

export interface Identidad {
  rut: string;
  nombre: string;
  tipo: 'persona' | 'empresa';
  porcentaje: number;
}

export function nombreSocio(s: SocioFapro): string {
  return (s.razon_social ?? [s.nombres_socio, s.apellido_paterno_socio, s.apellido_materno_socio].filter(Boolean).join(' ')).trim();
}

/**
 * Socios vigentes con más de `umbral` % del capital, como pide el contrato de `riesgo`:
 * `accionistas` va con un id anónimo; `identidades` (RUT y nombre) se queda en nuestro lado.
 * Las sanciones y causas se llenan después (Croma).
 */
export function aAccionistas(lista: SocioFapro[], umbral = 10): { accionistas: Accionista[]; identidades: Record<string, Identidad> } {
  const accionistas: Accionista[] = [];
  const identidades: Record<string, Identidad> = {};
  lista
    .filter((s) => s.vigente === '1' && !s.fecha_termino_socio && Number(s.porcentaje_capital) > umbral)
    .sort((a, b) => Number(b.porcentaje_capital) - Number(a.porcentaje_capital))
    .forEach((s, i) => {
      const id = `acc_${i + 1}`;
      const tipo = s.razon_social || Number(s.rut_socio) >= 50_000_000 ? 'empresa' : 'persona';
      const porcentaje = Number(s.porcentaje_capital);
      accionistas.push({ id, porcentaje, tipo, validado: true, sanciones: 0, causas: 0 });
      identidades[id] = { rut: `${s.rut_socio}-${s.dv_socio}`, nombre: nombreSocio(s), tipo, porcentaje };
    });
  return { accionistas, identidades };
}

/** Ventas por mes del SII, de la más antigua a la más nueva. `bruto` suma el IVA para comparar con Payku y el banco. */
export function ventasSii(filas: FilaConsolidada[], hasta: string, meses = 12): { mes: string; neto: number; bruto: number }[] {
  const porMes = new Map<string, { neto: number; bruto: number }>();
  for (const f of filas) {
    if (f.operacion !== 'VENTA') continue;
    const neto = Number(f.monto_neto) || 0;
    const exento = Number(f.monto_exento) || 0;
    porMes.set(mesDe(f.periodo), { neto: neto + exento, bruto: Math.round(neto * 1.19) + exento });
  }
  return ultimosMeses(hasta, meses).map((mes) => ({ mes, ...(porMes.get(mes) ?? { neto: 0, bruto: 0 }) }));
}

const MESES = ['ENERO', 'FEBRERO', 'MARZO', 'ABRIL', 'MAYO', 'JUNIO', 'JULIO', 'AGOSTO', 'SEPTIEMBRE', 'OCTUBRE', 'NOVIEMBRE', 'DICIEMBRE'];

export interface ResumenCarpeta {
  actividades: { codigo: string; glosa: string }[];
  giro?: string;
  inicioActividades: string | null;
  antiguedadMeses: number | null;
  observaciones: string | null;
  tieneObservaciones: boolean;
  f29MesesDeclarados: number;
  f29PeriodosFaltantes: string[];
  tieneBienRaiz: boolean;
  socios: { rut: string; nombre: string; capital: number; utilidades: number }[];
}

/**
 * Lo que la carpeta dice para el checklist. Los F29 esperados son los 12 meses que ya vencieron:
 * el F29 de un mes se declara hasta el 20 del mes siguiente.
 */
export function resumenCarpeta(c: CarpetaTributaria, hoy: string): ResumenCarpeta {
  const datos = c['Datos del Contribuyente'] ?? {};
  const info = c['Información proporcionada por el contribuyente para fines tributarios'] ?? {};
  const acts = datos['Actividades Económicas'] ?? {};
  const inicio = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(datos['Fecha de Inicio de Actividades'] ?? '');
  const inicioIso = inicio ? `${inicio[3]}-${inicio[2]}-${inicio[1]}` : null;
  const [ha, hm, hd] = hoy.split('-').map(Number);
  const antiguedad = inicioIso ? (ha - Number(inicio![3])) * 12 + (hm - Number(inicio![2])) - (hd < Number(inicio![1]) ? 1 : 0) : null;

  const declarados = new Set<string>(
    (c.F29 ?? []).map((f: any) => String(f?.REGISTRO?.EXTRAS?.PERIODO ?? '').slice(0, 6)).filter((p: string) => /^\d{6}$/.test(p)).map(mesDe),
  );
  const ultimoVencido = hd > 20 ? ultimosMeses(hoy.slice(0, 7), 2)[0] : ultimosMeses(hoy.slice(0, 7), 3)[0];
  const esperados = ultimosMeses(ultimoVencido, 12).filter((m) => !inicioIso || m >= inicioIso.slice(0, 7));
  const obs: string | null = datos['Observaciones tributarias'] ?? null;

  return {
    actividades: Object.entries(acts).filter(([k]) => k !== 'Giro').map(([codigo, glosa]) => ({ codigo, glosa: String(glosa) })),
    giro: acts.Giro,
    inicioActividades: inicioIso,
    antiguedadMeses: antiguedad,
    observaciones: obs,
    tieneObservaciones: Boolean(obs) && !/no tiene/i.test(obs!),
    f29MesesDeclarados: declarados.size,
    f29PeriodosFaltantes: esperados.filter((m) => !declarados.has(m)).map((m) => `${m.replace('-', '')} ${MESES[Number(m.slice(5)) - 1]}`),
    tieneBienRaiz: (c['Propiedades y Bienes Raíces'] ?? []).length > 0,
    socios: (info['Conformación de la sociedad'] ?? []).map((s: any) => ({
      rut: s.rut,
      nombre: s.razonSocial || s.nombre,
      capital: Number(s.participacionCapital),
      utilidades: Number(s.participacionUtilidades),
    })),
  };
}
