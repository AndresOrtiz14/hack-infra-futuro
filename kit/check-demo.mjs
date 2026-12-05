#!/usr/bin/env node
// Check del demo automatizado: corre cada caso de demo/casos.md contra el endpoint del agente
// (contrato de shared/CONTRATOS.md: POST {input, sessionId} → {answer, trace}) y dice si el demo completo funciona.
// Sirve para cualquier stack que cumpla el contrato. Node 22, sin dependencias.
//
//   node kit/check-demo.mjs                                   (CHECK_URL por defecto http://localhost:8787/chat)
//   CHECK_URL=https://mi-app.up.railway.app/api/agente node kit/check-demo.mjs
//   node kit/check-demo.mjs caso-2                            (solo ese caso)
//
// En "Debe contener" pueden ir varias cosas separadas por ";". La columna "Sistema real que toca" se compara
// con el `source` de los eventos tool_result del trace (es aviso, no falla: con USE_MOCKS=1 el source es "mock").
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const URL_AGENTE = process.env.CHECK_URL ?? 'http://localhost:8787/chat';
const ARCHIVO = resolve(process.env.CASOS ?? 'demo/casos.md');
const TIMEOUT = Number(process.env.CHECK_TIMEOUT_MS ?? 60_000);
const solo = process.argv.slice(2);

const vacio = (s) => !s || /^[….\s-]*$/.test(s);
const limpiar = (s) => s.trim().replace(/^["“”«]+|["“”»]+$/g, '').trim();

function leerCasos() {
  const filas = readFileSync(ARCHIVO, 'utf8').split('\n').filter((l) => l.trim().startsWith('|'));
  const cabecera = filas[0]?.split('|').slice(1, -1).map((c) => c.trim().toLowerCase()) ?? [];
  const col = (nombre) => cabecera.findIndex((c) => c.startsWith(nombre));
  const [cId, cPaso, cInput, cDebe, cSistema] = [col('id'), col('paso'), col('input'), col('debe'), col('sistema')];
  if (cId < 0 || cInput < 0) throw new Error(`${ARCHIVO}: la tabla necesita columnas "Id" e "Input exacto"`);
  return filas.slice(2).map((f) => f.split('|').slice(1, -1).map((c) => c.trim()))
    .map((c) => ({ id: c[cId], paso: c[cPaso] ?? '', input: limpiar(c[cInput] ?? ''), debe: c[cDebe] ?? '', sistema: c[cSistema] ?? '' }))
    .filter((c) => !vacio(c.input) && (!solo.length || solo.includes(c.id)));
}

async function correr(caso) {
  const inicio = Date.now();
  try {
    const r = await fetch(URL_AGENTE, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(process.env.CHECK_TOKEN ? { Authorization: `Bearer ${process.env.CHECK_TOKEN}` } : {}) },
      body: JSON.stringify({ input: caso.input, sessionId: `check_${caso.id}_${Date.now().toString(36)}` }),
      signal: AbortSignal.timeout(TIMEOUT),
    });
    const cuerpo = await r.json().catch(() => ({}));
    const ms = Date.now() - inicio;
    if (!r.ok) return { ...caso, ok: false, ms, motivo: `HTTP ${r.status}: ${JSON.stringify(cuerpo).slice(0, 200)}` };
    if (typeof cuerpo.answer !== 'string') return { ...caso, ok: false, ms, motivo: 'la respuesta no trae "answer" (ver shared/CONTRATOS.md)' };
    const answer = cuerpo.answer.toLowerCase();
    const faltan = vacio(caso.debe) ? [] : caso.debe.split(';').map(limpiar).filter((e) => e && !answer.includes(e.toLowerCase()));
    const trace = Array.isArray(cuerpo.trace) ? cuerpo.trace : [];
    const herramientas = [...new Set(trace.filter((e) => e.kind === 'tool_call').map((e) => e.name))];
    const sources = [...new Set(trace.filter((e) => e.kind === 'tool_result').map((e) => e.detail?.source).filter(Boolean))];
    const tocaSistema = vacio(caso.sistema) || sources.some((s) => caso.sistema.toLowerCase().includes(String(s).toLowerCase()));
    return { ...caso, ok: faltan.length === 0, ms, herramientas, sources, tocaSistema,
      motivo: faltan.length ? `no dijo: ${faltan.map((f) => `"${f}"`).join(', ')} · respondió: "${cuerpo.answer.slice(0, 160)}"` : '' };
  } catch (e) {
    return { ...caso, ok: false, ms: Date.now() - inicio, motivo: e.name === 'TimeoutError' ? `tardó más de ${TIMEOUT / 1000} s` : `no respondió: ${e.message}` };
  }
}

const casos = leerCasos();
if (!casos.length) {
  console.log(`${ARCHIVO} todavía no tiene casos con input (filas con "…" se saltan).`);
  process.exit(solo.length ? 1 : 0);
}
console.log(`check del demo · ${casos.length} casos · ${URL_AGENTE}\n`);
const resultados = [];
for (const c of casos) { // en orden y de a uno: así se ve en el trace como lo vería el jurado
  const r = await correr(c);
  resultados.push(r);
  console.log(`${r.ok ? 'OK   ' : 'FALLA'} ${r.id.padEnd(10)} paso ${String(r.paso).padEnd(8)} ${String(r.ms).padStart(6)} ms` +
    `${r.herramientas?.length ? `  herramientas: ${r.herramientas.join(', ')}` : ''}${r.motivo ? `\n        → ${r.motivo}` : ''}` +
    `${r.ok && r.tocaSistema === false ? `\n        ⚠ el caso dice que toca "${r.sistema}" y el trace trae source: ${r.sources.join(', ') || 'ninguno'}` : ''}`);
}
const todos = resultados.every((r) => r.ok);
const lento = Math.max(...resultados.map((r) => r.ms));
console.log(`\nDemo completo funcionando: ${todos ? 'sí' : 'no'} (${resultados.filter((r) => r.ok).length}/${resultados.length}, el más lento ${lento} ms)`);
if (todos && !solo.length) console.log('Sugerencia: git tag demo-N && git push --tags');
process.exit(todos ? 0 : 1);
