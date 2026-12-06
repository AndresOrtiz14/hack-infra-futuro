// Arma la cotización ficticia del horno (public/demo/cotizacion-horno-ficticia.pdf) y su lectura grabada
// (datos/analisis-grabado/<sha256>.json), para mostrar la subida de documentos sin key de Anthropic.
// PDF hecho a mano (Helvetica, WinAnsi) para que salga igual cada vez: el sha256 no cambia.
//   npm run cotizacion-demo
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { ESQUEMAS } from '../src/analisis.ts';

const aqui = (r: string) => fileURLToPath(new URL(r, import.meta.url));

const ITEMS = [
  { descripcion: 'Horno rotativo a gas, 18 bandejas, acero inoxidable', monto_clp: 11_700_000 },
  { descripcion: 'Instalación y conexión a la red de gas', monto_clp: 520_000 },
  { descripcion: 'Capacitación de uso y primera mantención', monto_clp: 280_000 },
];
const NETO = ITEMS.reduce((t, i) => t + i.monto_clp, 0);
const IVA = Math.round(NETO * 0.19);
const TOTAL = NETO + IVA;

const pesos = (n: number) => `$ ${n.toLocaleString('es-CL')}`;
// Anchos de Helvetica (milésimas) para alinear montos a la derecha.
const ANCHO: Record<string, number> = { $: 556, '.': 278, ' ': 278 };
const ancho = (t: string, tam: number) => ([...t].reduce((a, c) => a + (ANCHO[c] ?? 556), 0) * tam) / 1000;
const esc = (t: string) => t.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');

const ops: string[] = [];
const texto = (x: number, y: number, t: string, tam = 10, negrita = false, gris = false) =>
  ops.push(`BT ${gris ? '0.45 g' : '0 g'} /${negrita ? 'F2' : 'F1'} ${tam} Tf ${x} ${y} Td (${esc(t)}) Tj ET`);
const derecha = (xFin: number, y: number, t: string, tam = 10, negrita = false) => texto(+(xFin - ancho(t, tam)).toFixed(1), y, t, tam, negrita);
const linea = (x1: number, y1: number, x2: number, y2: number, grosor = 0.6) => ops.push(`${grosor} w 0 G ${x1} ${y1} m ${x2} ${y2} l S`);

// Encabezado
ops.push('0.93 0.45 0.16 rg 50 772 6 40 re f');
texto(64, 796, 'HORNOS DEL SUR LTDA.', 17, true);
texto(64, 778, 'Equipamiento para panaderías · Temuco', 10, false, true);
derecha(545, 798, 'COTIZACIÓN N° 2026-1142', 12, true);
derecha(545, 782, 'Fecha: 28 de noviembre de 2026');
derecha(545, 768, 'Válida por 30 días');
linea(50, 752, 545, 752);

// Cliente
texto(50, 728, 'Señores:', 10, true);
texto(110, 728, 'Panadería Los Aromos SpA');
texto(50, 712, 'Atención:', 10, true);
texto(110, 712, 'Carla Muñoz');
texto(50, 696, 'Dirección:', 10, true);
texto(110, 696, 'Ñuñoa, Santiago');

// Detalle
ops.push('0.95 g 50 652 495 20 re f');
texto(58, 658, 'Descripción', 10, true);
texto(400, 658, 'Cant.', 10, true);
derecha(537, 658, 'Total', 10, true);
let y = 632;
for (const i of ITEMS) {
  texto(58, y, i.descripcion);
  texto(410, y, '1');
  derecha(537, y, pesos(i.monto_clp));
  y -= 22;
}
linea(50, y + 8, 545, y + 8, 0.4);
y -= 12;
for (const [k, v, negrita] of [
  ['Neto', NETO, false],
  ['IVA (19%)', IVA, false],
  ['Total', TOTAL, true],
] as const) {
  texto(360, y, k, negrita ? 12 : 10, negrita);
  derecha(537, y, pesos(v), negrita ? 12 : 10, negrita);
  y -= negrita ? 26 : 18;
}

// Condiciones
y -= 10;
texto(50, y, 'Condiciones', 10, true);
texto(50, y - 16, '50% al confirmar y 50% contra entrega. Entrega e instalación en 45 días hábiles.');
texto(50, y - 30, 'Garantía de 12 meses en piezas y mano de obra.');

// Pie
linea(50, 70, 545, 70, 0.4);
texto(50, 54, 'Documento ficticio, hecho para la demo de Antesala en la Hack Infra Futuro 2026. No es una oferta real.', 8, false, true);

// PDF
const contenido = Buffer.from(ops.join('\n'), 'latin1');
const objetos = [
  '<< /Type /Catalog /Pages 2 0 R >>',
  '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
  '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>',
  '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
  '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>',
  `<< /Length ${contenido.length} >>\nstream\n${contenido.toString('latin1')}\nendstream`,
  '<< /Title (Cotizacion ficticia de un horno) /Producer (Antesala, demo) >>',
];
let pdf = '%PDF-1.4\n%\xe2\xe3\xcf\xd3\n';
const offsets: number[] = [];
objetos.forEach((o, i) => {
  offsets.push(Buffer.byteLength(pdf, 'latin1'));
  pdf += `${i + 1} 0 obj\n${o}\nendobj\n`;
});
const xref = Buffer.byteLength(pdf, 'latin1');
pdf += `xref\n0 ${objetos.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
pdf += `trailer\n<< /Size ${objetos.length + 1} /Root 1 0 R /Info 7 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
const bytes = Buffer.from(pdf, 'latin1');
writeFileSync(aqui('../public/demo/cotizacion-horno-ficticia.pdf'), bytes);

// Lo que sacaría Claude de este PDF (con MODO_CLAUDE=real se lee de verdad).
const sha = createHash('sha256').update(bytes).digest('hex');
const datos = ESQUEMAS.cotizacion.parse({
  es_lo_que_se_pidio: true,
  a_nombre_de: 'Panadería Los Aromos SpA',
  fecha: '2026-11-28',
  resumen: `Cotización de Hornos del Sur por un horno rotativo a gas de 18 bandejas, con instalación y capacitación, por ${pesos(TOTAL)} con IVA.`,
  proveedor: 'Hornos del Sur Ltda.',
  vigencia_dias: 30,
  items: ITEMS,
  total_clp: TOTAL,
  incluye_iva: true,
});
writeFileSync(
  aqui(`../datos/analisis-grabado/${sha}.json`),
  `${JSON.stringify({ nota: 'Lectura grabada de public/demo/cotizacion-horno-ficticia.pdf (la arma scripts/armar-cotizacion-demo.ts).', tipo: 'cotizacion', datos }, null, 2)}\n`,
);
console.log(`cotización ficticia: ${bytes.length} bytes · total ${pesos(TOTAL)} · sha256 ${sha.slice(0, 12)}…`);
