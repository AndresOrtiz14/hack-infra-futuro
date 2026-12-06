// La panadería del guion por el modelo de riesgo de Marco: expediente, primera calificación y dudas para el agente.
//   npm run evaluar                                  primera calificación (con lo grabado)
//   npm run evaluar -- --respuestas archivo.json     además, la segunda con lo que respondió
// Deja todo en salidas/panaderia-los-aromos.json, que es lo que lee el agente de voz.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { armarExpediente } from '../src/expediente.ts';
import { aplicarRespuestas, dudasParaElAgente, evaluar } from '../src/riesgo.ts';
import type { RespuestaRiesgo } from '../src/riesgo.ts';

const aqui = dirname(fileURLToPath(import.meta.url));
const millones = (n: number) => `${(n / 1e6).toFixed(1).replace('.', ',')} M`;
const i = process.argv.indexOf('--respuestas');
const archivoRespuestas = i > 0 ? process.argv[i + 1] : undefined;

const { expediente } = await armarExpediente('76.543.210-K', {
  hoy: process.env.HOY ?? new Date().toISOString().slice(0, 10),
  razonSocial: 'Panadería Los Aromos SpA',
  slug: 'panaderia-los-aromos',
  subdominioHigestio: 'panaderialosaromos',
  declarado: { montoSolicitado: 15_000_000, plazoMeses: 24, destinoFondos: 'inversion', rubro: 'panaderia', ventasMes: 8_000_000 },
});

console.log(`Panadería Los Aromos SpA · pide ${millones(15_000_000)} a 24 meses · corte ${expediente.corte}`);
console.log('Fuentes:', Object.entries(expediente.fuentes).map(([k, f]) => `${k} ${f.estado}${f.mock ? ' (grabado)' : ''}`).join(' · '));

const r = await evaluar(expediente);
if (!r.ok || !r.data) {
  console.error(`El modelo no respondió: ${r.error}`);
  process.exit(1);
}
const e = r.data;
const c = e.calificacion;
console.log(`\nPrimera calificación: ${c.global} de 100, tramo ${c.tramo}, ${c.semaforo} (probabilidad de no pago ${((c.pd ?? 0) * 100).toFixed(1)} %)`);
console.log('Por área:', (e.areas as { area: string; puntaje: number }[]).map((a) => `${a.area.replaceAll('_', ' ')} ${a.puntaje}`).join(' · '));
console.log('Se activan:');
for (const d of e.disparadores.filter((x) => x.activo)) console.log(`  ${d.id} ${d.nombre}: ${d.valor}`);

const dudas = dudasParaElAgente(e);
console.log(`\nDudas para el agente (${dudas.length}):`);
for (const d of dudas) console.log(`  [${d.id}] ${d.pregunta}\n      dato: ${d.evidencia} (${d.fuente})`);

let segunda: Record<string, unknown> | undefined;
if (archivoRespuestas) {
  const respuestas = JSON.parse(readFileSync(archivoRespuestas, 'utf8')) as RespuestaRiesgo[];
  const s = await aplicarRespuestas(e, respuestas, expediente);
  if (!s.ok || !s.data) {
    console.error(`El modelo no aplicó las respuestas: ${s.error}`);
    process.exit(1);
  }
  segunda = s.data;
  const cal = (segunda.calificacion ?? {}) as { global?: number; tramo?: string; semaforo?: string };
  console.log(`\nDespués de la entrevista: ${segunda.estado} · ${cal.global ?? '-'} de 100, tramo ${cal.tramo ?? '-'}, ${cal.semaforo ?? '-'}`);
  const filtro = segunda.filtro as { pasa?: boolean; motivos?: string[] } | undefined;
  if (filtro) console.log(`Filtro: ${filtro.pasa ? 'pasa' : 'no pasa'}${filtro.motivos?.length ? ` (${filtro.motivos.join('; ')})` : ''}`);
}

const salida = join(aqui, '..', 'salidas', 'panaderia-los-aromos.json');
mkdirSync(dirname(salida), { recursive: true });
writeFileSync(salida, JSON.stringify({ expediente_id: expediente.id, calificacion: c, dudas, evaluacion: e, segunda: segunda ?? null }, null, 2));
console.log(`\nGuardado en salidas/panaderia-los-aromos.json`);
