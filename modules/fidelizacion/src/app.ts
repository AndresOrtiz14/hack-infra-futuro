import { nonceGoogle } from './entrar-google.js';
import express, { type NextFunction, type Request, type Response } from 'express';
import { z, ZodError } from 'zod';
import { desdeFudo, desdeGenerica, desdeToteat } from './adaptadores.js';
import { comoNegocio, comoSistema, pool } from './db.js';
import { esquemaInscripcion, inscribirCliente } from './clientes.js';
import { enviarCorreoTarjeta } from './correo.js';
import { activarCliente, canjearPremio, ErrorDeNegocio, MAX_SELLOS_A_MANO, registrarVenta, sumarSellosAMano, vincularCompra, type Conexion, type VentaNormalizada } from './motor.js';
import { hoyEnElLocal, vistaCaja as vistaCajaB } from './caja.js';
import { normalizarTelefono } from './telefono.js';
import { montarAvisos } from './api-avisos.js';
import { montarPlataforma } from './plataforma.js';
import { montarPersonalizar } from './personalizar.js';
import { paginaEntrar, volverSeguro } from './entrar.js';
import { hashLlave, permitido, usuarioDeSesion } from './seguridad.js';
import type { Rol, Usuario } from './usuarios.js';
import { appleConfigurado, avisarApple, generarPase } from './wallet/apple.js';
import { avisarGoogle, enlaceGoogle, googleConfigurado } from './wallet/google.js';
import { momentoDe, tarjetaPorId, tarjetaPorToken } from './wallet/tarjeta.js';
import { e, fecha, navPanel, pagina, pesos, tabla } from './vistas.js';
import { paginaAceptar, paginaTarjeta, paginaTarjetaNoExiste } from './marca/tarjeta.js';
import { logoSvg } from './marca/diseno.js';
import { enPanel } from './marca/panel.js';
import { disenoDeFila, logoDelNegocio } from './wallet/diseno.js';

interface Negocio { id: string; slug: string; nombre: string; color: string; clave_panel: string; estado: string }

const negocioPorSlug = async (slug: string) =>
  (await comoSistema(() => pool.query<Negocio>('SELECT * FROM negocios WHERE slug = $1', [slug]))).rows[0];

/** Avisa a las wallets sin frenar la venta: si Apple o Google fallan, la compra ya quedó guardada. */
function avisarWallets(clienteId: string | null): void {
  if (!clienteId) return;
  for (const aviso of [avisarApple, avisarGoogle]) {
    aviso(clienteId).catch((error) => console.error('No se pudo actualizar la wallet', error.message));
  }
}

const cookie = (req: Request, nombre: string) =>
  req.headers.cookie?.split(';').map((c) => c.trim().split('=')).find(([k]) => k === nombre)?.[1];

function normalizar(conexion: Conexion, cuerpo: any): VentaNormalizada[] {
  switch (conexion.tipo) {
    case 'toteat': return desdeToteat([cuerpo.order ?? cuerpo]);
    case 'fudo': {
      const venta = desdeFudo(cuerpo.data, cuerpo.included ?? []);
      return venta ? [venta] : [];
    }
    default: return [desdeGenerica(cuerpo)];
  }
}

