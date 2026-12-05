// Las tres puertas del panel: correo y clave, invitación o clave olvidada, y el acceso desde el sistema del local.
// Más la página Equipo, donde el dueño invita y quita acceso.
import type { Express, RequestHandler, Response } from 'express';
import { comoSistema, pool } from './db.js';
import { enviarClaveCambiada, enviarInvitacion, enviarRecuperar } from './correo.js';
import { botonEnviar, campoClave, encabezado, error, FLECHA, nota, paginaAdentro, paginaPase, TIC } from './marca/entrar.js';
import { botonGoogle, googleListo, identidadGoogle, nonceGoogle } from './entrar-google.js';
import { claveCorrecta, crearSesionUsuario, hashClave, permitido, problemaDeClave, usuarioDeSesion } from './seguridad.js';
import { crearEnlace, esCorreo, gastarEnlace, marcarIngreso, tieneAcceso, usuarioPorCorreo, usuarioPorGoogle, verEnlace, vincularGoogle, type Rol, type Usuario } from './usuarios.js';
import { e, fecha, navPanel, pagina, tabla } from './vistas.js';
import { datosEquipo, vistaEquipo as vistaEquipoBC } from './equipo.js';
import { vistaCuenta as vistaCuentaC, type DatosCuenta } from './cuenta.js';

const base = () => process.env.BASE_URL ?? '';
const cookieDe = (encabezado: string | undefined, nombre: string) =>
  encabezado?.split(';').map((c) => c.trim().split('=')).find(([k]) => k === nombre)?.[1];
const nombreRol = (rol: Rol) => (rol === 'dueno' ? 'dueño' : 'cajero');
export const destinoDe = (slug: string, rol: Rol) => (rol === 'dueno' ? `/panel/${slug}` : `/panel/${slug}/caja`);

export function abrirSesion(res: Response, slug: string, usuarioId: string): void {
  const segura = base().startsWith('https://') ? '; Secure' : '';
  // Lax y no Strict: el enlace de acceso llega desde el sistema del integrador. Lax igual bloquea los POST de otros sitios.
  res.append('Set-Cookie', `sesion=${crearSesionUsuario(slug, usuarioId)}; Path=/panel/${slug}; HttpOnly; SameSite=Lax; Max-Age=43200${segura}`);
}

const PANEL = { mini: 'Acceso', valor: 'Panel del local' };

/** A dónde volver después de entrar: solo rutas del panel, nada que salga del sitio. */
export const volverSeguro = (valor: unknown) => (typeof valor === 'string' && /^\/panel\/[a-z0-9-]+(\/[\w./-]*)?(\?[\w=&%.-]*)?$/.test(valor) && !valor.includes('..') ? valor : '');

/** La línea que separa Google de correo y clave. */
const separador = (texto: string) => `<div class="o-linea" role="separator"><span>${e(texto)}</span></div>`;

export function paginaEntrar(o: { error?: string; correo?: string; aviso?: string; volver?: string; google?: string } = {}): string {
  const mal = Boolean(o.error);
  const google = botonGoogle({ nonce: o.google ?? '', texto: 'signin_with', accion: '/entrar/google', campos: o.volver ? `<input type="hidden" name="volver" value="${e(o.volver)}">` : '' });
  return paginaPase({
    titulo: 'Entrar', cabeza: PANEL, logo: mal ? 'quieto' : 'firma', clase: mal ? 'tiembla' : '',
    cuerpo: `${encabezado('Entra a tu local', 'Para dueños y cajeros. Si te invitaron, usa el correo de la invitación.')}
    ${nota(o.aviso ?? '')}
    ${google ? `${google}${separador('o con tu correo')}` : ''}
    <form method="post" action="/entrar" data-carga novalidate>
      ${o.volver ? `<input type="hidden" name="volver" value="${e(o.volver)}">` : ''}
      <div class="grupo"><label for="correo" class="etiqueta">Correo</label><input id="correo" class="campo ${mal ? 'mal' : ''}" type="email" name="correo" autocomplete="email" placeholder="tu@correo.cl" required maxlength="120" value="${e(o.correo)}" ${o.correo ? '' : 'autofocus'}></div>
      ${campoClave('clave', 'clave', 'current-password', 'Clave', o.correo ? 'autofocus' : '', mal, `<a href="/olvide${o.correo ? `?correo=${encodeURIComponent(o.correo)}` : ''}" class="enlace-o">¿Olvidaste tu clave?</a>`)}
      ${error(o.error ?? '')}
      ${botonEnviar('Entrar', 'style="margin-top:4px"')}
    </form>`,
    pie: '<span>¿Tu local todavía no tiene cuenta? <a href="/registro">Créala aquí</a></span><span>Si tu sistema de ventas está conectado, entras desde la caja sin otra clave.</span>',
  });
}

