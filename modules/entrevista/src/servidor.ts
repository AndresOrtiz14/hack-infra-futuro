// Servidor chico del asistente financiero (Node 22.6+, sin framework).
//   POST /api/sesion        crea la sesión de la pyme (aclarar dudas con el agente es gratis). Con
//                           {monto, plazoMeses, declarado} es una empresa real (caso-real.ts); sin `declarado`,
//                           la panadería de ejemplo (si DEMO_PANADERIA no es 0), con {monto, plazoMeses}
//   POST /api/sesion/:id/conexion/higestio  {subdominio, codigo}: conecta su sistema de ventas (conexiones.ts)
//   GET  /api/terminos/sii                  los términos que acepta antes de dar su Clave SII (terminos.ts)
//   POST /api/sesion/:id/conexion/fapro     {rut?, clave, acepta, versionTerminos}: vincula su SII en Fapro
//   GET  /api/sesion/:id/conexion/fapro     cómo va: sincronizando mientras Fapro baja los datos del SII
//   GET  /api/sesion/:id/carpeta?financista=ID[&descargar=1]  la carpeta para ese banco (orientación pagada);
//        con descargar=1, el zip con el informe en PDF, datos.xlsx y los documentos que subió (paquete.ts)
//   POST /api/sesion/:id/carpeta/enviar     {financista, correo}: el informe en PDF y el mismo zip, por correo (Resend)
//   GET  /api/sesion/:id    dudas, pendientes, trace y estado del pago, para la pantalla
//   POST /api/sesion/:id/pendientes/:pid/documento   sube un documento (PDF o foto) para algo marcado en la cuenta
//   GET  /api/sesion/:id/informe                     el informe financiero en JSON (GET /informe?sesion= lo muestra)
//   GET  /api/token?sesion= token WebRTC de ElevenLabs (gratis); sin key → usarGrabacion
//   POST /api/sesion/:id/orientacion   crea (una vez) el cobro de Payku de la orientación sobre su documentación
//   GET  /api/sesion/:id/orientacion   {pagado, precio, cobro, contenido}; contenido solo si está pagado
//   GET  /api/grabacion     la entrevista de respaldo (respaldo/entrevista.json)
//   POST /api/sesion/grabada  sesión con las herramientas de la entrevista grabada ya corridas (mismo cuerpo)
//   GET  /tools             las herramientas y sus parámetros
//   POST /tools/:nombre     webhook que llama ElevenLabs (header x-tool-secret)
//   GET  /salud             modo, herramientas y si faltan claves (sin mostrarlas)
//   GET  /                  el front del equipo (modules/web, ya construido en modules/web/dist)
//   GET  /prueba            pantalla de prueba (public/index.html); es la de / si el front no está construido
//   GET  /demo/:archivo     documentos ficticios de la demo (public/demo/)
//   *    /fapro-simulado/…  con FAPRO_SIMULADO=1, un Fapro de mentira con los negocios de prueba (senales/src/fapro-simulado.ts)
import { createServer } from 'node:http';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { timingSafeEqual } from 'node:crypto';
import { elevenlabs, modo, payku } from '../../senales/src/index.ts';
import { atenderFaproSimulado, faproSimuladoActivo } from '../../senales/src/fapro-simulado.ts';
import { casoActivo, modoPrivado } from './caso-privado.ts';
import { ErrorDocumento, MAX_BYTES, recibirDocumento } from './documentos.ts';
import { aperturaGenerica } from './config-elevenlabs.ts';
import { HERRAMIENTAS, ejecutar } from './herramientas.ts';
import { casoReal, demoActiva } from './caso-real.ts';
import { ErrorConexion, conectarFapro, conectarHigestio, revisarFapro } from './conexiones.ts';
import { documentoParaDuda, marcarPendienteDeDuda } from './pendientes.ts';
import { TERMINOS_SII } from './terminos.ts';
import { armarCarpeta, enviarCarpeta } from './carpeta.ts';
import { armarPaquete } from './paquete.ts';
import { cargarFinancistas, cargarGuiaDocumentos, fichaDe, ordenarFinancistas, perfilFinancistas } from './financistas.ts';
import { armarInforme } from './informe.ts';
import { manejarBanco } from './banco.ts';
import { ID_VALIDO, analisisDe, anotar, buscarSesion, crearSesion, datosDe, enSesion, recalcular, vistaSesion } from './sesiones.ts';
import type { Sesion } from './sesiones.ts';