export function crearApp() {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: false, limit: '32kb' }));

  app.get('/salud', (_req, res) => { res.json({ ok: true }); });

  // API para los sistemas de venta
  const conLlave = async (req: Request, res: Response, next: NextFunction) => {
    const llave = req.header('x-api-key');
    const conexion = llave
      ? (await comoSistema(() => pool.query<Conexion & { estado: string }>('SELECT c.id, c.negocio_id, c.tipo, n.estado FROM conexiones c JOIN negocios n ON n.id = c.negocio_id WHERE c.llave_hash = $1 AND c.activa', [hashLlave(llave)]))).rows[0]
      : undefined;
    if (!conexion) { res.status(401).json({ error: 'Llave inválida' }); return; }
    if (conexion.estado !== 'activo') { res.status(403).json({ error: 'Negocio suspendido' }); return; }
    res.locals.conexion = conexion;
    comoNegocio(conexion.negocio_id, () => next());
  };

  app.post('/v1/ventas', conLlave, async (req, res) => {
    const conexion: Conexion = res.locals.conexion;
    const resultados = [];
    for (const venta of normalizar(conexion, req.body)) {
      const resultado = await registrarVenta(conexion, venta, req.body);
      avisarWallets(resultado.cliente_id);
      resultados.push(resultado);
    }
    res.status(201).json({ resultados });
  });

  const negocioDe = async (id: string) => (await pool.query<Negocio>('SELECT * FROM negocios WHERE id = $1', [id])).rows[0]!;
  const clientePorBusqueda = async (negocioId: string, id: unknown, telefono: unknown) => {
    const numero = typeof telefono === 'string' ? normalizarTelefono(telefono) : null;
    if (typeof id !== 'string' && !numero) return null;
    const { rows } = await pool.query(
      'SELECT id FROM clientes WHERE negocio_id = $1 AND (codigo = $2 OR telefono = $3)',
      [negocioId, typeof id === 'string' ? id : null, numero],
    );
    return rows[0] ? tarjetaPorId(rows[0].id) : null;
  };

  app.post('/v1/clientes', conLlave, async (req, res) => {
    const conexion: Conexion = res.locals.conexion;
    if (!permitido(`inscribir:${conexion.id}`, 300, 3_600_000)) { res.status(429).json({ error: 'Demasiadas inscripciones' }); return; }
    const resultado = await inscribirCliente(await negocioDe(conexion.negocio_id), esquemaInscripcion.parse(req.body));
    if (resultado.estado === 'ya_registrado') {
      res.status(409).json({ error: 'ya_registrado', id_tarjeta: resultado.cliente.codigo, nombre: resultado.cliente.nombre });
      return;
    }
    res.status(201).json({ id_tarjeta: resultado.cliente.codigo, nombre: resultado.cliente.nombre, correo_enviado: resultado.correo_enviado });
  });

  // La clave de canje no se expone: solo se ve en la tarjeta del cliente.
  app.get('/v1/clientes', conLlave, async (req, res) => {
    const conexion: Conexion = res.locals.conexion;
    const tarjeta = await clientePorBusqueda(conexion.negocio_id, req.query.id, req.query.telefono);
    if (!tarjeta) { res.status(404).json({ error: 'Cliente no encontrado' }); return; }
    res.json({
      id_tarjeta: tarjeta.codigo, nombre: tarjeta.nombre, aceptada: tarjeta.aceptada, programas: tarjeta.programas,
      premios: tarjeta.premios.map((p) => ({ id: p.id, premio: p.premio, vence_en: p.vence_en })),
    });
  });

  app.post('/v1/clientes/:id/reenviar', conLlave, async (req, res) => {
    const conexion: Conexion = res.locals.conexion;
    const correo = req.body?.correo === undefined ? undefined : z.email().max(120).parse(req.body.correo).toLowerCase();
    const { rows } = await pool.query(
      `UPDATE clientes SET correo = COALESCE($3, correo) WHERE negocio_id = $1 AND codigo = $2 RETURNING id, nombre, correo, token_wallet`,
      [conexion.negocio_id, req.params.id, correo ?? null],
    );
    if (!rows[0]) { res.status(404).json({ error: 'Cliente no encontrado' }); return; }
    if (!permitido(`reenviar:${rows[0].id}`, 3, 3_600_000)) { res.status(429).json({ error: 'Demasiados reenvíos' }); return; }
    res.json({ correo_enviado: await enviarCorreoTarjeta((await negocioDe(conexion.negocio_id)).nombre, rows[0]) });
  });

  app.post('/v1/premios/:id/canje', conLlave, async (req, res) => {
    const conexion: Conexion = res.locals.conexion;
    if (!permitido(`canje:${req.params.id}`, 5, 600_000)) { res.status(429).json({ error: 'Demasiados intentos' }); return; }
    try {
      avisarWallets(await canjearPremio(conexion.negocio_id, String(req.params.id), z.string().min(1).max(10).parse(req.body?.clave)));
      res.json({ ok: true });
    } catch (error) {
      if (!(error instanceof ErrorDeNegocio)) throw error;
      res.status(409).json({ error: error.message });
    }
  });

  // Tarjeta del cliente
  const conToken = async (req: Request, res: Response, next: NextFunction) => {
    const { rows } = await comoSistema(() => pool.query('SELECT negocio_id FROM clientes WHERE token_wallet = $1', [req.params.token]));
    if (!rows[0]) { res.status(404).send(paginaTarjetaNoExiste()); return; }
    comoNegocio(rows[0].negocio_id, () => next());
  };
  const wallets = () => ({ apple: appleConfigurado(), google: googleConfigurado() });
  const vistaAceptar = async (tarjeta: NonNullable<Awaited<ReturnType<typeof tarjetaPorToken>>>, error = '') => {
    const { rows } = await pool.query(
      `SELECT p.nombre, p.meta, p.premio, p.sellos_iniciales AS regalo FROM programas p JOIN clientes c ON c.negocio_id = p.negocio_id
       WHERE c.id = $1 AND p.activo ORDER BY p.sellos_iniciales DESC, p.creado_en LIMIT 1`, [tarjeta.id]);
    const programa = rows[0] ? { ...rows[0], sellos: 0 } : null;
    return paginaAceptar({ token: tarjeta.token_wallet, diseno: tarjeta.diseno, negocio: tarjeta.negocio_nombre, nombre: tarjeta.nombre, codigo: tarjeta.codigo, programa, wallets: wallets(), error });
  };

  app.get('/tarjeta/:token', conToken, async (req, res) => {
    const tarjeta = await tarjetaPorToken(String(req.params.token));
    res.setHeader('Referrer-Policy', 'no-referrer');
    if (!tarjeta) { res.status(404).send(paginaTarjetaNoExiste()); return; }
    if (!tarjeta.aceptada) { res.send(await vistaAceptar(tarjeta)); return; }
    res.send(paginaTarjeta({
      token: tarjeta.token_wallet, diseno: tarjeta.diseno, momento: momentoDe(tarjeta), negocio: tarjeta.negocio_nombre, nombre: tarjeta.nombre, codigo: tarjeta.codigo,
      programas: tarjeta.programas, premios: tarjeta.premios, wallets: wallets(), recien: req.query.lista === '1',
    }));
  });

  app.post('/tarjeta/:token/aceptar', conToken, async (req, res) => {
    const tarjeta = await tarjetaPorToken(String(req.params.token));
    if (!tarjeta) { res.status(404).end(); return; }
    if (req.body.acepta !== 'si') { res.status(400).send(await vistaAceptar(tarjeta, 'Marca que aceptas para agregar la tarjeta.')); return; }
    const numero = (valor: unknown, maximo: number) => { const n = Number(valor); return Number.isInteger(n) && n >= 1 && n <= maximo ? n : null; };
    const [dia, mes] = [numero(req.body.cumple_dia, 31), numero(req.body.cumple_mes, 12)];
    // Solo fechas que existen (el 29 de febrero vale): un 31-02 nunca dispararía.
    const fechaReal = dia && mes && new Date(Date.UTC(2024, mes - 1, dia)).getUTCDate() === dia;
    await activarCliente(tarjeta.id, { marketing: req.body.marketing === 'si', cumple_dia: fechaReal ? dia : null, cumple_mes: fechaReal ? mes : null });
    avisarWallets(tarjeta.id);
    // El botón que se apretó decide a dónde va: directo a Apple o Google Wallet, o a la tarjeta en la web.
    const destino = req.body.destino === 'apple' && appleConfigurado() ? `/tarjeta/${tarjeta.token_wallet}/apple.pkpass`
      : req.body.destino === 'google' && googleConfigurado() ? `/tarjeta/${tarjeta.token_wallet}/google`
      : `/tarjeta/${tarjeta.token_wallet}?lista=1`;
    res.redirect(303, destino);
  });

  app.get('/tarjeta/:token/apple.pkpass', conToken, async (req, res) => {
    const tarjeta = await tarjetaPorToken(String(req.params.token));
    if (!tarjeta?.aceptada || !appleConfigurado()) { res.status(404).end(); return; }
    res.type('application/vnd.apple.pkpass').send(generarPase(tarjeta));
  });

  app.get('/tarjeta/:token/google', conToken, async (req, res) => {
    const tarjeta = await tarjetaPorToken(String(req.params.token));
    if (!tarjeta?.aceptada || !googleConfigurado()) { res.status(404).end(); return; }
    res.redirect(enlaceGoogle(tarjeta));
  });

  // Servicio que Apple Wallet llama para mantener la tarjeta al día. Un teléfono puede
  // tener tarjetas de varios negocios, y cada ruta valida el token de la suya.
  app.use('/apple', (_req, _res, next) => comoSistema(() => next()));
  const clienteApple = async (req: Request) => {
    const token = req.header('authorization')?.replace(/^ApplePass /, '');
    const tarjeta = token ? await tarjetaPorToken(token) : null;
    return tarjeta && tarjeta.id === req.params.serial ? tarjeta : null;
  };
  app.post('/apple/v1/devices/:dispositivo/registrations/:tipo/:serial', async (req, res) => {
    if (!(await clienteApple(req))) { res.status(401).end(); return; }
    const { rowCount } = await pool.query(
      `INSERT INTO apple_registros (dispositivo, serial, push_token) VALUES ($1,$2,$3)
       ON CONFLICT (dispositivo, serial) DO NOTHING`,
      [req.params.dispositivo, req.params.serial, req.body.pushToken],
    );
    res.status(rowCount ? 201 : 200).end();
  });
  app.delete('/apple/v1/devices/:dispositivo/registrations/:tipo/:serial', async (req, res) => {
    if (!(await clienteApple(req))) { res.status(401).end(); return; }
    await pool.query('DELETE FROM apple_registros WHERE dispositivo = $1 AND serial = $2', [req.params.dispositivo, req.params.serial]);
    res.status(200).end();
  });
  app.get('/apple/v1/devices/:dispositivo/registrations/:tipo', async (req, res) => {
    const { rows } = await pool.query<{ serial: string }>('SELECT serial FROM apple_registros WHERE dispositivo = $1', [req.params.dispositivo]);
    const desde = Number(req.query.passesUpdatedSince ?? 0);
    const tarjetas = (await Promise.all(rows.map((r) => tarjetaPorId(r.serial)))).filter((t) => t && t.actualizada_en.getTime() > desde);
    if (tarjetas.length === 0) { res.status(204).end(); return; }
    res.json({ serialNumbers: tarjetas.map((t) => t!.id), lastUpdated: String(Math.max(...tarjetas.map((t) => t!.actualizada_en.getTime()))) });
  });
  app.get('/apple/v1/passes/:tipo/:serial', async (req, res) => {
    const tarjeta = await clienteApple(req);
    if (!tarjeta) { res.status(401).end(); return; }
    res.type('application/vnd.apple.pkpass').setHeader('Last-Modified', tarjeta.actualizada_en.toUTCString()).send(generarPase(tarjeta));
  });
  app.post('/apple/v1/log', (_req, res) => { res.status(200).end(); });

  // Panel del negocio. Cada persona entra con su sesión; el cajero solo alcanza la caja.
  app.all('/panel/:slug/entrar', (_req, res) => { res.redirect(303, '/entrar'); });

  const conSesion = async (req: Request, res: Response, next: NextFunction) => {
    const negocio = await negocioPorSlug(String(req.params.slug));
    if (!negocio) { res.status(404).end(); return; }
    const sesion = usuarioDeSesion(cookie(req, 'sesion'), negocio.slug);
    // Se revisa en cada pedido: quitar el acceso, cambiar el rol o cambiar la clave vale de inmediato.
    const encontrado = sesion
      ? (await comoSistema(() => pool.query<Usuario>('SELECT * FROM usuarios WHERE id = $1 AND negocio_id = $2 AND activo', [sesion.id, negocio.id]))).rows[0]
      : undefined;
    const vieja = Boolean(encontrado?.sesion_minima && sesion && sesion.desde < encontrado.sesion_minima.getTime());
    const usuario = vieja ? undefined : encontrado;
    if (!usuario) {
      const volver = req.method === 'GET' ? volverSeguro(req.originalUrl) : '';
      const aviso = vieja ? 'Tu clave cambió. Entra con la nueva para seguir.' : sesion ? 'Tu acceso cambió. Entra de nuevo para seguir.' : 'Tu sesión terminó. Entra de nuevo para seguir.';
      res.status(401).send(paginaEntrar({ aviso, volver, google: nonceGoogle(res) }));
      return;
    }
    // El marco del panel necesita saber quién está y el logo del local, para el menú lateral.
    const logo = logoSvg(disenoDeFila(negocio, await comoNegocio(negocio.id, () => logoDelNegocio(negocio.id))), 64);
    const contexto = { negocio: { slug: negocio.slug, nombre: negocio.nombre }, usuario: { nombre: usuario.nombre, rol: usuario.rol }, logo, ruta: req.path };
    if (usuario.rol === 'cajero') {
      const resto = req.path.slice(`/panel/${negocio.slug}`.length);
      if (resto === '' || resto === '/') { res.redirect(303, `/panel/${negocio.slug}/caja`); return; }
      if (!resto.startsWith('/caja') && !resto.startsWith('/cuenta')) {
        res.status(403).send(enPanel(contexto, () => pagina('Solo el dueño', `<h1>Esto lo ve solo el dueño</h1><p class="suave">Con tu rol de cajero usas la caja: inscribir, sumar sellos y canjear premios.</p><a class="boton" href="/panel/${e(negocio.slug)}/caja">Ir a la caja</a>`, { nav: navPanel(negocio.slug, negocio.nombre, 'cajero') })));
        return;
      }
    }
    res.locals.negocio = negocio;
    res.locals.usuario = usuario;
    enPanel(contexto, () => comoNegocio(negocio.id, () => next()));
  };

  montarPlataforma(app, conSesion);
  montarPersonalizar(app, conSesion);
  montarAvisos(app, conLlave, conSesion);

  app.get('/panel/:slug/clientes/:id', conSesion, async (req, res) => {
    const n: Negocio = res.locals.negocio;
    const { rows: propios } = await pool.query('SELECT * FROM clientes WHERE id = $1 AND negocio_id = $2 AND acepto_datos_en IS NOT NULL', [req.params.id, n.id]);
    const cliente = propios[0];
    const tarjeta = cliente ? await tarjetaPorId(cliente.id) : null;
    if (!cliente || !tarjeta) { res.status(404).send(pagina('No encontrado', '<h1>Cliente no encontrado</h1>')); return; }
    const [compras, categorias] = await Promise.all([
      pool.query(`SELECT v.*, COALESCE(string_agg(i.cantidad::float || ' x ' || i.nombre, ', '), '') AS detalle FROM compras v LEFT JOIN compra_items i ON i.compra_id = v.id WHERE v.cliente_id = $1 GROUP BY v.id ORDER BY v.fecha DESC LIMIT 200`, [cliente.id]),
      pool.query(`SELECT i.categoria, SUM(i.cantidad)::float AS unidades, SUM(i.total)::int AS monto FROM compra_items i JOIN compras v ON v.id = i.compra_id WHERE v.cliente_id = $1 AND NOT v.anulada GROUP BY 1 ORDER BY monto DESC`, [cliente.id]),
    ]);
    res.send(pagina(cliente.nombre, `<h1>${e(cliente.nombre)}</h1><p class="suave">ID ${e(cliente.codigo)} · ${e(cliente.correo)} · ${e(cliente.telefono)}</p>
      <div class="grilla">${tarjeta.programas.map((p) => `<div class="dato"><b>${p.sellos} de ${p.meta}</b>${e(p.nombre)}${p.premios_disponibles ? `, ${p.premios_disponibles} por canjear` : ''}</div>`).join('')}</div>
      <div class="caja"><h2>Qué compra</h2>${tabla(['Categoría', 'Unidades', 'Monto'], categorias.rows.map((c) => [e(c.categoria), String(c.unidades), pesos(c.monto)]), [1, 2])}</div>
      <div class="caja"><h2>Compras</h2>${tabla(['Fecha', 'Local', 'Canal', 'Pago', 'Detalle', 'Total'], compras.rows.map((v) => [fecha(v.fecha), e(v.local), e(v.canal), e(v.medio_pago), e(v.anulada ? `Anulada: ${v.detalle}` : v.detalle), pesos(v.total)]), [5])}</div>`, { nav: navPanel(n.slug, n.nombre, 'dueno') }));
  });

  app.get('/panel/:slug/compras.csv', conSesion, async (_req, res) => {
    const n: Negocio = res.locals.negocio;
    const { rows } = await pool.query(
      `SELECT v.externo_id, v.fecha, v.local, v.canal, v.medio_pago, v.anulada, c.telefono, c.nombre AS cliente, i.sku, i.nombre AS producto, i.categoria, i.cantidad, i.precio_unitario, i.total
       FROM compras v JOIN compra_items i ON i.compra_id = v.id LEFT JOIN clientes c ON c.id = v.cliente_id AND c.acepto_datos_en IS NOT NULL WHERE v.negocio_id = $1 ORDER BY v.fecha DESC`, [n.id]);
    const columnas = ['externo_id', 'fecha', 'local', 'canal', 'medio_pago', 'anulada', 'telefono', 'cliente', 'sku', 'producto', 'categoria', 'cantidad', 'precio_unitario', 'total'];
    const celda = (valor: unknown) => {
      const texto = valor instanceof Date ? valor.toISOString() : String(valor ?? '');
      const seguro = /^[=+\-@\t\r]/.test(texto) ? `'${texto}` : texto; // Excel no debe ejecutarlo como fórmula
      return `"${seguro.replaceAll('"', '""')}"`;
    };
    res.type('text/csv').attachment('compras.csv').send(`﻿${[columnas.join(','), ...rows.map((f) => columnas.map((c) => celda(f[c])).join(','))].join('\n')}`);
  });

  const LISTO_CAJA: Record<string, string> = {
    canje: 'Premio canjeado. Entrégaselo.',
    venta: 'Venta sumada al cliente.',
  };
  const vistaCaja = async (n: Negocio, codigo: string, o: { modo?: string; inscribir?: boolean; aviso?: string; error?: string } = {}) => {
    const tarjeta = codigo ? await clientePorBusqueda(n.id, codigo, codigo) : null;
    const [visitas, ventas, hoy] = await Promise.all([
      tarjeta ? pool.query('SELECT COUNT(*)::int AS n FROM compras WHERE cliente_id = $1 AND NOT anulada', [tarjeta.id]).then((r) => r.rows[0].n as number) : 0,
      tarjeta ? pool.query(`SELECT v.id, v.externo_id, v.fecha, v.total, v.local FROM compras v WHERE v.negocio_id = $1 AND v.cliente_id IS NULL AND NOT v.anulada ORDER BY v.fecha DESC LIMIT 5`, [n.id]).then((r) => r.rows) : [],
      hoyEnElLocal(),
    ]);
    return pagina('Caja', vistaCajaB({
      slug: n.slug, codigo, modo: o.modo === 'clave' ? 'clave' : 'buscar', inscribir: Boolean(o.inscribir), tarjeta, visitas,
      ventasSinCliente: ventas, hoy, aviso: o.aviso, error: o.error,
    }), { nav: navPanel(n.slug, n.nombre) });
  };
  // Después de cambiar algo se vuelve por GET: recargar la página no repite el sello ni el canje.
  const volverACaja = (res: Response, n: Negocio, codigo: string, listo: string, extra = '') =>
    res.redirect(303, `/panel/${encodeURIComponent(n.slug)}/caja?codigo=${encodeURIComponent(codigo)}&listo=${listo}${extra}`);

  app.get('/panel/:slug/caja', conSesion, async (req, res) => {
    const listo = String(req.query.listo ?? '');
    const n = Math.max(0, Math.min(MAX_SELLOS_A_MANO, Number(req.query.n) || 0));
    const aviso = listo === 'sellos'
      ? `${n === 1 ? 'Sumaste 1 sello' : `Sumaste ${n} sellos`}.${req.query.premio === '1' ? ' Completó la tarjeta: su premio ya está listo.' : ''}`
      : LISTO_CAJA[listo];
    res.send(await vistaCaja(res.locals.negocio, String(req.query.codigo ?? '').trim(), { modo: String(req.query.modo ?? ''), inscribir: req.query.inscribir === '1', aviso }));
  });

  app.post('/panel/:slug/caja/inscribir', conSesion, async (req, res) => {
    const n: Negocio = res.locals.negocio;
    const datos = esquemaInscripcion.safeParse(req.body);
    if (!datos.success) { res.status(400).send(await vistaCaja(n, '', { inscribir: true, error: 'Revisa el nombre, el celular y el correo.' })); return; }
    const resultado = await inscribirCliente(n, datos.data);
    if (resultado.estado === 'ya_registrado') { res.status(409).send(await vistaCaja(n, resultado.cliente.codigo, { error: `Ese número ya está inscrito: ${resultado.cliente.nombre}, ID ${resultado.cliente.codigo}.` })); return; }
    res.send(await vistaCaja(n, resultado.cliente.codigo, { aviso: `Inscrito con ID ${resultado.cliente.codigo}. Dile que revise su correo.` }));
  });

  app.post('/panel/:slug/caja/sellos', conSesion, async (req, res) => {
    const n: Negocio = res.locals.negocio;
    const codigo = String(req.body.codigo ?? '');
    try {
      if (!permitido(`sellos-a-mano:${res.locals.usuario.id}`, 120, 3_600_000)) throw new ErrorDeNegocio('Demasiados sellos a mano en poco rato. Prueba en unos minutos.');
      const { rows } = await pool.query('SELECT id FROM clientes WHERE negocio_id = $1 AND codigo = $2', [n.id, codigo]);
      if (!rows[0]) throw new ErrorDeNegocio('No hay un cliente con ese ID.');
      const cantidad = Number(req.body.cantidad ?? 1);
      const resultado = await sumarSellosAMano(n.id, rows[0].id, String(req.body.programa ?? ''), cantidad, res.locals.usuario.id);
      avisarWallets(rows[0].id);
      volverACaja(res, n, codigo, 'sellos', `&n=${cantidad}${resultado.premios ? '&premio=1' : ''}`);
    } catch (error) {
      if (!(error instanceof ErrorDeNegocio) && (error as any)?.code !== '22P02') throw error;
      res.status(409).send(await vistaCaja(n, codigo, { error: error instanceof ErrorDeNegocio ? error.message : 'Elige un programa.' }));
    }
  });

  app.post('/panel/:slug/caja/vincular', conSesion, async (req, res) => {
    const n: Negocio = res.locals.negocio;
    const codigo = String(req.body.codigo ?? '');
    try {
      avisarWallets(await vincularCompra(n.id, String(req.body.compra), codigo));
      volverACaja(res, n, codigo, 'venta');
    } catch (error) {
      if (!(error instanceof ErrorDeNegocio)) throw error;
      res.status(409).send(await vistaCaja(n, codigo, { error: error.message }));
    }
  });

  app.post('/panel/:slug/caja/canjear', conSesion, async (req, res) => {
    const n: Negocio = res.locals.negocio;
    const codigo = String(req.body.codigo ?? '');
    try {
      if (!permitido(`canje:${req.body.premio}`, 5, 600_000)) throw new ErrorDeNegocio('Demasiados intentos. Prueba en unos minutos.');
      avisarWallets(await canjearPremio(n.id, String(req.body.premio), String(req.body.clave ?? ''), res.locals.usuario.id));
      volverACaja(res, n, codigo, 'canje');
    } catch (error) {
      if (!(error instanceof ErrorDeNegocio)) throw error;
      res.status(409).send(await vistaCaja(n, codigo, { modo: 'clave', error: error.message }));
    }
  });

  app.use((error: any, _req: Request, res: Response, _next: NextFunction) => {
    if (error instanceof ZodError) { res.status(400).json({ error: 'Datos inválidos', detalle: error.issues }); return; }
    if (error?.type === 'entity.parse.failed') { res.status(400).json({ error: 'JSON inválido' }); return; }
    if (error?.code === '22P02') { res.status(404).json({ error: 'No encontrado' }); return; }
    console.error(error);
    res.status(500).json({ error: 'Error interno' });
  });

  return app;
}

