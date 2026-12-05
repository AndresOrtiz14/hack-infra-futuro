import { createSign } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { codigoLegible, fechaCorta, paletaDe } from '../marca/diseno.js';
import { momentoDe, programaPrincipal, tarjetaPorId, type Tarjeta } from './tarjeta.js';

interface Cuenta { client_email: string; private_key: string }

export const googleConfigurado = () => Boolean(process.env.GOOGLE_ISSUER_ID && process.env.GOOGLE_SERVICE_ACCOUNT_PATH);
const cuenta = (): Cuenta => JSON.parse(readFileSync(process.env.GOOGLE_SERVICE_ACCOUNT_PATH!, 'utf8'));
const b64 = (valor: string | Buffer) => Buffer.from(valor).toString('base64url');

function firmar(payload: object, llave: string): string {
  const cuerpo = `${b64(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))}.${b64(JSON.stringify(payload))}`;
  return `${cuerpo}.${createSign('RSA-SHA256').update(cuerpo).sign(llave).toString('base64url')}`;
}

const idClase = (t: Tarjeta) => `${process.env.GOOGLE_ISSUER_ID}.fidelizacion_${t.negocio_slug.replace(/[^\w]/g, '_')}`;
const idObjeto = (t: Tarjeta) => `${process.env.GOOGLE_ISSUER_ID}.${t.id}`;

/**
 * La imagen de la franja vive en una dirección sin datos del cliente: solo el local, cuántos sellos y la meta,
 * o de qué programa es el premio listo (la franja escribe el premio, como en Apple y en la web).
 */
export function estadoFranja(t: Tarjeta): string {
  const m = momentoDe(t);
  return m.tipo === 'sellos' ? `s${m.llenos}-${m.meta}` : m.tipo === 'premio' ? `premio-${t.premios[0]!.programa_id}` : m.tipo;
}
const version = (t: Tarjeta) => (t.tarjeta_disenada_en ? new Date(t.tarjeta_disenada_en).getTime().toString(36) : '0');

export function objetoGoogle(t: Tarjeta) {
  const base = process.env.BASE_URL ?? '';
  const d = t.diseno;
  const m = momentoDe(t);
  const secundario = t.programas.find((o) => o !== programaPrincipal(t));
  return {
    id: idObjeto(t),
    classId: idClase(t),
    state: 'ACTIVE',
    accountId: codigoLegible(t.codigo),
    accountName: t.nombre,
    ...(d.codigo !== 'ninguno' && { barcode: { type: d.codigo === 'qr' ? 'QR_CODE' : 'CODE_128', value: t.codigo, alternateText: codigoLegible(t.codigo) } }),
    heroImage: { sourceUri: { uri: `${base}/franja/${t.negocio_slug}/${estadoFranja(t)}.png?v=${version(t)}` }, contentDescription: { defaultValue: { language: 'es', value: 'Tus sellos' } } },
    // Los mismos datos que Apple y la web: lo juntado va en la franja; acá el premio (o la clave del premio listo).
    loyaltyPoints: m.tipo === 'premio'
      ? { label: 'Clave', balance: { string: m.clave } }
      : { label: 'Premio', balance: { string: m.tipo === 'sellos' ? m.premio : 'Pronto' } },
    ...(m.tipo === 'premio'
      ? { secondaryLoyaltyPoints: { label: 'Vence', balance: { string: fechaCorta(m.vence) } } }
      : secundario && { secondaryLoyaltyPoints: { label: secundario.nombre, balance: { string: `${Math.min(secundario.sellos, secundario.meta)} de ${secundario.meta}` } } }),
    textModulesData: [
      ...t.premios.slice(0, 3).map((p, i) => ({ id: `premio_${i}`, header: p.premio, body: `Clave para canjear: ${p.clave}` })),
      ...(d.datos ? [{ id: 'local', header: d.nombre, body: d.datos }] : []),
    ],
    ...(base && { linksModuleData: { uris: [{ id: 'web', uri: `${base}/tarjeta/${t.token_wallet}`, description: 'Ver mis sellos y premios' }] } }),
  };
}

