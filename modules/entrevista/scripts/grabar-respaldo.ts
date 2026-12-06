// Graba la entrevista de respaldo: corre el guion contra las herramientas en modo grabado y escribe
//   respaldo/entrevista.json  lo que pasa la pantalla si no hay key de ElevenLabs (frases, tiempos, trace y dudas)
//   respaldo/guion.md         el mismo guion para leerlo o ensayarlo en voz alta
// Correr: npm run respaldo   (fuerza USE_MOCKS=1: nunca llama a una API)
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

for (const v of ['MODO_FAPRO', 'MODO_PAYKU', 'MODO_FINTOC', 'MODO_CROMA', 'MODO_ELEVENLABS', 'MODO_HIGESTIO']) delete process.env[v];
process.env.USE_MOCKS = '1';

const { crearSesion } = await import('../src/sesiones.ts');
const { ejecutar } = await import('../src/herramientas.ts');
const { correrGuion } = await import('../src/guion.ts');

const { aperturaGenerica } = await import('../src/config-elevenlabs.ts');
const { datosDe } = await import('../src/sesiones.ts');

const s = crearSesion(undefined, 'respaldo');
await datosDe(s);
// El saludo es el que el servidor le pasa a ElevenLabs: lo escribió el analista para esta pyme.
const apertura = s.analisis?.analisis.guion?.apertura ?? aperturaGenerica(s.caso.nombre);
// Foto de las dudas y de lo marcado en la cuenta justo después de cada herramienta, para que la pantalla las muestre cambiar en su momento.
const fotos: { dudas: unknown; pendientes: unknown }[] = [];
const pasos = await correrGuion(async (nombre, args) => {
  const r = await ejecutar(nombre, { ...args, sesion_id: s.id }, s, 'respaldo');
  fotos.push({ dudas: structuredClone(s.dudas), pendientes: structuredClone(s.pendientes) });
  return r;
}, apertura);
let iFoto = 0;

// Tiempos para reproducirla: lo que tarda en decirse cada frase (~14 caracteres por segundo) y una pausa por herramienta.
let ms = 0;
let iTraza = 0;
const linea = pasos.map((p) => {
  const en = ms;
  ms += p.tipo === 'herramienta' ? 900 : Math.max(1_200, Math.round((p.texto.length / 14) * 1000)) + 500;
  if (p.tipo !== 'herramienta') return { ms: en, quien: p.tipo, texto: p.texto };
  // Los eventos del trace que dejó esta herramienta (tool_call, llamadas a las APIs y tool_result).
  const hasta = s.traza.findIndex((e, i) => i >= iTraza && e.name === p.nombre && e.kind !== 'tool_call');
  const traza = s.traza.slice(iTraza, hasta + 1);
  iTraza = hasta + 1;
  return { ms: en, quien: 'herramienta', nombre: p.nombre, args: p.args, ok: p.respuesta.ok, source: p.respuesta.source, texto: p.respuesta.texto, data: p.respuesta.data, traza, ...fotos[iFoto++] };
});

const entrevista = {
  titulo: 'Antesala · aclarar dudas con el asistente financiero (respaldo)',
  aviso: 'Todo ficticio: Panadería Los Aromos SpA, sus socios, sus cifras y la sanción. Las respuestas de las herramientas son reales, en modo grabado.',
  voz: 'Sin audio de ElevenLabs: la pantalla muestra el texto. Con la key, npm run elevenlabs -- bajar <conversation_id> guarda una conversación real con audio.',
  duracionMs: ms,
  pasos: linea,
  analisis: s.analisis ? { calificacion: s.analisis.analisis.calificacion, resumen: s.analisis.analisis.resumen, guion: s.analisis.analisis.redaccion?.source ?? null } : null,
  dudasFinales: s.dudas,
  pendientesFinales: s.pendientes,
  traza: s.traza,
};
writeFileSync(fileURLToPath(new URL('../respaldo/entrevista.json', import.meta.url)), JSON.stringify(entrevista, null, 2) + '\n');

const md = [
  '# Entrevista de respaldo: Carla y el asistente financiero',
  '',
  'Sale de `npm run respaldo`. Las dudas, el saludo y las preguntas son las del guion que armó el analista para la panadería; las frases de Carla son fijas, una por tipo de duda; lo demás que dice el agente sale de las herramientas, en modo grabado. Todo es ficticio.',
  '',
  ...linea.map((p) =>
    p.quien === 'herramienta'
      ? `> \`${p.nombre}\`${Object.keys(p.args ?? {}).length ? ` ${JSON.stringify(p.args)}` : ''} → ${p.texto}`
      : `**${p.quien === 'agente' ? 'Agente' : 'Carla'}:** ${p.texto}`,
  ).flatMap((l) => [l, '']),
  '## Cómo quedaron las dudas',
  '',
  ...s.dudas.map((d) => `- **${d.id} · ${d.titulo}: ${d.estado}.** ${d.conQue ?? ''}`),
  '',
  '## Lo que quedó marcado en su cuenta para subir',
  '',
  ...(s.pendientes.length ? s.pendientes.map((p) => `- **${p.titulo}**${p.obligatorio ? '' : ' (opcional)'}: ${p.paraQue}`) : ['- Nada.']),
  '',
];
writeFileSync(fileURLToPath(new URL('../respaldo/guion.md', import.meta.url)), md.join('\n'));
console.log(`respaldo grabado: ${linea.length} pasos, ${Math.round(ms / 1000)} s; dudas: ${s.dudas.map((d) => `${d.id} ${d.estado}`).join(', ')}; por subir: ${s.pendientes.map((p) => p.titulo).join(', ') || 'nada'}`);
