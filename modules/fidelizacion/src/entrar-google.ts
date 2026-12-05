// Entrar con Google: la puerta, sus reglas y el botón.
//
// Reglas (las mismas de HiGestio):
// - Google dice quién eres; el local decide si te conoce. Entrar con Google no crea personas en un local ajeno:
//   solo pasa quien ya tiene usuario con ese correo, o quien vinculó esa cuenta de Google.
// - El correo que Google no verificó no sirve.
// - Lo delicado es el aud: sin comprobarlo, un token de Google emitido para cualquier otra aplicación serviría acá.
// - Sin GOOGLE_CLIENT_ID la puerta queda apagada: no se dibuja el botón y las rutas rechazan.
// - Cada botón lleva un nonce que vive en una cookie: un token sacado de otra página o reusado no entra.
import { randomBytes, timingSafeEqual } from 'node:crypto';
import type { Request, Response } from 'express';
import { OAuth2Client } from 'google-auth-library';
import { e } from './vistas.js';

export interface IdentidadGoogle { sub: string; correo: string; verificado: boolean; nonce?: string }
type Verificador = (token: string, clienteId: string) => Promise<IdentidadGoogle | null>;

export const clienteGoogle = () => process.env.GOOGLE_CLIENT_ID?.trim() ?? '';
export const googleListo = () => clienteGoogle() !== '';

const oauth = new OAuth2Client();
const verificadorReal: Verificador = async (token, clienteId) => {
  try {
    // La librería oficial revisa la firma contra las llaves de Google (que rotan), iss, vencimiento y aud.
    const ticket = await oauth.verifyIdToken({ idToken: token, audience: clienteId });
    const datos = ticket.getPayload();
    if (!datos?.sub || !datos.email) return null;
    return { sub: datos.sub, correo: datos.email.trim().toLowerCase(), verificado: datos.email_verified === true, nonce: datos.nonce };
  } catch {
    // Un token vencido o mal firmado es normal cuando alguien reintenta tarde: no es un error del servicio.
    return null;
  }
};
let verificador: Verificador = verificadorReal;

/** Solo para las pruebas: no hay cómo pedirle a Google un token de verdad desde una prueba. */
export function usarVerificadorGoogle(v: Verificador | null): void { verificador = v ?? verificadorReal; }

const COOKIE = 'g_nonce';
const iguales = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
const cookieDe = (req: Request, nombre: string) =>
  req.headers.cookie?.split(';').map((c) => c.trim().split('=')).find(([k]) => k === nombre)?.[1];

/** Crea el nonce del botón y lo deja en una cookie corta. Se llama al dibujar una página con el botón. */
export function nonceGoogle(res: Response): string {
  if (!googleListo()) return '';
  const nonce = randomBytes(18).toString('base64url');
  const segura = (process.env.BASE_URL ?? '').startsWith('https://') ? '; Secure' : '';
  res.append('Set-Cookie', `${COOKIE}=${nonce}; Path=/; HttpOnly; SameSite=Lax; Max-Age=900${segura}`);
  return nonce;
}

/**
 * Verifica lo que mandó el botón. Devuelve la identidad solo si el token es de Google, para nosotros,
 * con el correo verificado y con el nonce de esta misma persona. El nonce se gasta: sirve una vez.
 */
export async function identidadGoogle(req: Request, res: Response): Promise<IdentidadGoogle | null> {
  const token = typeof req.body?.credencial === 'string' ? req.body.credencial : '';
  const esperado = cookieDe(req, COOKIE) ?? '';
  res.append('Set-Cookie', `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
  if (!googleListo() || !token || token.length > 4096 || !esperado) return null;
  const identidad = await verificador(token, clienteGoogle());
  if (!identidad?.verificado || !identidad.nonce || !iguales(identidad.nonce, esperado)) return null;
  return identidad;
}

export type TextoGoogle = 'signin_with' | 'signup_with' | 'continue_with';

/**
 * El botón oficial de Google. Al elegir la cuenta, el token va al formulario indicado y se envía.
 * Sin GOOGLE_CLIENT_ID no dibuja nada. formulario: id de un formulario de la página, o se crea uno propio hacia accion.
 */
export function botonGoogle(o: { nonce: string; texto: TextoGoogle; accion?: string; formulario?: string; tema?: 'oscuro' | 'claro'; campos?: string }): string {
  if (!googleListo() || !o.nonce) return '';
  const id = o.formulario ?? `g-${randomBytes(4).toString('hex')}`;
  const propio = o.formulario ? '' : `<form id="${id}" method="post" action="${e(o.accion ?? '')}" hidden>${o.campos ?? ''}<input type="hidden" name="credencial"></form>`;
  return `${propio}<div class="g-caja" data-g-boton data-form="${id}" data-texto="${o.texto}" data-tema="${o.tema === 'claro' ? 'outline' : 'filled_black'}"><span class="g-carga">Cargando Google…</span></div>
<style>.g-caja{min-height:44px;display:flex;justify-content:center;align-items:center}.g-caja iframe{margin:0 auto!important}.g-carga{font-size:13px;opacity:.6}</style>
<script>(function(){
  if (window.__gIniciado) return; window.__gIniciado = true;
  function dibujar(){
    // Una página lleva un solo botón: el token va a su formulario.
    var cajas = document.querySelectorAll('[data-g-boton]');
    if (!cajas.length) return;
    var form = document.getElementById(cajas[0].getAttribute('data-form'));
    google.accounts.id.initialize({ client_id: ${JSON.stringify(clienteGoogle())}, nonce: ${JSON.stringify(o.nonce)}, ux_mode: 'popup', auto_select: false, cancel_on_tap_outside: true, itp_support: true,
      callback: function(r){ if (!form || !r || !r.credential) return; var campo = form.querySelector('input[name=credencial]'); if (!campo) { campo = document.createElement('input'); campo.type = 'hidden'; campo.name = 'credencial'; form.appendChild(campo); } campo.value = r.credential; form.submit(); } });
    cajas.forEach(function(caja){
      caja.innerHTML = '';
      var ancho = Math.max(200, Math.min(400, Math.round(caja.getBoundingClientRect().width || 320)));
      google.accounts.id.renderButton(caja, { type: 'standard', theme: caja.getAttribute('data-tema'), size: 'large', shape: 'pill', text: caja.getAttribute('data-texto'), logo_alignment: 'center', width: ancho, locale: 'es' });
    });
  }
  var s = document.createElement('script'); s.src = 'https://accounts.google.com/gsi/client'; s.async = true; s.defer = true;
  s.onload = dibujar;
  s.onerror = function(){ document.querySelectorAll('[data-g-boton] .g-carga').forEach(function(x){ x.textContent = 'No se pudo cargar Google. Usa tu correo.'; }); };
  document.head.appendChild(s);
})();</script>`;
}
