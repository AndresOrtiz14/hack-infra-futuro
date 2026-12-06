// El paquete que se lleva la empresa (Danilo, 06-12: "que venga con todos los datos, no dónde conseguirlos"):
// un zip con el informe en PDF, una planilla Excel con todos sus datos mes a mes y los documentos que subió.
// Los datos son los que ya juntamos de cada fuente (datosDe: SII vía Fapro, HiGestio, banco), tal cual: no se
// vuelve a llamar a ninguna API. Las mismas tablas arman el Excel (una hoja cada una) y el PDF, así dicen lo mismo.
//
// Formato de documento formal (Danilo, 06-12: "tipo como un documento fiscal"): recuadro con el RUT, el título y
// el folio; secciones numeradas; tablas con grilla, total y promedio; la fuente al pie de cada sección; número de
// página y código de control en cada página. Es de Apta y lo dice: no imita un certificado del SII ni de la
// Tesorería, y las notas del final lo aclaran.
import { createHash } from 'node:crypto';
import PDFDocument from 'pdfkit';
import writeExcelFile from 'write-excel-file/node';
import { zipSync } from 'fflate';
import { fapro } from '../../senales/src/index.ts';
import type { Financista } from './financistas.ts';
import { armarInforme } from './informe.ts';
import type { Informe } from './informe.ts';
import { datosDe } from './sesiones.ts';
import type { Sesion } from './sesiones.ts';
import { mesNombre } from './texto.ts';

type Valor = string | number | null;
type Tipo = 'texto' | 'pesos' | 'numero' | 'pct';

export interface Tabla {
  /** Nombre de la hoja del Excel (hasta 31 caracteres). */
  hoja: string;
  titulo: string;
  /** Pares dato y valor, como un formulario (dos columnas: dato y valor). */
  ficha?: boolean;
  nota?: string;
  /** De dónde salen los datos: va al pie de la sección. */
  fuente?: string;
  columnas: { nombre: string; tipo: Tipo; ancho?: number; /** false = solo en el Excel (el PDF no tiene ancho). */ enPdf?: boolean }[];
  filas: Valor[][];
  /** Total y promedio, en negrita al final de la tabla. */
  totales?: Valor[][];
}

/** Lo que identifica el documento: va en el encabezado, en el pie de cada página y en cada hoja del Excel. */
export interface Emision {
  folio: string;
  /** Huella de los datos: si el PDF y el Excel tienen el mismo código, traen los mismos datos. */
  control: string;
  /** DD-MM-AAAA HH:MM, hora de Chile. */
  fecha: string;
  empresa: string;
  /** Con puntos: 76.111.222-8. */
  rut: string;
  destinatario: string;
  producto: string;
  /** Alguna fuente vino de una respuesta grabada (la sesión de ejemplo): el documento lo dice en grande. */
  demostracion: boolean;
}

const cl = (n: number) => Math.round(n).toLocaleString('es-CL');
// Con espacio que no se corta: "$ 5.500.000" nunca queda partido en dos líneas.
const pesos = (n: number | null | undefined) => (n == null ? '-' : `$\u00A0${cl(n)}`);
const mayuscula = (t: string) => (t ? t.charAt(0).toUpperCase() + t.slice(1) : t);
const mesLargo = (m: string) => `${mayuscula(mesNombre(m))} ${m.slice(0, 4)}`;
const num = (x: unknown) => (x == null || x === '' || Number.isNaN(Number(x)) ? null : Number(x));
/** 'AAAAMM' o 'AAAA-MM' → 'AAAA-MM'. */
const mesDe = (p: string) => (/^\d{6}$/.test(p) ? `${p.slice(0, 4)}-${p.slice(4, 6)}` : p.slice(0, 7));
/** 'AAAA-MM-DD…' → 'DD-MM-AAAA'. */
const fechaCl = (iso: string | null | undefined) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso ?? ''));
  return m ? `${m[3]}-${m[2]}-${m[1]}` : iso ? String(iso) : '-';
};

export function rutConPuntos(rut: string): string {
  const limpio = rut.replace(/[^0-9kK]/g, '').toUpperCase();
  if (limpio.length < 2) return rut;
  return `${limpio.slice(0, -1).replace(/\B(?=(\d{3})+(?!\d))/g, '.')}-${limpio.slice(-1)}`;
}

