// Arma las respuestas grabadas de la demo: Panadería Los Aromos SpA (76.543.210-K), todo ficticio.
// Siempre da lo mismo (semilla fija). Las cifras calzan entre fuentes:
//   Payku ≈ $5,5 M al mes · efectivo ≈ $2,4 M al mes · SII (boletas + facturas) = Payku + efectivo ≈ $7,9 M.
// Correr: npm run grabados
import { guardarGrabado, ultimosMeses } from '../src/base.ts';

const RUT = '76543210-K';
const HASTA = '2026-11';
const MESES12 = ultimosMeses(HASTA, 12); // 2025-12 … 2026-11
const MESES28 = ultimosMeses(HASTA, 28); // 2024-08 … 2026-11
const NOMBRES_MES = ['ENERO', 'FEBRERO', 'MARZO', 'ABRIL', 'MAYO', 'JUNIO', 'JULIO', 'AGOSTO', 'SEPTIEMBRE', 'OCTUBRE', 'NOVIEMBRE', 'DICIEMBRE'];

// Cobros en Payku por mes, en millones (con IVA). Diciembre: pan de pascua. Septiembre: Fiestas Patrias.
const PAYKU_12 = [7.8, 5.0, 4.6, 5.1, 5.0, 5.2, 5.0, 5.1, 5.3, 7.0, 5.3, 5.6];
const PAYKU_ANTES = [5.0, 6.6, 5.0, 5.1, 7.4, 4.8, 4.4, 4.9, 4.8, 5.0, 4.8, 4.9, 5.0, 6.8, 5.1, 5.3]; // 2024-08 … 2025-11

