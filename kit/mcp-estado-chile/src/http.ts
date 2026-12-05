// Un solo proceso HTTP con dos superficies para las mismas herramientas:
//   POST /mcp                 servidor MCP (Streamable HTTP, sin estado; atiende también clientes 2025)
//   POST /tools/<nombre>      webhook JSON simple: lo que piden las "server tools" de ElevenLabs
//   GET  /tools               lista de herramientas con su JSON Schema (para configurar el agente)
//
//   MCP_TOKEN=algo-secreto PORT=3000 npx tsx src/http.ts
//   Exponerlo desde el notebook: npx cloudflared tunnel --url http://localhost:3000
import { createServer, type IncomingMessage } from 'node:http';
import { createMcpHandler } from '@modelcontextprotocol/server';
import { toNodeHandler } from '@modelcontextprotocol/node';
import * as z from 'zod/v4';
import { crearServidor, HERRAMIENTAS } from './herramientas.ts';

const TOKEN = process.env.MCP_TOKEN; // sin token queda abierto: solo para probar en local
const PORT = Number(process.env.PORT ?? 3000);
const mcp = toNodeHandler(createMcpHandler(crearServidor));

async function leerJson(req: IncomingMessage): Promise<unknown> {
  let cuerpo = '';
  for await (const trozo of req) cuerpo += trozo;
  return cuerpo ? JSON.parse(cuerpo) : {};
}

createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://x');
  const json = (code: number, data: unknown) => res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' }).end(JSON.stringify(data));

  if (url.pathname === '/salud') return void res.end('ok');
  if (TOKEN && req.headers.authorization !== `Bearer ${TOKEN}`) {
    res.writeHead(401, { 'WWW-Authenticate': 'Bearer' }).end('Falta Authorization: Bearer <MCP_TOKEN>');
    return;
  }
  if (url.pathname === '/mcp') return void mcp(req, res);

  if (url.pathname === '/tools' && req.method === 'GET') {
    return json(200, HERRAMIENTAS.map((h) => ({ nombre: h.nombre, descripcion: h.description, parametros: z.toJSONSchema(h.inputSchema) })));
  }

  const m = url.pathname.match(/^\/tools\/([a-z_]+)$/);
  const h = m && HERRAMIENTAS.find((x) => x.nombre === m[1]);
  if (h && req.method === 'POST') {
    const inicio = Date.now();
    let args: unknown;
    try { args = await leerJson(req); } catch { return json(400, { error: 'El cuerpo no es JSON válido' }); }
    const valid = h.inputSchema.safeParse(args);
    if (!valid.success) return json(400, { error: `Parámetros inválidos: ${valid.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}` });
    const r = await h.run(valid.data);
    // Auditoría mínima: una línea por llamada, con argumentos, resultado y latencia.
    console.log(JSON.stringify({ t: new Date().toISOString(), tool: h.nombre, args: valid.data, ok: !r.isError, ms: Date.now() - inicio }));
    // Para voz conviene texto corto: el agente lo lee y lo dice con sus palabras.
    return json(r.isError ? 422 : 200, { resultado: r.content.map((c) => c.text).join('\n'), datos: r.structuredContent ?? null });
  }

  json(404, { error: 'Rutas: POST /mcp, GET /tools, POST /tools/<nombre>, GET /salud' });
}).listen(PORT, () => console.log(`Listo en http://localhost:${PORT} (MCP en /mcp, webhooks en /tools)${TOKEN ? ' con token' : ' SIN token'}`));
