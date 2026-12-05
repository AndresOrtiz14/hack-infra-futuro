// "Tu tarjeta": el local personaliza la tarjeta de sus clientes y la ve al tiro.
// Diseño aprobado en el lienzo "LoyalGrowth · entrar": mesa "Hazla tuya" y página "Tu tarjeta · B" (toca la tarjeta).
import express, { type Express, type RequestHandler } from 'express';
import { z } from 'zod';
import { comoSistema, pool } from './db.js';
import {
  CABECERAS, CODIGOS, FONDOS, LETRAS, MOVIMIENTOS, RELLENOS, cabeceraSvg, letraDe, CABECERA, ESTILOS, ICONOS, franjaSvg, logoSvg, tarjetaHtml, tarjetaWalletHtml,
  type Diseno, type Momento,
} from './marca/diseno.js';
import { VISTAS, paginaEditorTarjeta, reversoHtml, variablesPaleta } from './marca/editor-tarjeta.js';
import { paginaPanel } from './marca/panel.js';
import { e } from './vistas.js';
import { disenoDeFila, disenoDelNegocio, logoDelNegocio } from './wallet/diseno.js';
import { imagenLegible, png } from './wallet/imagenes.js';


type Vista = keyof typeof VISTAS;

const opcional = (max: number) => z.string().trim().max(max).transform((v) => v.replace(/\r\n?/g, '\n') || null);
const esquema = z.object({
  nombre: opcional(24),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  icono: z.enum(Object.keys(ICONOS) as [keyof typeof ICONOS]),
  estilo: z.enum(Object.keys(ESTILOS) as [keyof typeof ESTILOS]),
  codigo: z.enum(Object.keys(CODIGOS) as [keyof typeof CODIGOS]),
  datos: opcional(150),
  cabecera: z.enum(Object.keys(CABECERAS) as [keyof typeof CABECERAS]),
  letra: z.string().refine((v) => v in LETRAS),
  // Las casillas sin marcar no llegan: ausente es no.
  negrita: z.string().optional().transform((v) => v === 'si'),
  mayusculas: z.string().optional().transform((v) => v === 'si'),
  // El encuadre del logo: vacío es "el logo entero"; el centro va de 0 a 1.
  logo_zoom: z.union([z.literal(''), z.coerce.number().min(0.05).max(4)]).optional().transform((v) => (v === '' || v === undefined ? null : v)),
  logo_x: z.coerce.number().min(0).max(1).default(0.5),
  logo_y: z.coerce.number().min(0).max(1).default(0.5),
  logo_relleno: z.enum(Object.keys(RELLENOS) as [keyof typeof RELLENOS]).default('blanco'),
  fondo: z.enum(Object.keys(FONDOS) as [keyof typeof FONDOS]).default('aurora'),
  movimiento: z.enum(Object.keys(MOVIMIENTOS) as [keyof typeof MOVIMIENTOS]).default('suave'),
  brillo: z.string().optional().transform((v) => v === 'si'),
});
type Elegido = z.infer<typeof esquema>;
const usuarioDe = (res: express.Response) => ({ nombre: String(res.locals.usuario?.nombre ?? 'Tú'), rol: (res.locals.usuario?.rol ?? 'dueno') as 'dueno' | 'cajero' });

/** El primer programa activo: de ahí salen la meta y el premio que se ven en la vista previa. */
async function programaDe(negocioId: string) {
  const { rows } = await pool.query(
    'SELECT premio, meta, modo, sellos_iniciales, vigencia_premio_dias, vigencia_sellos_dias FROM programas WHERE negocio_id = $1 AND activo ORDER BY creado_en LIMIT 1', [negocioId]);
  return rows[0] ?? { premio: 'Tu premio', meta: 8, modo: 'por_compra', sellos_iniciales: 0, vigencia_premio_dias: 30, vigencia_sellos_dias: 180, ejemplo: true };
}

function momentoDeVista(vista: Vista, programa: Awaited<ReturnType<typeof programaDe>>): Momento {
  const meta = Number(programa.meta);
  if (vista === 'premio') return { tipo: 'premio', premio: programa.premio, clave: '4271', vence: new Date(Date.now() + programa.vigencia_premio_dias * 86_400_000) };
  if (vista === 'falta') return { tipo: 'sellos', llenos: meta - 1, meta, premio: programa.premio };
  return { tipo: 'sellos', llenos: Math.min(Math.max(Number(programa.sellos_iniciales), Math.min(3, meta - 2), 0), meta), meta, premio: programa.premio };
}

/** La vista previa: la tarjeta de la web, o cómo queda en Apple o Google (ahí la aurora va quieta y el código lo dibuja la wallet). */
export const CANALES = { web: 'Web', apple: 'Apple', google: 'Google' } as const;
type Canal = keyof typeof CANALES;
function vistaPrevia(d: Diseno, vista: Vista, programa: Awaited<ReturnType<typeof programaDe>>, animar = false, canal: Canal = 'web'): string {
  const o = { cliente: 'Ana Pérez', codigo: '482913', momento: momentoDeVista(vista, programa), animar };
  return canal === 'web' ? tarjetaHtml(d, o) : tarjetaWalletHtml(d, o, canal);
}

