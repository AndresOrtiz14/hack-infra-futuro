// Compara lo que respondió Fapro de verdad (grabado con --grabar) con lo que espera el adaptador.
// Solo muestra nombres de campos y cantidades, nunca valores: sirve con datos reales.
//   node --experimental-strip-types scripts/revisar-formatos.ts <carpeta>/fapro/<rut>
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fapro } from '../src/index.ts';

const dir = process.argv[2];
if (!dir) throw new Error('Falta la carpeta: …/fapro/<rut>');
const leer = (n: string) => {
  try {
    return JSON.parse(readFileSync(join(dir, `${n}.json`), 'utf8'));
  } catch {
    return undefined;
  }
};
const llaves = (x: unknown) => (x && typeof x === 'object' ? Object.keys(x as object).sort() : []);
function comparar(nombre: string, real: unknown, esperadas: string[]) {
  if (real === undefined) return console.log(`· ${nombre}: no se grabó`);
  const tiene = llaves(real);
  const faltan = esperadas.filter((k) => !tiene.includes(k));
  console.log(`${faltan.length ? '✗' : '✓'} ${nombre}${faltan.length ? `: faltan ${faltan.join(', ')}` : ''}`);
  const sobran = tiene.filter((k) => !esperadas.includes(k));
  if (sobran.length) console.log(`    trae además: ${sobran.join(', ')}`);
}

const socios = leer('socios');
console.log(`Socios: ${Array.isArray(socios) ? socios.length : 'no es lista'}`);
if (Array.isArray(socios) && socios[0]) comparar('socio', socios[0], ['rut_socio', 'dv_socio', 'razon_social', 'nombres_socio', 'apellido_paterno_socio', 'apellido_materno_socio', 'porcentaje_capital', 'porcentaje_utilidad', 'fecha_termino_socio', 'vigente']);
const reps = leer('representantes');
console.log(`Representantes: ${Array.isArray(reps) ? reps.length : 'no es lista'}`);
if (Array.isArray(reps) && reps[0]) comparar('representante', reps[0], ['rut_representante', 'dv_representante', 'vigente']);
const ventas = leer('ventas-por-mes');
if (Array.isArray(ventas)) {
  const v = ventas.filter((f: any) => f.operacion === 'VENTA');
  const periodos = v.map((f: any) => String(f.periodo)).sort();
  console.log(`Ventas por mes: ${v.length} meses de venta (${periodos[0]} a ${periodos.at(-1)}), ${ventas.length - v.length} de compra`);
  if (ventas[0]) comparar('fila de ventas', ventas[0], ['operacion', 'periodo', 'monto_neto', 'monto_exento', 'total_neto']);
}
const boletas = readdirSync(dir).filter((f) => f.startsWith('boletas-'));
for (const b of boletas) {
  const x = leer(b.replace('.json', ''));
  console.log(`Boletas ${b.slice(8, 14)}: ${Array.isArray(x) ? `${x.length} filas` : 'no es lista'}`);
  if (Array.isArray(x) && x[0]) comparar('fila de boletas', x[0], ['tipo_documento', 'periodo', 'total_documentos', 'monto_neto', 'monto_total']);
}
const tgr = leer('deuda-tgr');
console.log(`Deuda con Tesorería: ${Array.isArray(tgr) ? `${tgr.length} deudas` : 'no es lista'}`);
comparar('categoría', leer('categoria'), ['categoria', 'tramo', 'tramo_label', 'anio']);

const carpeta = leer('carpeta-tributaria');
if (carpeta) {
  comparar('carpeta', carpeta, ['Datos del Contribuyente', 'Información proporcionada por el contribuyente para fines tributarios', 'F29', 'Propiedades y Bienes Raíces']);
  comparar('datos del contribuyente', carpeta['Datos del Contribuyente'], ['Actividades Económicas', 'Fecha de Inicio de Actividades', 'Observaciones tributarias']);
  comparar('información para fines tributarios', carpeta['Información proporcionada por el contribuyente para fines tributarios'], ['Conformación de la sociedad', 'Representante(s) Legal(es)']);
  const f29 = carpeta.F29 ?? [];
  console.log(`F29 en la carpeta: ${f29.length}`);
  if (f29[0]) comparar('extras del F29', f29[0]?.REGISTRO?.EXTRAS, ['PERIODO', 'FechaPresentacion', 'FOLIO']);
  const r = fapro.resumenCarpeta(carpeta, new Date().toISOString().slice(0, 10));
  console.log(`Lo que el adaptador entiende: ${r.actividades.length} actividades, inicio ${r.inicioActividades ? 'leído' : 'NO leído'}, antigüedad ${r.antiguedadMeses ?? '?'} meses, F29 declarados ${r.f29MesesDeclarados}, faltan ${r.f29PeriodosFaltantes.length}, observaciones ${r.tieneObservaciones ? 'sí' : 'no'}, ${r.socios.length} socios en la carpeta`);
}
if (Array.isArray(socios)) {
  const a = fapro.aAccionistas(socios);
  console.log(`Accionistas de más de 10% para riesgo: ${a.accionistas.length} (${a.accionistas.map((x) => x.tipo).join(', ')})`);
}
