// Crear y mantener el agente en ElevenLabs con la API REST (/v1/convai), sin SDK.
// Crear o cambiar el agente es una acción hacia afuera: correr `crear`, `actualizar` y `tests` solo con el
// visto bueno de Danilo y su key en .env. Sin subcomando, solo muestra el plan y no llama a nadie.
//
//   npm run elevenlabs                      el plan: qué se va a crear y qué falta (no llama a nadie)
//   npm run elevenlabs -- voces             voces en español de la Voice Library (solo lee)
//   npm run elevenlabs -- crear             secreto + 5 herramientas + agente; guarda los ids en config/creado.json
//   npm run elevenlabs -- actualizar        sube de nuevo el prompt, las herramientas y la config
//   npm run elevenlabs -- tests             crea los tests de simulación y los corre en el agente
//   npm run elevenlabs -- resultado <id>    resultado de una corrida de tests
//   npm run elevenlabs -- bajar <conv_id>   guarda una conversación real (texto y audio) en respaldo/real/
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { NOMBRE_SECRETO, configAgente, configHerramienta, configTests } from '../src/config-elevenlabs.ts';
import { HERRAMIENTAS } from '../src/herramientas.ts';

const API = process.env.ELEVENLABS_BASE_URL ?? 'https://api.elevenlabs.io';
const ARCHIVO_CREADO = fileURLToPath(new URL('../config/creado.json', import.meta.url));
const [, , comando = 'plan', arg] = process.argv;

interface Creado {
  secret_id?: string;
  tools?: Record<string, string>;
  agent_id?: string;
  tests?: Record<string, string>;
  actualizado?: string;
}
const leerCreado = (): Creado => (existsSync(ARCHIVO_CREADO) ? JSON.parse(readFileSync(ARCHIVO_CREADO, 'utf8')) : {});
const guardarCreado = (c: Creado) => writeFileSync(ARCHIVO_CREADO, JSON.stringify({ ...c, actualizado: new Date().toISOString() }, null, 2) + '\n');

function exigir(...vars: string[]): void {
  const faltan = vars.filter((v) => !process.env[v]);
  if (faltan.length) {
    console.error(`Faltan en .env: ${faltan.join(', ')}. Ver README.md.`);
    process.exit(1);
  }
}

/** Llamada a la API con reintento ante 504/429 (desde el 26-11 /v1/convai corta con 504). Los errores no muestran la key. */
async function api(metodo: 'GET' | 'POST' | 'PATCH', ruta: string, cuerpo?: unknown): Promise<any> {
  for (let intento = 0; ; intento++) {
    const r = await fetch(`${API}${ruta}`, {
      method: metodo,
      headers: { 'xi-api-key': String(process.env.ELEVENLABS_API_KEY), ...(cuerpo ? { 'Content-Type': 'application/json' } : {}) },
      body: cuerpo ? JSON.stringify(cuerpo) : undefined,
      signal: AbortSignal.timeout(60_000),
    });
    if ((r.status === 504 || r.status === 429) && intento < 3) {
      await new Promise((ok) => setTimeout(ok, 2_000 * 2 ** intento));
      continue;
    }
    const texto = await r.text();
    if (!r.ok) throw new Error(`ElevenLabs respondió HTTP ${r.status} en ${metodo} ${ruta.split('?')[0]}: ${texto.slice(0, 400)}`);
    return texto ? JSON.parse(texto) : null;
  }
}

function urlPublica(): string {
  const url = String(process.env.URL_PUBLICA ?? '').replace(/\/+$/, '');
  if (!/^https:\/\//.test(url)) {
    console.error('URL_PUBLICA tiene que ser la dirección https del túnel (cloudflared o ngrok): ElevenLabs llama desde su nube.');
    process.exit(1);
  }
  return url;
}

const agenteConfig = (toolIds: string[]) =>
  configAgente({ toolIds, voiceId: process.env.ELEVENLABS_VOICE_ID || null, llm: process.env.ELEVENLABS_LLM || undefined });

/**
 * Una voz de la Voice Library solo sirve al agente si está en "My Voices" (si no, la API responde voice_not_found).
 * Si falta, la agrega: la busca en la biblioteca para saber de quién es y la suma a la cuenta.
 */
async function asegurarVoz(): Promise<void> {
  const id = process.env.ELEVENLABS_VOICE_ID;
  if (!id) return;
  const propia = await fetch(`${API}/v1/voices/${encodeURIComponent(id)}`, { headers: { 'xi-api-key': String(process.env.ELEVENLABS_API_KEY) } });
  if (propia.ok) return;
  const busquedas = ['language=es&accent=chilean&page_size=100', ...[0, 1, 2, 3, 4].map((p) => `language=es&page_size=100&page=${p}`)];
  for (const q of busquedas) {
    const r = await api('GET', `/v1/shared-voices?${q}`);
    const v = (r?.voices ?? []).find((x: any) => x.voice_id === id);
    if (v) {
      await api('POST', `/v1/voices/add/${v.public_owner_id}/${id}`, { new_name: `${v.name} (Antesala)` });
      console.log(`voz "${v.name}" agregada a My Voices`);
      return;
    }
  }
  throw new Error(`No encuentro la voz ${id} ni en tu cuenta ni en la Voice Library en español. Revisa ELEVENLABS_VOICE_ID.`);
}

