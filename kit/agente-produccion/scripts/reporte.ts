// Reporte de operación desde la auditoría: lo que hay que mirar cada día (o cada hora en la demo).
//   npm run reporte                       (registros/auditoria.jsonl)
//   AUDITORIA_ARCHIVO=otro.jsonl npm run reporte -- --desde 2026-12-06T09:00
import { existsSync, readFileSync } from 'node:fs';

const archivo = process.env.AUDITORIA_ARCHIVO ?? 'registros/auditoria.jsonl';
const i = process.argv.indexOf('--desde');
const desde = i > 0 ? process.argv[i + 1] : '';
if (!existsSync(archivo)) { console.log(`no hay auditoría en ${archivo} todavía`); process.exit(0); }

type E = Record<string, any>;
const eventos: E[] = readFileSync(archivo, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)).filter((e) => !desde || e.t >= desde);
const pct = (xs: number[], p: number) => (xs.length ? [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(xs.length * p))] : 0);

const turnos = eventos.filter((e) => e.tipo === 'agente');
const tools = eventos.filter((e) => e.tipo === 'herramienta');
const pedidas = eventos.filter((e) => e.tipo === 'aprobacion_pedida');
const dadas = eventos.filter((e) => e.tipo === 'aprobacion_dada');

console.log(`\nauditoría ${archivo}${desde ? ` desde ${desde}` : ''} · ${eventos.length} eventos`);
console.log(`versiones: ${[...new Set(eventos.map((e) => e.version))].join(', ')}`);

console.log(`\nAGENTE  turnos ${turnos.length} · conversaciones ${new Set(turnos.map((e) => e.sessionId)).size}`);
if (turnos.length) {
  const ms = turnos.map((e) => e.ms);
  console.log(`  latencia p50 ${pct(ms, 0.5)} ms · p95 ${pct(ms, 0.95)} ms`);
  console.log(`  tokens entrada ${turnos.reduce((s, e) => s + (e.tokens_in ?? 0), 0)} · salida ${turnos.reduce((s, e) => s + (e.tokens_out ?? 0), 0)}`);
  console.log(`  vueltas promedio ${(turnos.reduce((s, e) => s + (e.vueltas ?? 1), 0) / turnos.length).toFixed(1)}`);
  const raros = turnos.filter((e) => e.stop !== 'end_turn');
  if (raros.length) console.log(`  ⚠ ${raros.length} turnos terminaron raro: ${raros.map((e) => e.stop).join(', ')}`);
}

console.log('\nHERRAMIENTAS');
const porNombre = Map.groupBy(tools, (e: E) => e.herramienta as string);
for (const [n, es] of porNombre) {
  const errores = es.filter((e) => !e.ok).length;
  console.log(`  ${n.padEnd(26)} ${String(es.length).padStart(4)} llamadas · ${((errores / es.length) * 100).toFixed(0).padStart(3)}% error · p95 ${pct(es.map((e) => e.ms), 0.95)} ms${errores / es.length > 0.1 ? '  ⚠ revisar' : ''}`);
}

const resueltas = new Set(dadas.map((e) => e.id));
const abiertas = pedidas.filter((e) => !resueltas.has(e.id));
console.log(`\nAPROBACIONES  pedidas ${pedidas.length} · aprobadas ${dadas.filter((e) => e.aprobar).length} · rechazadas ${dadas.filter((e) => !e.aprobar).length} · abiertas ${abiertas.length}`);
for (const a of abiertas) console.log(`  ⏳ ${a.id} ${a.herramienta} (${a.motivo}) desde ${a.t}`);

const errores = eventos.filter((e) => e.tipo === 'error');
if (errores.length) console.log(`\nERRORES DEL SERVIDOR ${errores.length}: ${[...new Set(errores.map((e) => e.mensaje))].slice(0, 5).join(' | ')}`);