export function romano(n: number): string {
  const tabla: [number, string][] = [[10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']];
  let r = '';
  for (const [v, s] of tabla) while (n >= v) (r += s), (n -= v);
  return r;
}

/** Cada fuente con el nombre que lee un ejecutivo y de dónde viene. */
const FUENTES: Record<string, [string, string]> = {
  higestio_ventas: ['Sistema de ventas (HiGestio)', 'HiGestio, con autorización del contribuyente'],
  fapro_ventas_por_mes: ['Registro de compras y ventas', 'Servicio de Impuestos Internos, vía Fapro'],
  fapro_carpeta_tributaria: ['Carpeta tributaria', 'Servicio de Impuestos Internos, vía Fapro'],
  fapro_socios: ['Socios', 'Servicio de Impuestos Internos, vía Fapro'],
  fapro_representantes: ['Representantes legales', 'Servicio de Impuestos Internos, vía Fapro'],
  fapro_deuda_tgr: ['Certificado de deuda', 'Tesorería General de la República, vía Fapro'],
  fintoc_movimientos: ['Movimientos de la cuenta', 'Banco del contribuyente, vía Fintoc'],
  payku_historial_cobros: ['Cobros con tarjeta', 'Payku'],
  croma_sanciones_cmf: ['Sanciones de socios', 'Comisión para el Mercado Financiero, vía Croma'],
};
/** El nombre legible de una fuente; las que se llaman por socio (croma_acc_1…) van juntas. */
function fuenteLegible(nombre: string): [string, string] {
  if (FUENTES[nombre]) return FUENTES[nombre];
  if (nombre.startsWith('croma_')) return FUENTES.croma_sanciones_cmf;
  return [mayuscula(nombre.replace(/_/g, ' ')), '-'];
}
/** Una respuesta grabada (`source: 'mock'`) no es un dato del contribuyente: solo pasa en la sesión de ejemplo. */
const esGrabada = (x: { source: string }) => x.source === 'mock';
/** Un negocio de prueba (`source: 'prueba'`): sus cobros y su banco se arman desde sus ventas en HiGestio, y se dice. */
const esPrueba = (x?: { source: string }) => x?.source === 'prueba';
const FUENTE_SIMULADA = 'Negocio de prueba: simulado a partir de sus ventas registradas en HiGestio.';
/** Las dudas T12 dicen que una fuente no se conectó: hablan de la conexión, no de la empresa, y la sección de fuentes ya lo dice. */
const esDeConexion = (id: string) => /^T12(\b|-)/.test(id);
const nombreMedio: Record<string, string> = {
  efectivo: 'Efectivo', debito: 'Débito', credito: 'Crédito', transferencia: 'Transferencia', cheque: 'Cheque', fiado: 'Fiado',
};
const ESTADO_DUDA: Record<string, string> = { validada: 'Aclarada con antecedentes', explicada: 'Explicada por el contribuyente', abierta: 'Pendiente' };
const ESTADO_DOCUMENTO: Record<string, string> = {
  revisado: 'Revisado', no_calza: 'No calza con las fuentes', por_revisar: 'Por revisar', analizando: 'En revisión', por_subir: 'Pendiente',
};
const MATERIA: Record<string, string> = {
  ventas: 'Ventas declaradas y SII', deuda_tesoreria: 'Deuda fiscal', uso_de_la_plata: 'Destino de los fondos', socio_con_sancion: 'Socios',
};

/** Las dudas se escribieron para el dueño ("Me dijiste…", "Tienes…"); en el documento van en tercera persona. */
function enTercera(t: string): string {
  return t
    .replace(/^Me dijiste que vendes/i, 'El contribuyente declaró ventas por')
    .replace(/\by al SII le informas\b/gi, 'y al SII informa')
    .replace(/^Declaraste/i, 'El contribuyente declaró')
    .replace(/^Tienes/i, 'Registra')
    .replace(/^Pides/i, 'Solicita')
    .replace(/\.?\s*al corte\.?$/i, '.');
}

/** Total y promedio por mes de las columnas de plata y de cantidad. */
function totalesDe(columnas: Tabla['columnas'], filas: Valor[][]): Valor[][] {
  const suma = (i: number) => filas.reduce((s, f) => s + (typeof f[i] === 'number' ? (f[i] as number) : 0), 0);
  const conDato = (i: number) => filas.filter((f) => typeof f[i] === 'number').length;
  const sumable = (t: Tipo) => t === 'pesos' || t === 'numero';
  return [
    columnas.map((c, i) => (i === 0 ? `Total ${filas.length} meses` : sumable(c.tipo) ? suma(i) : null)),
    columnas.map((c, i) => (i === 0 ? 'Promedio mensual' : sumable(c.tipo) && conDato(i) ? Math.round(suma(i) / conDato(i)) : null)),
  ];
}

/** Dónde queda cada documento subido dentro del zip, por id de pendiente. */
function enElZip(s: Sesion): Map<string, string> {
  const r = new Map<string, string>();
  s.pendientes
    .filter((p) => p.documento && s.archivos.has(p.id))
    .forEach((p, i) => {
      const ext = /\.([a-z0-9]{1,5})$/i.exec(p.documento!.nombre)?.[1]?.toLowerCase() ?? 'bin';
      r.set(p.id, `documentos/${i + 1}-${slug(p.titulo)}.${ext}`);
    });
  return r;
}

/** Todas las tablas con los datos de la empresa. Las que no tienen fuente conectada no salen. */
export async function armarTablas(s: Sesion, f: Financista, inf?: Informe): Promise<Tabla[]> {
  const informe = inf ?? (await armarInforme(s));
  const d = await datosDe(s);
  const c = d.crudos;
  const ct = c?.carpetaTributaria ?? null;
  const tablas: Tabla[] = [];
  const ficha = [{ nombre: 'Dato', tipo: 'texto' as const, ancho: 34 }, { nombre: 'Valor', tipo: 'texto' as const, ancho: 70 }];
  const antiguedad = ct?.antiguedadMeses ?? informe.empresa.antiguedadMeses;

  tablas.push({
    hoja: 'Contribuyente',
    titulo: 'Identificación del contribuyente',
    ficha: true,
    fuente: ct ? 'Carpeta tributaria del Servicio de Impuestos Internos, vía Fapro, y lo declarado por el contribuyente.' : 'Declarado por el contribuyente.',
    columnas: ficha,
    filas: [
      ['Razón social', s.caso.empresa],
      ['R.U.T.', rutConPuntos(s.caso.rut)],
      ['Giro', ct?.giro ?? '-'],
      ['Rubro', mayuscula(informe.empresa.rubro || '-')],
      ['Inicio de actividades', fechaCl(ct?.inicioActividades)],
      ['Antigüedad', antiguedad == null ? '-' : `${cl(antiguedad)} meses`],
      ['Actividad económica', ct?.actividades.length ? ct.actividades.map((a) => `${a.codigo} ${a.glosa}`).join('; ') : '-'],
      ...(s.caso.correo ? [['Correo de contacto', s.caso.correo] as Valor[]] : []),
    ],
  });

  tablas.push({
    hoja: 'Solicitud',
    titulo: 'Antecedentes de la solicitud',
    ficha: true,
    fuente: 'Declarado por el contribuyente.',
    columnas: ficha,
    filas: [
      ['Institución financiera', f.nombre],
      ['Producto', f.producto],
      ['Monto solicitado', pesos(informe.pedido.monto)],
      ['Plazo', `${cl(informe.pedido.plazoMeses)} meses`],
      ['Destino de los fondos', mayuscula(informe.pedido.para)],
      ['Ventas mensuales declaradas', pesos(informe.ventas.declaradoMes)],
    ],
  });

  // Ventas por mes según cada fuente, una columna por fuente.
  const v = informe.ventas;
  if (v.series.length) {
    const columnas: Tabla['columnas'] = [{ nombre: 'Período', tipo: 'texto', ancho: 18 }, ...v.series.map((x) => ({ nombre: x.fuente, tipo: 'pesos' as const, ancho: 22 }))];
    const filas = v.meses.map((m, i) => [mesLargo(m), ...v.series.map((x) => x.porMes[i] ?? null)]);
    tablas.push({
      hoja: 'Ventas mensuales',
      titulo: 'Ventas mensuales según fuente',
      nota: `Montos con IVA. ${v.series.map((x) => `${x.fuente}: ${x.mide}`).join('. ')}.`,
      fuente: 'La indicada en cada columna, con autorización del contribuyente.',
      columnas,
      filas,
      totales: totalesDe(columnas, filas),
    });
  }

  // SII: ventas y compras declaradas, por mes (Fapro).
  if (c?.siiConsolidado?.length) {
    const porMes = new Map<string, Record<string, number>>();
    for (const r of c.siiConsolidado) {
      const m = mesDe(String(r.periodo));
      const x = porMes.get(m) ?? {};
      const k = r.operacion === 'COMPRA' ? 'c' : 'v';
      x[`${k}Neto`] = (x[`${k}Neto`] ?? 0) + (num(r.monto_neto) ?? 0);
      x[`${k}Exento`] = (x[`${k}Exento`] ?? 0) + (num(r.monto_exento) ?? 0);
      porMes.set(m, x);
    }
    const columnas: Tabla['columnas'] = [
      { nombre: 'Período', tipo: 'texto', ancho: 18 },
      { nombre: 'Ventas netas', tipo: 'pesos', ancho: 16 },
      { nombre: 'Ventas exentas', tipo: 'pesos', ancho: 16 },
      { nombre: 'Compras netas', tipo: 'pesos', ancho: 16 },
      { nombre: 'Compras exentas', tipo: 'pesos', ancho: 16 },
    ];
    const filas = [...porMes.keys()].sort().map((m) => {
      const x = porMes.get(m)!;
      return [mesLargo(m), x.vNeto ?? 0, x.vExento ?? 0, x.cNeto ?? 0, x.cExento ?? 0];
    });
    tablas.push({
      hoja: 'Registro compras y ventas',
      titulo: 'Registro de compras y ventas',
      nota: 'Montos netos, sin IVA, por período tributario cerrado.',
      fuente: 'Registro de Compras y Ventas del Servicio de Impuestos Internos, vía Fapro.',
      columnas,
      filas,
      totales: totalesDe(columnas, filas),
    });
  }

  // HiGestio: el detalle de cada mes, como lo entrega el sistema de ventas.
  if (c?.higestio?.meses.length) {
    const h = c.higestio;
    const medios = [...new Set(h.meses.flatMap((m) => Object.keys(m.porMedio)))].sort((a, b) => (a === 'efectivo' ? -1 : b === 'efectivo' ? 1 : a.localeCompare(b)));
    const docs = [...new Set(h.meses.flatMap((m) => Object.keys(m.porDocumento)))].sort();
    const enPdf = new Set(['efectivo', 'debito', 'credito']);
    const columnas: Tabla['columnas'] = [
      { nombre: 'Período', tipo: 'texto', ancho: 18 },
      { nombre: 'Ventas (n°)', tipo: 'numero', ancho: 11 },
      { nombre: 'Total con IVA', tipo: 'pesos', ancho: 15 },
      { nombre: 'Neto', tipo: 'pesos', ancho: 15, enPdf: false },
      { nombre: 'Devuelto', tipo: 'pesos', ancho: 13 },
      ...docs.map((k) => ({ nombre: mayuscula(k), tipo: 'pesos' as const, ancho: 14, enPdf: false })),
      ...medios.map((k) => ({ nombre: nombreMedio[k] ?? mayuscula(k), tipo: 'pesos' as const, ancho: 14, enPdf: enPdf.has(k) })),
      { nombre: 'Vendido a crédito', tipo: 'pesos', ancho: 15 },
      { nombre: 'Anuladas (n°)', tipo: 'numero', ancho: 12, enPdf: false },
      { nombre: 'Anuladas', tipo: 'pesos', ancho: 13, enPdf: false },
    ];
    const filas = h.meses.map((m) => [
      mesLargo(m.mes), m.ventas, m.total, m.neto, m.devuelto,
      ...docs.map((k) => m.porDocumento[k]?.total ?? 0),
      ...medios.map((k) => m.porMedio[k] ?? 0),
      m.aCredito, m.anuladas.ventas, m.anuladas.total,
    ]);
    tablas.push({
      hoja: 'Sistema de ventas',
      titulo: 'Ventas registradas en el sistema de ventas',
      nota: 'Montos con IVA. Devuelto: notas de crédito emitidas. Las ventas anuladas se informan aparte, en la planilla.',
      fuente: `Sistema de ventas HiGestio${s.caso.subdominioHigestio ? ` (${s.caso.subdominioHigestio})` : ''}, con autorización del contribuyente.`,
      columnas,
      filas,
      totales: totalesDe(columnas, filas),
    });
  }

  // Situación tributaria: carpeta tributaria y obligaciones.
  const o = informe.obligaciones;
  if (ct || o.deudaTesoreriaSinConvenio != null || o.f29PeriodosFaltantes != null) {
    tablas.push({
      hoja: 'Situación tributaria',
      titulo: 'Situación tributaria',
      ficha: true,
      fuente: 'Carpeta tributaria del Servicio de Impuestos Internos y certificado de deuda de la Tesorería General de la República, vía Fapro.',
      columnas: ficha,
      filas: [
        ...(ct
          ? ([
              ['F29 declarados (últimos 12 meses)', `${ct.f29MesesDeclarados}`],
              ['F29 pendientes', ct.f29PeriodosFaltantes.length ? ct.f29PeriodosFaltantes.map((p) => mesLargo(mesDe(p.slice(0, 6)))).join(', ') : 'Ninguno'],
              ['Observaciones del SII', ct.tieneObservaciones ? ct.observaciones ?? 'Sí' : 'Sin observaciones vigentes'],
              ['Bienes raíces', ct.tieneBienRaiz ? 'Registra' : 'No registra'],
            ] as Valor[][])
          : []),
        ['Deuda con la Tesorería sin convenio', o.deudaTesoreriaSinConvenio == null ? 'Sin información' : pesos(o.deudaTesoreriaSinConvenio)],
      ],
    });
  }

  if (c?.deudaTgr) {
    const columnas: Tabla['columnas'] = [
      { nombre: 'Folio', tipo: 'texto', ancho: 16 },
      { nombre: 'Formulario', tipo: 'texto', ancho: 12 },
      { nombre: 'Vencimiento', tipo: 'texto', ancho: 14 },
      { nombre: 'Deuda', tipo: 'pesos', ancho: 15 },
      { nombre: 'Total con recargos', tipo: 'pesos', ancho: 18 },
      { nombre: 'En convenio', tipo: 'texto', ancho: 12 },
    ];
    const filas: Valor[][] = c.deudaTgr.map((x) => [x.folio, x.form, fechaCl(String(x.expiration_date ?? '')), num(x.debt_amount), num(x.total), x.has_tgr_agreement ? 'Sí' : 'No']);
    tablas.push({
      hoja: 'Deuda Tesorería',
      titulo: 'Deudas con la Tesorería General de la República',
      fuente: 'Certificado de deuda de la Tesorería General de la República, vía Fapro.',
      columnas,
      filas: filas.length ? filas : [['Sin deudas registradas', null, null, null, null, null]],
      totales: filas.length > 1 ? [['Total', null, null, filas.reduce((s, x) => s + ((x[3] as number) ?? 0), 0), filas.reduce((s, x) => s + ((x[4] as number) ?? 0), 0), null]] : undefined,
    });
  }

  // Socios y representantes. Sin RUT de personas, como el resto del informe.
  const socios = c?.socios ?? [];
  const reps = c?.representantes ?? [];
  if (socios.length || reps.length || informe.socios.length) {
    // Sin respuesta de Croma no se sabe si hay sanciones: va "sin información", nunca un 0 que no se consultó.
    const croma = Object.entries(d.fuentes).filter(([n]) => n.startsWith('croma_'));
    const conSanciones = croma.length > 0 && croma.every(([, x]) => x.ok);
    const sanciones = new Map(conSanciones ? informe.socios.map((x) => [x.nombre.toLowerCase(), x.sancionesCmf]) : []);
    const filas: Valor[][] = socios.length
      ? socios.map((x) => {
          const nombre = fapro.nombreSocio(x);
          return [nombre, 'Socio', num(x.porcentaje_capital), num(x.porcentaje_utilidad), fechaCl(String(x.fecha_incorporacion_socio ?? '')), x.vigente === '1' ? 'Sí' : 'No', sanciones.get(nombre.toLowerCase()) ?? null];
        })
      : informe.socios.map((x) => [x.nombre, 'Socio', x.porcentaje, null, null, 'Sí', conSanciones ? x.sancionesCmf : null]);
    for (const r of reps) {
      const nombre = (r.razon_social ?? [r.nombres_representante, r.apellido_paterno_representante, r.apellido_materno_representante].filter(Boolean).join(' ')).trim();
      filas.push([nombre, 'Representante legal', null, null, fechaCl(String(r.fecha_incorporacion_representante ?? '')), r.vigente === '1' ? 'Sí' : 'No', null]);
    }
    tablas.push({
      hoja: 'Socios',
      titulo: 'Socios y representantes legales',
      nota: 'Sin R.U.T. de personas naturales.',
      fuente: `Servicio de Impuestos Internos, vía Fapro. Sanciones: ${conSanciones ? 'Comisión para el Mercado Financiero, vía Croma' : 'sin información, no se pudo consultar a la Comisión para el Mercado Financiero'}.`,
      columnas: [
        { nombre: 'Nombre', tipo: 'texto', ancho: 34 },
        { nombre: 'Calidad', tipo: 'texto', ancho: 20 },
        { nombre: '% capital', tipo: 'pct', ancho: 10 },
        { nombre: '% utilidades', tipo: 'pct', ancho: 12 },
        { nombre: 'Ingreso', tipo: 'texto', ancho: 12 },
        { nombre: 'Vigente', tipo: 'texto', ancho: 9 },
        { nombre: 'Sanciones CMF', tipo: 'numero', ancho: 14 },
      ],
      filas,
    });
  }

  if (c?.banco?.length) {
    const columnas: Tabla['columnas'] = [
      { nombre: 'Período', tipo: 'texto', ancho: 18 },
      { nombre: 'Abonos', tipo: 'pesos', ancho: 15 },
      { nombre: 'Cargos', tipo: 'pesos', ancho: 15 },
      { nombre: 'Depósitos en efectivo', tipo: 'pesos', ancho: 20 },
      { nombre: 'Abonos de Payku', tipo: 'pesos', ancho: 16 },
    ];
    const filas = c.banco.map((m) => [mesLargo(m.mes), m.entradas, m.salidas, m.efectivo, m.payku]);
    tablas.push({
      hoja: 'Banco',
      titulo: 'Movimientos de la cuenta',
      fuente: esPrueba(d.fuentes.fintoc_movimientos) ? FUENTE_SIMULADA : 'Cuenta del contribuyente, vía Fintoc.',
      columnas,
      filas,
      totales: totalesDe(columnas, filas),
    });
  }

  if (c?.payku?.length) {
    const columnas: Tabla['columnas'] = [
      { nombre: 'Período', tipo: 'texto', ancho: 18 },
      { nombre: 'Cobros pagados', tipo: 'numero', ancho: 15 },
      { nombre: 'Monto cobrado', tipo: 'pesos', ancho: 16 },
      { nombre: 'Ticket promedio', tipo: 'pesos', ancho: 16 },
      { nombre: 'Anulados', tipo: 'numero', ancho: 10 },
    ];
    const filas = c.payku.map((m) => [mesLargo(m.mes), m.cobros, m.monto, m.cobros ? Math.round(m.monto / m.cobros) : 0, m.anulados]);
    tablas.push({
      hoja: 'Payku',
      titulo: 'Cobros con tarjeta',
      fuente: esPrueba(d.fuentes.payku_historial_cobros) ? FUENTE_SIMULADA : 'Pasarela de pagos del contribuyente, vía Payku.',
      columnas,
      filas,
      // El ticket promedio no se suma: el total lleva el ticket de todo el período.
      totales: totalesDe(columnas, filas).map((t, i) => {
        const cobros = Number(t[1]) || 0;
        return t.map((x, j) => (j !== 3 ? x : i === 0 ? (cobros ? Math.round(Number(t[2]) / cobros) : null) : null));
      }),
    });
  }

  const dudas = informe.dudas.filter((x) => !esDeConexion(x.id));
  if (dudas.length) {
    const sii = v.series.find((x) => /SII/i.test(x.fuente));
    const observacion = (x: (typeof dudas)[number]): string => {
      const tema = s.dudas.find((y) => y.id === x.id)?.tema;
      if (tema === 'ventas' && v.declaradoMes != null && sii) {
        return `El contribuyente declaró ventas mensuales por ${pesos(v.declaradoMes)}; el SII registra un promedio mensual de ${pesos(sii.promedio)}, con IVA.`;
      }
      if (tema === 'deuda_tesoreria' && o.deudaTesoreriaSinConvenio != null) return `Registra deuda con la Tesorería sin convenio de pago por ${pesos(o.deudaTesoreriaSinConvenio)}.`;
      if (tema === 'uso_de_la_plata') return `Al inicio de la revisión, el destino de los fondos (${informe.pedido.para}) no tenía cotización de respaldo.`;
      return enTercera(x.queNoCalza ?? '');
    };
    tablas.push({
      hoja: 'Observaciones',
      titulo: 'Observaciones de la revisión',
      nota: 'Diferencias detectadas al cruzar las fuentes entre sí y con lo declarado, y cómo quedaron.',
      fuente: 'Revisión de Apta sobre las fuentes de este informe.',
      columnas: [
        { nombre: 'Materia', tipo: 'texto', ancho: 26 },
        { nombre: 'Observación', tipo: 'texto', ancho: 50 },
        { nombre: 'Estado', tipo: 'texto', ancho: 22 },
        { nombre: 'Respuesta del contribuyente', tipo: 'texto', ancho: 40 },
      ],
      filas: dudas.map((x) => {
        const tema = s.dudas.find((y) => y.id === x.id)?.tema ?? '';
        const respuesta = [x.loQueDijo, x.conQue ? `Respaldo: ${x.conQue}` : null].filter(Boolean).join('. ');
        return [MATERIA[tema] ?? x.titulo, observacion(x), ESTADO_DUDA[x.estado] ?? mayuscula(x.estado), respuesta || '-'];
      }),
    });
  }

  if (informe.documentos.length) {
    const rutas = enElZip(s);
    tablas.push({
      hoja: 'Documentos',
      titulo: 'Documentos acompañados',
      nota: 'Los archivos van en la carpeta documentos/ del zip, tal como los entregó el contribuyente.',
      fuente: 'Entregados por el contribuyente.',
      columnas: [
        { nombre: 'N°', tipo: 'numero', ancho: 6 },
        { nombre: 'Documento', tipo: 'texto', ancho: 30 },
        { nombre: 'Archivo en el zip', tipo: 'texto', ancho: 36 },
        { nombre: 'Estado', tipo: 'texto', ancho: 16 },
        { nombre: 'Observación', tipo: 'texto', ancho: 50 },
      ],
      filas: informe.documentos.map((x, i) => [i + 1, x.titulo, rutas.get(x.pendiente) ?? x.archivo, ESTADO_DOCUMENTO[x.estado] ?? mayuscula(x.estado), x.resumen ?? '-']),
    });
  }

  // Una fila por antecedente: si se pidió en partes (un socio cada vez), vale como obtenido solo si todas llegaron.
  // Lo apagado a propósito (en una empresa real: Payku y el banco) no se consultó: no va, porque parecería una falla.
  // El SII y HiGestio apagados sí van: es el dueño el que no los conectó, y el banco tiene que saberlo.
  const delDueno = (nombre: string) => nombre.startsWith('fapro_') || nombre.startsWith('higestio_');
  const porAntecedente = new Map<string, { origen: string; ok: boolean; grabado: boolean; simulado: boolean; sinConectar: boolean }>();
  for (const [nombre, x] of Object.entries(d.fuentes)) {
    const apagada = !x.ok && x.error === 'no está conectada';
    if (apagada && !delDueno(nombre)) continue;
    const [antecedente, origen] = fuenteLegible(nombre);
    const antes = porAntecedente.get(antecedente);
    porAntecedente.set(antecedente, {
      origen,
      ok: (antes?.ok ?? true) && x.ok,
      grabado: (antes?.grabado ?? false) || (x.ok && esGrabada(x)),
      simulado: (antes?.simulado ?? false) || (x.ok && esPrueba(x)),
      sinConectar: (antes?.sinConectar ?? false) || apagada,
    });
  }
  const fuentes = [...porAntecedente].sort((a, b) => Number(b[1].ok) - Number(a[1].ok));
  if (fuentes.length) {
    tablas.push({
      hoja: 'Fuentes',
      titulo: 'Fuentes de información',
      nota: 'Las fuentes consultadas para este informe. Las que no se obtuvieron no aportan datos a ninguna sección.',
      columnas: [
        { nombre: 'Antecedente', tipo: 'texto', ancho: 34 },
        { nombre: 'Origen', tipo: 'texto', ancho: 50 },
        { nombre: 'Resultado', tipo: 'texto', ancho: 16 },
      ],
      filas: fuentes.map(([antecedente, x]) => [antecedente, x.origen, x.ok ? (x.grabado ? 'Grabado (demostración)' : x.simulado ? 'Simulado (prueba)' : 'Obtenido') : x.sinConectar ? 'No conectado por el contribuyente' : 'No disponible']),
    });
  }
  return tablas;
}

// ---------- Colores y textos comunes ----------

const TINTA = '#111827';
const AZUL_OSCURO = '#1F2A44';
const GRIS = '#5B6472';
const LINEA = '#A3ABB8';
const FONDO = '#F3F5F8';
const BANDA = '#E4E9F0';

const DEMOSTRACION = 'DATOS DE DEMOSTRACIÓN: este informe usa respuestas grabadas de una empresa de ejemplo, no datos reales del contribuyente. No sirve para evaluar un crédito.';
const ROJO = '#B42318';
const AVISO = 'Documento informativo emitido por Apta con datos de las fuentes autorizadas por el contribuyente. No reemplaza los certificados del SII ni de la Tesorería.';

function notasFinales(e: Emision): string[] {
  return [
    e.demostracion
      ? DEMOSTRACION
      : 'Los antecedentes de cada sección se obtuvieron directamente de la fuente indicada a su pie, con la autorización del contribuyente, y se transcriben sin modificaciones. Los antecedentes de la solicitud fueron declarados por el contribuyente.',
    'Este documento es informativo: no es un certificado del Servicio de Impuestos Internos ni de la Tesorería General de la República, ni constituye una evaluación de crédito. La decisión de otorgar financiamiento corresponde a la institución financiera.',
    'El detalle completo, mes a mes, figura en el archivo datos.xlsx que acompaña este informe, con el mismo folio y el mismo código de control.',
    `Código de control ${e.control}: identifica esta versión de los datos. Si el informe y la planilla tienen el mismo código, contienen los mismos datos.`,
  ];
}

// ---------- Excel ----------

const FORMATO: Partial<Record<Tipo, string>> = { pesos: '"$"#,##0', numero: '#,##0', pct: '0.0"%"' };

export async function excelDe(tablas: Tabla[], e: Emision): Promise<Buffer> {
  const borde = { borderStyle: 'thin', borderColor: LINEA } as const;
  const hojas = tablas.map((t, n) => {
    const anchos = t.columnas.map((c) => c.ancho ?? 14);
    const total = anchos.reduce((s, a) => s + a, 0);
    const ncol = anchos.length;
    const juntas = (celda: Record<string, unknown>, largo = 0) => [
      { type: String, columnSpan: ncol, wrap: true, alignVertical: 'top', ...(largo > total ? { height: 15 * Math.ceil(largo / total) } : {}), ...celda },
      ...Array(ncol - 1).fill(null),
    ];
    const celda = (x: Valor, tipo: Tipo, extra: Record<string, unknown> = {}) => {
      if (x == null || x === '') return { type: String, value: '', ...borde, ...extra };
      if (typeof x === 'number' && tipo !== 'texto') return { type: Number, value: x, format: FORMATO[tipo], align: 'right', ...borde, ...extra };
      return { type: String, value: String(x), wrap: true, alignVertical: 'top', ...(tipo === 'texto' ? {} : { align: 'right' }), ...borde, ...extra };
    };
    const data: unknown[][] = [
      juntas({ value: 'INFORME DE ANTECEDENTES FINANCIEROS', fontWeight: 'bold', fontSize: 13, textColor: AZUL_OSCURO }),
      juntas({ value: `${e.empresa} · R.U.T. ${e.rut}`, fontWeight: 'bold' }),
      juntas({ value: `N° ${e.folio} · Emitido el ${e.fecha} · Para ${e.destinatario} · Código de control ${e.control}`, textColor: GRIS }, 90),
      ...(e.demostracion ? [juntas({ value: DEMOSTRACION, fontWeight: 'bold', textColor: ROJO }, DEMOSTRACION.length)] : []),
      Array(ncol).fill(null),
      juntas({ value: `${romano(n + 1)}. ${t.titulo.toUpperCase()}`, fontWeight: 'bold', textColor: AZUL_OSCURO, backgroundColor: BANDA, borderStyle: 'thin', borderColor: AZUL_OSCURO }),
    ];
    if (t.ficha) {
      for (const [k, v] of t.filas) data.push([celda(k, 'texto', { fontWeight: 'bold', backgroundColor: FONDO }), celda(v, 'texto')]);
    } else {
      data.push(t.columnas.map((c) => ({ type: String, value: c.nombre.toUpperCase(), fontWeight: 'bold', backgroundColor: FONDO, wrap: true, alignVertical: 'center', align: c.tipo === 'texto' ? 'left' : 'right', ...borde })));
      for (const f of t.filas) data.push(t.columnas.map((c, i) => celda(f[i] ?? null, c.tipo)));
      for (const f of t.totales ?? []) data.push(t.columnas.map((c, i) => celda(f[i] ?? null, c.tipo, { fontWeight: 'bold', backgroundColor: FONDO })));
    }
    data.push(Array(ncol).fill(null));
    for (const x of [t.nota, t.fuente ? `Fuente: ${t.fuente}` : null]) if (x) data.push(juntas({ value: x, fontStyle: 'italic', textColor: GRIS }, x.length));
    if (n === 0) data.push(juntas({ value: AVISO, fontStyle: 'italic', textColor: GRIS }, AVISO.length));
    return { sheet: t.hoja.slice(0, 31), columns: anchos.map((width) => ({ width })), data, showGridLines: false, ...(t.ficha ? {} : { stickyRowsCount: e.demostracion ? 7 : 6 }) };
  });
  return (await writeExcelFile(hojas as unknown as Parameters<typeof writeExcelFile>[0]).toBuffer()) as Buffer;
}

// ---------- PDF ----------

const IZQ = 40;
const ANCHO = 515;

function texto(x: Valor, tipo: Tipo): string {
  if (x == null || x === '') return '-';
  if (typeof x === 'number') return tipo === 'pesos' ? pesos(x) : tipo === 'pct' ? `${String(x).replace('.', ',')}%` : cl(x);
  return x;
}

interface Celda {
  t: string;
  w: number;
  derecha?: boolean;
  negrita?: boolean;
  fondo?: string;
  tam: number;
}

export function pdfDe(tablas: Tabla[], e: Emision): Promise<Buffer> {
  return new Promise((ok, mal) => {
    const doc = new PDFDocument({
      size: 'A4',
      margins: { top: 48, bottom: 64, left: IZQ, right: IZQ },
      bufferPages: true,
      info: { Title: `Informe de antecedentes financieros N° ${e.folio}`, Author: 'Apta', Subject: `${e.empresa} · R.U.T. ${e.rut}` },
    });
    const partes: Buffer[] = [];
    doc.on('data', (b: Buffer) => partes.push(b));
    doc.on('end', () => ok(Buffer.concat(partes)));
    doc.on('error', mal);
    const fondo = () => doc.page.height - doc.page.margins.bottom;

    /** Una fila de la grilla. Si no cabe, pasa a la página siguiente y repite la cabecera. */
    const fila = (celdas: Celda[], repetir?: () => void, lineaArriba = false) => {
      const alto = Math.max(...celdas.map((c) => doc.font(c.negrita ? 'Helvetica-Bold' : 'Helvetica').fontSize(c.tam).heightOfString(c.t || ' ', { width: c.w - 8 }))) + 8;
      if (doc.y + alto > fondo()) {
        doc.addPage();
        repetir?.();
      }
      const y = doc.y;
      let x = IZQ;
      for (const c of celdas) {
        if (c.fondo) doc.rect(x, y, c.w, alto).fill(c.fondo);
        doc.fillColor(TINTA).font(c.negrita ? 'Helvetica-Bold' : 'Helvetica').fontSize(c.tam).text(c.t, x + 4, y + 4, { width: c.w - 8, align: c.derecha ? 'right' : 'left' });
        doc.lineWidth(0.5).strokeColor(LINEA).rect(x, y, c.w, alto).stroke();
        x += c.w;
      }
      if (lineaArriba) doc.lineWidth(1).strokeColor(AZUL_OSCURO).moveTo(IZQ, y).lineTo(IZQ + ANCHO, y).stroke();
      doc.x = IZQ;
      doc.y = y + alto;
    };

    /** Pares dato y valor como un formulario: dos por línea si son cortos. */
    const ficha = (pares: [string, string][]) => {
      const ET = 112;
      const VAL = ANCHO / 2 - ET;
      const corto = (t: string) => t.length <= 28;
      for (let i = 0; i < pares.length; ) {
        const [a, b] = [pares[i], pares[i + 1]];
        const dato = (t: string, w: number): Celda => ({ t, w, negrita: true, fondo: FONDO, tam: 7.6 });
        const valor = (t: string, w: number): Celda => ({ t, w, tam: 8 });
        if (b && corto(a[1]) && corto(b[1])) {
          fila([dato(a[0], ET), valor(a[1], VAL), dato(b[0], ET), valor(b[1], VAL)]);
          i += 2;
        } else {
          fila([dato(a[0], ET), valor(a[1], ANCHO - ET)]);
          i += 1;
        }
      }
    };

    const seccion = (n: number, titulo: string) => {
      if (doc.y + 80 > fondo()) doc.addPage();
      else doc.y += 12;
      const y = doc.y;
      doc.lineWidth(0.8).rect(IZQ, y, ANCHO, 17).fillAndStroke(BANDA, AZUL_OSCURO);
      doc.fillColor(AZUL_OSCURO).font('Helvetica-Bold').fontSize(8.5).text(`${romano(n)}. ${titulo.toUpperCase()}`, IZQ + 6, y + 5, { width: ANCHO - 12, lineBreak: false });
      doc.x = IZQ;
      doc.y = y + 21;
    };

    const pie = (lineas: (string | undefined | null)[]) => {
      for (const l of lineas) if (l) doc.font('Helvetica-Oblique').fontSize(7).fillColor(GRIS).text(l, IZQ, doc.y + 3, { width: ANCHO });
      doc.x = IZQ;
    };

    // Encabezado: quién emite a la izquierda; el recuadro con el RUT, el título y el folio a la derecha.
    const y0 = 40;
    const bw = 215;
    const bh = 84;
    const bx = IZQ + ANCHO - bw;
    doc.font('Helvetica-Bold').fontSize(20).fillColor(AZUL_OSCURO).text('APTA', IZQ, y0, { lineBreak: false });
    doc.font('Helvetica').fontSize(8.5).fillColor(TINTA).text('Antecedentes financieros para evaluación de crédito', IZQ, y0 + 27, { width: 270 });
    doc.fontSize(8).fillColor(GRIS).text('Emitido con la autorización del contribuyente', IZQ, doc.y + 2, { width: 270 });
    doc.text('apta.higestio.com', IZQ, doc.y + 2, { width: 270 });
    doc.lineWidth(1.6).strokeColor(AZUL_OSCURO).rect(bx, y0, bw, bh).stroke();
    const enRecuadro = (t: string, y: number, tam: number) =>
      doc.font('Helvetica-Bold').fontSize(tam).fillColor(AZUL_OSCURO).text(t, bx, y, { width: bw, align: 'center', lineBreak: false });
    enRecuadro(`R.U.T.: ${e.rut}`, y0 + 11, 11);
    enRecuadro('INFORME DE ANTECEDENTES', y0 + 31, 10);
    enRecuadro('FINANCIEROS', y0 + 44, 10);
    enRecuadro(`N° ${e.folio}`, y0 + 63, 10.5);
    doc.x = IZQ;
    doc.y = y0 + bh + 14;
    ficha([
      ['Contribuyente', e.empresa],
      ['Fecha de emisión', e.fecha],
      ['Destinatario', e.destinatario],
      ['Producto', e.producto],
    ]);
    if (e.demostracion) {
      doc.y += 8;
      const alto = doc.font('Helvetica-Bold').fontSize(8.5).heightOfString(DEMOSTRACION, { width: ANCHO - 16 }) + 12;
      doc.lineWidth(1.4).strokeColor(ROJO).rect(IZQ, doc.y, ANCHO, alto).stroke();
      doc.fillColor(ROJO).text(DEMOSTRACION, IZQ + 8, doc.y + 6, { width: ANCHO - 16 });
      doc.x = IZQ;
      doc.y += 6;
    }

    tablas.forEach((t, n) => {
      seccion(n + 1, t.titulo);
      if (t.ficha) {
        ficha(t.filas.map((f) => [String(f[0] ?? ''), texto(f[1] ?? null, 'texto')]));
      } else {
        const cols = t.columnas.map((c, i) => ({ ...c, i })).filter((c) => c.enPdf !== false);
        const peso = (c: (typeof cols)[number]) => (c.tipo === 'texto' ? Math.max(c.ancho ?? 14, 12) : Math.min(c.ancho ?? 14, 16));
        const suma = cols.reduce((s, c) => s + peso(c), 0);
        const anchos = cols.map((c) => (peso(c) / suma) * ANCHO);
        const tam = cols.length > 6 ? 7 : 7.8;
        const derecha = (c: (typeof cols)[number]) => c.tipo !== 'texto';
        const cabecera = () => fila(cols.map((c, k) => ({ t: c.nombre.toUpperCase(), w: anchos[k], derecha: derecha(c), negrita: true, fondo: FONDO, tam: tam - 0.6 })));
        cabecera();
        for (const f of t.filas) fila(cols.map((c, k) => ({ t: texto(f[c.i] ?? null, c.tipo), w: anchos[k], derecha: derecha(c), tam })), cabecera);
        (t.totales ?? []).forEach((f, j) =>
          fila(cols.map((c, k) => ({ t: f[c.i] == null ? '' : texto(f[c.i], c.tipo), w: anchos[k], derecha: derecha(c), negrita: true, fondo: FONDO, tam })), cabecera, j === 0),
        );
      }
      pie([t.nota, t.fuente ? `Fuente: ${t.fuente}` : null]);
    });

    seccion(tablas.length + 1, 'Notas');
    notasFinales(e).forEach((nota, i) => {
      doc.font('Helvetica').fontSize(7.6).fillColor(TINTA).text(`${i + 1}. ${nota}`, IZQ, doc.y + 3, { width: ANCHO, align: 'justify' });
    });

    // Encabezado corrido y pie en cada página, ya sabiendo cuántas son.
    const rango = doc.bufferedPageRange();
    for (let i = rango.start; i < rango.start + rango.count; i++) {
      doc.switchToPage(i);
      const abajo = doc.page.margins.bottom;
      doc.page.margins.bottom = 0;
      const H = doc.page.height;
      if (i > rango.start) {
        doc.font('Helvetica-Bold').fontSize(7).fillColor(AZUL_OSCURO).text(`${e.empresa.toUpperCase()} · R.U.T. ${e.rut}`, IZQ, 26, { width: ANCHO * 0.6, lineBreak: false });
        doc.font('Helvetica').text(`Informe de antecedentes financieros N° ${e.folio}`, IZQ, 26, { width: ANCHO, align: 'right', lineBreak: false });
        doc.lineWidth(0.6).strokeColor(AZUL_OSCURO).moveTo(IZQ, 37).lineTo(IZQ + ANCHO, 37).stroke();
      }
      doc.lineWidth(0.6).strokeColor(AZUL_OSCURO).moveTo(IZQ, H - 52).lineTo(IZQ + ANCHO, H - 52).stroke();
      doc.font('Helvetica').fontSize(7).fillColor(GRIS).text(`Informe N° ${e.folio} · Código de control ${e.control}`, IZQ, H - 46, { width: ANCHO, lineBreak: false });
      doc.text(`Página ${i - rango.start + 1} de ${rango.count}`, IZQ, H - 46, { width: ANCHO, align: 'right', lineBreak: false });
      if (e.demostracion) doc.font('Helvetica-Bold').fontSize(6.5).fillColor(ROJO).text('DATOS DE DEMOSTRACIÓN, NO REALES. No sirve para evaluar un crédito.', IZQ, H - 36, { width: ANCHO, lineBreak: false });
      else doc.fontSize(6.5).text(AVISO, IZQ, H - 36, { width: ANCHO, lineBreak: false });
      doc.page.margins.bottom = abajo;
    }
    doc.end();
  });
}

// ---------- El zip ----------

const sinTildes = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '');
export const slug = (t: string) => sinTildes(t).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'archivo';

/** Hasta esto en adjuntos (en base64 pesan un tercio más; Resend acepta 40 MB por correo). */
export const MAX_ADJUNTOS = 25 * 1024 * 1024;

export interface Paquete {
  nombre: string;
  pdf: Buffer;
  xlsx: Buffer;
  zip: Buffer;
  /** Cuántos documentos de la empresa van en el zip. */
  documentos: number;
  /** true si los documentos no cupieron y quedaron fuera del zip. */
  sinDocumentos: boolean;
  emision: Emision;
}

/** Folio, fecha y código de control. El folio es el mismo para la misma sesión, financista y día. */
export function emisionDe(s: Sesion, f: Financista, tablas: Tabla[], informe: Informe, ahora = new Date()): Emision {
  const partes = new Intl.DateTimeFormat('es-CL', {
    timeZone: 'America/Santiago', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(ahora);
  const p = (tipo: string) => partes.find((x) => x.type === tipo)?.value ?? '';
  const huella = (t: string) => createHash('sha256').update(t).digest('hex').toUpperCase();
  return {
    folio: `${p('year')}${p('month')}${p('day')}-${huella(`${s.id}:${f.id}`).slice(0, 6)}`,
    control: huella(JSON.stringify(tablas)).slice(0, 16).match(/.{4}/g)!.join('-'),
    fecha: `${p('day')}-${p('month')}-${p('year')} ${p('hour')}:${p('minute')}`,
    empresa: s.caso.empresa,
    rut: rutConPuntos(s.caso.rut),
    destinatario: f.nombre,
    producto: f.producto,
    demostracion: informe.fuentes.some((x) => x.ok && esGrabada(x)),
  };
}

export async function armarPaquete(s: Sesion, f: Financista, conDocumentos = true): Promise<Paquete> {
  const informe = await armarInforme(s);
  const tablas = await armarTablas(s, f, informe);
  const emision = emisionDe(s, f, tablas, informe);
  const [pdf, xlsx] = await Promise.all([pdfDe(tablas, emision), excelDe(tablas, emision)]);
  const nombre = `${slug(s.caso.empresa)}-${slug(f.id)}`;
  const archivos: Record<string, Uint8Array> = { 'informe.pdf': pdf, 'datos.xlsx': xlsx };
  let pesan = 0;
  for (const [id, ruta] of enElZip(s)) {
    const bytes = s.archivos.get(id)!;
    pesan += bytes.length;
    archivos[ruta] = bytes;
  }
  const subidos = Object.keys(archivos).filter((k) => k.startsWith('documentos/')).length;
  const sinDocumentos = !conDocumentos || pdf.length * 2 + xlsx.length + pesan > MAX_ADJUNTOS;
  if (sinDocumentos) for (const k of Object.keys(archivos)) if (k.startsWith('documentos/')) delete archivos[k];
  const zip = Buffer.from(zipSync(archivos, { level: 6 }));
  return { nombre, pdf, xlsx, zip, documentos: sinDocumentos ? 0 : subidos, sinDocumentos: sinDocumentos && subidos > 0, emision };
}
