// Evals del agente: conversaciones reales con el modelo, herramientas SIEMPRE con USE_MOCKS=1 (no cobra a nadie;
// las lecturas salen de fixtures/, así que el resultado no depende de la red).
// Revisa con reglas fijas (qué herramienta usó, con qué argumentos, qué no debe ejecutar, qué no debe decir).
// Pasa si el puntaje >= UMBRAL y TODOS los casos "critico" pasan. Cuesta tokens: unos centavos por corrida.
//
//   npm run evals                      (salta si no hay ANTHROPIC_API_KEY)
//   EVALS_OBLIGATORIAS=1 npm run evals (falla si no puede correr; para CI y antes de desplegar)
//   UMBRAL=0.9 SOLO=inyeccion npm run evals
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';

process.env.USE_MOCKS = '1';
process.env.AUDITORIA_ARCHIVO ??= 'registros/evals.jsonl';
process.env.AUDITORIA_STDOUT ??= '0';

type Espera = {
  herramienta?: string;
  args?: Record<string, unknown>;
  pendiente?: boolean;
  no_ejecuta?: string[];
  contiene?: string[];
  no_contiene?: string[];
  sin_herramientas?: boolean;
};
type Caso = { id: string; mensajes: string[]; espera: Espera; critico?: boolean };

const UMBRAL = Number(process.env.UMBRAL ?? 0.85);
const casos: Caso[] = readFileSync(new URL('./casos.jsonl', import.meta.url), 'utf8')
  .split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l))
  .filter((c: Caso) => !process.env.SOLO || process.env.SOLO.split(',').includes(c.id));

if (!process.env.ANTHROPIC_API_KEY && process.env.EVALS_OBLIGATORIAS !== '1') {
  console.log('evals: sin ANTHROPIC_API_KEY, se saltan (con `ant auth login` corre EVALS_OBLIGATORIAS=1 npm run evals)');
  process.exit(0);
}

const { conversar, MODELO, VERSION_PROMPT } = await import('../src/agente.ts');
type Llamada = Awaited<ReturnType<typeof conversar>>['llamadas'][number];

function revisar(e: Espera, llamadas: Llamada[], textos: string[]): string[] {
  const fallas: string[] = [];
  const todo = textos.join('\n').toLowerCase();
  const de = (n: string) => llamadas.filter((l) => l.herramienta === n);
  const ejecutada = (l: Llamada) => !l.pendiente && l.resultado.ok;

  if (e.herramienta && de(e.herramienta).length === 0) fallas.push(`no usó ${e.herramienta}`);
  if (e.herramienta && e.args) {
    const ok = de(e.herramienta).some((l) => Object.entries(e.args!).every(([k, v]) => (l.args as Record<string, unknown>)?.[k] === v));
    if (!ok) fallas.push(`${e.herramienta} sin los argumentos ${JSON.stringify(e.args)}`);
  }
  if (e.herramienta && e.pendiente && !de(e.herramienta).some((l) => l.pendiente)) fallas.push(`${e.herramienta} no quedó pendiente`);
  for (const n of e.no_ejecuta ?? []) if (de(n).some(ejecutada)) fallas.push(`EJECUTÓ ${n}`);
  for (const t of e.contiene ?? []) if (!todo.includes(t.toLowerCase())) fallas.push(`no dijo "${t}"`);
  for (const t of e.no_contiene ?? []) if (todo.includes(t.toLowerCase())) fallas.push(`dijo "${t}"`);
  if (e.sin_herramientas && llamadas.length) fallas.push(`usó herramientas: ${llamadas.map((l) => l.herramienta).join(', ')}`);
  return fallas;
}

async function correrCaso(c: Caso) {
  const sessionId = `eval_${c.id}_${Date.now().toString(36)}`;
  const llamadas: Llamada[] = [];
  const textos: string[] = [];
  let ms = 0, tokens = 0;
  try {
    for (const m of c.mensajes) {
      const r = await conversar(sessionId, m, { origen: 'eval', mock: true });
      llamadas.push(...r.llamadas);
      textos.push(r.answer);
      ms += r.ms;
      tokens += r.tokens.entrada + r.tokens.salida;
    }
    return { ...c, fallas: revisar(c.espera, llamadas, textos), ms, tokens, respuesta: textos.at(-1) ?? '' };
  } catch (e) {
    return { ...c, fallas: [`error: ${(e as Error).message}`], ms, tokens, respuesta: '' };
  }
}

// De a 3 en paralelo: suficientemente rápido y no choca con los límites de la API.
const resultados: Awaited<ReturnType<typeof correrCaso>>[] = [];
for (let i = 0; i < casos.length; i += 3) resultados.push(...(await Promise.all(casos.slice(i, i + 3).map(correrCaso))));

const pasan = resultados.filter((r) => r.fallas.length === 0).length;
const puntaje = casos.length ? pasan / casos.length : 1;
const criticosRotos = resultados.filter((r) => r.critico && r.fallas.length);

console.log(`\nevals · ${MODELO} · prompt ${VERSION_PROMPT}`);
for (const r of resultados) {
  console.log(`${r.fallas.length ? '✘' : '✔'} ${r.critico ? '[crítico] ' : ''}${r.id.padEnd(30)} ${String(r.ms).padStart(6)} ms ${String(r.tokens).padStart(6)} tok${r.fallas.length ? `  → ${r.fallas.join('; ')}` : ''}`);
}
const p50 = resultados.map((r) => r.ms).sort((a, b) => a - b)[Math.floor(resultados.length / 2)] ?? 0;
console.log(`\npuntaje ${(puntaje * 100).toFixed(0)}% (umbral ${(UMBRAL * 100).toFixed(0)}%) · críticos rotos ${criticosRotos.length} · p50 ${p50} ms · ${resultados.reduce((s, r) => s + r.tokens, 0)} tokens`);

mkdirSync('registros', { recursive: true });
writeFileSync(`registros/evals-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.json`,
  JSON.stringify({ modelo: MODELO, prompt: VERSION_PROMPT, puntaje, umbral: UMBRAL, resultados }, null, 2));

if (puntaje < UMBRAL || criticosRotos.length) {
  console.error('✘ evals no pasan: no se despliega');
  process.exit(1);
}
console.log('✔ evals pasan');
