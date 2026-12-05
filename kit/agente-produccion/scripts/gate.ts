// Gate de producción: lo que tiene que ser verdad antes de desplegar un agente. Corre igual en local y en CI.
//   npm run gate             chequeos gratis (ficha, herramientas, secretos, env, tipos, pruebas)
//   npm run gate:completo    + evals contra el modelo (cuesta centavos; obligatorio antes de desplegar)
// Sale con código 1 si algo falla. No arregla nada solo: dice qué y dónde.
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import * as z from 'zod';

process.env.AUDITORIA_STDOUT = '0';
process.env.AUDITORIA_ARCHIVO ??= 'registros/gate.jsonl';
const conEvals = process.argv.includes('--evals') || process.env.EVALS === '1';
const { HERRAMIENTAS } = await import('../src/herramientas/index.ts');

type Chequeo = { nombre: string; ok: boolean; problemas: string[]; nota?: string };
const resultados: Chequeo[] = [];
async function chequear(nombre: string, fn: () => string[] | Promise<string[]>, nota?: string) {
  const inicio = Date.now();
  try {
    const problemas = await fn();
    resultados.push({ nombre, ok: problemas.length === 0, problemas, nota });
  } catch (e) {
    resultados.push({ nombre, ok: false, problemas: [(e as Error).message] });
  }
  const r = resultados.at(-1)!;
  console.log(`${r.ok ? '✔' : '✘'} ${nombre}${r.nota ? ` (${r.nota})` : ''} · ${Date.now() - inicio} ms`);
  for (const p of r.problemas) console.log(`   - ${p}`);
}
const leer = (p: string) => (existsSync(p) ? readFileSync(p, 'utf8') : '');
const correr = (cmd: string, args: string[], env: Record<string, string> = {}) => {
  // Un solo string con shell: en Windows npm y npx son .cmd y no se pueden lanzar sin shell.
  const r = spawnSync([cmd, ...args].join(' '), { encoding: 'utf8', shell: true, env: { ...process.env, ...env } });
  const salida = `${r.stdout ?? ''}\n${r.stderr ?? ''}\n${r.error?.message ?? ''}`.trim();
  return r.status === 0 ? [] : [`${cmd} ${args.join(' ')} falló:`, ...salida.split('\n').slice(-25)];
};
function archivos(dir: string, fuera = new Set(['node_modules', '.git', 'registros', 'dist'])): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    if (fuera.has(n)) return [];
    return statSync(p).isDirectory() ? archivos(p, fuera) : [p];
  });
}

const SECCIONES_FICHA = ['## Qué hace', '## Fuera de alcance', '## Dueño', '## Herramientas', '## Datos personales', '## Límites', '## Calidad', '## Operación', '## Versiones'];

await chequear('Ficha AGENTE.md completa', () => {
  const f = leer('AGENTE.md');
  if (!f) return ['falta AGENTE.md (copiar de la plantilla)'];
  const p: string[] = [];
  for (const s of SECCIONES_FICHA) if (!f.includes(s)) p.push(`falta la sección "${s}"`);
  const vacios = f.split('\n').filter((l) => /<completar|\bTODO\b|\bTBD\b/.test(l));
  for (const l of vacios) p.push(`sin completar: ${l.trim().slice(0, 90)}`);
  for (const h of HERRAMIENTAS) if (!f.includes(`\`${h.nombre}\``)) p.push(`la herramienta \`${h.nombre}\` no está en la ficha`);
  return p;
});

await chequear('Prompt versionado en prompts/sistema.md', () => {
  const s = leer('prompts/sistema.md');
  if (s.trim().length < 200) return ['prompts/sistema.md no existe o es demasiado corto'];
  return [];
});

await chequear('Herramientas bien definidas', () => {
  const p: string[] = [];
  const vistos = new Set<string>();
  for (const h of HERRAMIENTAS) {
    if (!/^[a-z][a-z0-9_]{2,63}$/.test(h.nombre)) p.push(`${h.nombre}: el nombre va en snake_case (verbo_objeto)`);
    if (vistos.has(h.nombre)) p.push(`${h.nombre}: nombre repetido`);
    vistos.add(h.nombre);
    if (h.descripcion.length < 40) p.push(`${h.nombre}: la descripción debe decir qué hace y cuándo usarla (40+ caracteres)`);
    if (!['lectura', 'escritura', 'irreversible'].includes(h.riesgo)) p.push(`${h.nombre}: riesgo inválido`);
    if (h.riesgo !== 'lectura' && !h.idempotencia) p.push(`${h.nombre}: ${h.riesgo} sin llave de idempotencia (los agentes reintentan)`);
    const props = (z.toJSONSchema(h.inputSchema) as { properties?: Record<string, { description?: string }> }).properties ?? {};
    for (const [k, v] of Object.entries(props)) if (!v.description) p.push(`${h.nombre}.${k}: parámetro sin .describe() (con un ejemplo de formato)`);
  }
  return p;
});

