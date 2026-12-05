import { randomBytes } from 'node:crypto';
import type { Express, NextFunction, Request, RequestHandler, Response } from 'express';
import { z } from 'zod';
import { comoSistema, pool } from './db.js';
import { hashClave, hashLlave, nuevaLlave } from './seguridad.js';
import { crearEnlace, type Usuario } from './usuarios.js';
import { montarEntrar } from './entrar.js';
import { e, navPanel, pagina, tabla } from './vistas.js';
import { datosAjustes, vistaAjustes as vistaAjustesA, type OpcionesAjustes } from './ajustes.js';

const TIPOS = ['generica', 'fudo', 'toteat'] as const;
const COLOR = /^#[0-9a-fA-F]{6}$/;

const base = () => process.env.BASE_URL ?? '';
const slugDe = (nombre: string) =>
  nombre.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'negocio';

interface NuevoNegocio { nombre: string; correo: string | null; claveHash: string | null; color?: string; integradorId?: string; externoId?: string }

/** Crea el negocio buscando un slug libre. Devuelve null si el correo o el id externo ya existen. */
export async function crearNegocio(datos: NuevoNegocio): Promise<{ id: string; slug: string } | null> {
  const raiz = slugDe(datos.nombre);
  for (let intento = 0; intento < 6; intento++) {
    const slug = intento === 0 ? raiz : `${raiz}-${randomBytes(2).toString('hex')}`;
    try {
      const { rows } = await pool.query(
        `INSERT INTO negocios (slug, nombre, color, clave_panel, correo, integrador_id, externo_id)
         VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id, slug`,
        [slug, datos.nombre, datos.color ?? '#1f2937', datos.claveHash, datos.correo, datos.integradorId ?? null, datos.externoId ?? null],
      );
      return rows[0];
    } catch (error: any) {
      if (error.code !== '23505') throw error;
      if (error.constraint !== 'negocios_slug_key') return null;
    }
  }
  throw new Error('No se encontró un slug libre');
}

async function crearConexion(negocioId: string, tipo: string, nombre: string): Promise<string> {
  const llave = nuevaLlave();
  await pool.query(
    'INSERT INTO conexiones (negocio_id, tipo, nombre, llave_hash, prefijo) VALUES ($1,$2,$3,$4,$5)',
    [negocioId, tipo, nombre, hashLlave(llave), llave.slice(0, 10)],
  );
  return llave;
}

const esquemaPrograma = z.object({
  nombre: z.string().trim().min(1).max(40),
  premio: z.string().trim().min(1).max(80),
  meta: z.coerce.number().int().min(1).max(50),
  modo: z.enum(['por_compra', 'por_unidad']),
  categoria: z.string().trim().max(60).transform((v) => v || null),
  canal: z.string().trim().max(60).transform((v) => v || null),
  monto_minimo: z.coerce.number().int().min(0).default(0),
  sellos_iniciales: z.coerce.number().int().min(0).max(49).default(0),
  vigencia_sellos_dias: z.coerce.number().int().min(1).max(3650).default(180),
  vigencia_premio_dias: z.coerce.number().int().min(1).max(3650).default(30),
});

const esquemaPersona = z.object({
  externo_id: z.string().trim().min(1).max(100),
  nombre: z.string().trim().min(1).max(80),
  rol: z.enum(['dueno', 'cajero']).default('cajero'),
});

const esquemaNegocio = z.object({
  externo_id: z.string().trim().min(1).max(100),
  nombre: z.string().trim().min(1).max(80),
  color: z.string().regex(COLOR).optional(),
  tipo_conexion: z.enum(TIPOS).default('generica'),
});

