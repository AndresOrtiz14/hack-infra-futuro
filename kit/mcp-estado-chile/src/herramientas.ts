// Herramientas MCP sobre datos públicos de Chile.
// Una sola fábrica sirve para stdio (Claude Code) y para HTTP (ElevenLabs, Claude.ai, otros agentes).
import { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';

const UA = 'agente-datos-publicos-cl/1.0';

// Caché en memoria: los servicios del Estado son lentos (el MINSAL tarda ~3 s) y en voz cada segundo se nota.
const cache = new Map<string, { hasta: number; valor: unknown }>();
async function conCache<T>(clave: string, ttlMs: number, traer: () => Promise<T>): Promise<T> {
  const hit = cache.get(clave);
  if (hit && hit.hasta > Date.now()) return hit.valor as T;
  const valor = await traer();
  cache.set(clave, { hasta: Date.now() + ttlMs, valor });
  return valor;
}

async function pedirJson(url: string, init: RequestInit = {}, ms = 20_000): Promise<unknown> {
  const r = await fetch(url, { ...init, headers: { 'User-Agent': UA, ...(init.headers ?? {}) }, signal: AbortSignal.timeout(ms) });
  if (!r.ok) throw new Error(`${new URL(url).host} respondió ${r.status}`);
  // Algunos servicios del Estado mandan JSON con BOM o con content-type text/html.
  const texto = (await r.text()).replace(/^﻿/, '');
  return JSON.parse(texto);
}

// "Ñuñoa", "ÑUÑOA" y "nunoa" deben calzar igual.
const normalizar = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

// Respuesta corta para el modelo + la misma data estructurada para quien la quiera.
const responder = <T extends Record<string, unknown>>(resumen: string, datos: T) => ({
  content: [{ type: 'text' as const, text: `${resumen}\n${JSON.stringify(datos)}` }],
  structuredContent: datos,
});
const fallar = (mensaje: string) => ({ content: [{ type: 'text' as const, text: mensaje }], isError: true });

type Turno = {
  fecha: string; local_nombre: string; comuna_nombre: string; localidad_nombre: string; local_direccion: string;
  funcionamiento_hora_apertura: string; funcionamiento_hora_cierre: string; local_telefono: string;
  local_lat: string; local_lng: string; fk_region: string;
};

// Una sola definición por herramienta; la usan el servidor MCP y los webhooks HTTP (server tools de ElevenLabs).
type Resultado = { content: { type: 'text'; text: string }[]; structuredContent?: Record<string, unknown>; isError?: boolean };
export type Herramienta = { nombre: string; description: string; inputSchema: z.ZodObject<any>; run: (args: any) => Promise<Resultado> };
const definir = <S extends z.ZodObject<any>>(nombre: string, cfg: { description: string; inputSchema: S }, run: (args: z.infer<S>) => Promise<Resultado>): Herramienta =>
  ({ nombre, ...cfg, run });

export const HERRAMIENTAS: Herramienta[] = [
  definir(
    'farmacias_de_turno',
    {
      description:
        'Farmacias de turno de hoy en una comuna de Chile, según el MINSAL. Úsala cuando alguien necesita una farmacia abierta de noche o en feriado. Devuelve nombre, dirección, horario, teléfono y coordenadas.',
      inputSchema: z.object({
        comuna: z.string().min(2).describe('Nombre de la comuna, por ejemplo "Concepción" o "Ñuñoa". Da lo mismo mayúsculas o tildes.'),
        limite: z.number().int().min(1).max(20).optional().describe('Máximo de farmacias a devolver (por defecto 5).'),
      }),
    },
    async ({ comuna, limite }) => {
      let lista: Turno[];
      try {
        lista = await conCache('turnos', 5 * 60_000, async () => (await pedirJson('https://midas.minsal.cl/farmacia_v2/WS/getLocalesTurnos.php')) as Turno[]);
      } catch (e) {
        return fallar(`El servicio de farmacias del MINSAL no respondió (${(e as Error).message}). Sugiere llamar a Salud Responde: 600 360 7777.`);
      }
      const buscada = normalizar(comuna);
      const hits = lista.filter((f) => normalizar(f.comuna_nombre) === buscada || normalizar(f.localidad_nombre) === buscada);
      if (hits.length === 0) {
        const parecidas = [...new Set(lista.map((f) => f.comuna_nombre))].filter((c) => normalizar(c).includes(buscada.slice(0, 4))).slice(0, 5);
        return fallar(`No hay farmacias de turno informadas para "${comuna}".${parecidas.length ? ` ¿Quisiste decir: ${parecidas.join(', ')}?` : ''}`);
      }
      // La API mezcla dos cosas sin decirlo: turnos rotativos (fecha del día, 09:00 a 08:59) y farmacias
      // abiertas 24 horas (00:00 a 23:59), que quedan con la fecha en que se cargaron (en dic-2026: julio).
      // Un turno corre de ~09:00 a 08:59 del día siguiente: antes de las 9 sigue vigente el de ayer.
      const ahora = new Date();
      const horaChile = Number(ahora.toLocaleString('en-US', { timeZone: 'America/Santiago', hour: 'numeric', hourCycle: 'h23' }));
      const base = horaChile < 9 ? new Date(ahora.getTime() - 24 * 3600_000) : ahora;
      const vigente = base.toLocaleDateString('sv-SE', { timeZone: 'America/Santiago' }); // AAAA-MM-DD
      const es24h = (f: Turno) => f.funcionamiento_hora_apertura.startsWith('00:00') && f.funcionamiento_hora_cierre.startsWith('23:59');
      const rotativas = hits.filter((f) => !es24h(f));
      const viejas = rotativas.filter((f) => f.fecha < vigente);
      const aviso = viejas.length
        ? ` OJO: ${viejas.length} turno(s) informados para el ${viejas[0].fecha}, no para el turno vigente (${vigente}); recomienda llamar antes de ir.`
        : '';
      const ordenadas = [...rotativas.filter((f) => f.fecha >= vigente), ...hits.filter(es24h), ...viejas];
      const farmacias = ordenadas.slice(0, limite ?? 5).map((f) => ({
        nombre: f.local_nombre,
        direccion: `${f.local_direccion}, ${f.comuna_nombre}`,
        horario: es24h(f) ? 'abierta 24 horas' : `${f.funcionamiento_hora_apertura.slice(0, 5)} a ${f.funcionamiento_hora_cierre.slice(0, 5)}`,
        tipo: es24h(f) ? '24 horas' : 'turno',
        telefono: f.local_telefono.replace(/\D/g, '').length >= 8 ? f.local_telefono : null, // el MINSAL trae valores como "+560"
        lat: Number(f.local_lat),
        lng: Number(f.local_lng),
      }));
      const n24 = hits.length - rotativas.length;
      return responder(`${rotativas.length} farmacia(s) de turno y ${n24} abierta(s) 24 horas en ${hits[0].comuna_nombre}.${aviso}`, {
        comuna: hits[0].comuna_nombre,
        turno_vigente: vigente,
        al_dia: aviso === '',
        total: hits.length,
        farmacias,
      });
    },
  ),

  definir(
    'indicadores_economicos',
    {
      description:
        'Valores del día de la UF, UTM, dólar observado, euro e IPC en Chile (fuente: mindicador.cl, que replica al Banco Central). Úsala para convertir montos entre pesos y UF/UTM.',
      inputSchema: z.object({}),
    },
    async () => {
      try {
        const d = (await conCache('indicadores', 30 * 60_000, () => pedirJson('https://mindicador.cl/api'))) as Record<string, { valor: number; fecha: string; nombre: string }>;
        const pick = (k: string) => ({ nombre: d[k].nombre, valor: d[k].valor, fecha: d[k].fecha.slice(0, 10) });
        const datos = { uf: pick('uf'), utm: pick('utm'), dolar: pick('dolar'), euro: pick('euro'), ipc: pick('ipc') };
        return responder(`UF $${datos.uf.valor} · UTM $${datos.utm.valor} · Dólar $${datos.dolar.valor}`, datos);
      } catch (e) {
        return fallar(`No se pudieron leer los indicadores (${(e as Error).message}).`);
      }
    },
  ),

  definir(
    'buscar_datos_abiertos',
    {
      description:
        'Busca conjuntos de datos en datos.gob.cl, el catálogo de datos abiertos del Estado de Chile. Devuelve título, institución, descripción corta y enlaces a los archivos (CSV, XLSX, API).',
      inputSchema: z.object({
        consulta: z.string().min(2).describe('Palabras clave, por ejemplo "colegios Biobío" o "licencias de conducir".'),
        limite: z.number().int().min(1).max(10).optional().describe('Cuántos resultados (por defecto 5).'),
      }),
    },
    async ({ consulta, limite }) => {
      try {
        const url = `https://datos.gob.cl/api/3/action/package_search?${new URLSearchParams({ q: consulta, rows: String(limite ?? 5) })}`;
        const d = (await pedirJson(url)) as { result: { count: number; results: any[] } };
        const resultados = d.result.results.map((p) => ({
          titulo: p.title as string,
          institucion: (p.organization?.title as string) ?? null,
          descripcion: String(p.notes ?? '').replace(/\s+/g, ' ').slice(0, 240),
          ficha: `https://datos.gob.cl/dataset/${p.name}`,
          recursos: (p.resources ?? []).slice(0, 4).map((r: any) => ({ nombre: r.name, formato: r.format, url: r.url })),
        }));
        return responder(`${d.result.count} conjunto(s) de datos para "${consulta}"; muestro ${resultados.length}.`, { total: d.result.count, resultados });
      } catch (e) {
        return fallar(`datos.gob.cl no respondió (${(e as Error).message}).`);
      }
    },
  ),

  definir(
    'licitaciones_activas',
    {
      description:
        'Licitaciones publicadas hoy en Mercado Público (ChileCompra) que contienen una palabra en el nombre. Requiere la variable MERCADOPUBLICO_TICKET (ticket gratis en api.mercadopublico.cl).',
      inputSchema: z.object({
        palabra: z.string().min(3).describe('Palabra a buscar en el nombre, por ejemplo "software" o "farmacia".'),
        limite: z.number().int().min(1).max(20).optional(),
      }),
    },
    async ({ palabra, limite }) => {
      const ticket = process.env.MERCADOPUBLICO_TICKET;
      if (!ticket) return fallar('Falta MERCADOPUBLICO_TICKET en el entorno del servidor.');
      try {
        const url = `https://api.mercadopublico.cl/servicios/v1/publico/licitaciones.json?${new URLSearchParams({ estado: 'activas', ticket })}`;
        const d = (await pedirJson(url, {}, 45_000)) as { Cantidad: number; Listado: { CodigoExterno: string; Nombre: string; FechaCierre: string }[] };
        const p = normalizar(palabra);
        const hits = d.Listado.filter((l) => normalizar(l.Nombre).includes(p));
        const licitaciones = hits.slice(0, limite ?? 10).map((l) => ({
          codigo: l.CodigoExterno,
          nombre: l.Nombre,
          cierre: l.FechaCierre,
          ficha: `https://www.mercadopublico.cl/Procurement/Modules/RFB/DetailsAcquisition.aspx?idlicitacion=${l.CodigoExterno}`,
        }));
        return responder(`${hits.length} de ${d.Cantidad} licitaciones activas mencionan "${palabra}".`, { total: hits.length, licitaciones });
      } catch (e) {
        return fallar(`Mercado Público no respondió (${(e as Error).message}). La API es lenta: reintenta en unos segundos.`);
      }
    },
  ),
];

export function crearServidor(): McpServer {
  const server = new McpServer({ name: 'datos-publicos-chile', version: '1.0.0' });
  for (const h of HERRAMIENTAS) {
    server.registerTool(h.nombre, { description: h.description, inputSchema: h.inputSchema }, (args: any) => h.run(args));
  }
  return server;
}
