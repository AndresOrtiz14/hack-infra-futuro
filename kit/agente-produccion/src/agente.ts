// El agente: Claude + las herramientas del catálogo, cada una envuelta por politicas.ejecutar().
// Endpoint del agente según shared/CONTRATOS.md: entra `input` (+ `sessionId`), sale `answer` + `trace`.
// El prompt vive en prompts/sistema.md (versionado en git) y su huella va en cada línea de auditoría.
import Anthropic from '@anthropic-ai/sdk';
import { betaTool } from '@anthropic-ai/sdk/helpers/beta/json-schema';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import * as z from 'zod';
import { auditar } from './auditoria.ts';
import { HERRAMIENTAS } from './herramientas/index.ts';
import type { Contexto, Evento } from './herramientas/tipos.ts';
import { ejecutar, type Llamada, type Registro } from './politicas.ts';

export const MODELO = process.env.MODELO ?? 'claude-opus-5-5';
export const PROMPT = readFileSync(new URL('../prompts/sistema.md', import.meta.url), 'utf8');
export const VERSION_PROMPT = createHash('sha256').update(PROMPT).digest('hex').slice(0, 8);
process.env.VERSION_AGENTE ||= `${MODELO}+prompt.${VERSION_PROMPT}`;

const MAX_VUELTAS = Number(process.env.MAX_VUELTAS ?? 8);
const historiales = new Map<string, Anthropic.Beta.BetaMessageParam[]>();
let cliente: Anthropic | undefined; // perezoso: el servidor arranca aunque falte la key

export type Respuesta = { answer: string; trace: Evento[]; llamadas: Llamada[]; vueltas: number; ms: number; tokens: { entrada: number; salida: number } };

export async function conversar(sessionId: string, input: string, opciones: Partial<Contexto> = {}): Promise<Respuesta> {
  cliente ??= new Anthropic(); // ANTHROPIC_API_KEY o `ant auth login`
  const inicio = Date.now();
  const ctx: Contexto = { sessionId, origen: 'agente', mock: process.env.USE_MOCKS === '1', ...opciones };
  const registro: Registro = { llamadas: [], trace: [] };
  const tools = HERRAMIENTAS.map((h) =>
    betaTool({
      name: h.nombre,
      description: h.descripcion,
      inputSchema: z.toJSONSchema(h.inputSchema) as { type: 'object' },
      // La validación real la hace ejecutar() con zod; aquí solo se enruta.
      run: async (args: unknown) => {
        const r = await ejecutar(h, args, ctx, registro);
        return r.ok ? r.texto : `ERROR: ${r.texto}`;
      },
    }),
  );

  const previos = historiales.get(sessionId) ?? [];
  const runner = cliente.beta.messages.toolRunner({
    model: MODELO,
    max_tokens: 8000,
    max_iterations: MAX_VUELTAS, // tope duro de vueltas: un loop que no converge cuesta plata
    output_config: { effort: (process.env.ESFUERZO as 'low' | 'medium' | 'high' | undefined) ?? 'low' },
    system: PROMPT,
    tools,
    messages: [...previos, { role: 'user', content: input }],
  });

  let final: Anthropic.Beta.BetaMessage | undefined;
  let vueltas = 0;
  const tokens = { entrada: 0, salida: 0 };
  for await (const m of runner) {
    vueltas++;
    tokens.entrada += m.usage.input_tokens;
    tokens.salida += m.usage.output_tokens;
    registro.trace.push({ t: new Date().toISOString(), kind: 'llm', name: MODELO,
      detail: { vuelta: vueltas, stop: m.stop_reason, tokens_in: m.usage.input_tokens, tokens_out: m.usage.output_tokens } });
    final = m;
  }
  if (!final) throw new Error('el modelo no respondió');

  // Historial completo (incluye tool_use/tool_result) para la próxima vuelta de esta conversación.
  const mensajes = [...runner.params.messages];
  if (mensajes.at(-1)?.role !== 'assistant') mensajes.push({ role: 'assistant', content: final.content });
  historiales.set(sessionId, mensajes);

  let answer = final.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('\n').trim();
  if (final.stop_reason === 'refusal') answer = 'No puedo ayudar con eso. Te derivo con una persona.';
  if (final.stop_reason === 'tool_use') answer = 'Me enredé con esta solicitud. Te derivo con una persona.'; // se acabaron las vueltas
  const ms = Date.now() - inicio;
  auditar({ tipo: 'agente', sessionId, modelo: MODELO, prompt: VERSION_PROMPT, stop: final.stop_reason, vueltas,
    herramientas: registro.llamadas.map((l) => l.herramienta), tokens_in: tokens.entrada, tokens_out: tokens.salida, ms });
  return { answer, trace: registro.trace, llamadas: registro.llamadas, vueltas, ms, tokens };
}
