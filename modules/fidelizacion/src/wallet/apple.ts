import { readFileSync } from 'node:fs';
import http2 from 'node:http2';
import { deflateSync } from 'node:zlib';
import { PKPass } from 'passkit-generator';
import { pool } from '../db.js';
import { CABECERA, cabeceraSvg, codigoLegible, estiloReal, FRANJA, franjaSvg, iconoSvg, letraDe, paletaDe, textosTarjeta } from '../marca/diseno.js';
import { png } from './imagenes.js';
import { momentoDe, programaPrincipal, type Tarjeta } from './tarjeta.js';

export const appleConfigurado = () =>
  Boolean(process.env.APPLE_PASS_TYPE_ID && process.env.APPLE_TEAM_ID && process.env.APPLE_CERT_PATH && process.env.APPLE_KEY_PATH && process.env.APPLE_WWDR_PATH);

function crc32(buf: Buffer): number {
  let c = ~0;
  for (const byte of buf) {
    c ^= byte;
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return ~c >>> 0;
}

/** Un PNG de color sólido, para no depender de archivos de imagen por negocio. */
export function pngSolido(lado: number, colorHex: string): Buffer {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(colorHex.slice(i, i + 2), 16)) as [number, number, number];
  const fila = Buffer.concat([Buffer.from([0]), Buffer.alloc(lado * 3).map((_, i) => [r, g, b][i % 3]!)]);
  const bloque = (tipo: string, datos: Buffer) => {
    const largo = Buffer.alloc(4);
    largo.writeUInt32BE(datos.length);
    const cuerpo = Buffer.concat([Buffer.from(tipo), datos]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(cuerpo));
    return Buffer.concat([largo, cuerpo, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(lado, 0);
  ihdr.writeUInt32BE(lado, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    bloque('IHDR', ihdr),
    bloque('IDAT', deflateSync(Buffer.concat(Array(lado).fill(fila)))),
    bloque('IEND', Buffer.alloc(0)),
  ]);
}

const rgb = (hex: string) => `rgb(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(',')})`;
const derecha = { textAlignment: 'PKTextAlignmentRight' };

/** El reverso, en orden: lo útil arriba, lo legal y la marca al final. */
function reverso(t: Tarjeta): Record<string, unknown>[] {
  const base = process.env.BASE_URL ?? '';
  const d = t.diseno;
  const principal = programaPrincipal(t);
  const otros = t.programas.filter((o) => o !== principal);
  const meses = (dias: number) => (dias % 30 === 0 ? `${dias / 30} ${dias === 30 ? 'mes' : 'meses'}` : `${dias} días`);
  return [
    // Es el único campo con changeMessage: así cada aviso suena una vez y lo demás cambia en silencio.
    ...(t.ultimo_aviso ? [{ key: 'aviso', label: 'Último aviso', value: t.ultimo_aviso, changeMessage: '%@' }] : []),
    ...(principal ? [{
      key: 'como', label: 'Cómo funciona',
      value: `Di tu ID ${codigoLegible(t.codigo)} al pagar. Cada ${principal.modo === 'por_unidad' ? 'producto' : 'compra'} suma 1 sello y con ${principal.meta} te llevas ${principal.premio}. Tus sellos duran ${meses(principal.vigencia_sellos_dias)} desde tu última compra.`,
    }] : []),
    ...(t.premios.length ? [{ key: 'premios', label: 'Tus premios', value: t.premios.map((r) => `${r.premio} · clave ${r.clave} · sirve hasta el ${new Date(r.vence_en).toLocaleDateString('es-CL', { timeZone: 'America/Santiago', day: 'numeric', month: 'long' })}`).join('\n') }] : []),
    ...otros.map((o) => ({ key: `p_${o.id}`, label: o.nombre, value: `${Math.min(o.sellos, o.meta)} de ${o.meta} para ${o.premio}` })),
    ...(d.datos ? [{ key: 'local', label: d.nombre, value: d.datos }] : []),
    ...(base ? [{ key: 'web', label: 'Tu tarjeta en la web', value: `${base}/tarjeta/${t.token_wallet}`, attributedValue: `<a href="${base}/tarjeta/${t.token_wallet}">Ver mis sellos y premios</a>` }] : []),
    { key: 'datos', label: 'Tus datos', value: `${d.nombre} anota tus compras para darte sellos. Puedes dejar de recibir ofertas cuando quieras.` },
    { key: 'marca', label: 'Funciona con', value: 'LoyalGrowth' },
  ];
}

export function definicionPase(tarjeta: Tarjeta): Record<string, unknown> {
  const base = process.env.BASE_URL ?? '';
  const d = tarjeta.diseno;
  const p = paletaDe(d);
  const m = momentoDe(tarjeta);
  const t = textosTarjeta(m, tarjeta.nombre, tarjeta.codigo, m.tipo === 'sellos' ? estiloReal(d, m.meta) : d.estilo);
  // Cada campo se llama por lo que es (nombre, falta, premio, clave, vence): Apple compara por nombre al actualizar.
  const campos = t.campos.map(([label, value, der]) => ({ key: label === 'Te falta' ? 'falta' : label.toLowerCase(), label, value, ...(der ? derecha : {}) }));
  const definicion: Record<string, unknown> = {
    formatVersion: 1,
    passTypeIdentifier: process.env.APPLE_PASS_TYPE_ID,
    teamIdentifier: process.env.APPLE_TEAM_ID,
    organizationName: d.nombre,
    description: `Tarjeta de sellos de ${d.nombre}`,
    serialNumber: tarjeta.id,
    backgroundColor: rgb(p.fondo),
    foregroundColor: rgb(p.texto),
    labelColor: rgb(p.etiqueta),
    // Sin logoText: el nombre ya va dibujado en el logo, con la letra del local.
    storeCard: {
      headerFields: [{ key: 'cab', label: t.cabecera[0], value: t.cabecera[1], ...derecha }],
      // Sin campo principal: lo que lleva juntado va dibujado en la franja, igual que en Google y en la web.
      primaryFields: [],
      secondaryFields: campos,
      // Sin código, el ID tiene que verse igual: va abajo si la cabecera muestra otra cosa.
      auxiliaryFields: d.codigo === 'ninguno' && t.cabecera[0] !== 'ID' ? [{ key: 'id', label: 'ID', value: codigoLegible(tarjeta.codigo) }] : [],
      backFields: reverso(tarjeta),
    },
  };
  if (d.codigo !== 'ninguno') {
    definicion.barcodes = [{ format: d.codigo === 'qr' ? 'PKBarcodeFormatQR' : 'PKBarcodeFormatCode128', message: tarjeta.codigo, messageEncoding: 'iso-8859-1', altText: codigoLegible(tarjeta.codigo) }];
  }
  // El texto de cercanía lo muestra el propio teléfono al pasar cerca; sin texto no se sugiere nada.
  if (tarjeta.texto_cercania && tarjeta.ubicaciones.length > 0) {
    definicion.locations = tarjeta.ubicaciones.map((u) => ({ latitude: u.latitud, longitude: u.longitud, relevantText: tarjeta.texto_cercania }));
  }
  if (base.startsWith('https://')) {
    definicion.webServiceURL = `${base}/apple`;
    definicion.authenticationToken = tarjeta.token_wallet;
  }
  return definicion;
}

/** Las imágenes del pase: la franja con los sellos, el logo redondo y el ícono de los avisos, en 1x, 2x y 3x. */
export function imagenesPase(tarjeta: Tarjeta): Record<string, Buffer> {
  const d = tarjeta.diseno;
  const franja = franjaSvg(d, momentoDe(tarjeta));
  const cabecera = cabeceraSvg(d);
  const letra = letraDe(d);
  const icono = iconoSvg(d, 87);
  const archivos: Record<string, Buffer> = {};
  for (const [sufijo, x] of [['', 1], ['@2x', 2], ['@3x', 3]] as const) {
    archivos[`strip${sufijo}.png`] = png(franja, FRANJA.ancho * x);
    archivos[`logo${sufijo}.png`] = png(cabecera, CABECERA.ancho * x, letra);
    archivos[`icon${sufijo}.png`] = png(icono, 29 * x);
  }
  return archivos;
}

export function generarPase(tarjeta: Tarjeta): Buffer {
  const pase = new PKPass(
    { 'pass.json': Buffer.from(JSON.stringify(definicionPase(tarjeta))), ...imagenesPase(tarjeta) },
    {
      wwdr: readFileSync(process.env.APPLE_WWDR_PATH!),
      signerCert: readFileSync(process.env.APPLE_CERT_PATH!),
      signerKey: readFileSync(process.env.APPLE_KEY_PATH!),
      signerKeyPassphrase: process.env.APPLE_KEY_PASSPHRASE,
    },
  );
  return pase.getAsBuffer();
}

/** Avisa a los iPhone registrados que su tarjeta cambió; ellos la piden de nuevo. */
export async function avisarApple(clienteId: string): Promise<void> {
  if (!appleConfigurado()) return;
  const { rows } = await pool.query<{ push_token: string }>('SELECT push_token FROM apple_registros WHERE serial = $1', [clienteId]);
  if (rows.length === 0) return;
  const sesion = http2.connect('https://api.push.apple.com', {
    cert: readFileSync(process.env.APPLE_CERT_PATH!),
    key: readFileSync(process.env.APPLE_KEY_PATH!),
    passphrase: process.env.APPLE_KEY_PASSPHRASE,
  });
  try {
    const estados = await Promise.all(rows.map(({ push_token: token }) => new Promise<number>((listo) => {
      const pedido = sesion.request({ ':method': 'POST', ':path': `/3/device/${token}`, 'apns-topic': process.env.APPLE_PASS_TYPE_ID! });
      let estado = 0;
      pedido.setTimeout(10_000, () => pedido.close());
      pedido.on('response', (cabeceras) => { estado = Number(cabeceras[':status']); pedido.close(); });
      pedido.on('close', () => listo(estado));
      pedido.on('error', () => listo(0));
      pedido.end('{}');
    })));
    // 410: quitó la tarjeta. 400: el token no sirve. Ninguno se arregla reintentando, así que se borran.
    const definitivos = (e: number) => e === 410 || e === 400;
    const quitados = rows.filter((_, i) => definitivos(estados[i]!)).map((r) => r.push_token);
    if (quitados.length) await pool.query('DELETE FROM apple_registros WHERE serial = $1 AND push_token = ANY($2)', [clienteId, quitados]);
    // Solo vale la pena reintentar si algún teléfono vivo no recibió el empujón (caída, 429 o 5xx).
    if (estados.some((e) => e !== 200 && !definitivos(e))) throw new Error(`Apple no aceptó el aviso (${estados.join(', ')})`);
  } finally {
    sesion.close();
  }
}