const aqui = (ruta: string) => fileURLToPath(new URL(ruta, import.meta.url));
/** Lo que se paga es la orientación sobre la documentación financiera (Danilo, 06-12); la entrevista es gratis. */
const precio = () => Number(process.env.PRECIO_ORIENTACION_CLP ?? process.env.PRECIO_DUDAS_CLP) || 10_000; // Danilo, 06-12: $10.000 la consulta, y 1 % del crédito solo si se lo adjudican
const WEB = aqui('../../web/dist');
const TIPOS_WEB: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.ico': 'image/x-icon', '.json': 'application/json',
  '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json', '.txt': 'text/plain; charset=utf-8',
};

/** El front (modules/web/dist): archivos tal cual y, para sus rutas (/pyme/…, /banco/…), su index.html. */
function servirWeb(res: ServerResponse, ruta: string): boolean {
  if (!existsSync(join(WEB, 'index.html'))) return false;
  const pedido = normalize(join(WEB, decodeURIComponent(ruta)));
  const archivo = pedido.startsWith(WEB + sep) && existsSync(pedido) && statSync(pedido).isFile() ? pedido : null;
  if (!archivo && extname(ruta)) return false; // un archivo que no existe es 404, no la pantalla
  const final = archivo ?? join(WEB, 'index.html');
  const cache = final.includes(`${sep}assets${sep}`) ? 'public, max-age=31536000, immutable' : 'no-cache';
  res.writeHead(200, { 'Content-Type': TIPOS_WEB[extname(final)] ?? 'application/octet-stream', 'Cache-Control': cache }).end(readFileSync(final));
  return true;
}

/** El monto y el plazo que eligió la pyme en el front. Solo en la demo: el caso privado trae su pedido. */
function casoConPedido(b: Record<string, unknown>) {
  const caso = casoActivo();
  if (modoPrivado()) return caso;
  const monto = Number(b.monto);
  const plazoMeses = Number(b.plazoMeses);
  const pedido = { ...caso.pedido };
  if (Number.isInteger(monto) && monto >= 1_000_000 && monto <= 30_000_000) pedido.monto = monto;
  if (Number.isInteger(plazoMeses) && plazoMeses >= 6 && plazoMeses <= 60) pedido.plazoMeses = plazoMeses;
  return { ...caso, pedido };
}

function json(res: ServerResponse, status: number, cuerpo: unknown): void {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }).end(JSON.stringify(cuerpo));
}

async function leer(req: IncomingMessage): Promise<Record<string, unknown>> {
  let crudo = '';
  for await (const c of req) {
    crudo += c;
    if (crudo.length > 50_000) throw new Error('cuerpo muy grande');
  }
  if (!crudo) return {};
  const v = JSON.parse(crudo);
  return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
}

/** El archivo tal cual (sin multipart): el navegador lo manda con fetch(url, { body: file }). */
async function leerBytes(req: IncomingMessage, max: number): Promise<Buffer> {
  if (Number(req.headers['content-length'] ?? 0) > max) throw new ErrorDocumento(413, 'El archivo pesa más de 10 MB.');
  const partes: Buffer[] = [];
  let total = 0;
  for await (const c of req) {
    total += (c as Buffer).length;
    if (total > max) throw new ErrorDocumento(413, 'El archivo pesa más de 10 MB.');
    partes.push(c as Buffer);
  }
  return Buffer.concat(partes);
}

const TIPOS_DEMO: Record<string, string> = { '.pdf': 'application/pdf', '.png': 'image/png', '.jpg': 'image/jpeg' };

/** ElevenLabs no firma las llamadas a las tools: el header secreto es la única protección. */
function autorizado(req: IncomingMessage): boolean {
  const secreto = process.env.TOOL_SECRET;
  if (!secreto) return true;
  const dado = String(req.headers['x-tool-secret'] ?? '').trim() || String(req.headers.authorization ?? '').replace(/^Bearer\s+/i, '').trim();
  const a = Buffer.from(dado);
  const b = Buffer.from(secreto);
  return a.length === b.length && timingSafeEqual(a, b);
}

