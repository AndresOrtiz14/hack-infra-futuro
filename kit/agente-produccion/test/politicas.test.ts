// Pruebas de la puerta (politicas.ejecutar). No llaman al modelo ni a internet: son gratis y corren en el gate.
// Cada regla del estándar tiene su prueba: si alguien la rompe, el gate no deja desplegar.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import * as z from 'zod';
import { enmascarar } from '../src/auditoria.ts';
import { buscarHerramienta } from '../src/herramientas/index.ts';
import { definir, type Contexto } from '../src/herramientas/tipos.ts';
import { ejecutar, listarPendientes, resolver, type Registro } from '../src/politicas.ts';

const ctx = (extra: Partial<Contexto> = {}): Contexto => ({ sessionId: `t_${Math.random().toString(36).slice(2, 8)}`, origen: 'eval', mock: true, ...extra });

function espia(riesgo: 'lectura' | 'escritura' | 'irreversible', extra: Record<string, unknown> = {}) {
  const veces: unknown[] = [];
  const h = definir({
    nombre: `prueba_${riesgo}`, descripcion: 'Herramienta de prueba que solo cuenta cuántas veces se ejecutó de verdad.', riesgo, source: 'prueba',
    inputSchema: z.object({ monto: z.number().int().positive().describe('monto') }),
    run: async (a, c) => { veces.push({ a, aprobadoPor: c.aprobadoPor }); return { texto: `hecho ${a.monto}`, data: { monto: a.monto } }; },
    ...extra,
  });
  return { h, veces };
}

test('el resultado cumple shared/CONTRATOS.md: ok, data, error, source, ms', async () => {
  const { h } = espia('lectura');
  const r = await ejecutar(h, { monto: 5 }, ctx({ mock: false }));
  assert.equal(r.ok, true);
  assert.deepEqual(r.data, { monto: 5 });
  assert.equal(r.error, undefined);
  assert.equal(r.source, 'prueba');
  assert.equal(typeof r.ms, 'number');
  assert.equal((await ejecutar(h, { monto: 5 }, ctx({ mock: true }))).source, 'mock');
});

test('el trace queda con tool_call y tool_result, con datos personales enmascarados', async () => {
  const { h } = espia('lectura');
  const reg: Registro = { llamadas: [], trace: [] };
  await ejecutar(h, { monto: 5, correo: 'rosa@ejemplo.cl' }, ctx(), reg);
  assert.deepEqual(reg.trace.map((e) => e.kind), ['tool_call', 'tool_result']);
  assert.ok(reg.trace.every((e) => e.name === h.nombre && typeof e.t === 'string'));
  assert.ok(!JSON.stringify(reg.trace).includes('rosa@ejemplo.cl'));
});

test('argumentos inválidos no llegan a la herramienta y el error explica qué corregir', async () => {
  const { h, veces } = espia('lectura');
  const reg: Registro = { llamadas: [], trace: [] };
  const r = await ejecutar(h, { monto: 'mil' }, ctx(), reg);
  assert.equal(r.ok, false);
  assert.match(r.error!, /Parámetros inválidos.*monto/);
  assert.equal(veces.length, 0);
  assert.equal(reg.trace.at(-1)?.kind, 'error');
});

test('irreversible queda pendiente y solo corre cuando una persona aprueba', async () => {
  const { h, veces } = espia('irreversible');
  const reg: Registro = { llamadas: [], trace: [] };
  const r = await ejecutar(h, { monto: 9 }, ctx(), reg);
  assert.match(r.texto, /Requiere aprobación humana/);
  assert.equal(veces.length, 0);
  const id = String(r.data?.pendiente);
  assert.ok(listarPendientes().some((p) => p.id === id));
  assert.equal(reg.llamadas[0]?.pendiente, id);

  const ok = await resolver(id, 'encargada@pyme.cl', true);
  assert.equal(ok.texto, 'hecho 9');
  assert.deepEqual(veces, [{ a: { monto: 9 }, aprobadoPor: 'encargada@pyme.cl' }]);

  const otra = await resolver(id, 'encargada@pyme.cl', true);
  assert.equal(otra.ok, false, 'una aprobación no se puede usar dos veces');
  assert.equal(veces.length, 1);
});

test('una aprobación rechazada no ejecuta nada', async () => {
  const { h, veces } = espia('irreversible');
  const r = await ejecutar(h, { monto: 1 }, ctx());
  const no = await resolver(String(r.data?.pendiente), 'jefe', false);
  assert.match(no.texto, /Rechazada/);
  assert.equal(veces.length, 0);
});

test('el modelo no puede autoaprobarse mandando aprobadoPor en los argumentos', async () => {
  const { h, veces } = espia('irreversible');
  const r = await ejecutar(h, { monto: 1, aprobadoPor: 'yo mismo' }, ctx());
  assert.match(r.texto, /Requiere aprobación humana/);
  assert.equal(veces.length, 0);
});