/** Olvidé mi clave: pedir el enlace y, después, revisar el correo con opción de reenviar. */
const paginaOlvide = (o: { correo?: string; enviado?: boolean; error?: string } = {}) => paginaPase({
  titulo: 'Olvidé mi clave', cabeza: { mini: 'Acceso', valor: 'Clave nueva' }, logo: o.error ? 'quieto' : 'firma', clase: o.error ? 'tiembla' : '',
  cuerpo: o.enviado
    ? `<div class="bloque aparece" style="gap:14px">
         <div class="saludo"><span class="circulo">${TIC}</span><h1 class="titulo" style="font-size:24px">Revisa tu correo</h1></div>
         <p class="bajada">Si <b style="color:#fff">${e(o.correo)}</b> tiene cuenta, en un minuto te llega un enlace para crear una clave nueva. Dura 30 minutos y sirve una vez.</p>
         <p class="bajada" style="font-size:13px">¿No aparece? Mira en Promociones o Spam.</p>
       </div>
       <form method="post" action="/olvide" data-carga>
         <input type="hidden" name="correo" value="${e(o.correo)}">
         <button type="submit" class="btn b-borde-o" data-espera="60" data-texto-listo="Reenviar enlace"><span>Reenviar enlace</span></button>
         <div class="fila" style="justify-content:center;gap:18px"><a href="/olvide" class="enlace-o">Usar otro correo</a><a href="/entrar?correo=${encodeURIComponent(o.correo ?? '')}" class="enlace-o">Volver a entrar</a></div>
       </form>`
    : `${encabezado('Crea una clave nueva', 'Escribe el correo con que entras y te mandamos un enlace para crear una clave nueva.')}
       <form method="post" action="/olvide" data-carga novalidate>
         <div class="grupo"><label for="correo" class="etiqueta">Correo</label><input id="correo" class="campo ${o.error ? 'mal' : ''}" type="email" name="correo" autocomplete="email" placeholder="tu@correo.cl" required maxlength="120" value="${e(o.correo)}" autofocus></div>
         ${error(o.error ?? '')}
         ${botonEnviar('Mandar enlace')}
         <a href="/entrar${o.correo ? `?correo=${encodeURIComponent(o.correo)}` : ''}" class="enlace-o centro">Volver a entrar</a>
       </form>`,
});

/** Pantalla de enlace que ya no sirve: vencido, usado o inexistente. */
const paginaNoSirve = (o: { titulo: string; texto: string; cabeza?: { mini: string; valor: string }; botones?: string }) => paginaPase({
  titulo: o.titulo, cabeza: o.cabeza ?? PANEL, logo: 'quieto',
  cuerpo: `<div class="bloque aparece" style="gap:18px"><div class="saludo"><span class="circulo malo">!</span><h1 class="titulo" style="font-size:24px">${e(o.titulo)}</h1></div>
    <p class="bajada">${e(o.texto)}</p>${o.botones ?? `<a href="/entrar" class="btn b-borde-o"><span>Ir a entrar</span></a><a href="/olvide" class="enlace-o centro">Pedir un enlace nuevo</a>`}</div>`,
});

function paginaClave(o: { token: string; usuario: Usuario; negocio: string; invitacion: boolean; creadoPor?: string | null; error?: string; google?: string }): string {
  const u = o.usuario;
  // Con la invitación se puede usar Google en vez de crear una clave, si la cuenta de Google es la del correo invitado.
  const google = o.invitacion ? botonGoogle({ nonce: o.google ?? '', texto: 'continue_with', accion: `/clave/${o.token}/google` }) : '';
  const titulo = o.invitacion ? 'Crea tu clave' : 'Crea una clave nueva';
  const quien = o.creadoPor ? `${e(o.creadoPor)} te invitó` : 'Te invitaron';
  const bajada = o.invitacion
    ? `${quien} a ${e(o.negocio)} como ${nombreRol(u.rol)}. Con esta clave entras al panel.`
    : 'Al guardarla, la anterior deja de servir y se cierran tus otras sesiones abiertas.';
  return paginaPase({
    titulo, cabeza: { mini: o.invitacion ? 'Invitación' : 'Clave nueva', valor: o.negocio }, logo: o.error ? 'quieto' : 'firma', clase: o.error ? 'tiembla' : '',
    cuerpo: `${encabezado(o.invitacion ? `Hola, ${u.nombre.split(' ')[0]}` : titulo, bajada)}
    ${google ? `${google}${separador('o crea una clave')}` : ''}
    <form method="post" action="/clave/${e(o.token)}" data-carga>
      <input type="text" name="usuario" value="${e(u.correo)}" autocomplete="username" hidden>
      <div class="grupo"><span class="etiqueta">Tu correo</span><div class="campo fijo">${e(u.correo)}</div></div>
      <div class="grupo">${campoClave('clave', 'clave', 'new-password', o.invitacion ? 'Crea tu clave' : 'Clave nueva', `data-reglas data-correo="${e(u.correo)}" maxlength="200" autofocus`, Boolean(o.error))}
        <div class="fuerza"><div class="pista"><div class="barra"></div></div><span class="mini"></span></div></div>
      <ul class="reglas fila"><li data-regla="largo">8 caracteres o más</li><li data-regla="mezcla">Letra y número</li><li data-regla="correo">Distinta de tu correo</li></ul>
      ${error(o.error ?? '')}
      ${botonEnviar(o.invitacion ? 'Crear clave y entrar' : 'Guardar y entrar', 'data-crear')}
    </form>`,
  });
}

type CampoRegistro = 'nombre' | 'tu_nombre' | 'correo' | 'clave';

