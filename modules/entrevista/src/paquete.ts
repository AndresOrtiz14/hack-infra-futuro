// El paquete que se lleva la empresa (Danilo, 06-12: "que venga con todos los datos, no dónde conseguirlos"):
// un zip con el informe en PDF, una planilla Excel con todos sus datos mes a mes y los documentos que subió.
// Los datos son los que ya juntamos de cada fuente (datosDe: SII vía Fapro, HiGestio, banco), tal cual: no se
// vuelve a llamar a ninguna API. Las mismas tablas arman el Excel (una hoja cada una) y el PDF, así dicen lo mismo.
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
  nota?: string;
  columnas: { nombre: string; tipo: Tipo; ancho?: number; /** false = solo en el Excel (el PDF no tiene ancho). */ enPdf?: boolean }[];
  filas: Valor[][];
}

const cl = (n: number) => Math.round(n).toLocaleString('es-CL');
const pesos = (n: number | null | undefined) => (n == null ? '-' : `$${cl(n)}`);
const mesLargo = (m: string) => `${mesNombre(m)} ${m.slice(0, 4)}`;
const num = (x: unknown) => (x == null || x === '' || Number.isNaN(Number(x)) ? null : Number(x));
/** 'AAAAMM' o 'AAAA-MM' → 'AAAA-MM'. */
const mesDe = (p: string) => (/^\d{6}$/.test(p) ? `${p.slice(0, 4)}-${p.slice(4, 6)}` : p.slice(0, 7));
/** Las fuentes como las lee un ejecutivo, no con su nombre interno. */
const nombreFuente: Record<string, string> = {
  higestio_ventas: 'Sistema de ventas (HiGestio)', fapro_ventas_por_mes: 'Compras y ventas del SII', fapro_carpeta_tributaria: 'Carpeta tributaria del SII',
  fapro_socios: 'Socios (SII)', fapro_representantes: 'Representantes (SII)', fapro_deuda_tgr: 'Deuda con la Tesorería',
  fintoc_movimientos: 'Banco (Fintoc)', payku_historial_cobros: 'Cobros con Payku', croma_sanciones_cmf: 'Sanciones CMF (Croma)',
};
/** Las dudas T12 dicen que una fuente no se conectó: hablan de la conexión, no de la empresa, y ya se ve qué fuentes hay. */
const esDeConexion = (id: string) => /^T12(\b|-)/.test(id);
const nombreMedio: Record<string, string> = {
  efectivo: 'Efectivo', debito: 'Débito', credito: 'Crédito', transferencia: 'Transferencia', cheque: 'Cheque', fiado: 'Fiado',
};