// ---------- azar con semilla (mulberry32) ----------
let semilla = 20261206;
function azar(): number {
  semilla = (semilla + 0x6d2b79f5) >>> 0;
  let t = semilla;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const entre = (a: number, b: number) => a + azar() * (b - a);
const entero = (a: number, b: number) => Math.floor(entre(a, b + 1));
const elegir = <T>(xs: T[]): T => xs[Math.floor(azar() * xs.length)];
const a100 = (x: number) => Math.round(x / 100) * 100;
const a1000 = (x: number) => Math.round(x / 1000) * 1000;
const dos = (n: number) => String(n).padStart(2, '0');
const diasDe = (mes: string) => new Date(Date.UTC(Number(mes.slice(0, 4)), Number(mes.slice(5)), 0)).getUTCDate();
const fecha = (mes: string, dia: number) => `${mes}-${dos(Math.min(dia, diasDe(mes)))}`;
const hora = () => `${dos(entero(8, 20))}:${dos(entero(0, 59))}:${dos(entero(0, 59))}`;
const mesSiguiente = (mes: string) => new Date(Date.UTC(Number(mes.slice(0, 4)), Number(mes.slice(5)), 1)).toISOString().slice(0, 7);
const sumarDias = (dia: string, n: number) => new Date(Date.parse(`${dia}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

// ---------- Payku: 12 meses de cobros ----------
const RECURRENTES = [
  { email: 'cafe.la.esquina@example.com', base: 175_000 },
  { email: 'minimarket.el.roble@example.com', base: 140_000 },
  { email: 'cafeteria.plaza@example.com', base: 120_000 },
  { email: 'almacen.dona.ines@example.com', base: 110_000 },
  { email: 'restaurante.el.patio@example.com', base: 105_000 },
  { email: 'casino.colegio.sur@example.com', base: 95_000 },
  { email: 'hostal.centro@example.com', base: 80_000 },
  { email: 'oficina.verde@example.com', base: 70_000 },
];
const OCASIONALES = Array.from({ length: 300 }, (_, i) => `cliente${String(i + 1).padStart(3, '0')}@example.com`);

interface Cobro {
  id: string; status: string; created_at: string; email: string; amount: number; order: string; subject: string;
  payment: Record<string, unknown>; nullify: { status: string | null }; gateway_response: { status: string; message: string };
}
const cobros: Cobro[] = [];
const facturasBruto = new Map<string, number>(); // lo de los clientes recurrentes va con factura
const paykuPorMes = new Map<string, number>();
let nCobro = 0;

function cobro(mes: string, dia: number, email: string, monto: number, asunto: string, anulado = false): Cobro {
  nCobro++;
  const dia10 = fecha(mes, dia);
  const creado = `${dia10} ${hora()}`;
  const c: Cobro = {
    id: `trx_demo_${String(nCobro).padStart(5, '0')}`,
    status: 'success',
    created_at: creado,
    email,
    amount: monto,
    order: `LA-${mes.replace('-', '').slice(2)}-${String(nCobro).padStart(5, '0')}`,
    subject: asunto,
    payment: {
      start: creado, end: creado, media: 'webpay', transaction_id: `demo-${nCobro}`,
      deposit_date: sumarDias(dia10, 2), installments: 0, card_type: azar() < 0.7 ? 'Débito' : 'Crédito', currency: 'CLP',
    },
    nullify: { status: anulado ? 'complete' : null }, // así marca Payku una anulación (docs: status_nullify)
    gateway_response: { status: 'success', message: 'Transacción aprobada (sandbox, dato ficticio)' },
  };
  cobros.push(c);
  return c;
}

MESES12.forEach((mes, i) => {
  const meta = Math.round(PAYKU_12[i] * 1_000_000);
  const temporada = mes.endsWith('-12') ? 'Pan de pascua por encargo' : mes.endsWith('-09') ? 'Empanadas y pan amasado para Fiestas Patrias' : null;
  let suma = 0;
  let facturas = 0;
  for (const cli of RECURRENTES) {
    if (cli.email.startsWith('casino.colegio') && (mes.endsWith('-01') || mes.endsWith('-02'))) continue; // vacaciones
    for (const d of [2, 9, 16, 23]) {
      const monto = a100(cli.base * entre(0.9, 1.1));
      cobro(mes, d + entero(0, 2), cli.email, monto, 'Pedido semanal de pan y pasteles');
      suma += monto;
      facturas += monto;
    }
  }
  let ultimo: Cobro | null = null;
  while (meta - suma > 130_000) {
    const monto = temporada && azar() < 0.6 ? a100(entre(25_000, 120_000)) : a100(entre(18_000, 65_000));
    const asunto = temporada && azar() < 0.6 ? temporada : elegir(['Torta por encargo', 'Kuchen por encargo', 'Pedido para cumpleaños', 'Pedido para evento']);
    ultimo = cobro(mes, entero(1, 28), elegir(OCASIONALES), monto, asunto);
    suma += monto;
  }
  const resto = meta - suma;
  if (resto >= 5_000 && resto <= 120_000) cobro(mes, entero(1, 28), elegir(OCASIONALES), resto, 'Torta por encargo');
  else if (resto > 120_000) {
    const mitad = a100(resto / 2);
    cobro(mes, entero(1, 28), elegir(OCASIONALES), mitad, 'Pedido para evento');
    cobro(mes, entero(1, 28), elegir(OCASIONALES), resto - mitad, 'Torta por encargo');
  } else if (ultimo) ultimo.amount += resto;
  // Anulados: no suman a la meta.
  for (let k = 0; k < (i % 4 === 0 ? 2 : 1); k++) cobro(mes, entero(1, 28), elegir(OCASIONALES), a100(entre(18_000, 45_000)), 'Torta por encargo', true);
  facturasBruto.set(mes, facturas);
  paykuPorMes.set(mes, meta);
});
cobros.sort((a, b) => a.created_at.localeCompare(b.created_at));
guardarGrabado(`payku/${RUT}/cobros`, cobros);

// ---------- SII (vía Fapro): ventas, compras, boletas, F29 ----------
const efectivo = new Map<string, number>();
const brutoMes = new Map<string, number>();
const netoMes = new Map<string, number>();
const comprasNeto = new Map<string, number>();
MESES28.forEach((mes, i) => {
  const en12 = MESES12.includes(mes);
  const payku = en12 ? paykuPorMes.get(mes)! : Math.round(PAYKU_ANTES[i] * 1_000_000);
  const cash = a1000((en12 ? 2_400_000 : 2_300_000) * entre(0.97, 1.03));
  efectivo.set(mes, cash);
  brutoMes.set(mes, payku + cash);
  netoMes.set(mes, Math.round((payku + cash) / 1.19));
  comprasNeto.set(mes, a1000(netoMes.get(mes)! * entre(0.38, 0.44)));
  if (!en12) facturasBruto.set(mes, a100(payku * 0.64));
});

const consolidado = [...MESES28].reverse().flatMap((mes) => {
  const p = mes.replace('-', '');
  const exentoCompra = a1000(entre(0, 80_000));
  return [
    { rut: RUT, company_id: '9001', operacion: 'VENTA', periodo: p, monto_neto: String(netoMes.get(mes)), monto_exento: '0', total_neto: String(netoMes.get(mes)) },
    { rut: RUT, company_id: '9001', operacion: 'COMPRA', periodo: p, monto_neto: String(comprasNeto.get(mes)), monto_exento: String(exentoCompra), total_neto: String(comprasNeto.get(mes)! + exentoCompra) },
  ];
});
guardarGrabado(`fapro/${RUT}/ventas-por-mes`, consolidado);

for (const mes of MESES12) {
  const facturasNeto = Math.round(facturasBruto.get(mes)! / 1.19);
  const boletasBruto = brutoMes.get(mes)! - facturasBruto.get(mes)!;
  const boletasNeto = netoMes.get(mes)! - facturasNeto;
  guardarGrabado(`fapro/${RUT}/boletas-${mes.replace('-', '')}`, [{
    operacion: 'VENTA', estado: 'REGISTRO', dcv_codigo: 9_000_000_000 + Number(mes.replace('-', '')), periodo: Number(mes.replace('-', '')),
    tipo_documento: 39, nombre_tipo_documento: 'Total Oper. del mes Boleta Electr.',
    total_documentos: Math.round(boletasBruto / 3_900), monto_exento: 0, monto_neto: boletasNeto,
    iva_recuperable: boletasBruto - boletasNeto, iva_uso_comun: 0, iva_no_recuperable: 0, monto_total: boletasBruto,
  }]);
}

// F29 de 2025-11 a 2026-10 (el de noviembre se declara hasta el 20 de diciembre).
const pagoF29 = new Map<string, { monto: number; dia: string }>();
const f29 = ultimosMeses('2026-10', 12).reverse().map((mes) => {
  const neto = netoMes.get(mes)!;
  const debito = Math.round(neto * 0.19);
  const credito = Math.round(comprasNeto.get(mes)! * 0.19);
  const ppm = Math.round(neto * 0.0025);
  const total = Math.max(0, debito - credito) + ppm;
  const sig = mesSiguiente(mes);
  const dia = fecha(sig, entero(12, 19));
  pagoF29.set(sig, { monto: total, dia });
  return {
    REGISTRO: {
      '91': String(total),
      '502': String(Math.round(Math.round(facturasBruto.get(mes)! / 1.19) * 0.19)),
      '563': String(neto),
      EXTRAS: {
        Banco: 'BANCO FICTICIO', CorrigeFolio: '', FOLIO: String(entero(1_000_000_000, 9_999_999_999)),
        FechaPresentacion: `${dia.slice(8)}/${dia.slice(5, 7)}/${dia.slice(0, 4)}`, MedioPago: 'PEL',
        PERIODO: `${mes.replace('-', '')} ${NOMBRES_MES[Number(mes.slice(5)) - 1]}`, TipoDeclaracion: 'Primitiva',
      },
    },
  };
});

const SOCIOS = [
  { rut: '11111111', dv: '1', razon: null, nombres: 'CARLA', paterno: 'MUÑOZ', materno: 'REYES', pct: '55.000', desde: '2020-03-02', capital: '5500000' },
  { rut: '22222222', dv: '2', razon: null, nombres: 'PEDRO', paterno: 'ROJAS', materno: 'VERA', pct: '33.000', desde: '2020-03-02', capital: '3300000' },
  { rut: '77777777', dv: '7', razon: 'INVERSIONES DEL SUR LTDA.', nombres: null, paterno: null, materno: null, pct: '12.000', desde: '2023-06-15', capital: '1200000' },
];
const dmy = (iso: string) => `${iso.slice(8)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
const nombreDe = (s: (typeof SOCIOS)[number]) => s.razon ?? `${s.nombres} ${s.paterno} ${s.materno}`;

guardarGrabado(`fapro/${RUT}/socios`, SOCIOS.map((s) => ({
  rut_socio: s.rut, dv_socio: s.dv, razon_social: s.razon, nombres_socio: s.nombres, company_id: '9001',
  apellido_paterno_socio: s.paterno, apellido_materno_socio: s.materno, porcentaje_utilidad: s.pct,
  fecha_incorporacion_socio: s.desde, fecha_termino_socio: null, capital_enterado: s.capital, capital_por_enterar: '0',
  capital_total: null, capital_fecha_enterar: null, capital_reserva: null, capital_porcentaje_utilidad_total: null,
  porcentaje_capital: s.pct, vigente: '1',
})));
guardarGrabado(`fapro/${RUT}/representantes`, [{
  rut_representante: '11111111', dv_representante: '1', razon_social: null, nombres_representante: 'CARLA',
  apellido_paterno_representante: 'MUÑOZ', apellido_materno_representante: 'REYES',
  fecha_incorporacion_representante: '2020-03-02', fecha_termino_representante: null, vigente: '1',
}]);
guardarGrabado(`fapro/${RUT}/carpeta-tributaria`, {
  'Datos del Contribuyente': {
    'Actividades Económicas': { '107100': 'ELABORACION DE PRODUCTOS DE PANADERIA Y PASTELERIA', Giro: 'PANADERIA Y PASTELERIA' },
    'Categoría tributaria': 'Primera Categoría',
    Domicilio: 'AV. FICTICIA 1234, ÑUÑOA, SANTIAGO',
    'Fecha de Inicio de Actividades': '02/03/2020',
    'Observaciones tributarias': 'No tiene observaciones.',
    Sucursales: [],
    'Últimos documentos timbrados': [{ '14/11/2026': 'Factura Electronica' }],
  },
  'Información proporcionada por el contribuyente para fines tributarios': {
    'Conformación de la sociedad': SOCIOS.map((s) => ({
      fechaIncorporacion: dmy(s.desde), nombre: nombreDe(s), participacionCapital: String(Number(s.pct)),
      participacionUtilidades: String(Number(s.pct)), razonSocial: nombreDe(s), rut: `${s.rut}-${s.dv}`, tipo: s.razon ? '2' : '1',
    })),
    'Participación en sociedades vigentes': [],
    'Representante(s) Legal(es)': [{ 'Fecha de Incorporación': '02/03/2020', 'Nombre o Razón Social': 'CARLA MUÑOZ REYES', RUT: '11.111.111-1' }],
  },
  F29: f29,
  'Propiedades y Bienes Raíces': [],
  'Boletas de Honorarios Electrónicas': [],
});
guardarGrabado(`fapro/${RUT}/estado`, { conectada: true });
guardarGrabado(`fapro/${RUT}/deuda-tgr`, []);
// Ventas netas ≈ 2.000 UF al año: microempresa, tercer rango (tramo 4).
guardarGrabado(`fapro/${RUT}/categoria`, { categoria: 'Micro Empresa', tramo: 4, tramo_label: '3er Rango Micro Empresa', anio: 2025 });

// ---------- Fintoc: 12 meses de la cuenta corriente ----------
const BANCO = { id: 'cl_banco_ficticio', country: 'cl', name: 'Banco Ficticio' };
const contraparte = (rut: string, nombre: string) => ({ holder_id: rut, holder_name: nombre, number: String(entero(10_000_000, 99_999_999)), institution: BANCO });
const movs: Record<string, unknown>[] = [];
let nMov = 0;
function mov(dia: string, monto: number, descripcion: string, tipo: string, otra: ReturnType<typeof contraparte> | null = null) {
  nMov++;
  movs.push({
    id: `mov_demo_${String(nMov).padStart(5, '0')}`, object: 'movement', amount: monto, currency: 'CLP', description: descripcion,
    post_date: `${dia}T00:00:00Z`, transaction_date: `${dia}T${hora()}Z`, type: tipo, pending: false, comment: null,
    document_number: null, reference_id: null, transfer_id: tipo === 'transfer' ? `tr_demo_${nMov}` : null,
    sender_account: monto > 0 ? otra : null, recipient_account: monto < 0 ? otra : null,
  });
}
function repartir(total: number, partes: number): number[] {
  const pesos = Array.from({ length: partes }, () => entre(0.8, 1.2));
  const s = pesos.reduce((a, b) => a + b, 0);
  const xs = pesos.slice(0, -1).map((p) => a1000((total * p) / s));
  return [...xs, total - xs.reduce((a, b) => a + b, 0)];
}
for (const mes of MESES12) {
  repartir(efectivo.get(mes)!, 4).forEach((m, k) => mov(fecha(mes, [2, 9, 16, 23][k] + entero(0, 1)), m, 'DEPOSITO EN EFECTIVO', 'deposit'));
  const delMes = cobros.filter((c) => c.created_at.startsWith(mes) && c.nullify.status !== 'complete');
  [[1, 7], [8, 14], [15, 21], [22, 31]].forEach(([a, b], k) => {
    const suma = delMes.filter((c) => Number(c.created_at.slice(8, 10)) >= a && Number(c.created_at.slice(8, 10)) <= b).reduce((s, c) => s + c.amount, 0);
    if (suma > 0) mov(fecha(mes, [9, 16, 23, 31][k]), Math.round(suma * (1 - 0.0349)), 'ABONO PAYKU (SANDBOX)', 'transfer', contraparte('99999999-9', 'PAYKU (SANDBOX)'));
  });
  const compraBruto = Math.round(comprasNeto.get(mes)! * 1.19);
  const harina = repartir(Math.round(compraBruto * 0.6), 2);
  const insumos = repartir(compraBruto - harina[0] - harina[1], 2);
  mov(fecha(mes, 5), -650_000, 'PAGO ARRIENDO LOCAL', 'transfer', contraparte('96666666-6', 'INMOBILIARIA FICTICIA LTDA'));
  mov(fecha(mes, 6), -harina[0], 'PAGO PROVEEDOR HARINA', 'transfer', contraparte('95555555-5', 'MOLINO FICTICIO SPA'));
  mov(fecha(mes, 20), -harina[1], 'PAGO PROVEEDOR HARINA', 'transfer', contraparte('95555555-5', 'MOLINO FICTICIO SPA'));
  mov(fecha(mes, 8), -insumos[0], 'PAGO INSUMOS', 'transfer', contraparte('94444444-4', 'DISTRIBUIDORA FICTICIA SPA'));
  mov(fecha(mes, 22), -insumos[1], 'PAGO INSUMOS', 'transfer', contraparte('94444444-4', 'DISTRIBUIDORA FICTICIA SPA'));
  mov(fecha(mes, 10), -a1000(entre(400_000, 440_000)), 'PAGO PREVIRED', 'other');
  const f = pagoF29.get(mes);
  if (f) mov(f.dia, -f.monto, `PAGO F29 SII PERIODO ${mesAnteriorDe(mes).replace('-', '')}`, 'other');
  mov(fecha(mes, 15), -a1000(entre(260_000, 320_000)), 'PAGO LUZ Y GAS', 'other');
  mov(fecha(mes, 30), -a1000(entre(1_900_000, 2_000_000)), 'PAGO REMUNERACIONES', 'transfer', contraparte('93333333-3', 'TRABAJADORES (3)'));
}
function mesAnteriorDe(mes: string): string {
  return ultimosMeses(mes, 2)[0];
}
movs.sort((a, b) => String(b.post_date).localeCompare(String(a.post_date)));
guardarGrabado(`fintoc/${RUT}/movimientos`, movs);
guardarGrabado(`fintoc/${RUT}/conexion`, {
  linkToken: 'link_demo_grabado', banco: 'Banco Ficticio',
  cuentas: [{ id: 'acc_demo_1', tipo: 'checking_account', numero: '****4821', moneda: 'CLP', titular: 'PANADERIA LOS AROMOS SPA' }],
});

// ---------- Croma: sanciones CMF por nombre ----------
const busqueda = (results: unknown[]) => ({ as_of: '2026-12-05', results, count: results.length, page: 1, per_page: 20, total: results.length, total_is_exact: true, total_pages: 1 });
// La empresa también se busca: el modelo de riesgo revisa la razón social, la representante y los socios.
guardarGrabado('croma/sanciones/panaderia-los-aromos-spa', busqueda([]));
guardarGrabado('croma/sanciones/carla-munoz-reyes', busqueda([]));
guardarGrabado('croma/sanciones/pedro-rojas-vera', busqueda([]));
guardarGrabado('croma/sanciones/inversiones-del-sur-ltda', busqueda([
  {
    id: 'demo-cmf-0001', resolution_number: '0000 (ficticia)', issued_at: '2025-08-14', year: 2025,
    subject: 'Multa por no enviar información financiera a tiempo (dato ficticio de la demo)', kind: 'sanction',
    party: 'INVERSIONES DEL SUR LTDA.', document_url: 'https://example.com/cmf/resolucion-ficticia-0000.pdf',
    source_document_url: 'https://example.com/cmf/resolucion-ficticia-0000.pdf',
  },
  {
    id: 'demo-cmf-0002', resolution_number: '0001 (ficticia)', issued_at: '2024-03-02', year: 2024,
    subject: 'Parecido de nombre: no es la misma empresa (dato ficticio de la demo)', kind: 'sanction',
    party: 'INVERSIONES DEL SUR PONIENTE S.A.', document_url: null, source_document_url: null,
  },
]));

// ---------- HiGestio: el sistema de ventas de la panadería ----------
// Va al final para no mover el azar de lo de arriba. Calza con lo demás: lo vendido menos lo devuelto es lo
// declarado al SII, el efectivo es lo que se deposita en el banco y débito más crédito es lo cobrado por Payku.
const validos = (mes: string) => cobros.filter((c) => c.created_at.startsWith(mes) && c.nullify.status !== 'complete');
const correosRecurrentes = new Set(RECURRENTES.map((r) => r.email));
const porCliente = new Map<string, number>();
const mesesErp = MESES12.map((mes, i) => {
  const delMes = validos(mes);
  const tarjeta = (tipo: string) => delMes.filter((c) => c.payment.card_type === tipo).reduce((s, c) => s + c.amount, 0);
  for (const c of delMes) if (correosRecurrentes.has(c.email)) porCliente.set(c.email, (porCliente.get(c.email) ?? 0) + c.amount);
  const devuelto = i % 3 === 1 ? a100(entre(4_000, 15_000)) : 0;
  const facturas = facturasBruto.get(mes)!;
  const boletas = brutoMes.get(mes)! - facturas + devuelto;
  return {
    mes,
    ventas: Math.round(boletas / 3_900) + delMes.filter((c) => correosRecurrentes.has(c.email)).length,
    total: brutoMes.get(mes)! + devuelto,
    neto: netoMes.get(mes)! + Math.round(devuelto / 1.19),
    devuelto,
    porDocumento: {
      boleta: { ventas: Math.round(boletas / 3_900), total: boletas },
      factura: { ventas: delMes.filter((c) => correosRecurrentes.has(c.email)).length, total: facturas },
      ticket: { ventas: 0, total: 0 },
    },
    porMedio: { efectivo: efectivo.get(mes)! + devuelto, debito: tarjeta('Débito'), credito: tarjeta('Crédito') },
    aCredito: 0,
    anuladas: { ventas: entero(1, 3), total: a100(entre(3_000, 12_000)) },
  };
});
const promErp = (f: (m: (typeof mesesErp)[number]) => number) => Math.round(mesesErp.reduce((s, m) => s + f(m), 0) / mesesErp.length);
const totalErp = mesesErp.reduce((s, m) => s + m.total, 0);
guardarGrabado('higestio/panaderialosaromos/ventas', {
  negocio: { nombre: 'Panadería Los Aromos SpA', rubro: 'panaderia', rut: RUT },
  desde: MESES12[0],
  hasta: HASTA,
  meses: mesesErp,
  promedio: {
    ventas: promErp((m) => m.ventas),
    total: promErp((m) => m.total),
    neto: promErp((m) => m.neto),
    devuelto: promErp((m) => m.devuelto),
    aCredito: 0,
    porMedio: { credito: promErp((m) => m.porMedio.credito), debito: promErp((m) => m.porMedio.debito), efectivo: promErp((m) => m.porMedio.efectivo) },
  },
  concentracionTop1: Math.round((Math.max(...porCliente.values()) / totalErp) * 10_000) / 10_000,
  generadoEl: '2026-12-01T12:00:00.000Z',
});

const prom = (m: Map<string, number>) => Math.round(MESES12.reduce((s, x) => s + m.get(x)!, 0) / 12);
console.log(`Listo: ${cobros.length} cobros de Payku, ${movs.length} movimientos del banco, ${MESES28.length} meses del SII y ${f29.length} F29.`);
console.log(`Promedios de 12 meses: SII ${prom(brutoMes)} · Payku ${prom(paykuPorMes)} · efectivo ${prom(efectivo)} · HiGestio ${promErp((m) => m.total - m.devuelto)} (CLP con IVA).`);