async function cobrar(s: Sesion): Promise<{ ok: boolean; error?: string }> {
  const r = await payku.crearCobro({
    orden: `apta-orientacion-${s.id}`,
    asunto: 'Apta: orientación sobre tu documentación financiera',
    monto: precio(),
    email: s.caso.correo,
  });
  anotar(s, { kind: r.ok ? 'tool_result' : 'error', name: 'payku_crear_cobro', detail: { source: r.source, ms: r.ms, monto: precio(), ...(r.ok ? { simulado: Boolean(r.data?.simulado) } : { error: r.error }) } });
  if (!r.ok || !r.data) return { ok: false, error: r.error };
  s.cobro = { id: r.data.id, url: r.data.url, monto: precio(), simulado: Boolean(r.data.simulado), estado: r.data.status };
  return { ok: true };
}

const vistaCobro = (s: Sesion) =>
  s.cobro ? { id: s.cobro.id, url: s.cobro.url, monto: s.cobro.monto, simulado: s.cobro.simulado, estado: s.cobro.estado } : null;

/**
 * Lo que trae la orientación pagada: los tres financistas que más calzan, cada uno con su ficha completa
 * (requisitos, documentos y cómo conseguir cada uno, montos, plazos, garantías, fuentes) y el aviso.
 * Ni la entrevista ni el informe los traen.
 */
async function orientacionDe(s: Sesion) {
  const d = await datosDe(s);
  const lista = cargarFinancistas();
  const guia = cargarGuiaDocumentos();
  const { segmento, opciones } = ordenarFinancistas(lista, perfilFinancistas(d, s.caso));
  // Lo que se paga es orientación sobre la documentación: de cada duda abierta, el papel que la respalda ante un
  // banco. Las que se cierran solo conversando quedan para el agente (gratis). Sin las de conexión (T12): son
  // fuentes que la pyme decidió no conectar, no algo que le falte (Danilo, 06-12).
  type Subida = { id: string; estado: string; revision: string | null; archivo: string | null };
  const porConseguir: { titulo: string; paraQue: string; duda: string; pendiente: Subida | null }[] = [];
  let soloConversando = 0;
  for (const x of s.dudas.filter((x) => x.estado === 'abierta' && !/^T12(\b|-)/.test(x.id))) {
    const doc = documentoParaDuda(x, s.caso);
    if (!doc) soloConversando++;
    else if (!porConseguir.some((p) => p.titulo === doc.titulo)) {
      // El espacio para subirlo (marcado al salir el análisis; si no estaba, se marca ahora).
      const pend = s.pendientes.find((p) => p.duda === x.id && p.pedidoPor === 'sistema') ?? marcarPendienteDeDuda(s.pendientes, x, s.caso);
      porConseguir.push({
        titulo: doc.titulo,
        paraQue: doc.paraQue.replace(/\s*Cierra la duda «[^»]*»\.$/, ''),
        duda: x.titulo,
        pendiente: pend ? { id: pend.id, estado: pend.estado, revision: pend.revision, archivo: pend.documento?.nombre ?? null } : null,
      });
    }
  }
  return {
    segmento,
    porConseguir,
    soloConversando,
    financistas: opciones.slice(0, 3).map((o) => {
      const f = lista.find((x) => x.id === o.id);
      return { ...o, ficha: f ? fichaDe(f, guia) : null };
    }),
    aviso: 'Es una guía según requisitos públicos: cada institución decide y nadie puede asegurar el crédito. La lista no depende de quién le paga a Apta.',
  };
}

/** Una empresa real necesita al menos una fuente conectada para armar datos; la demo y la prueba privada, no. */
const conectada = (s: Sesion): boolean => !s.caso.real || s.caso.real.fapro || s.caso.real.higestio !== null;

