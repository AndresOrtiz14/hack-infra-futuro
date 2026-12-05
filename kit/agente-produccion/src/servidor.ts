// Un solo proceso, tres superficies sobre el mismo catálogo y la misma puerta (politicas.ejecutar):
//   POST /chat              → el agente propio: {input, sessionId} → {answer, trace} (shared/CONTRATOS.md)
//   POST /mcp               → servidor MCP (Claude Desktop/Code, ElevenLabs, otros agentes)
//   GET  /tools, POST /tools/:nombre → webhooks (ElevenLabs server tools, n8n, Flyra, curl)
// Más operación: GET /salud, GET /aprobaciones, POST /aprobaciones/:id (con ADMIN_TOKEN).
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { createMcpHandler, McpServer } from '@modelcontextprotocol/server';
import { toNodeHandler } from '@modelcontextprotocol/node';
import * as z from 'zod';
import { HERRAMIENTAS, buscarHerramienta } from './herramientas/index.ts';
import { ejecutar, listarPendientes, resolver } from './politicas.ts';
import { auditar } from './auditoria.ts';
import { conversar } from './agente.ts'; // al importarlo fija VERSION_AGENTE (modelo + huella del prompt)

const PUERTO = Number(process.env.PORT ?? 8787);
const MCP_TOKEN = process.env.MCP_TOKEN;
const ADMIN_TOKEN = process.env.ADMIN_TOKEN;
const mock = () => process.env.USE_MOCKS === '1';

function crearMcp() {
  const s = new McpServer({ name: process.env.NOMBRE_AGENTE ?? 'agente-produccion', version: process.env.VERSION_AGENTE ?? '0.0.0' });
  for (const h of HERRAMIENTAS) {
    s.registerTool(h.nombre, { description: h.descripcion, inputSchema: h.inputSchema }, async (args) => {
      const r = await ejecutar(h, args, { sessionId: 'mcp', origen: 'mcp', mock: mock() });
      return { content: [{ type: 'text' as const, text: r.texto }], isError: !r.ok };
    });
  }
  return s;
}
const mcp = toNodeHandler(createMcpHandler(crearMcp));

const json = (res: ServerResponse, status: number, cuerpo: unknown) => {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' }).end(JSON.stringify(cuerpo));
};
async function leer(req: IncomingMessage): Promise<Record<string, unknown>> {
  let crudo = '';
  for await (const c of req) { crudo += c; if (crudo.length > 100_000) throw new Error('cuerpo muy grande'); }
  return crudo ? JSON.parse(crudo) : {};
}
const conToken = (req: IncomingMessage, token: string | undefined) => !token || req.headers.authorization === `Bearer ${token}`;

const servidor = createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://x');
  const ruta = url.pathname;
  try {
    if (ruta === '/salud') {
      return json(res, 200, { ok: true, version: process.env.VERSION_AGENTE, mock: mock(), herramientas: HERRAMIENTAS.length,
        apagadas: process.env.HERRAMIENTAS_APAGADAS || null, pendientes: listarPendientes().length });
    }

    if (ruta.startsWith('/aprobaciones')) {
      if (!ADMIN_TOKEN || !conToken(req, ADMIN_TOKEN)) return json(res, 401, { error: 'falta ADMIN_TOKEN' });
      if (req.method === 'GET' && ruta === '/aprobaciones') return json(res, 200, listarPendientes());
      const id = ruta.split('/')[2];
      if (req.method === 'POST' && id) {
        const b = await leer(req);
        const r = await resolver(id, String(b.quien ?? 'admin'), b.aprobar !== false);
        return json(res, r.ok ? 200 : 404, r);
      }
    }

    // Todo lo demás pide MCP_TOKEN si está definido (en producción, siempre).
    if (!conToken(req, MCP_TOKEN)) return json(res, 401, { error: 'no autorizado' });

    if (ruta === '/mcp') return mcp(req, res);

    if (req.method === 'GET' && ruta === '/tools') {
      return json(res, 200, HERRAMIENTAS.map((h) => ({ nombre: h.nombre, descripcion: h.descripcion, riesgo: h.riesgo, parametros: z.toJSONSchema(h.inputSchema) })));
    }

    if (req.method === 'POST' && ruta.startsWith('/tools/')) {
      const h = buscarHerramienta(ruta.slice('/tools/'.length));
      if (!h) return json(res, 404, { error: 'herramienta no existe' });
      const b = await leer(req);
      // ElevenLabs: sessionId con dynamicVariable "system__conversation_id" en el body.
      const sessionId = String(req.headers['x-session-id'] ?? b.sessionId ?? 'webhook');
      delete b.sessionId;
      const r = await ejecutar(h, b, { sessionId, origen: 'webhook', mock: mock() });
      // 200 aunque falle: el texto del error es para el modelo (ElevenLabs lo lee con tool_error_handling_mode passthrough).
      return json(res, 200, r);
    }

    if (req.method === 'POST' && ruta === '/chat') {
      const b = await leer(req);
      if (typeof b.input !== 'string' || !b.input.trim()) return json(res, 400, { error: 'falta input' });
      const r = await conversar(String(b.sessionId ?? 'web'), b.input.slice(0, 4000));
      return json(res, 200, { answer: r.answer, trace: r.trace });
    }

    json(res, 404, { error: 'ruta no existe' });
  } catch (e) {
    auditar({ tipo: 'error', ruta, mensaje: (e as Error).message });
    json(res, 500, { error: 'falló el servidor; quedó en la auditoría' });
  }
});

servidor.listen(PUERTO, () => {
  console.log(`agente en http://localhost:${PUERTO} · USE_MOCKS=${mock() ? 1 : 0} · ${HERRAMIENTAS.length} herramientas`);
  if (!MCP_TOKEN) console.warn('⚠ sin MCP_TOKEN: /mcp, /tools y /chat quedan abiertos (solo para local)');
});
// Apagado limpio: Docker/Dokploy mandan SIGTERM al redeploy.
process.on('SIGTERM', () => servidor.close(() => process.exit(0)));