const elegidoDe = (n: any): Elegido => ({
  nombre: n.tarjeta_nombre, color: n.color, icono: n.sello_icono, estilo: n.sello_estilo, codigo: n.codigo_tipo, datos: n.datos_local,
  cabecera: n.tarjeta_cabecera, letra: n.tarjeta_letra, negrita: n.tarjeta_negrita, mayusculas: n.tarjeta_mayusculas,
  logo_zoom: n.logo_zoom, logo_x: n.logo_x, logo_y: n.logo_y, logo_relleno: n.logo_relleno,
  movimiento: n.tarjeta_movimiento ?? 'suave', brillo: n.tarjeta_brillo ?? true, fondo: n.franja_fondo === 'liso' ? 'liso' : 'aurora',
});
const disenoDe = (n: any, elegido: Elegido, logo: string | null): Diseno => disenoDeFila({
  nombre: n.nombre, tarjeta_nombre: elegido.nombre, color: elegido.color, sello_icono: elegido.icono, sello_estilo: elegido.estilo,
  codigo_tipo: elegido.codigo, datos_local: elegido.datos,
  tarjeta_cabecera: elegido.cabecera, tarjeta_letra: elegido.letra, tarjeta_negrita: elegido.negrita, tarjeta_mayusculas: elegido.mayusculas,
  logo_zoom: elegido.logo_zoom, logo_x: elegido.logo_x, logo_y: elegido.logo_y, logo_relleno: elegido.logo_relleno,
  tarjeta_movimiento: elegido.movimiento, tarjeta_brillo: elegido.brillo, franja_fondo: elegido.fondo,
}, logo);

async function paginaEditor(n: any, usuario: { nombre: string; rol: 'dueno' | 'cajero' }, o: { elegido?: Elegido; aviso?: string; error?: string; guardado?: boolean } = {}): Promise<string> {
  const elegido = o.elegido ?? elegidoDe(n);
  const logo = await logoDelNegocio(n.id);
  const d = disenoDe(n, elegido, logo);
  const programa = await programaDe(n.id);
  const { cuerpo, cabeza } = paginaEditorTarjeta({
    ruta: `/panel/${e(n.slug)}/tarjeta`, local: n.nombre, elegido, d, logo, programa,
    carta: vistaPrevia(d, 'juntando', programa), aviso: o.aviso, error: o.error, guardado: o.guardado,
  });
  return paginaPanel({ titulo: 'Tu tarjeta', negocio: n, usuario, activo: 'tarjeta', logo: logoSvg(d, 64), cabeza, cuerpo });
}

const esPng = (b: Buffer) => b.length > 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
const esJpeg = (b: Buffer) => b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;

