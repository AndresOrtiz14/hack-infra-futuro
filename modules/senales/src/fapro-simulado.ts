// Fapro simulado: responde como api.fapro.app, con los mismos caminos y la misma forma de respuesta que lee
// fapro.ts (los sobres salen de ese adaptador y de las respuestas de Fapro de las pruebas), pero solo conoce los
// negocios de prueba de negocios-de-prueba.ts. Todo es ficticio.
//
// Se enciende con FAPRO_SIMULADO=1 en el servidor de modules/entrevista, que lo atiende en /fapro-simulado. Para que
// Apta lo consulte hay dos caminos y el adaptador no cambia:
//   - Todo simulado: FAPRO_BASE_URL=<url del servidor>/fapro-simulado.
//   - Mixto (Danilo, 06-12): FAPRO_SIMULADO_BASE_URL=<url del servidor>/fapro-simulado. Solo los RUT de los negocios
//     de prueba van acá (con el login ficticio simulado@apta.local); las empresas reales siguen en el Fapro de verdad.
//   - El login acepta cualquier correo y clave no vacíos (no hay datos reales que proteger). No guarda ni muestra
//     lo que recibe.
//   - "Vincular con Clave SII" acepta la clave FAPRO_SIMULADO_CLAVE_SII si está puesta; si no, cualquiera de 4
//     caracteres o más. Una clave mala responde como Fapro: 400 "la Clave Tributaria ingresada no es correcta".
//   - Después de vincular, /estado dice "sincronizando" durante FAPRO_SIMULADO_DEMORA_MS (5 s por defecto), como
//     la primera descarga del SII.
import type { IncomingMessage, ServerResponse } from 'node:http';
import { randomUUID } from 'node:crypto';
import { HASTA, NEGOCIOS_DE_PRUEBA, negocioPorRut } from './negocios-de-prueba.ts';
import type { MesPrueba, NegocioPrueba, SocioPrueba } from './negocios-de-prueba.ts';
import { ultimosMeses } from './base.ts';

export const RUTA_FAPRO_SIMULADO = '/fapro-simulado';

export const faproSimuladoActivo = (): boolean => process.env.FAPRO_SIMULADO === '1';

const MESES = ['ENERO', 'FEBRERO', 'MARZO', 'ABRIL', 'MAYO', 'JUNIO', 'JULIO', 'AGOSTO', 'SEPTIEMBRE', 'OCTUBRE', 'NOVIEMBRE', 'DICIEMBRE'];
const TOKEN_HORAS = 9;

const tokens = new Map<string, number>();
/** RUT → cuándo se vinculó (ms). */
const vinculadas = new Map<string, number>();

/** Para las pruebas: olvida tokens y vinculaciones. */
export function reiniciarFaproSimulado(): void {
  tokens.clear();
  vinculadas.clear();
}

const demora = () => {
  const v = Number(process.env.FAPRO_SIMULADO_DEMORA_MS);
  return Number.isFinite(v) && v >= 0 ? v : 5_000;
};

function json(res: ServerResponse, status: number, cuerpo: unknown): void {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }).end(JSON.stringify(cuerpo));
}
const ok = (res: ServerResponse, data: unknown, message = 'OK') => json(res, 200, { status: 'success', code: 1, data, message });
const error = (res: ServerResponse, status: number, message: string) => json(res, status, { status: 'error', code: 0, data: [], message, errors: [] });

async function leer(req: IncomingMessage): Promise<Record<string, unknown>> {
  let crudo = '';
  for await (const c of req) {
    crudo += c;
    if (crudo.length > 20_000) break;
  }
  try {
    const v = JSON.parse(crudo || '{}');
    return v && typeof v === 'object' ? v : {};
  } catch {
    return {};
  }
}

