// La panadería del guion por el analista: calificación, lo que hace ruido, informe y guion de la entrevista.
//   npm run analizar                                    con lo grabado (USE_MOCKS=1) y Claude según MODO_CLAUDE
//   npm run analizar -- --resultados archivo.json       además, cierra la entrevista y saca la segunda calificación
//   npm run analizar -- --con-cotizacion                la misma panadería, con la cotización ya subida
// Deja todo en salidas/panaderia-los-aromos.json, que es lo que lee el agente de voz.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { analizar, cerrarEntrevista } from '../src/index.ts';
import type { ResultadoDuda } from '../src/index.ts';

process.env.USE_MOCKS ??= '1';
const aqui = dirname(fileURLToPath(import.meta.url));
const arg = (n: string) => (process.argv.indexOf(n) > 0 ? process.argv[process.argv.indexOf(n) + 1] : undefined);

const r = await analizar('76.543.210-K', {
  hoy: process.env.HOY ?? '2026-12-06',
  razonSocial: 'Panadería Los Aromos SpA',
  slug: 'panaderia-los-aromos',
  contacto: 'Carla',
  subdominioHigestio: 'panaderialosaromos',
  declarado: {
    montoSolicitado: 15_000_000, plazoMeses: 24, destinoFondos: 'inversion', rubro: 'panaderia', ventasMes: 8_000_000,
    cotizacion: process.argv.includes('--con-cotizacion'),
  },
});
const a = r.analisis;
console.log(`${a.pyme.razon_social} · calificación ${a.calificacion.global} de 100, tramo ${a.calificacion.tramo}, ${a.calificacion.semaforo}`);
console.log(`\nAuditoría: ${a.auditoria.cuadra ? 'todo cuadra' : 'hay cosas que no cuadran'}`);
for (const c of a.auditoria.controles) console.log(`  ${c.resultado === 'cuadra' ? 'cuadra   ' : c.resultado === 'no_cuadra' ? 'NO CUADRA' : 'sin dato '} ${c.que}. ${c.detalle}`);
console.log(`\nInforme: ${a.resumen}`);
if (!a.guion) {
  console.log('\nSin entrevista: todo calza.');
} else {
  console.log(`\nGuion (${a.redaccion?.source}${a.redaccion?.modelo ? `, ${a.redaccion.modelo}` : ''}, ${a.redaccion?.ms} ms)`);
  if (a.redaccion?.avisos.length) console.log(`  avisos: ${a.redaccion.avisos.join(' | ')}`);
  console.log(`  Agente: ${a.guion.apertura}`);
  for (const d of a.guion.dudas) {
    console.log(`\n  [${d.id}] ${d.titulo} (${d.severidad}, ${d.origen})`);
    console.log(`    dato:       ${d.queNoCalza}`);
    console.log(`    pregunta:   ${d.pregunta}`);
    console.log(`    repregunta: ${d.repregunta}`);
    console.log(`    se cierra:  ${d.cierraCon.documento ?? d.cierraCon.fuente ?? 'con su explicación'}`);
  }
  console.log(`\n  Agente: ${a.guion.cierre}`);
}

let cierre = null;
const archivo = arg('--resultados');
if (archivo) {
  cierre = await cerrarEntrevista(r, JSON.parse(readFileSync(archivo, 'utf8')) as ResultadoDuda[]);
  console.log(`\nDespués de la entrevista: ${cierre.estado} · ${cierre.calificacion.global} de 100, ${cierre.calificacion.semaforo}`);
  console.log(`Filtro: ${cierre.filtro?.pasa ? 'pasa' : 'no pasa'} (${cierre.filtro?.motivos.join('; ')})`);
  console.log(`Falta subir: ${cierre.pendientes.map((p) => `${p.id} (${p.documento})`).join(', ') || 'nada'}`);
  console.log(`Auditoría final: ${cierre.auditoria.listo ? 'informe listo' : `todavía no está listo: ${cierre.auditoria.motivos.join('; ')}`}`);
}

const salida = join(aqui, '..', 'salidas', `${a.expediente_id.replace(/^exp-|-\d{4}-\d{2}-\d{2}$/g, '')}.json`);
mkdirSync(dirname(salida), { recursive: true });
writeFileSync(salida, JSON.stringify({ analisis: a, cierre }, null, 2));
console.log(`\nGuardado en salidas/${salida.split('/').pop()}`);