export function montarPlataforma(app: Express, conSesion: RequestHandler): void {
  montarEntrar(app, conSesion, crearNegocio);

  // Ajustes del negocio
  const vistaAjustes = async (n: any, o: OpcionesAjustes = {}) =>
    pagina('Ajustes', vistaAjustesA(n, await datosAjustes(n.id), o), { nav: navPanel(n.slug, n.nombre, 'dueno') });
  const LISTO: Record<string, string> = {
    nombre: 'Nombre guardado. Ya sale así en la tarjeta de tus clientes.',
    programa: 'Programa agregado. Desde la próxima compra suma sellos.',
    editado: 'Cambios guardados. Valen desde la próxima compra.',
    estado: 'Listo.',
    revocada: 'Llave revocada. Ese sistema ya no puede mandar ventas.',
  };
  // Después de guardar se vuelve por GET: recargar no repite nada.
  const volver = (res: Response, n: any, listo: string, ancla = '') => res.redirect(303, `/panel/${encodeURIComponent(n.slug)}/ajustes?listo=${listo}${ancla}`);

  app.get('/panel/:slug/ajustes', conSesion, async (req, res) => {
    res.send(await vistaAjustes(res.locals.negocio, {
      ok: LISTO[String(req.query.listo ?? '')],
      editar: typeof req.query.editar === 'string' ? req.query.editar : undefined,
      nuevo: req.query.nuevo === '1',
    }));
  });

  app.post('/panel/:slug/ajustes/marca', conSesion, async (req, res) => {
    const n = res.locals.negocio;
    const nombre = String(req.body.nombre ?? '').trim().slice(0, 80);
    // El color se elige en Tu tarjeta; si llega uno, tiene que ser un color de verdad.
    const color = req.body.color === undefined ? n.color : String(req.body.color);
    if (!nombre || !COLOR.test(color)) { res.status(400).send(await vistaAjustes(n, { error: 'Revisa el nombre y el color.' })); return; }
    // El nombre sale en la tarjeta: si cambia, se reparte a los teléfonos.
    await pool.query(
      'UPDATE negocios SET nombre = $1, color = $2, tarjeta_disenada_en = CASE WHEN nombre <> $1 OR color <> $2 THEN now() ELSE tarjeta_disenada_en END WHERE id = $3',
      [nombre, color, n.id]);
    volver(res, n, 'nombre', '#local');
  });

  const ERROR_PROGRAMA = 'Revisa los datos del programa. La meta va de 1 a 50 sellos.';
  app.post('/panel/:slug/ajustes/programa', conSesion, async (req, res) => {
    const n = res.locals.negocio;
    const datos = esquemaPrograma.safeParse(req.body);
    if (!datos.success) { res.status(400).send(await vistaAjustes(n, { error: ERROR_PROGRAMA, nuevo: true })); return; }
    const p = datos.data;
    await pool.query(
      'INSERT INTO programas (negocio_id, nombre, premio, meta, modo, categoria, canal, monto_minimo, sellos_iniciales, vigencia_sellos_dias, vigencia_premio_dias) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)',
      [n.id, p.nombre, p.premio, p.meta, p.modo, p.categoria, p.canal, p.monto_minimo, p.sellos_iniciales, p.vigencia_sellos_dias, p.vigencia_premio_dias],
    );
    volver(res, n, 'programa', '#programas');
  });

  // Editar un programa: vale desde la próxima compra; los sellos y premios que ya existen no se tocan.
  app.post('/panel/:slug/ajustes/programa/:id', conSesion, async (req, res) => {
    const n = res.locals.negocio;
    const id = String(req.params.id);
    const datos = esquemaPrograma.safeParse(req.body);
    if (!datos.success) { res.status(400).send(await vistaAjustes(n, { error: ERROR_PROGRAMA, editar: id })); return; }
    const p = datos.data;
    const { rowCount } = await pool.query(
      `UPDATE programas SET nombre = $3, premio = $4, meta = $5, modo = $6, categoria = $7, canal = $8, monto_minimo = $9,
         sellos_iniciales = $10, vigencia_sellos_dias = $11, vigencia_premio_dias = $12 WHERE id = $1 AND negocio_id = $2`,
      [id, n.id, p.nombre, p.premio, p.meta, p.modo, p.categoria, p.canal, p.monto_minimo, p.sellos_iniciales, p.vigencia_sellos_dias, p.vigencia_premio_dias],
    ).catch((error) => { if (error?.code === '22P02') return { rowCount: 0 }; throw error; });
    if (!rowCount) { res.status(404).send(await vistaAjustes(n, { error: 'Ese programa ya no está.' })); return; }
    // El nombre del premio y la meta salen en la tarjeta: que se reparta a los teléfonos.
    await pool.query('UPDATE negocios SET tarjeta_disenada_en = now() WHERE id = $1', [n.id]);
    volver(res, n, 'editado', '#programas');
  });

  app.post('/panel/:slug/ajustes/programa-estado', conSesion, async (req, res) => {
    const n = res.locals.negocio;
    await pool.query('UPDATE programas SET activo = NOT activo WHERE id = $1 AND negocio_id = $2', [String(req.body.id), n.id])
      .catch((error) => { if (error?.code !== '22P02') throw error; });
    volver(res, n, 'estado', '#programas');
  });

  app.post('/panel/:slug/ajustes/conexion', conSesion, async (req, res) => {
    const n = res.locals.negocio;
    const tipo = String(req.body.tipo);
    const nombre = String(req.body.nombre ?? '').trim().slice(0, 60);
    if (!nombre || !TIPOS.includes(tipo as any)) { res.status(400).send(await vistaAjustes(n, { error: 'Revisa el nombre y el sistema.' })); return; }
    // La llave se muestra una sola vez: esta respuesta no se redirige.
    res.send(await vistaAjustes(n, { llave: await crearConexion(n.id, tipo, nombre) }));
  });

  app.post('/panel/:slug/ajustes/conexion-revocar', conSesion, async (req, res) => {
    const n = res.locals.negocio;
    await pool.query('UPDATE conexiones SET activa = false WHERE id = $1 AND negocio_id = $2', [String(req.body.id), n.id])
      .catch((error) => { if (error?.code !== '22P02') throw error; });
    volver(res, n, 'revocada', '#conexiones');
  });

  // API de integradores: un software de ventas crea un negocio por cada cliente suyo
  const conIntegrador = async (req: Request, res: Response, next: NextFunction) => {
    const llave = req.header('x-integrador-key');
    const { rows } = llave ? await comoSistema(() => pool.query('SELECT id FROM integradores WHERE llave_hash = $1 AND activo', [hashLlave(llave)])) : { rows: [] as any[] };
    if (!rows[0]) { res.status(401).json({ error: 'Llave de integrador inválida' }); return; }
    res.locals.integradorId = rows[0].id;
    comoSistema(() => next());
  };
  const negocioDelIntegrador = async (integradorId: string, externoId: string) =>
    (await pool.query('SELECT * FROM negocios WHERE integrador_id = $1 AND externo_id = $2', [integradorId, externoId])).rows[0];
  const enlaces = (slug: string) => ({ slug });

  app.post('/v1/integrador/negocios', conIntegrador, async (req, res) => {
    const datos = esquemaNegocio.parse(req.body);
    const integradorId: string = res.locals.integradorId;
    const creado = await crearNegocio({
      nombre: datos.nombre, correo: null, color: datos.color,
      claveHash: hashClave(randomBytes(32).toString('hex')), integradorId, externoId: datos.externo_id,
    });
    if (!creado) {
      const existente = await negocioDelIntegrador(integradorId, datos.externo_id);
      res.status(200).json({ ...enlaces(existente.slug), creado: false });
      return;
    }
    const llave = await crearConexion(creado.id, datos.tipo_conexion, `Integración ${datos.tipo_conexion}`);
    res.status(201).json({ ...enlaces(creado.slug), creado: true, llave });
  });

  app.post('/v1/integrador/negocios/:externo/llaves', conIntegrador, async (req, res) => {
    const negocio = await negocioDelIntegrador(res.locals.integradorId, String(req.params.externo));
    if (!negocio) { res.status(404).json({ error: 'Negocio no encontrado' }); return; }
    const tipo = z.enum(TIPOS).default('generica').parse(req.body?.tipo_conexion);
    res.status(201).json({ llave: await crearConexion(negocio.id, tipo, `Integración ${tipo}`) });
  });

  // Enlace de un solo uso, 5 minutos, para abrir el panel desde el sistema del local sin otra clave.
  // Dice quién entra: la persona del sistema del integrador queda como usuario con su rol.
  app.post('/v1/integrador/negocios/:externo/acceso', conIntegrador, async (req, res) => {
    const negocio = await negocioDelIntegrador(res.locals.integradorId, String(req.params.externo));
    if (!negocio) { res.status(404).json({ error: 'Negocio no encontrado' }); return; }
    const persona = esquemaPersona.parse(req.body?.usuario ?? { externo_id: '__integrador__', nombre: 'Equipo', rol: 'dueno' });
    const { rows } = await pool.query<Usuario>(
      `INSERT INTO usuarios (negocio_id, nombre, rol, externo_id) VALUES ($1,$2,$3,$4)
       ON CONFLICT (negocio_id, externo_id) WHERE externo_id IS NOT NULL DO UPDATE SET nombre = EXCLUDED.nombre, rol = EXCLUDED.rol
       RETURNING *`,
      [negocio.id, persona.nombre, persona.rol, persona.externo_id]);
    const usuario = rows[0]!;
    if (!usuario.activo) { res.status(403).json({ error: 'El dueño le quitó el acceso a esta persona' }); return; }
    const token = await crearEnlace(usuario, 'acceso');
    res.json({ url: `${base()}/panel/${negocio.slug}/acceso?t=${encodeURIComponent(token)}`, vence_en_segundos: 300 });
  });

  app.get('/docs', (_req, res) => {
    const bloque = (t: string) => `<pre style="overflow-x:auto"><code>${e(t)}</code></pre>`;
    res.send(pagina('Integración', `<h1>Cómo integrarlo</h1><p class="suave">Tres pasos para conectar un sistema de ventas.</p>
    <div class="caja"><h2>1. Obtén una llave</h2><p>Un negocio la crea en Ajustes. Un software con muchos clientes pide una llave de integrador y crea un negocio por cliente:</p>${bloque(`POST /v1/integrador/negocios
x-integrador-key: int_...

{ "externo_id": "id-en-tu-sistema", "nombre": "Mi Local", "tipo_conexion": "generica" }

201 { "slug": "mi-local", "creado": true, "llave": "fid_..." }`)}<p>Repetir la llamada no duplica el negocio y no devuelve otra llave. Para una llave nueva: <code>POST /v1/integrador/negocios/{externo_id}/llaves</code>. Para abrir el panel desde tu sistema: <code>POST /v1/integrador/negocios/{externo_id}/acceso</code> con <code>{ "usuario": { "externo_id": "id-de-la-persona", "nombre": "Camila", "rol": "cajero" } }</code>. Entrega un enlace de un solo uso que dura 5 minutos. El cajero solo ve la caja; el dueño ve todo.</p></div>
    <div class="caja"><h2>2. Inscribe y busca clientes</h2>${bloque(`POST /v1/clientes
x-api-key: fid_...

{ "nombre": "Ana", "telefono": "+56911111111", "correo": "ana@correo.cl" }

GET /v1/clientes?id=482135      (o ?telefono=+56911111111)`)}<p>Para canjear: <code>POST /v1/premios/{id}/canje</code> con <code>{ "clave": "1234" }</code>. La clave solo aparece en la tarjeta del cliente.</p></div>
    <div class="caja"><h2>3. Manda cada venta</h2>${bloque(`POST /v1/ventas
x-api-key: fid_...

{
  "externo_id": "boleta-123",
  "fecha": "2026-11-10T12:00:00-03:00",
  "total": 3200,
  "canal": "salon",
  "medio_pago": "debito",
  "local": "Centro",
  "codigo_cliente": "482135",
  "items": [{ "sku": "L1", "nombre": "Latte", "categoria": "Cafeteria",
              "cantidad": 1, "precio_unitario": 3200, "total": 3200 }]
}`)}<p>Reenviar la misma venta no suma de nuevo, así que puedes reintentar sin riesgo. Para anularla, reenvíala con <code>"anulada": true</code>. Si no tienes el ID al cobrar, omite <code>codigo_cliente</code> y se liga después desde la pantalla Caja.</p></div>`));
  });
}
