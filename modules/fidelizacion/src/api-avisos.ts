import type { Express, RequestHandler, Response } from 'express';
import { z } from 'zod';
import { encolar } from './avisos.js';
import { datosDashboard, MENSAJES_INICIO, PERIODOS, vistaDashboard, type GrupoInicio, type Periodo } from './dashboard.js';
import { enTransaccion, pool } from './db.js';
import { navPanel, pagina } from './vistas.js';
import { datosSemana, SEMANAS_ADELANTE, SEMANAS_ATRAS, vistaAvisos as vistaAvisosSemana } from './avisos-panel.js';

const esquemaOferta = z.object({
  titulo: z.string().trim().min(1).max(120),
  producto: z.string().trim().max(80).optional().transform((v) => v || null),
  para: z.enum(['todos', 'fieles', 'se_van']).default('todos'),
  fecha: z.iso.date().optional(),
});

const esquemaUbicaciones = z.array(z.object({
  nombre: z.string().trim().min(1).max(80),
  latitud: z.coerce.number().min(-90).max(90),
  longitud: z.coerce.number().min(-180).max(180),
})).max(10);

const esquemaConfiguracion = z.object({
  fiel_visitas: z.coerce.number().int().min(1).max(60),
  fiel_dias: z.coerce.number().int().min(1).max(365),
  avisar_cada_sello: z.boolean(),
  regalo_cumple: z.string().trim().max(80).nullable().transform((v) => v || null),
}).partial();

const esquemaManual = z.object({
  mensaje: z.string().trim().min(1).max(160),
  id_tarjeta: z.string().optional(),
  segmento: z.enum(['se_van', 'fieles', 'todos', 'premio_listo', 'cerca']).optional(),
}).refine((v) => Boolean(v.id_tarjeta) !== Boolean(v.segmento), 'Indica un cliente o un segmento, no ambos');

const hoyLocal = async () => (await pool.query(
  `SELECT to_char(now() AT TIME ZONE zona_horaria, 'YYYY-MM-DD') AS dia FROM negocios WHERE id = negocio_activo()`,
)).rows[0].dia as string;

async function crearOferta(datos: z.infer<typeof esquemaOferta>) {
  const { rows } = await pool.query(
    `INSERT INTO ofertas (negocio_id, fecha, titulo, producto, para) VALUES (negocio_activo(), $1, $2, $3, $4) RETURNING id, fecha, titulo, producto, para`,
    [datos.fecha ?? (await hoyLocal()), datos.titulo, datos.producto, datos.para],
  );
  return rows[0];
}

/** Avisos manuales: son publicidad, así que al despachar se revisan permiso, grupo de control y tope. */
async function avisoManual(datos: z.infer<typeof esquemaManual>): Promise<number> {
  const { rows } = datos.id_tarjeta
    ? await pool.query('SELECT id, negocio_id FROM clientes WHERE codigo = $1 AND acepto_datos_en IS NOT NULL', [datos.id_tarjeta])
    : await pool.query(
      `SELECT c.id, c.negocio_id FROM clientes c LEFT JOIN costumbres k ON k.cliente_id = c.id WHERE c.acepto_datos_en IS NOT NULL
         AND ($1 = 'todos' OR ($1 = 'fieles' AND k.fiel) OR ($1 = 'se_van' AND k.se_va)
           OR ($1 = 'premio_listo' AND EXISTS (SELECT 1 FROM premios p WHERE p.cliente_id = c.id AND p.estado = 'disponible'))
           -- A un paso: le faltan 1 o 2 sellos en un programa activo.
           OR ($1 = 'cerca' AND EXISTS (SELECT 1 FROM movimientos_sellos m JOIN programas g ON g.id = m.programa_id AND g.activo
                WHERE m.cliente_id = c.id GROUP BY m.programa_id, g.meta HAVING g.meta - SUM(m.delta) BETWEEN 1 AND 2)))`,
      [datos.segmento],
    );
  const clave = `manual:${Date.now()}`;
  let encolados = 0;
  for (const c of rows) {
    if (await encolar({ negocioId: c.negocio_id, clienteId: c.id, tipo: 'manual', mensaje: datos.mensaje, clave })) encolados += 1;
  }
  return encolados;
}

const configuracionActual = async () => (await pool.query(
  'SELECT fiel_visitas, fiel_dias, avisar_cada_sello, regalo_cumple FROM negocios WHERE id = negocio_activo()',
)).rows[0];

async function guardarConfiguracion(datos: z.infer<typeof esquemaConfiguracion>) {
  await pool.query(
    `UPDATE negocios SET fiel_visitas = COALESCE($1, fiel_visitas), fiel_dias = COALESCE($2, fiel_dias),
       avisar_cada_sello = COALESCE($3, avisar_cada_sello), regalo_cumple = CASE WHEN $4 THEN $5 ELSE regalo_cumple END
     WHERE id = negocio_activo()`,
    [datos.fiel_visitas ?? null, datos.fiel_dias ?? null, datos.avisar_cada_sello ?? null, 'regalo_cumple' in datos, datos.regalo_cumple ?? null],
  );
}