await chequear('Variables de entorno documentadas en .env.example', () => {
  const ejemplo = leer('.env.example');
  if (!ejemplo) return ['falta .env.example'];
  const declaradas = new Set(ejemplo.split('\n').map((l) => l.match(/^#?\s*([A-Z][A-Z0-9_]+)=/)?.[1]).filter(Boolean));
  const usadas = new Set(archivos('src').flatMap((a) => [...leer(a).matchAll(/process\.env\.([A-Z][A-Z0-9_]+)/g)].map((m) => m[1])));
  const p = [...usadas].filter((v) => !declaradas.has(v)).map((v) => `${v} se usa en src/ pero no está en .env.example`);
  for (const l of ejemplo.split('\n')) {
    const m = l.match(/^([A-Z0-9_]*(KEY|TOKEN|SECRET|PRIVADO)[A-Z0-9_]*)=(.+)$/);
    if (m && m[3].trim()) p.push(`.env.example trae un valor en ${m[1]}: déjalo vacío`);
  }
  return p;
});

await chequear('Sin secretos en el código', () => {
  const patrones: [string, RegExp][] = [
    ['llave de Anthropic', /sk-ant-[a-zA-Z0-9_-]{20,}/],
    ['llave de Flyra', /flr_live_[a-zA-Z0-9]{10,}/],
    ['llave privada', /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
    ['token en una asignación', /\b[A-Z0-9_]*(API_KEY|TOKEN|SECRET|PRIVADO)[A-Z0-9_]*\s*[=:]\s*['"][A-Za-z0-9_\-]{20,}['"]/],
  ];
  const p: string[] = [];
  for (const a of archivos('.')) {
    if (/(^|\/)\.env(\.|$)/.test(a) && !a.endsWith('.env.example')) continue; // .env local: no va a git (otro chequeo)
    if (a.endsWith('package-lock.json') || statSync(a).size > 2_000_000) continue;
    const t = leer(a);
    for (const [n, re] of patrones) if (re.test(t)) p.push(`${n} en ${a}`);
  }
  return p;
});

await chequear('.env fuera de git', () => {
  const p: string[] = [];
  if (!/^\.env$/m.test(leer('.gitignore'))) p.push('.gitignore no ignora .env');
  const git = spawnSync('git', ['ls-files', '--', '.env', '.env.*', '**/.env'], { encoding: 'utf8' });
  if (git.status === 0) for (const a of git.stdout.split('\n').filter((x) => x && !x.endsWith('.env.example'))) p.push(`${a} está en git: sácalo y rota las llaves`);
  return p;
});

await chequear('Despliegue con salud', () => {
  const d = leer('Dockerfile');
  if (!d) return ['falta Dockerfile'];
  return /HEALTHCHECK/.test(d) && leer('src/servidor.ts').includes("'/salud'") ? [] : ['el Dockerfile necesita HEALTHCHECK contra /salud'];
});

await chequear('Tipos (tsc)', () => correr('npx', ['tsc', '-p', '.']));
await chequear('Pruebas de políticas', () => correr('npm', ['test', '--silent']));

if (conEvals) await chequear('Evals contra el modelo', () => correr('npx', ['tsx', 'evals/correr.ts'], { EVALS_OBLIGATORIAS: '1' }));
else resultados.push({ nombre: 'Evals', ok: true, problemas: [], nota: 'saltadas: npm run gate:completo antes de desplegar' }), console.log('· Evals saltadas (npm run gate:completo antes de desplegar)');

const malos = resultados.filter((r) => !r.ok);
console.log(`\n${malos.length ? '✘ GATE NO PASA' : '✔ GATE PASA'} · ${resultados.length - malos.length}/${resultados.length} chequeos${conEvals ? '' : ' (sin evals)'}`);
process.exit(malos.length ? 1 : 0);