export function montarPersonalizar(app: Express, conSesion: RequestHandler): void {
  app.get('/panel/:slug/tarjeta', conSesion, async (req, res) => {
    const listo = req.query.listo === '1';
    const aviso = listo ? 'Listo. Tu tarjeta nueva llega a los teléfonos en unos minutos.' : req.query.descartado === '1' ? 'Volviste a lo guardado.' : undefined;
    res.send(await paginaEditor(res.locals.negocio, usuarioDe(res), { aviso, guardado: listo }));
  });

  app.post('/panel/:slug/tarjeta', conSesion, async (req, res) => {
    const n = res.locals.negocio;
    const datos = esquema.safeParse(req.body);
    if (!datos.success) {
      res.status(400).send(await paginaEditor(n, usuarioDe(res), { error: 'Revisa lo marcado: el nombre va hasta 24 letras y tus datos hasta 150.' }));
      return;
    }
    const x = datos.data;
    await pool.query(
      `UPDATE negocios SET tarjeta_nombre = $1, color = $2, sello_icono = $3, sello_estilo = $4, tarjeta_movimiento = $5, codigo_tipo = $6, datos_local = $7,
         tarjeta_cabecera = $9, tarjeta_letra = $10, tarjeta_negrita = $11, tarjeta_mayusculas = $12,
         logo_zoom = $13, logo_x = $14, logo_y = $15, logo_relleno = $16, tarjeta_brillo = $17, franja_fondo = $18, tarjeta_disenada_en = now()
       WHERE id = $8`,
      [x.nombre, x.color.toUpperCase(), x.icono, x.estilo, x.movimiento, x.codigo, x.datos, n.id, x.cabecera, x.letra, x.negrita, x.mayusculas, x.logo_zoom, x.logo_x, x.logo_y, x.logo_relleno, x.brillo, x.fondo]);
    res.redirect(303, `/panel/${n.slug}/tarjeta?listo=1`);
  });

  // La vista previa se arma en el servidor: es el mismo dibujo que llega a la wallet.
  app.post('/panel/:slug/tarjeta/vista', conSesion, async (req, res) => {
    const n = res.locals.negocio;
    const datos = esquema.safeParse(req.body);
    const elegido = datos.success ? datos.data : elegidoDe(n);
    const vista = (req.body.vista in VISTAS ? req.body.vista : 'juntando') as Vista;
    const canal = (req.body.canal in CANALES ? req.body.canal : 'web') as Canal;
    const d = disenoDe(n, elegido, await logoDelNegocio(n.id));
    const programa = await programaDe(n.id);
    res.json({ carta: vistaPrevia(d, vista, programa, req.body.animar === '1', canal), reverso: reversoHtml(d, programa), paleta: variablesPaleta(elegido.color, elegido.fondo === 'liso') });
  });

  // La imagen tal como se subió, para encuadrarla en el editor.
  app.get('/panel/:slug/tarjeta/logo.img', conSesion, async (_req, res) => {
    const { rows } = await pool.query('SELECT imagen, tipo FROM logos_negocio WHERE negocio_id = $1', [res.locals.negocio.id]);
    if (!rows[0]) { res.status(404).end(); return; }
    res.type(rows[0].tipo).setHeader('Cache-Control', 'no-store');
    res.send(rows[0].imagen);
  });

  app.post('/panel/:slug/tarjeta/logo', conSesion, express.raw({ type: ['image/png', 'image/jpeg'], limit: '1mb' }), async (req, res) => {
    const n = res.locals.negocio;
    const imagen = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    const tipo = esPng(imagen) ? 'image/png' : esJpeg(imagen) ? 'image/jpeg' : null;
    if (!tipo) { res.status(400).type('text').send('Sube una imagen PNG o JPG.'); return; }
    if (!imagenLegible(`data:${tipo};base64,${imagen.toString('base64')}`)) {
      res.status(400).type('text').send('No pudimos leer esa imagen. Prueba con otra.');
      return;
    }
    await pool.query(
      `INSERT INTO logos_negocio (negocio_id, imagen, tipo) VALUES ($1, $2, $3)
       ON CONFLICT (negocio_id) DO UPDATE SET imagen = EXCLUDED.imagen, tipo = EXCLUDED.tipo, cambiado_en = now()`, [n.id, imagen, tipo]);
    // Un logo nuevo parte entero a la vista: el encuadre anterior era de otra imagen.
    await pool.query('UPDATE negocios SET logo_zoom = NULL, logo_x = 0.5, logo_y = 0.5, tarjeta_disenada_en = now() WHERE id = $1', [n.id]);
    res.status(204).end();
  });

  app.post('/panel/:slug/tarjeta/logo/quitar', conSesion, async (_req, res) => {
    const n = res.locals.negocio;
    const { rowCount } = await pool.query('DELETE FROM logos_negocio WHERE negocio_id = $1', [n.id]);
    if (rowCount) await pool.query('UPDATE negocios SET tarjeta_disenada_en = now() WHERE id = $1', [n.id]);
    res.redirect(303, `/panel/${n.slug}/tarjeta`);
  });

  // Imágenes públicas para Google Wallet. No llevan datos del cliente: solo el local, los sellos y la meta.
  const negocio = (slug: string) => comoSistema(() => pool.query("SELECT id FROM negocios WHERE slug = $1 AND estado = 'activo'", [slug])).then((r) => r.rows[0]);
  app.get('/franja/:slug/:archivo', async (req, res) => {
    const n = await negocio(String(req.params.slug));
    const estado = String(req.params.archivo).replace(/\.png$/, '');
    const sellos = /^s(\d{1,3})-(\d{1,3})$/.exec(estado);
    const meta = Number(sellos?.[2]), llenos = Number(sellos?.[1]);
    const delPremio = /^premio-([0-9a-f-]{36})$/.exec(estado)?.[1];
    const premio = n && delPremio ? (await comoSistema(() => pool.query('SELECT premio FROM programas WHERE id = $1 AND negocio_id = $2', [delPremio, n.id]))).rows[0]?.premio : undefined;
    const momento: Momento | null = premio ? { tipo: 'premio', premio, clave: '', vence: new Date() }
      : estado === 'vacia' ? { tipo: 'vacia' }
      : sellos && meta >= 1 && meta <= 50 && llenos <= meta ? { tipo: 'sellos', llenos, meta, premio: '' } : null;
    if (!n || !momento) { res.status(404).end(); return; }
    const d = await comoSistema(() => disenoDelNegocio(n.id));
    // La dirección lleva la versión del diseño: si cambia, cambia la dirección.
    res.type('png').setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.send(png(franjaSvg(d, momento), 1032));
  });

  app.get('/cabecera/:archivo', async (req, res) => {
    const n = await negocio(String(req.params.archivo).replace(/\.png$/, ''));
    if (!n) { res.status(404).end(); return; }
    const d = await comoSistema(() => disenoDelNegocio(n.id));
    res.type('png').setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    // Google pide el logo ancho de 1280 de ancho.
    res.send(png(cabeceraSvg(d), CABECERA.ancho * 8, letraDe(d)));
  });

  app.get('/logo/:archivo', async (req, res) => {
    const n = await negocio(String(req.params.archivo).replace(/\.png$/, ''));
    if (!n) { res.status(404).end(); return; }
    const d = await comoSistema(() => disenoDelNegocio(n.id));
    res.type('png').setHeader('Cache-Control', 'public, max-age=86400');
    res.send(png(logoSvg(d, 660), 660));
  });
}