/** Pregunta a Payku si se pagó. Con plata no hay respaldo grabado: si Payku falla, no está pagado. */
async function revisarPago(s: Sesion): Promise<boolean> {
  if (s.pagado) return true;
  if (!s.cobro) return false;
  const r = await payku.estadoCobro(s.cobro.id);
  if (r.ok && r.data) {
    s.cobro.estado = r.data.status;
    s.pagado = r.data.status === 'success';
    if (s.pagado) anotar(s, { kind: 'tool_result', name: 'payku_cobro_pagado', detail: { source: r.source, ms: r.ms, simulado: Boolean(r.data.simulado) } });
  }
  return s.pagado;
}

export function crearServidor(): Server {
  return createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://x');
    const ruta = url.pathname;
    try {
      if (await manejarBanco(req, res, url)) return; // compartir con bancos y el lado del banco (banco.ts)
      // Fapro simulado (FAPRO_SIMULADO=1): los negocios de prueba, para probar el flujo real sin datos reales.
      if (faproSimuladoActivo() && (await atenderFaproSimulado(req, res, url))) return;

      if (req.method === 'GET' && ruta === '/salud') {
        return json(res, 200, {
          ok: true,
          mock: process.env.USE_MOCKS === '1',
          privado: modoPrivado(),
          demo: demoActiva(),
          caso: demoActiva() ? (({ empresa, pedido }) => ({ empresa, pedido }))(casoActivo()) : null,
          // Lo que necesita una empresa real, sin mostrar valores.
          conexiones: {
            higestio: Boolean(process.env.HIGESTIO_CODIGOS && process.env.HIGESTIO_FINANCIAMIENTO_LLAVE),
            fapro: Boolean(process.env.FAPRO_EMAIL && process.env.FAPRO_PASSWORD),
            correo: Boolean(process.env.RESEND_API_KEY && process.env.CORREO_REMITENTE),
            vozConDatosReales: process.env.VOZ_CON_DATOS_REALES === '1',
            faproSimulado: faproSimuladoActivo(),
            faproMixto: Boolean(process.env.FAPRO_SIMULADO_BASE_URL),
          },
          modos: Object.fromEntries((['fapro', 'payku', 'fintoc', 'croma', 'elevenlabs'] as const).map((f) => [f, modo(f)])),
          herramientas: HERRAMIENTAS.map((h) => h.nombre),
          faltan: ['ELEVENLABS_API_KEY', 'ELEVENLABS_AGENT_ID', 'TOOL_SECRET', 'URL_PUBLICA'].filter((v) => !process.env[v]),
          precio: precio(),
        });
      }

      if (req.method === 'GET' && (ruta === '/prueba' || ((ruta === '/' || ruta === '/index.html') && !existsSync(join(WEB, 'index.html'))))) {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(readFileSync(aqui('../public/index.html')));
        return;
      }

      if (req.method === 'GET' && ruta === '/informe') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(readFileSync(aqui('../public/informe.html')));
        return;
      }

      const mDemo = /^\/demo\/([a-z0-9-]+(\.pdf|\.png|\.jpg))$/.exec(ruta);
      if (req.method === 'GET' && mDemo) {
        const archivo = aqui(`../public/demo/${mDemo[1]}`);
        if (!existsSync(archivo)) return json(res, 404, { error: 'no existe ese documento de ejemplo' });
        res.writeHead(200, { 'Content-Type': TIPOS_DEMO[mDemo[2]], 'Cache-Control': 'no-store' }).end(readFileSync(archivo));
        return;
      }

      if (req.method === 'POST' && ruta === '/api/sesion') {
        const b = await leer(req).catch(() => ({}) as Record<string, unknown>);
        if (b.declarado !== undefined) {
          // Una empresa real: sus datos se juntan cuando conecta Fapro o HiGestio, no antes.
          const r = casoReal(b);
          if ('error' in r) return json(res, 400, { error: r.error });
          const s = crearSesion(r.caso);
          anotar(s, { kind: 'tool_result', name: 'onboarding', detail: { empresa: r.caso.empresa, monto: r.caso.pedido.monto, plazoMeses: r.caso.pedido.plazoMeses } });
          return json(res, 201, vistaSesion(s));
        }
        if (!demoActiva()) return json(res, 400, { error: 'Falta lo que contó la empresa (declarado): la panadería de ejemplo está apagada.' });
        const s = crearSesion(casoConPedido(b));
        const datos = datosDe(s).catch(() => undefined); // Fapro real tarda ~20 s: que parta ya.
        if (s.caso.analista) {
          // Con el analista se sabe al tiro si hay algo que aclarar: si todo calza, no hay entrevista.
          await datos;
          if (s.analisis && !s.analisis.analisis.requiereEntrevista) return json(res, 201, { ...vistaSesion(s), sinEntrevista: true });
        }
        return json(res, 201, vistaSesion(s));
      }

      if (req.method === 'POST' && ruta === '/api/sesion/grabada') {
        // La pantalla muestra la grabación; esta sesión corre las mismas herramientas, para que lo marcado
        // en la cuenta se pueda subir y el informe salga igual que después de una entrevista en vivo.
        if (modoPrivado()) return json(res, 403, { error: 'La entrevista grabada es de la demo: no se usa en la prueba privada.' });
        if (!demoActiva()) return json(res, 404, { error: 'La entrevista grabada es de la panadería de ejemplo, que está apagada.' });
        const archivo = aqui('../respaldo/entrevista.json');
        if (!existsSync(archivo)) return json(res, 404, { error: 'falta grabar el respaldo: npm run respaldo' });
        const g = JSON.parse(readFileSync(archivo, 'utf8')) as { pasos: { quien: string; nombre?: string; args?: Record<string, unknown> }[] };
        const s = crearSesion(casoConPedido(await leer(req).catch(() => ({}))));
        for (const p of g.pasos) if (p.quien === 'herramienta' && p.nombre) await ejecutar(p.nombre, { ...p.args, sesion_id: s.id }, s, null);
        await recalcular(s);
        return json(res, 201, vistaSesion(s));
      }

      const mSesion = /^\/api\/sesion\/([^/]+)$/.exec(ruta);
      if (req.method === 'GET' && mSesion) {
        const s = buscarSesion(mSesion[1]);
        if (!s) return json(res, 404, { error: 'no existe esa sesión' });
        if (!s.pagado && s.cobro) await revisarPago(s);
        if (!s.dudas.length && conectada(s)) await datosDe(s).catch(() => undefined);
        // La segunda calificación va con cómo quedaron las dudas (si nada cambió, no se vuelve a calcular).
        await recalcular(s);
        return json(res, 200, vistaSesion(s));
      }

      const mDoc = /^\/api\/sesion\/([^/]+)\/pendientes\/([^/]+)\/documento$/.exec(ruta);
      if (req.method === 'POST' && mDoc) {
        const s = buscarSesion(mDoc[1]);
        if (!s) return json(res, 404, { error: 'no existe esa sesión' });
        try {
          const bytes = await leerBytes(req, MAX_BYTES);
          let nombre = 'documento';
          try {
            nombre = decodeURIComponent(String(req.headers['x-nombre-archivo'] ?? 'documento'));
          } catch {
            /* nombre raro: queda "documento" */
          }
          const p = await enSesion(s, () => recibirDocumento(s, mDoc[2], bytes, String(req.headers['content-type'] ?? ''), nombre));
          return json(res, 200, { pendiente: p, sesion: vistaSesion(s) });
        } catch (e) {
          if (e instanceof ErrorDocumento) return json(res, e.status, { error: e.message });
          throw e;
        }
      }

      const mInforme = /^\/api\/sesion\/([^/]+)\/informe$/.exec(ruta);
      if (req.method === 'GET' && mInforme) {
        const s = buscarSesion(mInforme[1]);
        if (!s) return json(res, 404, { error: 'no existe esa sesión' });
        if (!conectada(s)) return json(res, 409, { error: 'Conecta tu SII (Fapro) o tu sistema de ventas (HiGestio) para armar el informe.' });
        return json(res, 200, await enSesion(s, () => armarInforme(s)));
      }

      if (req.method === 'GET' && ruta === '/api/token') {
        const id = url.searchParams.get('sesion');
        const s = id && ID_VALIDO.test(id) ? buscarSesion(id) : null;
        if (!s || s.id === 'demo') return json(res, 400, { error: 'falta una sesión creada con POST /api/sesion' });
        // Con una empresa real, sus cifras pasarían por ElevenLabs y por el modelo del agente (Claude):
        // queda apagado hasta que Danilo lo decida (VOZ_CON_DATOS_REALES=1).
        if (s.caso.real && process.env.VOZ_CON_DATOS_REALES !== '1') {
          return json(res, 200, { token: null, usarGrabacion: false, vozApagada: true, motivo: 'La entrevista por voz todavía no está disponible para empresas reales.' });
        }
        const r = await elevenlabs.tokenDeConversacion();
        anotar(s, { kind: r.ok ? 'tool_result' : 'error', name: 'elevenlabs_token', detail: { source: r.source, ms: r.ms, ...(r.respaldo ? { respaldo: r.respaldo } : {}), ...(r.error ? { error: r.error } : {}) } });
        if (!r.ok || !r.data) return json(res, 200, { token: null, usarGrabacion: true, motivo: r.error, grabacion: '/api/grabacion' });
        // El navegador pasa estas variables a startSession: las tools las mandan de vuelta (sesion_id).
        await datosDe(s).catch(() => undefined);
        // La apertura es de Claude: si todavía escribe el guion, se espera (la pantalla ya mostró la nota).
        await analisisDe(s);
        const variables = { sesion_id: s.id, nombre: s.caso.nombre, empresa: s.caso.empresa, apertura: s.analisis?.analisis.guion?.apertura ?? aperturaGenerica(s.caso.nombre) };
        return json(res, 200, r.data.token ? { token: r.data.token, variables } : { token: null, usarGrabacion: true, grabacion: '/api/grabacion', motivo: r.respaldo ?? 'modo grabado', variables });
      }

      const mOrientacion = /^\/api\/sesion\/([^/]+)\/orientacion$/.exec(ruta);
      if (mOrientacion && (req.method === 'POST' || req.method === 'GET')) {
        const s = buscarSesion(mOrientacion[1]);
        if (!s || s.id !== mOrientacion[1]) return json(res, 404, { error: 'no existe esa sesión' });
        if (req.method === 'POST') {
          // Un cobro por sesión: si ya existe, se devuelve el mismo (apretar dos veces no cobra dos veces).
          const nuevo = !s.cobro;
          if (nuevo) {
            const c = await cobrar(s);
            if (!c.ok) return json(res, 502, { error: `No se pudo crear el cobro en Payku: ${c.error}` });
          }
          await revisarPago(s);
          return json(res, nuevo ? 201 : 200, { pagado: s.pagado, cobro: vistaCobro(s) });
        }
        if (s.cobro && !s.pagado) await revisarPago(s);
        return json(res, 200, { pagado: s.pagado, precio: precio(), cobro: vistaCobro(s), contenido: s.pagado ? await orientacionDe(s) : null });
      }

      if (req.method === 'GET' && ruta === '/api/terminos/sii') return json(res, 200, TERMINOS_SII);

      const mConexion = /^\/api\/sesion\/([^/]+)\/conexion\/(higestio|fapro)$/.exec(ruta);
      if (mConexion && (req.method === 'POST' || (req.method === 'GET' && mConexion[2] === 'fapro'))) {
        const s = buscarSesion(mConexion[1]);
        if (!s || s.id !== mConexion[1]) return json(res, 404, { error: 'no existe esa sesión' });
        try {
          if (req.method === 'GET') return json(res, 200, await revisarFapro(s));
          // El cuerpo de Fapro trae la Clave SII: pasa directo a conectarFapro y no se guarda ni se anota.
          const b = await leer(req).catch(() => ({}) as Record<string, unknown>);
          if (mConexion[2] === 'higestio') return json(res, 200, await conectarHigestio(s, b));
          const r = await conectarFapro(s, b);
          return json(res, r.sincronizando ? 202 : 200, r);
        } catch (e) {
          if (e instanceof ErrorConexion) return json(res, e.status, { error: e.message, ...e.extra });
          throw e;
        }
      }

      const mCarpeta = /^\/api\/sesion\/([^/]+)\/carpeta(\/enviar)?$/.exec(ruta);
      if (mCarpeta && ((req.method === 'GET' && !mCarpeta[2]) || (req.method === 'POST' && mCarpeta[2]))) {
        const s = buscarSesion(mCarpeta[1]);
        if (!s || s.id !== mCarpeta[1]) return json(res, 404, { error: 'no existe esa sesión' });
        const b = mCarpeta[2] ? await leer(req).catch(() => ({}) as Record<string, unknown>) : {};
        const id = String((mCarpeta[2] ? b.financista : url.searchParams.get('financista')) ?? '');
        const f = cargarFinancistas().find((x) => x.id === id);
        if (!f) return json(res, 404, { error: 'No conozco ese financista.' });
        if (s.cobro && !s.pagado) await revisarPago(s);
        if (!s.pagado) return json(res, 402, { error: 'La carpeta para el banco viene con la orientación pagada.' });
        if (!conectada(s)) return json(res, 409, { error: 'Conecta tu SII (Fapro) o tu sistema de ventas (HiGestio) para armar la carpeta.' });
        if (!mCarpeta[2] && url.searchParams.get('descargar') === '1') {
          // Lo que se lleva: el zip con el informe en PDF, la planilla con todos los datos y sus documentos.
          const p = await enSesion(s, () => armarPaquete(s, f));
          res.writeHead(200, {
            'Content-Type': 'application/zip',
            'Cache-Control': 'no-store',
            'Content-Disposition': `attachment; filename="${p.nombre}.zip"`,
          }).end(p.zip);
          return;
        }
        if (!mCarpeta[2]) {
          const html = await enSesion(s, () => armarCarpeta(s, f));
          res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }).end(html);
          return;
        }
        const correo = String(b.correo ?? '').trim();
        const r = await enviarCarpeta(s, f, correo, () => enSesion(s, () => armarPaquete(s, f)));
        return r.ok ? json(res, 200, { enviado: true, a: correo, id: r.id }) : json(res, r.status, { error: r.error });
      }

      if (req.method === 'GET' && ruta === '/api/grabacion') {
        const archivo = aqui('../respaldo/entrevista.json');
        if (!existsSync(archivo)) return json(res, 404, { error: 'falta grabar el respaldo: npm run respaldo' });
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' }).end(readFileSync(archivo));
        return;
      }

      if (ruta === '/tools' || ruta.startsWith('/tools/')) {
        if (!autorizado(req)) return json(res, 401, { error: 'no autorizado' });
        if (req.method === 'GET' && ruta === '/tools') {
          return json(res, 200, HERRAMIENTAS.map((h) => ({ nombre: h.nombre, descripcion: h.descripcion, riesgo: h.riesgo, parametros: h.parametros, requeridos: h.requeridos })));
        }
        if (req.method === 'POST') {
          const nombre = ruta.slice('/tools/'.length);
          const b = await leer(req);
          const s = buscarSesion(typeof b.sesion_id === 'string' ? b.sesion_id : null);
          if (!s) return json(res, 200, { ok: false, error: 'sesión desconocida', texto: 'No encuentro la sesión de esta pyme. Pídele que vuelva a entrar desde la pantalla.', source: 'antesala', ms: 0 });
          const conversacion = typeof b.conversacion_id === 'string' ? b.conversacion_id.slice(0, 80) : null;
          // 200 aunque falle: el agente lee `texto` (tool_error_handling_mode passthrough).
          return json(res, 200, await enSesion(s, () => ejecutar(nombre, b, s, conversacion)));
        }
      }

      // Lo demás que se pide con GET es del front (sus pantallas y sus archivos).
      if (req.method === 'GET' && !ruta.startsWith('/api/') && servirWeb(res, ruta)) return;

      json(res, 404, { error: 'ruta no existe' });
    } catch (e) {
      json(res, 500, { error: `falló el servidor: ${e instanceof Error ? e.message : String(e)}` });
    }
  });
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const puerto = Number(process.env.PUERTO ?? process.env.PORT ?? 8790);
  const servidor = crearServidor().listen(puerto, () => {
    console.log(`asistente financiero en http://localhost:${puerto} · USE_MOCKS=${process.env.USE_MOCKS === '1' ? 1 : 0} · ElevenLabs ${modo('elevenlabs')} · Payku ${modo('payku')}`);
    if (!process.env.TOOL_SECRET) console.warn('Sin TOOL_SECRET: /tools queda abierto. Sirve en local; con el túnel, ponlo.');
  });
  process.on('SIGTERM', () => servidor.close(() => process.exit(0)));
}
