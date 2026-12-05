import { e } from './vistas.js';

const base = () => process.env.BASE_URL ?? '';

/** Manda un correo por Resend. Sin llave, en local, deja el enlace en la consola. Nunca lanza. */
async function mandar(para: string, asunto: string, html: string, enlace: string): Promise<boolean> {
  const llave = process.env.RESEND_API_KEY;
  if (!llave) {
    if (process.env.NODE_ENV !== 'production' && process.env.NODE_ENV !== 'test') console.log(`Correo de prueba para ${para}: ${enlace}`);
    return false;
  }
  try {
    const respuesta = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { authorization: `Bearer ${llave}`, 'content-type': 'application/json' },
      body: JSON.stringify({ from: process.env.CORREO_DESDE, to: para, subject: asunto, html }),
    });
    return respuesta.ok;
  } catch {
    return false;
  }
}

/** Manda la tarjeta. Una falla no impide inscribir: se puede reenviar desde la caja. */
export async function enviarCorreoTarjeta(negocio: string, cliente: { nombre: string; correo: string; token_wallet: string }): Promise<boolean> {
  const enlace = `${base()}/tarjeta/${cliente.token_wallet}`;
  return mandar(cliente.correo, `Tu tarjeta de ${negocio}`,
    `<p>Hola, ${e(cliente.nombre)}.</p><p>${e(negocio)} te inscribió en su programa de sellos. Abre este enlace para aceptar y guardar tu tarjeta en el teléfono:</p><p><a href="${e(enlace)}">Agregar mi tarjeta</a></p><p>Si no pediste esto, ignora este correo.</p>`,
    enlace);
}

export async function enviarInvitacion(para: { nombre: string; correo: string }, quien: string, negocio: string, rol: 'dueno' | 'cajero', token: string): Promise<boolean> {
  const enlace = `${base()}/clave/${token}`;
  const como = rol === 'dueno' ? 'dueño' : 'cajero';
  return mandar(para.correo, `${quien} te invitó a ${negocio}`,
    `<p>Hola, ${e(para.nombre)}.</p><p>${e(quien)} te invitó a ${e(negocio)} en LoyalGrowth como ${como}. Crea tu clave con este enlace; dura 2 días y sirve una vez:</p><p><a href="${e(enlace)}">Crear mi clave</a></p><p>Si no esperabas esta invitación, ignora este correo.</p>`,
    enlace);
}

/** Aviso de seguridad: la clave cambió. Si no fue la persona, sabe que tiene que pedir otra. */
export async function enviarClaveCambiada(para: { nombre: string; correo: string }): Promise<boolean> {
  const enlace = `${base()}/olvide?correo=${encodeURIComponent(para.correo)}`;
  return mandar(para.correo, 'Tu clave de LoyalGrowth cambió',
    `<p>Hola, ${e(para.nombre)}.</p><p>Tu clave de LoyalGrowth acaba de cambiar y se cerraron tus otras sesiones abiertas.</p><p>Si no fuiste tú, crea una clave nueva ahora: <a href="${e(enlace)}">crear clave nueva</a>.</p>`,
    enlace);
}

export async function enviarRecuperar(para: { nombre: string; correo: string }, token: string): Promise<boolean> {
  const enlace = `${base()}/clave/${token}`;
  return mandar(para.correo, 'Crea una clave nueva para LoyalGrowth',
    `<p>Hola, ${e(para.nombre)}.</p><p>Pediste crear una clave nueva. Este enlace dura 30 minutos y sirve una vez:</p><p><a href="${e(enlace)}">Crear clave nueva</a></p><p>Si no lo pediste tú, ignora este correo: tu clave sigue igual.</p>`,
    enlace);
}