const limpiar = (rut: string) => decodeURIComponent(rut).replace(/[.\s]/g, '').toUpperCase();
const [cuerpoDe, dvDe] = [(rut: string) => rut.split('-')[0], (rut: string) => rut.split('-')[1]];
const dmy = (iso: string) => `${iso.slice(8)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
const nombre = (s: SocioPrueba) => s.razonSocial ?? `${s.nombres} ${s.paterno} ${s.materno}`;
const conectada = (rut: string) => {
  const t = vinculadas.get(rut);
  return t !== undefined && Date.now() - t >= demora();
};

// ---------- las respuestas, con la forma que lee fapro.ts ----------

const COMPANY_ID: Record<string, string> = Object.fromEntries(NEGOCIOS_DE_PRUEBA.map((n, i) => [n.rut, String(9101 + i)]));

function socios(n: NegocioPrueba) {
  return n.socios.map((s) => ({
    rut_socio: cuerpoDe(s.rut), dv_socio: dvDe(s.rut), razon_social: s.razonSocial, nombres_socio: s.nombres, company_id: COMPANY_ID[n.rut],
    apellido_paterno_socio: s.paterno, apellido_materno_socio: s.materno, porcentaje_utilidad: s.porcentaje.toFixed(3),
    fecha_incorporacion_socio: s.desde, fecha_termino_socio: null, capital_enterado: String(s.capital), capital_por_enterar: '0',
    capital_total: null, capital_fecha_enterar: null, capital_reserva: null, capital_porcentaje_utilidad_total: null,
    porcentaje_capital: s.porcentaje.toFixed(3), vigente: '1',
  }));
}

function representantes(n: NegocioPrueba) {
  const r = n.representante;
  return [{
    rut_representante: cuerpoDe(r.rut), dv_representante: dvDe(r.rut), razon_social: null, nombres_representante: r.nombres,
    apellido_paterno_representante: r.paterno, apellido_materno_representante: r.materno,
    fecha_incorporacion_representante: n.inicio, fecha_termino_representante: null, vigente: '1',
  }];
}

/** Compras y ventas netas por mes cerrado, del más nuevo al más antiguo, como Fapro. */
function consolidado(n: NegocioPrueba) {
  return [...n.meses].reverse().flatMap((m) => {
    const periodo = m.mes.replace('-', '');
    const neto = Math.round(m.sii.bruto / 1.19);
    return [
      { rut: n.rut, company_id: COMPANY_ID[n.rut], operacion: 'VENTA', periodo, monto_neto: String(neto), monto_exento: '0', total_neto: String(neto) },
      {
        rut: n.rut, company_id: COMPANY_ID[n.rut], operacion: 'COMPRA', periodo, monto_neto: String(m.compras.neto),
        monto_exento: String(m.compras.exento), total_neto: String(m.compras.neto + m.compras.exento),
      },
    ];
  });
}

function boletas(n: NegocioPrueba, periodo: string) {
  const m = n.meses.find((x) => x.mes.replace('-', '') === periodo);
  if (!m || !m.sii.boletas) return [];
  const neto = Math.round(m.sii.boletas / 1.19);
  return [{
    operacion: 'VENTA', estado: 'REGISTRO', dcv_codigo: Number(`${COMPANY_ID[n.rut]}${periodo}`), periodo: Number(periodo), tipo_documento: 39,
    nombre_tipo_documento: 'Total Oper. del mes Boleta Electr.', total_documentos: m.sii.boletasDocs, monto_exento: 0, monto_neto: neto,
    iva_recuperable: m.sii.boletas - neto, iva_uso_comun: 0, iva_no_recuperable: 0, monto_total: m.sii.boletas,
  }];
}

/** F29 de los 12 meses ya vencidos (el de noviembre se declara hasta el 20 de diciembre), del más nuevo al más antiguo. */
function f29(n: NegocioPrueba) {
  const porMes = new Map<string, MesPrueba>(n.meses.map((m) => [m.mes, m]));
  const [a, mm] = HASTA.split('-').map(Number);
  const ultimo = new Date(Date.UTC(a, mm - 2, 1)).toISOString().slice(0, 7);
  return ultimosMeses(ultimo, 12).reverse().map((mes, i) => {
    const m = porMes.get(mes)!;
    const neto = Math.round(m.sii.bruto / 1.19);
    const debito = Math.round(neto * 0.19);
    const credito = Math.round(m.compras.neto * 0.19);
    const ppm = Math.round(neto * 0.0025);
    const sig = new Date(Date.UTC(Number(mes.slice(0, 4)), Number(mes.slice(5)), 12 + (i % 6))).toISOString().slice(0, 10);
    return {
      REGISTRO: {
        '91': String(Math.max(0, debito - credito) + ppm),
        '502': String(Math.round(Math.round(m.sii.facturas / 1.19) * 0.19)),
        '563': String(neto),
        EXTRAS: {
          Banco: 'BANCO FICTICIO', CorrigeFolio: '', FOLIO: String(7_000_000_000 + Number(COMPANY_ID[n.rut]) * 1000 + i),
          FechaPresentacion: dmy(sig), MedioPago: 'PEL', PERIODO: `${mes.replace('-', '')} ${MESES[Number(mes.slice(5)) - 1]}`, TipoDeclaracion: 'Primitiva',
        },
      },
    };
  });
}

function carpeta(n: NegocioPrueba) {
  return {
    'Datos del Contribuyente': {
      'Actividades Económicas': { [n.actividad.codigo]: n.actividad.glosa, Giro: n.giro },
      'Categoría tributaria': 'Primera Categoría',
      Domicilio: n.domicilio,
      'Fecha de Inicio de Actividades': dmy(n.inicio),
      'Observaciones tributarias': 'No tiene observaciones.',
      Sucursales: [],
      'Últimos documentos timbrados': [{ '28/11/2026': 'Factura Electronica' }],
    },
    'Información proporcionada por el contribuyente para fines tributarios': {
      'Conformación de la sociedad': n.socios.map((s) => ({
        fechaIncorporacion: dmy(s.desde), nombre: nombre(s), participacionCapital: String(s.porcentaje), participacionUtilidades: String(s.porcentaje),
        razonSocial: nombre(s), rut: s.rut, tipo: s.razonSocial ? '2' : '1',
      })),
      'Participación en sociedades vigentes': [],
      'Representante(s) Legal(es)': [{
        'Fecha de Incorporación': dmy(n.inicio),
        'Nombre o Razón Social': nombre(n.representante),
        RUT: `${Number(cuerpoDe(n.representante.rut)).toLocaleString('es-CL')}-${dvDe(n.representante.rut)}`,
      }],
    },
    F29: f29(n),
    'Propiedades y Bienes Raíces': [],
    'Boletas de Honorarios Electrónicas': [],
  };
}

function empresa(n: NegocioPrueba) {
  return { identifier: n.rut, business_name: n.razonSocial, connected: '1', authentication: 'password', es_mipyme: '1' };
}

// ---------- el ruteo ----------

/** Atiende lo que empieza con /fapro-simulado. Devuelve false si la ruta no es suya. */
export async function atenderFaproSimulado(req: IncomingMessage, res: ServerResponse, url: URL): Promise<boolean> {
  if (!url.pathname.startsWith(`${RUTA_FAPRO_SIMULADO}/`)) return false;
  const ruta = url.pathname.slice(RUTA_FAPRO_SIMULADO.length);
  const metodo = req.method ?? 'GET';

  if (metodo === 'POST' && ruta === '/api/v1.0/login') {
    const b = await leer(req);
    if (typeof b.email !== 'string' || !b.email || typeof b.password !== 'string' || !b.password) {
      error(res, 401, 'Credenciales inválidas');
      return true;
    }
    const token = `simulado-${randomUUID()}`;
    const vence = Date.now() + TOKEN_HORAS * 3600_000;
    tokens.set(token, vence);
    ok(res, { accessToken: token, token: { expires_at: new Date(vence).toISOString() } }, 'Login correcto');
    return true;
  }

  const t = String(req.headers.authorization ?? '').replace(/^Bearer\s+/i, '');
  const vence = tokens.get(t);
  if (!vence || vence < Date.now()) {
    json(res, 401, { status: 'error', message: 'Unauthenticated.' });
    return true;
  }

  if (metodo === 'POST' && ruta === '/api/v1.0/company/create_from_password') {
    const b = await leer(req);
    const rut = limpiar(String(b.rut ?? ''));
    const clave = typeof b.password === 'string' ? b.password : '';
    const esperada = process.env.FAPRO_SIMULADO_CLAVE_SII;
    if (!/^\d{1,8}-[\dK]$/.test(rut) || !clave) {
      json(res, 422, { status: 'error', message: 'Los campos rut y password son obligatorios.', errors: {} });
      return true;
    }
    const n = negocioPorRut(rut);
    if (!n) {
      error(res, 400, 'El contribuyente no se encuentra autorizado en el SII');
      return true;
    }
    if (esperada ? clave !== esperada : clave.length < 4) {
      error(res, 400, 'la Clave Tributaria ingresada no es correcta');
      return true;
    }
    if (!vinculadas.has(rut)) vinculadas.set(rut, Date.now());
    ok(res, { id: Number(COMPANY_ID[rut]), business_name: n.razonSocial, rut }, 'Empresa creada correctamente');
    return true;
  }

  if (metodo === 'GET' && ruta === '/api/v2/companies') {
    // Esta respuesta no trae `status`, como la de Fapro. Es una sola página: la cartera simulada es chica.
    const pagina = Number(url.searchParams.get('page') ?? 0);
    const soloConectadas = url.searchParams.get('connected') === '1';
    const lista = NEGOCIOS_DE_PRUEBA.filter((n) => vinculadas.has(n.rut) && (!soloConectadas || conectada(n.rut))).map(empresa);
    json(res, 200, { data: pagina === 0 ? lista : [] });
    return true;
  }

  const enV2 = /^\/api\/v2\/empresas\/([^/]+)\/(estado|categoria\/sii)$/.exec(ruta);
  const rut = enV2 ? limpiar(enV2[1]) : limpiar(url.searchParams.get('rut') ?? '');
  const n = negocioPorRut(rut);
  if (metodo !== 'GET' || !n) {
    error(res, 404, n ? 'Ruta no encontrada' : 'Empresa no encontrada en la cartera');
    return true;
  }

  if (enV2?.[2] === 'estado') ok(res, { conectada: conectada(n.rut) });
  else if (enV2?.[2] === 'categoria/sii') ok(res, n.categoria);
  else if (ruta === '/api/v1.0/company/socios') ok(res, { Socios: socios(n) });
  else if (ruta === '/api/v1.0/company/representante') ok(res, { representantes: representantes(n) });
  else if (ruta === '/api/20240319/sii/carpeta-tributaria') ok(res, carpeta(n));
  else if (ruta === '/api/v1.0/company/consolidated_summaries_month_closed') ok(res, { data: consolidado(n) });
  else if (ruta === '/api/v1.0/company/boletas_venta') ok(res, boletas(n, url.searchParams.get('periodo') ?? ''));
  else if (ruta === '/api/v1.0/tgr/debt_certificate') ok(res, { tgr_certificate_debt_agreements: [] });
  else error(res, 404, 'Ruta no encontrada');
  return true;
}