/** Deja ELEVENLABS_AGENT_ID en el .env de esta carpeta (no es secreto) para que el servidor lo tome al reiniciar. */
function anotarAgenteEnEnv(agentId: string): void {
  const archivo = fileURLToPath(new URL('../.env', import.meta.url));
  const lineas = existsSync(archivo) ? readFileSync(archivo, 'utf8').split('\n').filter((l) => !/^ELEVENLABS_AGENT_ID=/.test(l)) : [];
  while (lineas.length && lineas[lineas.length - 1] === '') lineas.pop();
  writeFileSync(archivo, [...lineas, `ELEVENLABS_AGENT_ID=${agentId}`, ''].join('\n'), { mode: 0o600 });
}

async function crear(): Promise<void> {
  exigir('ELEVENLABS_API_KEY', 'TOOL_SECRET', 'URL_PUBLICA');
  const url = urlPublica();
  const c = leerCreado();
  if (c.agent_id && arg !== '--otra-vez') {
    console.error(`Ya hay un agente creado (${c.agent_id}, en config/creado.json). Usa "actualizar", o "crear --otra-vez" para otro.`);
    process.exit(1);
  }
  await asegurarVoz();
  const { secret_id } = await api('POST', '/v1/convai/secrets', { type: 'new', name: NOMBRE_SECRETO, value: process.env.TOOL_SECRET });
  console.log(`secreto del workspace creado (${NOMBRE_SECRETO})`);
  const tools: Record<string, string> = {};
  for (const h of HERRAMIENTAS) {
    const t = await api('POST', '/v1/convai/tools', configHerramienta(h, url, secret_id));
    tools[h.nombre] = t.id;
    console.log(`herramienta ${h.nombre} → ${t.id}`);
  }
  guardarCreado({ ...c, secret_id, tools });
  const { agent_id } = await api('POST', '/v1/convai/agents/create', agenteConfig(Object.values(tools)));
  guardarCreado({ ...c, secret_id, tools, agent_id });
  anotarAgenteEnEnv(agent_id);
  console.log(`\nAgente creado: ${agent_id}\nQuedó en .env como ELEVENLABS_AGENT_ID. Reinicia el servidor para que lo tome.`);
  console.log(`Probar en el dashboard: https://elevenlabs.io/app/agents/agents/${agent_id}`);
}

async function actualizar(): Promise<void> {
  exigir('ELEVENLABS_API_KEY', 'URL_PUBLICA');
  const url = urlPublica();
  const c = leerCreado();
  const agentId = process.env.ELEVENLABS_AGENT_ID || c.agent_id;
  if (!agentId || !c.tools || !c.secret_id) {
    console.error('No encuentro el agente: falta config/creado.json (lo escribe "crear").');
    process.exit(1);
  }
  await asegurarVoz();
  for (const h of HERRAMIENTAS) {
    const id = c.tools[h.nombre];
    if (id) await api('PATCH', `/v1/convai/tools/${id}`, configHerramienta(h, url, c.secret_id));
    else c.tools[h.nombre] = (await api('POST', '/v1/convai/tools', configHerramienta(h, url, c.secret_id))).id;
    console.log(`herramienta ${h.nombre} al día`);
  }
  // Solo las herramientas que siguen en HERRAMIENTAS: una que se sacó (ver_financistas, 06-12) queda en
  // creado.json pero deja de estar pegada al agente.
  const tools = c.tools;
  await api('PATCH', `/v1/convai/agents/${agentId}`, agenteConfig(HERRAMIENTAS.map((h) => tools[h.nombre])));
  guardarCreado(c);
  console.log(`agente ${agentId} al día (prompt, herramientas, voz y evaluación)`);
}

async function tests(): Promise<void> {
  exigir('ELEVENLABS_API_KEY');
  const c = leerCreado();
  const agentId = process.env.ELEVENLABS_AGENT_ID || c.agent_id;
  if (!agentId) {
    console.error('Falta ELEVENLABS_AGENT_ID (o crear el agente antes).');
    process.exit(1);
  }
  c.tests ??= {};
  for (const t of configTests()) {
    if (!c.tests[t.name]) c.tests[t.name] = (await api('POST', '/v1/convai/agent-testing/create', t)).id;
  }
  guardarCreado(c);
  const corrida = await api('POST', `/v1/convai/agents/${agentId}/run-tests`, { tests: Object.values(c.tests).map((test_id) => ({ test_id })) });
  console.log(`Corriendo ${Object.keys(c.tests).length} tests. Resultado: npm run elevenlabs -- resultado ${corrida?.id ?? '<id de la corrida>'}`);
}