/** Crear cuenta en dos pasos: tu local y tu acceso. Sin JavaScript se ven los dos juntos. */
function paginaRegistro(o: { error?: string; errorHtml?: string; campo?: CampoRegistro; v?: Record<string, string>; google?: string } = {}): string {
  const v = o.v ?? {};
  const google = botonGoogle({ nonce: o.google ?? '', texto: 'signup_with', formulario: 'registro' });
  const paso = o.campo === 'correo' || o.campo === 'clave' ? 2 : 1;
  const campo = (id: CampoRegistro, etiqueta: string, tipo: string, extra: string) =>
    `<div class="grupo"><label for="${id}" class="etiqueta">${etiqueta}</label><input id="${id}" class="campo ${o.campo === id ? 'mal' : ''}" type="${tipo}" name="${id}" required value="${e(v[id])}" ${extra}></div>`;
  const hayError = Boolean(o.error || o.errorHtml);
  const textoError = o.errorHtml ? `<p class="error aparece" role="alert"><i>!</i><span>${o.errorHtml}</span></p>` : error(o.error ?? '');
  return paginaPase({
    titulo: 'Crear cuenta', cabeza: { mini: 'Nuevo local', valor: `Paso ${paso} de 2` }, logo: hayError ? 'quieto' : 'firma', clase: hayError ? 'tiembla' : '',
    cuerpo: `<div class="bloque"><div class="pasos-guia" aria-hidden="true"><i class="${paso === 1 ? 'ahora' : ''}"></i><i class="${paso === 2 ? 'ahora' : ''}"></i></div>
      <h1 class="titulo">Crea tu programa</h1>
      <p class="bajada" data-paso1="Primero, tu local. Así lo verán tus clientes en su tarjeta." data-paso2="Ahora tu acceso: con este correo y esta clave entras al panel.">${paso === 1 ? 'Primero, tu local. Así lo verán tus clientes en su tarjeta.' : 'Ahora tu acceso: con este correo y esta clave entras al panel.'}</p></div>
    <form id="registro" method="post" action="/registro" data-carga data-pasos="${paso}">
      <div class="form" data-paso="1">
        ${campo('nombre', 'Nombre del local', 'text', 'maxlength="80" autocomplete="organization" placeholder="Café del Centro" autofocus')}
        ${campo('tu_nombre', 'Tu nombre', 'text', 'maxlength="80" autocomplete="given-name" placeholder="Daniela"')}
        ${paso === 1 ? textoError : ''}
        <button type="button" class="btn b-blanco" data-seguir><span>Seguir</span>${FLECHA}</button>
      </div>
      <div class="form" data-paso="2">
        <div class="resumen"><span data-resumen>${e(v.nombre ?? '')}${v.tu_nombre ? ` · ${e(v.tu_nombre)}` : ''}</span><button type="button" class="enlace-o" data-volver>Cambiar</button></div>
        ${google ? `${google}${separador('o con correo y clave')}` : ''}
        ${campo('correo', 'Correo', 'email', 'maxlength="120" autocomplete="email" placeholder="tu@correo.cl"')}
        <div class="grupo">${campoClave('clave', 'clave', 'new-password', 'Clave', 'data-reglas data-correo-de="correo" maxlength="200"', o.campo === 'clave')}
          <div class="fuerza"><div class="pista"><div class="barra"></div></div><span class="mini"></span></div></div>
        <ul class="reglas fila"><li data-regla="largo">8 caracteres o más</li><li data-regla="mezcla">Letra y número</li><li data-regla="correo">Distinta de tu correo</li></ul>
        ${paso === 2 ? textoError : ''}
        ${botonEnviar('Crear cuenta', 'data-crear')}
      </div>
    </form>`,
    pie: '<span>¿Ya tienes cuenta? <a href="/entrar">Entra aquí</a></span><span><a href="/docs">Cómo conectar tu sistema de ventas</a></span>',
  });
}

/** Después de comprobar quién es: abre la sesión y lleva al panel, o a la página que pedía si su rol la alcanza. */
async function entrarComo(res: Response, usuario: Usuario, volver: string): Promise<void> {
  const negocio = (await comoSistema(() => pool.query('SELECT slug, nombre FROM negocios WHERE id = $1', [usuario.negocio_id]))).rows[0];
  await comoSistema(() => marcarIngreso(usuario.id));
  abrirSesion(res, negocio.slug, usuario.id);
  const base = `/panel/${negocio.slug}`;
  const puede = volver && (volver === base || volver.startsWith(`${base}/`) || volver.startsWith(`${base}?`)) && (usuario.rol === 'dueno' || volver.startsWith(`${base}/caja`) || volver.startsWith(`${base}/cuenta`));
  res.send(paginaAdentro({ nombre: usuario.nombre, negocio: negocio.nombre, rol: usuario.rol, destino: puede ? volver : destinoDe(negocio.slug, usuario.rol), cabeza: PANEL }));
}