/** Reemplaza todas las ubicaciones de una vez. El candado sobre el negocio evita que dos envíos se mezclen. */
async function guardarUbicaciones(lista: z.infer<typeof esquemaUbicaciones>) {
  await enTransaccion(async (tx) => {
    await tx.query('UPDATE negocios SET ubicaciones_cambiadas_en = now() WHERE id = negocio_activo()');
    await tx.query('DELETE FROM ubicaciones WHERE negocio_id = negocio_activo()');
    for (const u of lista) {
      await tx.query('INSERT INTO ubicaciones (negocio_id, nombre, latitud, longitud) VALUES (negocio_activo(), $1, $2, $3)', [u.nombre, u.latitud, u.longitud]);
    }
  });
}

export function montarAvisos(app: Express, conLlave: RequestHandler, conSesion: RequestHandler): void {
  // API para el sistema de ventas
  app.get('/v1/dashboard', conLlave, async (_req, res) => { res.json(await datosDashboard()); });

  app.get('/v1/ofertas', conLlave, async (req, res) => {
    const dia = z.iso.date().optional().parse(req.query.fecha) ?? (await hoyLocal());
    res.json((await pool.query('SELECT id, fecha, titulo, producto, para FROM ofertas WHERE fecha = $1 AND activa ORDER BY creado_en', [dia])).rows);
  });
  app.post('/v1/ofertas', conLlave, async (req, res) => { res.status(201).json(await crearOferta(esquemaOferta.parse(req.body))); });
  app.delete('/v1/ofertas/:id', conLlave, async (req, res) => {
    const { rowCount } = await pool.query('UPDATE ofertas SET activa = false WHERE id = $1', [req.params.id]);
    res.status(rowCount ? 204 : 404).end();
  });

  app.put('/v1/ubicaciones', conLlave, async (req, res) => {
    const lista = esquemaUbicaciones.parse(req.body);
    await guardarUbicaciones(lista);
    res.json(lista);
  });

  app.get('/v1/configuracion', conLlave, async (_req, res) => { res.json(await configuracionActual()); });
  app.patch('/v1/configuracion', conLlave, async (req, res) => {
    await guardarConfiguracion(esquemaConfiguracion.parse(req.body));
    res.json(await configuracionActual());
  });

  app.post('/v1/avisos', conLlave, async (req, res) => { res.status(202).json({ encolados: await avisoManual(esquemaManual.parse(req.body)) }); });

  // Panel
  app.get('/panel/:slug', conSesion, async (req, res) => {
    const n = res.locals.negocio;
    const periodo: Periodo = (PERIODOS as string[]).includes(String(req.query.periodo)) ? req.query.periodo as Periodo : '7';
    const grupo = String(req.query.enviado ?? '');
    const enviado = grupo in MENSAJES_INICIO ? { grupo: grupo as GrupoInicio, n: Math.max(0, Number(req.query.n) || 0) } : undefined;
    const zona = (await pool.query('SELECT zona_horaria FROM negocios WHERE id = negocio_activo()')).rows[0]?.zona_horaria;
    const ahora = new Date();
    res.send(pagina('Inicio', vistaDashboard(n.slug, await datosDashboard(ahora, periodo), { nombre: res.locals.usuario?.nombre, ahora, zona, enviado }), { nav: navPanel(n.slug, n.nombre) }));
  });

  // Los botones del Inicio: un aviso al grupo, con un texto fijo. Vuelve al Inicio con cuántos salieron.
  app.post('/panel/:slug/inicio/aviso', conSesion, async (req, res) => {
    const n = res.locals.negocio;
    const grupo = String(req.body?.grupo ?? '');
    if (!(grupo in MENSAJES_INICIO)) { res.status(400).send('Grupo desconocido'); return; }
    const g = grupo as GrupoInicio;
    const enviados = await avisoManual({ segmento: g, mensaje: MENSAJES_INICIO[g] });
    res.redirect(303, `/panel/${encodeURIComponent(n.slug)}?enviado=${g}&n=${enviados}`);
  });

  const vistaAvisos = async (res: Response, o: { semana?: number; nueva?: string; aviso?: string; error?: string; abrirReglas?: boolean } = {}) => {
    const n = res.locals.negocio;
    const [semana, config, ubicaciones, recientes] = await Promise.all([
      datosSemana(o.semana ?? 0),
      configuracionActual(),
      pool.query('SELECT nombre, latitud::float, longitud::float FROM ubicaciones ORDER BY creado_en').then((r) => r.rows),
      pool.query(
        `SELECT a.creado_en, c.nombre, a.tipo, a.mensaje, a.estado, a.motivo_omision FROM avisos a JOIN clientes c ON c.id = a.cliente_id
         ORDER BY a.creado_en DESC LIMIT 30`).then((r) => r.rows),
    ]);
    // Solo se programa desde hoy en adelante, dentro de las semanas que se pueden mirar.
    const nueva = o.nueva && o.nueva >= semana.hoy && semana.dias.some((d) => d.fecha === o.nueva) ? o.nueva : undefined;
    res.send(pagina('Avisos', vistaAvisosSemana(n.slug, semana, { config, ubicaciones, recientes }, { ...o, nueva }), { nav: navPanel(n.slug, n.nombre) }));
  };
  const LISTO_AVISOS: Record<string, string> = { oferta: 'Oferta programada. Suena ese día a la hora en que suele venir cada cliente.', quitada: 'Oferta quitada.' };
  const semanaDe = (v: unknown) => Math.max(-SEMANAS_ATRAS, Math.min(SEMANAS_ADELANTE, Math.trunc(Number(v)) || 0));

  app.get('/panel/:slug/avisos', conSesion, async (req, res) => {
    await vistaAvisos(res, { semana: semanaDe(req.query.semana), nueva: typeof req.query.nueva === 'string' ? req.query.nueva : undefined, aviso: LISTO_AVISOS[String(req.query.listo ?? '')] });
  });
  app.post('/panel/:slug/avisos/oferta', conSesion, async (req, res) => {
    const semana = semanaDe(req.body.semana);
    const datos = esquemaOferta.safeParse(req.body);
    const hoy = await hoyLocal();
    // Desde el panel no se programa hacia atrás ni más allá de las semanas que se pueden mirar.
    const limite = new Date(Date.parse(`${hoy}T12:00:00Z`) + (SEMANAS_ADELANTE * 7 + 6) * 86_400_000).toISOString().slice(0, 10);
    if (!datos.success || (datos.data.fecha && (datos.data.fecha < hoy || datos.data.fecha > limite))) {
      res.status(400); await vistaAvisos(res, { semana, nueva: datos.success ? datos.data.fecha : undefined, error: 'Revisa el texto y el día de la oferta. Se programa desde hoy en adelante.' }); return;
    }
    await crearOferta(datos.data);
    res.redirect(303, `/panel/${encodeURIComponent(res.locals.negocio.slug)}/avisos?semana=${semana}&listo=oferta`);
  });
  app.post('/panel/:slug/avisos/oferta/:id/quitar', conSesion, async (req, res) => {
    const semana = semanaDe(req.body.semana);
    // Lo que ya pasó queda: es la historia de lo que se mandó.
    const { rowCount } = await pool.query(
      `UPDATE ofertas SET activa = false WHERE id = $1 AND activa AND fecha >= (now() AT TIME ZONE (SELECT zona_horaria FROM negocios WHERE id = negocio_activo()))::date`,
      [req.params.id],
    ).catch((error) => { if (error?.code === '22P02') return { rowCount: 0 }; throw error; });
    if (!rowCount) { res.status(404); await vistaAvisos(res, { semana, error: 'Esa oferta ya no está o ya pasó.' }); return; }
    res.redirect(303, `/panel/${encodeURIComponent(res.locals.negocio.slug)}/avisos?semana=${semana}&listo=quitada`);
  });
  app.post('/panel/:slug/avisos/configuracion', conSesion, async (req, res) => {
    const datos = esquemaConfiguracion.safeParse({ ...req.body, avisar_cada_sello: req.body.avisar_cada_sello === 'si' });
    if (!datos.success) { res.status(400); await vistaAvisos(res, { abrirReglas: true, error: 'Revisa las reglas: visitas de 1 a 60 y días de 1 a 365.' }); return; }
    await guardarConfiguracion(datos.data);
    await vistaAvisos(res, { abrirReglas: true, aviso: 'Reglas guardadas.' });
  });
  app.post('/panel/:slug/avisos/ubicacion', conSesion, async (req, res) => {
    const actuales = (await pool.query('SELECT nombre, latitud::float, longitud::float FROM ubicaciones ORDER BY creado_en')).rows;
    const lista = esquemaUbicaciones.safeParse([...actuales, req.body]);
    if (!lista.success) { res.status(400); await vistaAvisos(res, { abrirReglas: true, error: 'Revisa las coordenadas. El máximo es 10 locales.' }); return; }
    await guardarUbicaciones(lista.data);
    await vistaAvisos(res, { abrirReglas: true, aviso: 'Ubicación agregada.' });
  });
  app.post('/panel/:slug/avisos/manual', conSesion, async (req, res) => {
    const datos = esquemaManual.safeParse(req.body);
    if (!datos.success) { res.status(400); await vistaAvisos(res, { error: 'Revisa el mensaje.' }); return; }
    const n = await avisoManual(datos.data);
    await vistaAvisos(res, n ? { aviso: 'Aviso en camino. Si ya recibió 2 esta semana, no se manda.' } : { error: 'No se encontró ese cliente.' });
  });
}