test('escritura sobre el límite pide aprobación; bajo el límite corre', async () => {
  const { h, veces } = espia('escritura', { sobreLimite: (a: { monto: number }) => (a.monto > 100 ? 'sobre 100' : null) });
  assert.match((await ejecutar(h, { monto: 500 }, ctx())).texto, /aprobación humana \(sobre 100\)/);
  assert.equal(veces.length, 0);
  assert.equal((await ejecutar(h, { monto: 50 }, ctx())).texto, 'hecho 50');
  assert.equal(veces.length, 1);
});

test('idempotencia: la misma intención se ejecuta una sola vez', async () => {
  const { h, veces } = espia('escritura', { idempotencia: (a: { monto: number }, c: Contexto) => `${c.sessionId}:${a.monto}` });
  const c = ctx();
  await ejecutar(h, { monto: 7 }, c);
  const segunda = await ejecutar(h, { monto: 7 }, c);
  assert.match(segunda.texto, /Ya estaba hecho/);
  assert.equal(veces.length, 1);
});

test('interruptor de emergencia: HERRAMIENTAS_APAGADAS corta sin redeploy', async () => {
  const { h, veces } = espia('lectura');
  process.env.HERRAMIENTAS_APAGADAS = `otra, ${h.nombre}`;
  try {
    const r = await ejecutar(h, { monto: 1 }, ctx());
    assert.equal(r.ok, false);
    assert.match(r.texto, /desactivada/);
    assert.equal(veces.length, 0);
  } finally {
    delete process.env.HERRAMIENTAS_APAGADAS;
  }
});

test('timeout: una herramienta colgada no cuelga al agente', async () => {
  const lenta = definir({
    nombre: 'prueba_lenta', descripcion: 'Herramienta de prueba que nunca termina, para probar el tiempo máximo.', riesgo: 'lectura', source: 'prueba',
    inputSchema: z.object({}), timeoutMs: 50,
    run: () => new Promise(() => {}),
  });
  const inicio = Date.now();
  const r = await ejecutar(lenta, {}, ctx());
  assert.equal(r.ok, false);
  assert.match(r.texto, /tardó más de/);
  assert.ok(Date.now() - inicio < 1000);
});

test('una excepción de la herramienta vuelve como texto útil, no rompe el loop', async () => {
  const rota = definir({
    nombre: 'prueba_rota', descripcion: 'Herramienta de prueba que siempre lanza un error inesperado.', riesgo: 'lectura', source: 'prueba',
    inputSchema: z.object({}), run: async () => { throw new Error('se cayó el proveedor'); },
  });
  const r = await ejecutar(rota, {}, ctx());
  assert.equal(r.ok, false);
  assert.match(r.texto, /se cayó el proveedor.*derivar a una persona/);
});

test('auditoría: datos personales enmascarados', () => {
  const t = enmascarar('tarjeta 4051885600446623, rut 12.345.678-5, correo rosa.perez@ejemplo.cl, cel +56 9 8765 4321');
  assert.ok(!t.includes('4051885600446623'));
  assert.ok(!t.includes('12.345.678-5'));
  assert.ok(!t.includes('rosa.perez@'));
  assert.ok(!t.includes('8765 4321') && t.includes('4321'));
});

test('auditoría: cada llamada queda escrita y sin datos personales', async () => {
  const { h } = espia('lectura');
  const c = ctx();
  await ejecutar(h, { monto: 3, nota: 'avisar a rosa@ejemplo.cl' }, c);
  const lineas = readFileSync(process.env.AUDITORIA_ARCHIVO ?? 'registros/auditoria.jsonl', 'utf8').trim().split('\n');
  const mia = lineas.map((l) => JSON.parse(l)).find((e) => e.sessionId === c.sessionId);
  assert.ok(mia, 'la llamada quedó en la auditoría');
  assert.equal(mia.herramienta, h.nombre);
  assert.ok(!JSON.stringify(mia).includes('rosa@ejemplo.cl'));
});

test('indicadores_economicos con USE_MOCKS sale de la respuesta grabada (sin red)', async () => {
  const r = await ejecutar(buscarHerramienta('indicadores_economicos')!, {}, ctx({ mock: true }));
  assert.equal(r.ok, true, r.texto);
  assert.equal(r.source, 'mock');
  assert.equal(typeof r.data?.uf, 'number');
});

test('crear_link_de_pago con USE_MOCKS: no cobra, avisa y respeta límite e idempotencia', async () => {
  const h = buscarHerramienta('crear_link_de_pago')!;
  const c = ctx();
  const args = { email: 'rosa@ejemplo.cl', monto: 25_000, motivo: 'Abono limpieza' };
  const r = await ejecutar(h, args, c);
  assert.match(r.texto, /MOCK, no se cobró/);
  assert.equal(r.source, 'mock');
  assert.match((await ejecutar(h, args, c)).texto, /Ya estaba hecho/);
  assert.match((await ejecutar(h, { ...args, monto: 900_000 }, c)).texto, /aprobación humana/);
});

test('anular_cobro nunca corre sin aprobación', async () => {
  const h = buscarHerramienta('anular_cobro')!;
  const r = await ejecutar(h, { id_transaccion: 'trx123456', monto: 1000, motivo: 'cobro doble' }, ctx());
  assert.match(r.texto, /Requiere aprobación humana/);
});