export function claseGoogle(t: Tarjeta) {
  const d = t.diseno;
  return {
    id: idClase(t),
    issuerName: d.nombre,
    programName: `Sellos de ${d.nombre}`,
    programLogo: { sourceUri: { uri: `${process.env.BASE_URL}/logo/${t.negocio_slug}.png?v=${version(t)}` } },
    // El logo ancho reemplaza al redondo arriba a la izquierda: lleva el nombre con la letra del local.
    wideProgramLogo: { sourceUri: { uri: `${process.env.BASE_URL}/cabecera/${t.negocio_slug}.png?v=${version(t)}` } },
    hexBackgroundColor: paletaDe(d).fondo,
    reviewStatus: 'UNDER_REVIEW',
  };
}

/** El enlace "Agregar a Google Wallet": crea la clase y el objeto al abrirlo. */
export function enlaceGoogle(t: Tarjeta): string {
  const { client_email: correo, private_key: llave } = cuenta();
  const jwt = firmar({
    iss: correo,
    aud: 'google',
    typ: 'savetowallet',
    iat: Math.floor(Date.now() / 1000),
    origins: [],
    payload: { loyaltyClasses: [claseGoogle(t)], loyaltyObjects: [objetoGoogle(t)] },
  }, llave);
  return `https://pay.google.com/gp/v/save/${jwt}`;
}

async function tokenDeAcceso(): Promise<string> {
  const { client_email: correo, private_key: llave } = cuenta();
  const ahora = Math.floor(Date.now() / 1000);
  const assertion = firmar({
    iss: correo,
    scope: 'https://www.googleapis.com/auth/wallet_object.issuer',
    aud: 'https://oauth2.googleapis.com/token',
    iat: ahora,
    exp: ahora + 3600,
  }, llave);
  const respuesta = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }),
  });
  if (!respuesta.ok) throw new Error(`Google rechazó la cuenta de servicio: ${respuesta.status}`);
  return ((await respuesta.json()) as { access_token: string }).access_token;
}

/** Actualiza la tarjeta en Google. Un 404 significa que el cliente no la agregó. */
export async function avisarGoogle(clienteId: string): Promise<void> {
  if (!googleConfigurado()) return;
  const tarjeta = await tarjetaPorId(clienteId);
  if (!tarjeta) return;
  const respuesta = await fetch(`https://walletobjects.googleapis.com/walletobjects/v1/loyaltyObject/${encodeURIComponent(idObjeto(tarjeta))}`, {
    method: 'PATCH',
    headers: { authorization: `Bearer ${await tokenDeAcceso()}`, 'content-type': 'application/json' },
    body: JSON.stringify(objetoGoogle(tarjeta)),
  });
  if (!respuesta.ok && respuesta.status !== 404) throw new Error(`Google Wallet respondió ${respuesta.status}`);
}

/** Manda un mensaje con notificación a la tarjeta de Google. Un 404: el cliente no la agregó. */
export async function mensajeGoogle(clienteId: string, aviso: { id: string; mensaje: string }): Promise<void> {
  if (!googleConfigurado()) return;
  const tarjeta = await tarjetaPorId(clienteId);
  if (!tarjeta) return;
  const respuesta = await fetch(`https://walletobjects.googleapis.com/walletobjects/v1/loyaltyObject/${encodeURIComponent(idObjeto(tarjeta))}/addMessage`, {
    method: 'POST',
    headers: { authorization: `Bearer ${await tokenDeAcceso()}`, 'content-type': 'application/json' },
    body: JSON.stringify({ message: { id: aviso.id, header: tarjeta.negocio_nombre, body: aviso.mensaje, messageType: 'TEXT_AND_NOTIFY' } }),
  });
  if (!respuesta.ok && respuesta.status !== 404) throw new Error(`Google Wallet respondió ${respuesta.status}`);
}

/** Cambió el diseño del local: color, nombre y logo viven en la clase, que es una por local. Un 404: nadie la agregó todavía. */
export async function actualizarClaseGoogle(clienteId: string): Promise<void> {
  if (!googleConfigurado()) return;
  const tarjeta = await tarjetaPorId(clienteId);
  if (!tarjeta) return;
  const respuesta = await fetch(`https://walletobjects.googleapis.com/walletobjects/v1/loyaltyClass/${encodeURIComponent(idClase(tarjeta))}`, {
    method: 'PATCH',
    headers: { authorization: `Bearer ${await tokenDeAcceso()}`, 'content-type': 'application/json' },
    body: JSON.stringify(claseGoogle(tarjeta)),
  });
  if (!respuesta.ok && respuesta.status !== 404) throw new Error(`Google Wallet respondió ${respuesta.status}`);
}