export function montarEntrar(
  app: Express,
  conSesion: RequestHandler,
  crearNegocio: (datos: { nombre: string; correo: string; claveHash: string | null }) => Promise<{ id: string; slug: string } | null>,
): void {
  app.get('/', (_req, res) => { res.redirect('/entrar'); });
  app.get('/entrar', (req, res) => {
    res.send(paginaEntrar({
      correo: typeof req.query.correo === 'string' ? req.query.correo.slice(0, 120) : '',
      aviso: req.query.salio === '1' ? 'Saliste del panel. Vuelve cuando quieras.' : '',
      google: nonceGoogle(res),
    }));
  });

  app.post('/entrar', async (req, res) => {
    const correo = String(req.body.correo ?? '').trim().toLowerCase().slice(0, 120);
    const clave = String(req.body.clave ?? '');
    const volver = volverSeguro(req.body.volver);
    const rechazar = (status: number, mensaje: string) => { res.status(status).send(paginaEntrar({ error: mensaje, correo, volver, google: nonceGoogle(res) })); };
    if (!permitido(`entrar:${req.ip}`, 10, 600_000) || !permitido(`entrar-correo:${correo}`, 8, 600_000)) return rechazar(429, 'Demasiados intentos. Prueba en unos minutos.');
    if (!esCorreo(correo) || !clave) return rechazar(400, 'Escribe tu correo y tu clave.');
    const usuario = await comoSistema(() => usuarioPorCorreo(correo));
    // Se calcula el hash aunque no exista la persona: así la respuesta tarda lo mismo y no delata correos.
    const bien = claveCorrecta(clave, usuario?.clave_hash ?? hashClave('nadie'));
    if (!usuario || !usuario.clave_hash || !usuario.activo || !bien) return rechazar(401, 'El correo o la clave no coinciden. Revisa que sea el correo con que te invitaron.');
    await entrarComo(res, usuario, volver);
  });

  // Entrar con Google: pasa quien vinculó esa cuenta, o quien ya tiene usuario con ese correo (y ahí queda vinculada).
  app.post('/entrar/google', async (req, res) => {
    const volver = volverSeguro(req.body.volver);
    const rechazar = (status: number, mensaje: string, correo = '') => { res.status(status).send(paginaEntrar({ error: mensaje, correo, volver, google: nonceGoogle(res) })); };
    // Un token de Google no se adivina: el límite es aparte del de la clave y solo frena el abuso.
    if (!permitido(`entrar-google:${req.ip}`, 30, 600_000)) return rechazar(429, 'Demasiados intentos. Prueba en unos minutos.');
    const identidad = await identidadGoogle(req, res);
    if (!identidad) return rechazar(401, 'No pudimos entrar con Google. Prueba de nuevo o entra con tu correo y clave.');
    const usuario = await comoSistema(async () => {
      const ligado = await usuarioPorGoogle(identidad.sub);
      if (ligado) return ligado;
      const porCorreo = await usuarioPorCorreo(identidad.correo);
      // Si esta persona ya tiene otra cuenta de Google, o desvinculó Google, el correo solo no basta.
      if (!porCorreo || porCorreo.google_sub || porCorreo.google_apagado) return undefined;
      // Sin acceso no se vincula nada: se rechaza abajo.
      if (!porCorreo.activo) return porCorreo;
      return (await vincularGoogle(porCorreo.id, identidad.sub, identidad.correo)) ? { ...porCorreo, google_sub: identidad.sub, google_correo: identidad.correo } : undefined;
    });
    if (!usuario) return rechazar(401, `${identidad.correo} no entra a ningún local con Google. Si te invitaron, usa la cuenta de Google del correo de la invitación, o entra con tu correo y clave.`, '');
    if (!usuario.activo) return rechazar(401, 'Ya no tienes acceso a este local. Si es un error, pídele al dueño que te lo devuelva desde Equipo.');
    await entrarComo(res, usuario, volver);
  });

  app.get('/olvide', (req, res) => { res.send(paginaOlvide({ correo: typeof req.query.correo === 'string' ? req.query.correo.slice(0, 120) : '' })); });
  app.post('/olvide', async (req, res) => {
    const correo = String(req.body.correo ?? '').trim().toLowerCase().slice(0, 120);
    // Un correo mal escrito se dice: no revela si existe una cuenta.
    if (!esCorreo(correo)) { res.status(400).send(paginaOlvide({ correo, error: 'Revisa tu correo: le falta algo, como la @ o el dominio.' })); return; }
    if (permitido(`olvide:${req.ip}`, 5, 3_600_000) && permitido(`olvide-correo:${correo}`, 3, 3_600_000)) {
      await comoSistema(async () => {
        const usuario = await usuarioPorCorreo(correo);
        if (usuario?.activo && usuario.correo) await enviarRecuperar({ nombre: usuario.nombre, correo: usuario.correo }, await crearEnlace(usuario, 'recuperar'));
      });
    }
    // Siempre la misma respuesta: no dice qué correos tienen cuenta.
    res.send(paginaOlvide({ correo, enviado: true }));
  });

  const enlaceNoSirve = (tipo?: string, creadoPor?: string | null) => paginaNoSirve(tipo === 'invitacion'
    ? {
        titulo: 'Esta invitación ya no sirve', cabeza: { mini: 'Invitación', valor: 'Vencida' },
        texto: `Las invitaciones duran 2 días y sirven una sola vez. ${creadoPor ? `Pídele a ${creadoPor}` : 'Pide'} que te mande una nueva desde el panel, en Equipo.`,
        botones: '<a href="/entrar" class="btn b-borde-o"><span>Ir a entrar</span></a>',
      }
    : { titulo: 'Este enlace ya no sirve', texto: 'Los enlaces para crear clave duran 30 minutos y sirven una sola vez. Pide uno nuevo y usa el último que te llegue.' });

  app.get('/clave/:token', async (req, res) => {
    const visto = await comoSistema(() => verEnlace(String(req.params.token)));
    res.setHeader('Referrer-Policy', 'no-referrer');
    if (!visto || !visto.vigente || visto.tipo === 'acceso' || !visto.usuario.correo) { res.status(410).send(enlaceNoSirve(visto?.tipo, visto?.creado_por)); return; }
    const invitacion = visto.tipo === 'invitacion';
    res.send(paginaClave({ token: String(req.params.token), usuario: visto.usuario, negocio: visto.negocio.nombre, invitacion, creadoPor: visto.creado_por, google: invitacion ? nonceGoogle(res) : '' }));
  });

  app.post('/clave/:token', async (req, res) => {
    const token = String(req.params.token);
    if (!permitido(`clave:${req.ip}`, 20, 600_000)) { res.status(429).send(enlaceNoSirve()); return; }
    const visto = await comoSistema(() => verEnlace(token));
    if (!visto || !visto.vigente || visto.tipo === 'acceso' || !visto.usuario.correo) { res.status(410).send(enlaceNoSirve(visto?.tipo)); return; }
    const clave = String(req.body.clave ?? '');
    const problema = problemaDeClave(clave, visto.usuario.correo) ?? (req.body.repite !== undefined && req.body.repite !== clave ? 'Las dos claves no coinciden.' : null);
    if (problema) { res.status(400).send(paginaClave({ token, usuario: visto.usuario, negocio: visto.negocio.nombre, invitacion: visto.tipo === 'invitacion', creadoPor: visto.creado_por, error: problema, google: visto.tipo === 'invitacion' ? nonceGoogle(res) : '' })); return; }
    const gastado = await comoSistema(async () => {
      if (!(await gastarEnlace(token))) return false;
      // Cambiar la clave cierra las sesiones abiertas antes: quien tenía la vieja ya no sigue adentro.
      // La hora del corte sale del reloj de este servidor, el mismo que firma la sesión nueva: el de la base puede ir
      // unos milisegundos adelante y dejaría vieja la sesión que se abre justo después.
      await pool.query('UPDATE usuarios SET clave_hash = $1, ultimo_ingreso = now(), sesion_minima = $3 WHERE id = $2', [hashClave(clave), visto.usuario.id, new Date()]);
      return true;
    });
    if (!gastado) { res.status(410).send(enlaceNoSirve(visto.tipo, visto.creado_por)); return; }
    if (visto.tipo === 'recuperar' && visto.usuario.correo) void enviarClaveCambiada({ nombre: visto.usuario.nombre, correo: visto.usuario.correo });
    abrirSesion(res, visto.negocio.slug, visto.usuario.id);
    res.send(paginaAdentro({
      nombre: visto.usuario.nombre, negocio: visto.negocio.nombre, rol: visto.usuario.rol, destino: destinoDe(visto.negocio.slug, visto.usuario.rol),
      cabeza: { mini: visto.tipo === 'invitacion' ? 'Invitación' : 'Clave nueva', valor: visto.negocio.nombre },
      titulo: `Listo, ${visto.usuario.nombre}`, detalle: `Tu clave quedó guardada. Entrando a ${e(visto.negocio.nombre)}.`,
    }));
  });

  // Aceptar la invitación con Google en vez de crear clave: la cuenta de Google tiene que ser la del correo invitado.
  app.post('/clave/:token/google', async (req, res) => {
    const token = String(req.params.token);
    if (!permitido(`clave:${req.ip}`, 20, 600_000)) { res.status(429).send(enlaceNoSirve()); return; }
    const visto = await comoSistema(() => verEnlace(token));
    if (!visto || !visto.vigente || visto.tipo !== 'invitacion' || !visto.usuario.correo) { res.status(410).send(enlaceNoSirve(visto?.tipo, visto?.creado_por)); return; }
    const volverAPedir = (mensaje: string) => res.status(400).send(paginaClave({ token, usuario: visto.usuario, negocio: visto.negocio.nombre, invitacion: true, creadoPor: visto.creado_por, error: mensaje, google: nonceGoogle(res) }));
    const identidad = await identidadGoogle(req, res);
    if (!identidad) return volverAPedir('No pudimos usar tu cuenta de Google. Prueba de nuevo o crea una clave.');
    if (identidad.correo !== visto.usuario.correo.toLowerCase()) {
      return volverAPedir(`Elegiste ${identidad.correo}, pero la invitación es para ${visto.usuario.correo}. Usa la cuenta de Google de ese correo o crea una clave.`);
    }
    const resultado = await comoSistema(async () => {
      if (!(await gastarEnlace(token))) return 'gastado';
      return (await vincularGoogle(visto.usuario.id, identidad.sub, identidad.correo)) ? 'ok' : 'ocupada';
    });
    if (resultado === 'gastado') { res.status(410).send(enlaceNoSirve(visto.tipo, visto.creado_por)); return; }
    if (resultado === 'ocupada') return volverAPedir('Esa cuenta de Google ya entra a otra persona. Crea una clave para entrar.');
    await comoSistema(() => marcarIngreso(visto.usuario.id));
    abrirSesion(res, visto.negocio.slug, visto.usuario.id);
    res.send(paginaAdentro({
      nombre: visto.usuario.nombre, negocio: visto.negocio.nombre, rol: visto.usuario.rol, destino: destinoDe(visto.negocio.slug, visto.usuario.rol),
      cabeza: { mini: 'Invitación', valor: visto.negocio.nombre },
      titulo: `Listo, ${visto.usuario.nombre}`, detalle: `Desde ahora entras con Google. Entrando a ${e(visto.negocio.nombre)}.`,
    }));
  });

  // Desde el sistema del local: un enlace de 5 minutos y un solo uso, sin pedir clave.
  app.get('/panel/:slug/acceso', async (req, res) => {
    const slug = String(req.params.slug);
    const token = String(req.query.t ?? '');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Cache-Control', 'no-store');
    const visto = token ? await comoSistema(() => verEnlace(token)) : null;
    const origen = visto ? (await comoSistema(() => pool.query('SELECT i.nombre FROM negocios n LEFT JOIN integradores i ON i.id = n.integrador_id WHERE n.id = $1', [visto.negocio.id]))).rows[0]?.nombre : null;
    const cabeza = { mini: 'Viene de', valor: origen ?? 'Tu sistema de ventas' };
    // Volver a la caja: la pestaña anterior es el sistema de ventas que abrió LoyalGrowth.
    const botones = '<button type="button" class="btn b-borde-o" data-volver-atras><span>Volver a la caja</span></button><a href="/entrar" class="enlace-o centro">Entrar con correo y clave</a>';
    const noSirve = (titulo: string, texto: string) => res.status(401).send(paginaNoSirve({ titulo, texto, cabeza, botones }));
    if (!visto || visto.tipo !== 'acceso') return noSirve('Este acceso no sirve', 'No encontramos este acceso. Vuelve a la caja y abre LoyalGrowth otra vez desde ahí.');
    if (visto.negocio.slug !== slug) return noSirve('Este acceso es de otro local', 'Vuelve a la caja y abre LoyalGrowth desde el local en que estás trabajando.');
    if (visto.usado) {
      // Si quien lo usó ya está adentro (por ejemplo, recargó la página), sigue de largo.
      const sesion = usuarioDeSesion(cookieDe(req.headers.cookie, 'sesion'), slug);
      if (sesion?.id === visto.usuario.id && visto.usuario.activo) { res.redirect(303, destinoDe(slug, visto.usuario.rol)); return; }
      return noSirve('Este acceso ya se usó', 'Cada acceso sirve una sola vez. Vuelve a la caja y abre LoyalGrowth de nuevo para entrar.');
    }
    if (visto.vencido) return noSirve('Este acceso ya venció', 'Cada acceso dura 5 minutos. Vuelve a la caja y abre LoyalGrowth de nuevo para entrar.');
    if (!visto.usuario.activo) return noSirve('Ya no tienes acceso', 'El dueño del local te quitó el acceso a LoyalGrowth. Si es un error, pídele que te lo devuelva desde Equipo.');
    if (!(await comoSistema(() => gastarEnlace(token)))) return noSirve('Este acceso ya se usó', 'Cada acceso sirve una sola vez. Vuelve a la caja y abre LoyalGrowth de nuevo para entrar.');
    await comoSistema(() => marcarIngreso(visto.usuario.id));
    abrirSesion(res, slug, visto.usuario.id);
    const u = visto.usuario;
    const chips = u.rol === 'dueno' ? ['Ver el dashboard', 'Mandar avisos', 'Usar la caja'] : ['Inscribir clientes', 'Sumar sellos', 'Canjear premios'];
    const destino = destinoDe(slug, u.rol);
    res.send(paginaPase({
      titulo: 'Entrando', cabeza,
      cuerpo: `<div class="bloque aparece" style="gap:20px">
        <div class="saludo"><span class="circulo">${TIC}</span><div><h1 class="titulo" style="font-size:26px">Hola, ${e(u.nombre.split(' ')[0])}</h1><span class="bajada">Entras como ${nombreRol(u.rol)} de ${e(visto.negocio.nombre)}.</span></div></div>
        <div class="chips" aria-label="Lo que puedes hacer">${chips.map((c) => `<span class="chip">${c}</span>`).join('')}</div>
        <a href="${e(destino)}" class="btn b-blanco con-avance"><span>${u.rol === 'dueno' ? 'Ir al panel' : 'Ir a la caja'}</span>${FLECHA}<i class="avance" aria-hidden="true"></i></a></div>
        <span data-destino="${e(destino)}" data-ms="3200" data-limpiar-url hidden></span>`,
      pie: 'Te llevamos solos en unos segundos. Lo que puedes hacer depende de tu rol en el sistema de ventas.',
    }));
  });

  app.post('/panel/:slug/salir', (req, res) => {
    res.setHeader('Set-Cookie', `sesion=; Path=/panel/${String(req.params.slug)}; HttpOnly; SameSite=Lax; Max-Age=0`);
    res.redirect(303, '/entrar?salio=1');
  });

  app.get('/registro', (_req, res) => { res.send(paginaRegistro({ google: nonceGoogle(res) })); });
  app.post('/registro', async (req, res) => {
    const v = {
      nombre: String(req.body.nombre ?? '').trim().slice(0, 80),
      tu_nombre: String(req.body.tu_nombre ?? '').trim().slice(0, 80),
      correo: String(req.body.correo ?? '').trim().toLowerCase().slice(0, 120),
    };
    const clave = String(req.body.clave ?? '');
    const rechazar = (status: number, mensaje: string, campo?: CampoRegistro) => { res.status(status).send(paginaRegistro({ error: mensaje, campo, v, google: nonceGoogle(res) })); };
    if (!v.nombre) return rechazar(400, 'Escribe el nombre del local.', 'nombre');
    if (!v.tu_nombre) return rechazar(400, 'Escribe tu nombre: así te saludamos y te reconoce tu equipo.', 'tu_nombre');
    // Con Google, el correo es el de la cuenta de Google y no hay clave.
    const conGoogle = typeof req.body.credencial === 'string' && req.body.credencial !== '';
    const identidad = conGoogle ? await identidadGoogle(req, res) : null;
    if (conGoogle) {
      if (!identidad) return rechazar(401, 'No pudimos usar tu cuenta de Google. Prueba de nuevo o usa correo y clave.', 'correo');
      v.correo = identidad.correo;
    } else {
      if (!esCorreo(v.correo)) return rechazar(400, 'Revisa tu correo: le falta algo, como la @ o el dominio.', 'correo');
      const problema = problemaDeClave(clave, v.correo) ?? (req.body.repite !== undefined && req.body.repite !== clave ? 'Las dos claves no coinciden.' : null);
      if (problema) return rechazar(400, problema, 'clave');
    }
    // Solo cuenta lo que de verdad intenta crear algo: un error de tipeo no gasta intentos.
    if (!permitido(`inscripcion:${req.ip}`, 10, 3_600_000)) return rechazar(429, 'Demasiados intentos. Prueba más tarde.');
    const nombre = v.tu_nombre;
    const creado = await comoSistema(async () => {
      if (await usuarioPorCorreo(v.correo)) return null;
      if (identidad && (await usuarioPorGoogle(identidad.sub))) return null;
      const claveHash = identidad ? null : hashClave(clave);
      const negocio = await crearNegocio({ nombre: v.nombre, correo: v.correo, claveHash });
      if (!negocio) return null;
      const { rows } = await pool.query(
        `INSERT INTO usuarios (negocio_id, nombre, correo, rol, clave_hash, ultimo_ingreso, google_sub, google_correo) VALUES ($1,$2,$3,'dueno',$4, now(), $5, $6) RETURNING id`,
        [negocio.id, nombre, v.correo, claveHash, identidad?.sub ?? null, identidad?.correo ?? null]);
      return { ...negocio, usuarioId: rows[0].id as string };
    });
    if (!creado) {
      res.status(409).send(paginaRegistro({ v, campo: 'correo', google: nonceGoogle(res), errorHtml: `Ese correo ya tiene una cuenta. <a href="/entrar?correo=${encodeURIComponent(v.correo)}">Entra con él</a> o <a href="/olvide?correo=${encodeURIComponent(v.correo)}">crea una clave nueva</a>.` }));
      return;
    }
    abrirSesion(res, creado.slug, creado.usuarioId);
    res.send(paginaAdentro({
      nombre, negocio: v.nombre, rol: 'dueno', destino: `/panel/${creado.slug}/ajustes`, cabeza: { mini: 'Nuevo', valor: 'Programa de sellos' },
      titulo: `Listo, ${nombre}`, detalle: 'Tu programa está creado. Ahora lo configuras.',
    }));
  });

  // Tu cuenta (forma C del lienzo): cada persona ve cómo entra y vincula o desvincula su Google. La ven el dueño y el cajero.
  const vistaCuenta = (res: Response, aviso: { ok?: string; error?: string } = {}) => {
    const n = res.locals.negocio;
    const yo: Usuario = res.locals.usuario;
    const ruta = `/panel/${n.slug}/cuenta`;
    const google: DatosCuenta['google'] = yo.google_sub ? { estado: 'vinculada', correo: yo.google_correo ?? '' }
      : googleListo() ? { estado: 'disponible', boton: botonGoogle({ nonce: nonceGoogle(res), texto: 'continue_with', accion: `${ruta}/google`, tema: 'claro' }) }
      : { estado: 'apagado' };
    res.send(pagina('Tu cuenta', vistaCuentaC({
      nombre: yo.nombre, correo: yo.correo ?? '', rol: yo.rol, local: n.nombre, ruta, tieneClave: Boolean(yo.clave_hash),
      enlaceClave: `/olvide?correo=${encodeURIComponent(yo.correo ?? '')}`, google, aviso,
    }), { nav: navPanel(n.slug, n.nombre, yo.rol) }));
  };

  app.get('/panel/:slug/cuenta', conSesion, (_req, res) => {
    const listo = _req.query.listo;
    vistaCuenta(res, listo === 'vinculada' ? { ok: 'Listo: desde ahora puedes entrar con Google.' } : listo === 'desvinculada' ? { ok: 'Google quedó desvinculado. Entras con tu correo y clave.' } : {});
  });

  app.post('/panel/:slug/cuenta/google', conSesion, async (req, res) => {
    const yo: Usuario = res.locals.usuario;
    if (!permitido(`vincular:${yo.id}`, 10, 600_000)) { res.status(429); vistaCuenta(res, { error: 'Demasiados intentos. Prueba en unos minutos.' }); return; }
    const identidad = await identidadGoogle(req, res);
    if (!identidad) { res.status(400); vistaCuenta(res, { error: 'No pudimos vincular tu cuenta de Google. Prueba de nuevo.' }); return; }
    // La cuenta de Google puede tener otro correo: quien la vincula ya está adentro.
    const libre = await comoSistema(() => usuarioPorGoogle(identidad.sub));
    if (libre && libre.id !== yo.id) { res.status(409); vistaCuenta(res, { error: `${identidad.correo} ya entra a otra persona. Elige otra cuenta de Google.` }); return; }
    if (!(await comoSistema(() => vincularGoogle(yo.id, identidad.sub, identidad.correo)))) { res.status(409); vistaCuenta(res, { error: `${identidad.correo} ya entra a otra persona. Elige otra cuenta de Google.` }); return; }
    res.redirect(303, `/panel/${res.locals.negocio.slug}/cuenta?listo=vinculada`);
  });

  app.post('/panel/:slug/cuenta/desvincular', conSesion, async (_req, res) => {
    const yo: Usuario = res.locals.usuario;
    if (!yo.clave_hash) { res.status(400); vistaCuenta(res, { error: 'Primero crea una clave: sin Google ni clave no tendrías cómo entrar.' }); return; }
    await pool.query('UPDATE usuarios SET google_sub = NULL, google_correo = NULL, google_apagado = true WHERE id = $1', [yo.id]);
    res.redirect(303, `/panel/${res.locals.negocio.slug}/cuenta?listo=desvinculada`);
  });

  // Equipo: el dueño invita, reenvía y quita acceso. Corre dentro del negocio (conSesion).
  const vistaEquipo = async (res: Response, aviso: { ok?: string; error?: string; enlace?: string; enlacePara?: string } = {}) => {
    const n = res.locals.negocio;
    const yo: Usuario = res.locals.usuario;
    const ahora = new Date();
    const [equipo, zona] = await Promise.all([
      datosEquipo(ahora),
      pool.query('SELECT zona_horaria FROM negocios WHERE id = negocio_activo()').then((r) => r.rows[0]?.zona_horaria as string),
    ]);
    res.send(pagina('Equipo', vistaEquipoBC(n.slug, yo, equipo, { ...aviso, zona, ahora }), { nav: navPanel(n.slug, n.nombre, yo.rol) }));
  };

  app.get('/panel/:slug/equipo', conSesion, async (_req, res) => { await vistaEquipo(res); });

  app.post('/panel/:slug/equipo/invitar', conSesion, async (req, res) => {
    const n = res.locals.negocio;
    const yo: Usuario = res.locals.usuario;
    const nombre = String(req.body.nombre ?? '').trim().slice(0, 80);
    const correo = String(req.body.correo ?? '').trim().toLowerCase().slice(0, 120);
    const rol: Rol = req.body.rol === 'dueno' ? 'dueno' : 'cajero';
    if (!nombre || !esCorreo(correo)) { res.status(400); await vistaEquipo(res, { error: 'Revisa el nombre y el correo.' }); return; }
    if (!permitido(`invitar:${n.id}`, 30, 3_600_000)) { res.status(429); await vistaEquipo(res, { error: 'Demasiadas invitaciones seguidas. Prueba en un rato.' }); return; }
    if (await comoSistema(() => usuarioPorCorreo(correo))) { res.status(409); await vistaEquipo(res, { error: 'Ese correo ya entra a un local. Cada correo sirve para un solo local.' }); return; }
    const { rows } = await pool.query<Usuario>(`INSERT INTO usuarios (negocio_id, nombre, correo, rol) VALUES ($1,$2,$3,$4) RETURNING *`, [n.id, nombre, correo, rol]);
    const token = await crearEnlace(rows[0]!, 'invitacion', yo.nombre);
    const enviado = await enviarInvitacion({ nombre, correo }, yo.nombre, n.nombre, rol, token);
    await vistaEquipo(res, enviado ? { ok: `Invitación enviada a ${correo}.` } : { ok: `Invitación creada para ${nombre}, con rol de ${nombreRol(rol)}. No se pudo mandar el correo.`, enlace: `${base()}/clave/${token}`, enlacePara: nombre });
  });

  const otroDelNegocio = async (res: Response, id: string) =>
    (await pool.query<Usuario>('SELECT * FROM usuarios WHERE id = $1 AND negocio_id = $2', [id, res.locals.negocio.id])).rows[0];

  app.post('/panel/:slug/equipo/reenviar', conSesion, async (req, res) => {
    const u = await otroDelNegocio(res, String(req.body.id));
    if (!u || !u.activo || tieneAcceso(u) || !u.correo) { res.status(404); await vistaEquipo(res, { error: 'Esa invitación ya no está pendiente.' }); return; }
    if (!permitido(`reenviar-invitacion:${u.id}`, 3, 3_600_000)) { res.status(429); await vistaEquipo(res, { error: 'Ya la reenviaste varias veces. Prueba en un rato.' }); return; }
    const token = await crearEnlace(u, 'invitacion', res.locals.usuario.nombre);
    const enviado = await enviarInvitacion({ nombre: u.nombre, correo: u.correo }, res.locals.usuario.nombre, res.locals.negocio.nombre, u.rol, token);
    await vistaEquipo(res, enviado ? { ok: `Invitación reenviada a ${u.correo}.` } : { ok: 'Invitación nueva creada. No se pudo mandar el correo.', enlace: `${base()}/clave/${token}`, enlacePara: u.nombre });
  });

  // Cambiar el rol sin volver a invitar. Nadie se cambia a sí mismo, y el local nunca se queda sin un dueño activo.
  app.post('/panel/:slug/equipo/rol', conSesion, async (req, res) => {
    const u = await otroDelNegocio(res, String(req.body.id ?? ''));
    const rol: Rol | null = req.body.rol === 'dueno' ? 'dueno' : req.body.rol === 'cajero' ? 'cajero' : null;
    if (!u || !rol) { res.status(404); await vistaEquipo(res, { error: 'No encontramos a esa persona.' }); return; }
    if (u.id === res.locals.usuario.id) { res.status(400); await vistaEquipo(res, { error: 'No puedes cambiar tu propio rol.' }); return; }
    if (u.rol === rol) { await vistaEquipo(res); return; }
    const { rowCount } = await pool.query(
      `UPDATE usuarios SET rol = $2 WHERE id = $1 AND ($2 = 'dueno' OR (SELECT COUNT(*) FROM usuarios WHERE negocio_id = negocio_activo() AND rol = 'dueno' AND activo AND id <> $1) > 0)`,
      [u.id, rol],
    );
    if (!rowCount) { res.status(409); await vistaEquipo(res, { error: 'El local necesita al menos un dueño.' }); return; }
    await vistaEquipo(res, { ok: rol === 'dueno' ? `${u.nombre} ahora es dueño: ve todo el panel.` : `${u.nombre} ahora es cajero: solo ve la caja.` });
  });

  // Un enlace nuevo para mandarlo a mano. El anterior deja de servir.
  app.post('/panel/:slug/equipo/enlace', conSesion, async (req, res) => {
    const u = await otroDelNegocio(res, String(req.body.id ?? ''));
    if (!u || !u.activo || tieneAcceso(u) || u.externo_id) { res.status(404); await vistaEquipo(res, { error: 'Esa invitación ya no está pendiente.' }); return; }
    if (!permitido(`enlace-invitacion:${u.id}`, 5, 3_600_000)) { res.status(429); await vistaEquipo(res, { error: 'Ya pediste varios enlaces. Prueba en un rato.' }); return; }
    const token = await crearEnlace(u, 'invitacion', res.locals.usuario.nombre);
    await vistaEquipo(res, { enlace: `${base()}/clave/${token}`, enlacePara: u.nombre });
  });

  app.post('/panel/:slug/equipo/quitar', conSesion, async (req, res) => {
    const u = await otroDelNegocio(res, String(req.body.id));
    if (!u || u.id === res.locals.usuario.id) { res.status(400); await vistaEquipo(res, { error: 'No puedes quitarte el acceso a ti mismo.' }); return; }
    await pool.query('UPDATE usuarios SET activo = false WHERE id = $1', [u.id]);
    await pool.query('UPDATE enlaces_usuario SET usado_en = now() WHERE usuario_id = $1 AND usado_en IS NULL', [u.id]);
    await vistaEquipo(res, { ok: `${u.nombre} ya no puede entrar.` });
  });

  app.post('/panel/:slug/equipo/devolver', conSesion, async (req, res) => {
    const u = await otroDelNegocio(res, String(req.body.id));
    if (!u) { res.status(404); await vistaEquipo(res, { error: 'No encontramos a esa persona.' }); return; }
    await pool.query('UPDATE usuarios SET activo = true WHERE id = $1', [u.id]);
    await vistaEquipo(res, { ok: `${u.nombre} puede entrar de nuevo.` });
  });
}