async function resultado(): Promise<void> {
  exigir('ELEVENLABS_API_KEY');
  if (!arg) return void console.error('Falta el id de la corrida.');
  const r = await api('GET', `/v1/convai/test-invocations/${encodeURIComponent(arg)}`);
  for (const t of r?.test_runs ?? []) console.log(`${t.status === 'passed' ? 'OK ' : '-- '} ${t.test_name ?? t.test_id}: ${t.status}${t.condition_result?.rationale ? ` · ${JSON.stringify(t.condition_result.rationale).slice(0, 200)}` : ''}`);
  if (!r?.test_runs) console.log(JSON.stringify(r, null, 2).slice(0, 3000));
}

async function voces(): Promise<void> {
  exigir('ELEVENLABS_API_KEY');
  // `voces chilean` filtra por acento (el valor que trae la Voice Library).
  const r = await api('GET', `/v1/shared-voices?language=es&page_size=60${arg ? `&accent=${encodeURIComponent(arg)}` : ''}`);
  const lista = (r?.voices ?? []) as any[];
  const chilenas = lista.filter((v) => /chile|chilean|cl\b/i.test(`${v.accent} ${v.locale} ${v.description} ${v.name}`));
  console.log(`${lista.length} voces en español${chilenas.length ? `, ${chilenas.length} con acento chileno` : ' (ninguna marcada como chilena: escucha las latinas)'}:`);
  for (const v of [...chilenas, ...lista.filter((x) => !chilenas.includes(x))].slice(0, 30)) {
    console.log(`${v.voice_id}  ${v.name} · ${v.accent ?? '?'} · ${v.locale ?? '?'} · ${v.gender ?? ''} ${v.age ?? ''} · ${v.preview_url ?? ''}`);
  }
  console.log('\nElige una, agrégala a "My Voices" en el dashboard y ponla en .env como ELEVENLABS_VOICE_ID.');
}

async function bajar(): Promise<void> {
  exigir('ELEVENLABS_API_KEY');
  if (!arg) return void console.error('Falta el conversation_id (está en el dashboard, en Conversations).');
  const carpeta = fileURLToPath(new URL('../respaldo/real/', import.meta.url));
  mkdirSync(carpeta, { recursive: true });
  const conv = await api('GET', `/v1/convai/conversations/${encodeURIComponent(arg)}`);
  writeFileSync(`${carpeta}${arg}.json`, JSON.stringify(conv, null, 2));
  const audio = await fetch(`${API}/v1/convai/conversations/${encodeURIComponent(arg)}/audio`, { headers: { 'xi-api-key': String(process.env.ELEVENLABS_API_KEY) } });
  if (audio.ok) writeFileSync(`${carpeta}${arg}.mp3`, Buffer.from(await audio.arrayBuffer()));
  console.log(`Guardada en respaldo/real/${arg}.json${audio.ok ? ' y .mp3' : ' (sin audio)'}. Revisa que no tenga datos reales antes de mostrarla.`);
}

function plan(): void {
  const faltan = ['ELEVENLABS_API_KEY', 'TOOL_SECRET', 'URL_PUBLICA', 'ELEVENLABS_VOICE_ID'].filter((v) => !process.env[v]);
  const c = leerCreado();
  const a = configAgente();
  console.log('Plan (no se llamó a nadie):');
  console.log(`- secreto del workspace "${NOMBRE_SECRETO}" con TOOL_SECRET, para el header x-tool-secret`);
  for (const h of HERRAMIENTAS) console.log(`- herramienta webhook ${h.nombre} → POST {URL_PUBLICA}/tools/${h.nombre}`);
  console.log(`- agente "${a.name}": ${process.env.ELEVENLABS_LLM || a.conversation_config.agent.prompt.llm}, idioma es, voz ${process.env.ELEVENLABS_VOICE_ID || 'por defecto (elige una con "voces")'}, ${a.conversation_config.tts.model_id}, privado`);
  console.log(c.agent_id ? `Ya creado: ${c.agent_id} (config/creado.json). Para cambios: actualizar.` : 'Todavía no se crea.');
  console.log(faltan.length ? `Falta en .env: ${faltan.join(', ')}` : 'Están todas las variables.');
}

const comandos: Record<string, () => Promise<void> | void> = { plan, crear, actualizar, tests, resultado, voces, bajar };
const correr = comandos[comando];
if (!correr) {
  console.error(`No conozco "${comando}". Usa: ${Object.keys(comandos).join(', ')}`);
  process.exit(1);
}
try {
  await correr();
} catch (e) {
  console.error(e instanceof Error ? e.message : String(e));
  process.exit(1);
}