/** Todas las tablas con los datos de la empresa. Las que no tienen fuente conectada no salen. */
export async function armarTablas(s: Sesion, f: Financista, inf?: Informe): Promise<Tabla[]> {
  const informe = inf ?? (await armarInforme(s));
  const d = await datosDe(s);
  const c = d.crudos;
  const tablas: Tabla[] = [];
  const conectadas = [...new Set(informe.fuentes.filter((x) => x.ok).map((x) => nombreFuente[x.nombre] ?? x.nombre))];

  tablas.push({
    hoja: 'Resumen',
    titulo: 'Resumen',
    columnas: [{ nombre: 'Dato', tipo: 'texto', ancho: 32 }, { nombre: 'Valor', tipo: 'texto', ancho: 60 }],
    filas: [
      ['Empresa', s.caso.empresa],
      ['RUT de la empresa', s.caso.rut],
      ['Rubro', informe.empresa.rubro || '-'],
      ['Antigüedad', informe.empresa.antiguedadMeses == null ? '-' : `${cl(informe.empresa.antiguedadMeses)} meses`],
      ['Monto que pide', pesos(informe.pedido.monto)],
      ['Plazo', `${cl(informe.pedido.plazoMeses)} meses`],
      ['Para qué', informe.pedido.para],
      ['Institución', f.nombre],
      ['Producto', f.producto],
      ['Ventas que declaró al mes', pesos(informe.ventas.declaradoMes)],
      ['Fuentes conectadas', conectadas.length ? conectadas.join(', ') : '-'],
      ['Armado el', new Date().toLocaleString('es-CL', { timeZone: 'America/Santiago', dateStyle: 'long', timeStyle: 'short' })],
    ],
  });

  // Ventas por mes según cada fuente, una columna por fuente.
  const v = informe.ventas;
  if (v.series.length) {
    tablas.push({
      hoja: 'Ventas por mes',
      titulo: 'Ventas por mes, según cada fuente',
      nota: v.declaradoMes ? `La empresa declaró ventas por ${pesos(v.declaradoMes)} al mes.` : undefined,
      columnas: [{ nombre: 'Mes', tipo: 'texto', ancho: 16 }, ...v.series.map((x) => ({ nombre: `${x.fuente} (${x.mide})`, tipo: 'pesos' as const, ancho: 22 }))],
      filas: [
        ...v.meses.map((m, i) => [mesLargo(m), ...v.series.map((x) => x.porMes[i] ?? null)]),
        ['Promedio', ...v.series.map((x) => x.promedio)],
      ],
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
    const meses = [...porMes.keys()].sort();
    tablas.push({
      hoja: 'SII ventas y compras',
      titulo: 'Ventas y compras declaradas al SII',
      nota: 'Del registro de compras y ventas del SII, vía Fapro. Montos netos, sin IVA.',
      columnas: [
        { nombre: 'Mes', tipo: 'texto', ancho: 16 },
        { nombre: 'Ventas netas', tipo: 'pesos', ancho: 16 },
        { nombre: 'Ventas exentas', tipo: 'pesos', ancho: 16 },
        { nombre: 'Compras netas', tipo: 'pesos', ancho: 16 },
        { nombre: 'Compras exentas', tipo: 'pesos', ancho: 16 },
      ],
      filas: meses.map((m) => {
        const x = porMes.get(m)!;
        return [mesLargo(m), x.vNeto ?? 0, x.vExento ?? 0, x.cNeto ?? 0, x.cExento ?? 0];
      }),
    });
  }

  // HiGestio: el detalle de cada mes, como lo entrega el sistema de ventas.
  if (c?.higestio?.meses.length) {
    const h = c.higestio;
    const medios = [...new Set(h.meses.flatMap((m) => Object.keys(m.porMedio)))].sort((a, b) => (a === 'efectivo' ? -1 : b === 'efectivo' ? 1 : a.localeCompare(b)));
    const docs = [...new Set(h.meses.flatMap((m) => Object.keys(m.porDocumento)))].sort();
    const pdf = new Set(['efectivo', 'debito', 'credito']);
    tablas.push({
      hoja: 'HiGestio',
      titulo: `Sistema de ventas (HiGestio${s.caso.subdominioHigestio ? `: ${s.caso.subdominioHigestio}` : ''})`,
      nota: 'Lo que registró la caja de la empresa: con IVA. Lo devuelto son notas de crédito; las anuladas van aparte.',
      columnas: [
        { nombre: 'Mes', tipo: 'texto', ancho: 16 },
        { nombre: 'Ventas (n°)', tipo: 'numero', ancho: 11 },
        { nombre: 'Total con IVA', tipo: 'pesos', ancho: 15 },
        { nombre: 'Neto', tipo: 'pesos', ancho: 15, enPdf: false },
        { nombre: 'Devuelto', tipo: 'pesos', ancho: 13 },
        ...docs.map((k) => ({ nombre: k.charAt(0).toUpperCase() + k.slice(1), tipo: 'pesos' as const, ancho: 14, enPdf: false })),
        ...medios.map((k) => ({ nombre: nombreMedio[k] ?? k, tipo: 'pesos' as const, ancho: 14, enPdf: pdf.has(k) })),
        { nombre: 'Vendido a crédito', tipo: 'pesos', ancho: 15 },
        { nombre: 'Anuladas (n°)', tipo: 'numero', ancho: 12, enPdf: false },
        { nombre: 'Anuladas', tipo: 'pesos', ancho: 13, enPdf: false },
      ],
      filas: h.meses.map((m) => [
        mesLargo(m.mes), m.ventas, m.total, m.neto, m.devuelto,
        ...docs.map((k) => m.porDocumento[k]?.total ?? 0),
        ...medios.map((k) => m.porMedio[k] ?? 0),
        m.aCredito, m.anuladas.ventas, m.anuladas.total,
      ]),
    });
  }

  // Situación tributaria: carpeta tributaria y obligaciones.
  const ct = c?.carpetaTributaria;
  const o = informe.obligaciones;
  if (ct || o.deudaTesoreriaSinConvenio != null || o.f29PeriodosFaltantes != null) {
    tablas.push({
      hoja: 'Situación tributaria',
      titulo: 'Situación tributaria',
      nota: 'De la carpeta tributaria del SII y la Tesorería, vía Fapro.',
      columnas: [{ nombre: 'Dato', tipo: 'texto', ancho: 32 }, { nombre: 'Valor', tipo: 'texto', ancho: 70 }],
      filas: [
        ...(ct
          ? ([
              ['Inicio de actividades', ct.inicioActividades ?? '-'],
              ['Antigüedad', ct.antiguedadMeses == null ? '-' : `${cl(ct.antiguedadMeses)} meses`],
              ...(ct.giro ? [['Giro', ct.giro]] : []),
              ['Actividades', ct.actividades.length ? ct.actividades.map((a) => `${a.codigo} ${a.glosa}`).join('; ') : '-'],
              ['F29 declarados (últimos 12 meses)', String(ct.f29MesesDeclarados)],
              ['F29 que faltan', ct.f29PeriodosFaltantes.length ? ct.f29PeriodosFaltantes.map((p) => mesLargo(mesDe(p.slice(0, 6)))).join(', ') : 'Ninguno'],
              ['Observaciones del SII', ct.tieneObservaciones ? ct.observaciones ?? 'Sí' : 'Ninguna vigente'],
              ['Bienes raíces', ct.tieneBienRaiz ? 'Sí' : 'No'],
            ] as Valor[][])
          : []),
        ['Deuda con la Tesorería sin convenio', o.deudaTesoreriaSinConvenio == null ? 'Sin dato' : pesos(o.deudaTesoreriaSinConvenio)],
      ],
    });
  }

  if (c?.deudaTgr) {
    tablas.push({
      hoja: 'Deuda Tesorería',
      titulo: 'Deudas con la Tesorería',
      columnas: [
        { nombre: 'Folio', tipo: 'texto', ancho: 16 },
        { nombre: 'Formulario', tipo: 'texto', ancho: 12 },
        { nombre: 'Vence', tipo: 'texto', ancho: 14 },
        { nombre: 'Deuda', tipo: 'pesos', ancho: 15 },
        { nombre: 'Total con recargos', tipo: 'pesos', ancho: 18 },
        { nombre: 'En convenio', tipo: 'texto', ancho: 12 },
      ],
      filas: c.deudaTgr.length
        ? c.deudaTgr.map((x) => [x.folio, x.form, String(x.expiration_date ?? '').slice(0, 10), num(x.debt_amount), num(x.total), x.has_tgr_agreement ? 'Sí' : 'No'])
        : [['Sin deudas', null, null, null, null, null]],
    });
  }

  // Socios y representantes. Sin RUT de personas, como el resto del informe.
  const socios = c?.socios ?? [];
  const reps = c?.representantes ?? [];
  if (socios.length || reps.length || informe.socios.length) {
    const sanciones = new Map(informe.socios.map((x) => [x.nombre.toLowerCase(), x.sancionesCmf]));
    const filas: Valor[][] = socios.length
      ? socios.map((x) => {
          const nombre = fapro.nombreSocio(x);
          return [nombre, 'Socio', num(x.porcentaje_capital), num(x.porcentaje_utilidad), String(x.fecha_incorporacion_socio ?? '').slice(0, 10), x.vigente === '1' ? 'Sí' : 'No', sanciones.get(nombre.toLowerCase()) ?? null];
        })
      : informe.socios.map((x) => [x.nombre, 'Socio', x.porcentaje, null, null, 'Sí', x.sancionesCmf]);
    for (const r of reps) {
      const nombre = (r.razon_social ?? [r.nombres_representante, r.apellido_paterno_representante, r.apellido_materno_representante].filter(Boolean).join(' ')).trim();
      filas.push([nombre, 'Representante legal', null, null, String(r.fecha_incorporacion_representante ?? '').slice(0, 10), r.vigente === '1' ? 'Sí' : 'No', null]);
    }
    tablas.push({
      hoja: 'Socios',
      titulo: 'Socios y representantes',
      nota: 'Del registro del SII, vía Fapro. Las sanciones son de la CMF.',
      columnas: [
        { nombre: 'Nombre', tipo: 'texto', ancho: 34 },
        { nombre: 'Rol', tipo: 'texto', ancho: 20 },
        { nombre: '% capital', tipo: 'pct', ancho: 10 },
        { nombre: '% utilidades', tipo: 'pct', ancho: 12 },
        { nombre: 'Desde', tipo: 'texto', ancho: 12 },
        { nombre: 'Vigente', tipo: 'texto', ancho: 9 },
        { nombre: 'Sanciones CMF', tipo: 'numero', ancho: 14 },
      ],
      filas,
    });
  }

  if (c?.banco?.length) {
    tablas.push({
      hoja: 'Banco',
      titulo: 'Cuenta del banco, por mes',
      nota: 'Movimientos de la cuenta, vía Fintoc.',
      columnas: [
        { nombre: 'Mes', tipo: 'texto', ancho: 16 },
        { nombre: 'Entradas', tipo: 'pesos', ancho: 15 },
        { nombre: 'Salidas', tipo: 'pesos', ancho: 15 },
        { nombre: 'Depósitos en efectivo', tipo: 'pesos', ancho: 20 },
        { nombre: 'Abonos de Payku', tipo: 'pesos', ancho: 16 },
      ],
      filas: c.banco.map((m) => [mesLargo(m.mes), m.entradas, m.salidas, m.efectivo, m.payku]),
    });
  }

  const dudas = informe.dudas.filter((x) => !esDeConexion(x.id));
  if (dudas.length) {
    const ESTADO: Record<string, string> = { validada: 'Validada con una fuente o un documento', explicada: 'Explicada por la empresa', abierta: 'Abierta' };
    tablas.push({
      hoja: 'Lo que revisamos',
      titulo: 'Lo que revisamos y cómo quedó',
      columnas: [
        { nombre: 'Tema', tipo: 'texto', ancho: 30 },
        { nombre: 'Qué no calzaba', tipo: 'texto', ancho: 45 },
        { nombre: 'Cómo quedó', tipo: 'texto', ancho: 24 },
        { nombre: 'Lo que dijo la empresa', tipo: 'texto', ancho: 40 },
      ],
      filas: dudas.map((x) => [x.titulo, x.queNoCalza ?? '', ESTADO[x.estado] ?? x.estado, [x.loQueDijo, x.conQue ? `Con: ${x.conQue}` : null].filter(Boolean).join('. ')]),
    });
  }

  if (informe.documentos.length) {
    tablas.push({
      hoja: 'Documentos',
      titulo: 'Documentos que subió la empresa',
      nota: 'Los archivos van en la carpeta documentos/ del zip.',
      columnas: [
        { nombre: 'Documento', tipo: 'texto', ancho: 30 },
        { nombre: 'Archivo', tipo: 'texto', ancho: 28 },
        { nombre: 'Estado', tipo: 'texto', ancho: 14 },
        { nombre: 'Lo que leímos', tipo: 'texto', ancho: 60 },
      ],
      filas: informe.documentos.map((x) => [x.titulo, x.archivo, x.estado, x.resumen ?? '']),
    });
  }
  return tablas;
}

// ---------- Excel ----------

export async function excelDe(tablas: Tabla[]): Promise<Buffer> {
  const hojas = tablas.map((t) => ({
    sheet: t.hoja.slice(0, 31),
    columns: t.columnas.map((c) => ({ width: c.ancho ?? 14 })),
    data: [
      t.columnas.map((c) => ({ value: c.nombre, type: String, fontWeight: 'bold' as const, wrap: true })),
      ...t.filas.map((fila) =>
        fila.map((x, i) => {
          if (x == null) return null;
          const tipo = t.columnas[i]?.tipo ?? 'texto';
          if (typeof x === 'number' && tipo !== 'texto') return { value: x, type: Number, format: tipo === 'pesos' || tipo === 'numero' ? '#,##0' : '0.##' };
          return { value: String(x), type: String, wrap: String(x).length > 60 };
        }),
      ),
    ],
  }));
  return (await writeExcelFile(hojas as Parameters<typeof writeExcelFile>[0]).toBuffer()) as Buffer;
}

// ---------- PDF ----------

const AZUL = '#2B59FF';
const GRIS = '#6B6B6B';

function texto(x: Valor, tipo: Tipo): string {
  if (x == null || x === '') return '-';
  if (typeof x === 'number') return tipo === 'pesos' ? pesos(x) : tipo === 'pct' ? `${String(x).replace('.', ',')}%` : cl(x);
  return x;
}

export function pdfDe(tablas: Tabla[], encabezado: { titulo: string; subtitulo: string; pie: string }): Promise<Buffer> {
  return new Promise((ok, mal) => {
    const doc = new PDFDocument({ size: 'A4', margin: 40, info: { Title: encabezado.titulo, Author: 'Apta' } });
    const partes: Buffer[] = [];
    doc.on('data', (b: Buffer) => partes.push(b));
    doc.on('end', () => ok(Buffer.concat(partes)));
    doc.on('error', mal);
    const ancho = doc.page.width - 80;
    const fondo = () => doc.page.height - 50;

    doc.font('Helvetica-Bold').fontSize(11).fillColor(AZUL).text('Apta');
    doc.moveDown(0.3).fontSize(18).fillColor('#0A0A0A').text(encabezado.titulo);
    doc.font('Helvetica').fontSize(10).fillColor(GRIS).text(encabezado.subtitulo);

    for (const t of tablas) {
      const cols = t.columnas.map((c, i) => ({ ...c, i })).filter((c) => c.enPdf !== false);
      const pesoDe = (c: (typeof cols)[number]) => (c.tipo === 'texto' ? Math.max(c.ancho ?? 14, 12) : Math.min(c.ancho ?? 14, 16));
      const total = cols.reduce((s, c) => s + pesoDe(c), 0);
      const anchos = cols.map((c) => (pesoDe(c) / total) * ancho);
      const tam = cols.length > 6 ? 7.5 : 8.5;

      if (doc.y > fondo() - 90) doc.addPage();
      doc.moveDown(1.2).font('Helvetica-Bold').fontSize(12).fillColor('#0A0A0A').text(t.titulo, 40);
      if (t.nota) doc.font('Helvetica').fontSize(8.5).fillColor(GRIS).text(t.nota, 40);
      doc.moveDown(0.4);

      const fila = (valores: string[], negrita: boolean, gris: boolean) => {
        doc.font(negrita ? 'Helvetica-Bold' : 'Helvetica').fontSize(tam);
        const alto = Math.max(...valores.map((x, k) => doc.heightOfString(x, { width: anchos[k] - 6 }))) + 6;
        if (doc.y + alto > fondo()) {
          doc.addPage();
          if (!negrita) fila(cols.map((c) => c.nombre), true, true);
        }
        const y = doc.y;
        if (gris) doc.rect(40, y, ancho, alto).fill('#F3F4F6');
        let x = 40;
        valores.forEach((v, k) => {
          const derecha = cols[k].tipo !== 'texto';
          doc.fillColor('#0A0A0A').font(negrita ? 'Helvetica-Bold' : 'Helvetica').fontSize(tam).text(v, x + 3, y + 3, { width: anchos[k] - 6, align: derecha ? 'right' : 'left' });
          x += anchos[k];
        });
        doc.moveTo(40, y + alto).lineTo(40 + ancho, y + alto).lineWidth(0.5).strokeColor('#E6E6E6').stroke();
        doc.x = 40;
        doc.y = y + alto;
      };
      fila(cols.map((c) => c.nombre), true, true);
      for (const f of t.filas) fila(cols.map((c) => texto(f[c.i] ?? null, c.tipo)), f[0] === 'Promedio', false);
    }

    if (doc.y > fondo() - 60) doc.addPage();
    doc.moveDown(1.5).font('Helvetica').fontSize(8).fillColor(GRIS).text(encabezado.pie, 40, doc.y, { width: ancho });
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
}

export async function armarPaquete(s: Sesion, f: Financista, conDocumentos = true): Promise<Paquete> {
  const informe = await armarInforme(s);
  const tablas = await armarTablas(s, f, informe);
  const fecha = new Date().toLocaleDateString('es-CL', { timeZone: 'America/Santiago', day: 'numeric', month: 'long', year: 'numeric' });
  const [pdf, xlsx] = await Promise.all([
    pdfDe(tablas, {
      titulo: `Datos de ${s.caso.empresa}`,
      subtitulo: `Para ${f.nombre} · ${f.producto} · ${fecha}`,
      pie: 'Los datos son los que entregaron las fuentes que la empresa conectó (el SII vía Fapro y su sistema de ventas), tal cual, y lo que ella misma declaró y subió. La planilla datos.xlsx trae todo mes a mes. La decisión de prestar la toma siempre una persona de la institución.',
    }),
    excelDe(tablas),
  ]);
  const nombre = `${slug(s.caso.empresa)}-${slug(f.id)}`;
  const archivos: Record<string, Uint8Array> = { 'informe.pdf': pdf, 'datos.xlsx': xlsx };
  const subidos = s.pendientes.filter((p) => p.documento && s.archivos.has(p.id));
  let pesan = 0;
  subidos.forEach((p, i) => {
    const original = p.documento!.nombre;
    const ext = /\.([a-z0-9]{1,5})$/i.exec(original)?.[1]?.toLowerCase() ?? 'bin';
    const bytes = s.archivos.get(p.id)!;
    pesan += bytes.length;
    archivos[`documentos/${i + 1}-${slug(p.titulo)}.${ext}`] = bytes;
  });
  const sinDocumentos = !conDocumentos || pdf.length * 2 + xlsx.length + pesan > MAX_ADJUNTOS;
  if (sinDocumentos) for (const k of Object.keys(archivos)) if (k.startsWith('documentos/')) delete archivos[k];
  const zip = Buffer.from(zipSync(archivos, { level: 6 }));
  return { nombre, pdf, xlsx, zip, documentos: sinDocumentos ? 0 : subidos.length, sinDocumentos: sinDocumentos && subidos.length > 0 };
}
