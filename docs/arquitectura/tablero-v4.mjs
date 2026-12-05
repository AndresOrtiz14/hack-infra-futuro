// Tablero v4: un solo sistema = gestión (HiGestio) + fidelización (LoyalGrowth) + capa de la plata.
// Uso: node tablero-v4.mjs [contenido.json]  → deja tablero-v4.json
import { readFileSync, writeFileSync } from 'node:fs';

const archivo = process.argv[2] ?? new URL('./contenido-v4.json', import.meta.url);
const C = JSON.parse(readFileSync(archivo, 'utf8'));

let n = 0;
const id = (p) => `${p}4-${(++n).toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
const seed = () => Math.floor(Math.random() * 2 ** 31);
const base = () => ({
  angle: 0, strokeColor: '#1e1e1e', backgroundColor: 'transparent', fillStyle: 'solid',
  strokeWidth: 2, strokeStyle: 'solid', roughness: 1, opacity: 100, groupIds: [], frameId: null,
  seed: seed(), version: 1, versionNonce: seed(), isDeleted: false, boundElements: null,
  updated: Date.now(), link: null, locked: false,
});
const els = [];

function texto(x, y, t, { size = 16, family = 5, color = '#1e1e1e', group } = {}) {
  const lineas = t.split('\n');
  const ancho = Math.max(...lineas.map((l) => l.length)) * size * 0.72;
  const alto = lineas.length * size * 1.25;
  els.push({ ...base(), id: id('t'), type: 'text', x, y, width: ancho, height: alto, strokeColor: color,
    groupIds: group ? [group] : [], roundness: null, text: t, originalText: t, fontSize: size,
    fontFamily: family, textAlign: 'left', verticalAlign: 'top', containerId: null,
    lineHeight: 1.25, autoResize: true });
}

function partir(t, max) {
  const out = []; let linea = '';
  for (const p of t.split(' ')) {
    if ((linea + ' ' + p).trim().length > max) { out.push(linea); linea = p; } else linea = (linea + ' ' + p).trim();
  }
  if (linea) out.push(linea);
  return out.join('\n');
}

function rect(x, y, w, h, fondo, { borde = '#1e1e1e', grosor = 2, estilo = 'solid', group } = {}) {
  els.push({ ...base(), id: id('r'), type: 'rectangle', x, y, width: w, height: h,
    backgroundColor: fondo, strokeColor: borde, strokeWidth: grosor, strokeStyle: estilo,
    groupIds: group ? [group] : [], roundness: { type: 3 } });
}

function caja(x, y, w, h, fondo, clave, { size = 16, borde, estilo } = {}) {
  const g = id('g');
  rect(x, y, w, h, fondo, { borde, estilo, group: g });
  let yy = y + 12;
  const { titulo, texto: t } = C[clave];
  if (titulo) { texto(x + 14, yy, titulo, { size: size + 4, group: g }); yy += (size + 4) * 1.25 + 8; }
  texto(x + 14, yy, t, { size, group: g });
}

function flecha(x1, y1, x2, y2, { color = '#1e1e1e', estilo = 'solid', doble = false } = {}) {
  els.push({ ...base(), id: id('a'), type: 'arrow', x: x1, y: y1, width: Math.abs(x2 - x1),
    height: Math.abs(y2 - y1), strokeColor: color, strokeStyle: estilo, roundness: { type: 2 },
    points: [[0, 0], [x2 - x1, y2 - y1]], lastCommittedPoint: null, startBinding: null,
    endBinding: null, startArrowhead: doble ? 'arrow' : null, endArrowhead: 'arrow', elbowed: false });
}

const AZUL = '#a5d8ff', AZUL_FONDO = '#e7f5ff', AZUL_FUERTE = '#74c0fc', VERDE = '#b2f2bb',
  VERDE_FONDO = '#ebfbee', ROJO = '#ffc9c9', GRIS = '#e9ecef', LILA = '#d0bfff', LILA_FONDO = '#f3f0ff',
  AMARILLO = '#ffec99';

const W = 1720, XR = 1780, WR = 400;

// Título, bajada y leyenda
texto(0, -175, C.titulo.texto, { size: 36 });
texto(0, -122, partir(C.bajada.texto, 108), { size: 18, color: '#495057' });
{
  const lineas = C.leyenda.texto.split('\n');
  const colores = [AZUL, VERDE, LILA, GRIS, ROJO, AMARILLO];
  rect(XR, -232, WR, 24 + lineas.length * 26, 'transparent', { borde: '#868e96', estilo: 'dashed' });
  lineas.forEach((l, i) => {
    rect(XR + 16, -220 + i * 26, 26, 18, colores[i] ?? GRIS, { grosor: 1 });
    texto(XR + 54, -222 + i * 26, l, { size: 16 });
  });
}

// A. Quién lo usa
texto(0, -40, 'QUIÉN LO USA', { size: 20, color: '#1971c2' });
const AW = (W - 3 * 30) / 4, AH = 125;
['a1', 'a2', 'a3', 'a4'].forEach((k, i) => caja(i * (AW + 30), 0, AW, AH, k === 'a2' || k === 'a3' ? VERDE : AZUL, k));

// B. Fidelización (izquierda, reciclada) y capa de la plata (derecha, nueva)
const BY = 185, BH = 540;
const FW = 680, PX = FW + 30, PW = W - PX;
rect(0, BY, FW, BH, AZUL_FONDO, { borde: '#1971c2', grosor: 3 });
texto(16, BY + 14, C.fide.texto, { size: 18, color: '#1864ab' });
const FBW = (FW - 32 - 26) / 2, FBH = 128;
['f1', 'f2', 'f3', 'f4', 'f5', 'f6'].forEach((k, i) =>
  caja(16 + (i % 2) * (FBW + 26), BY + 52 + Math.floor(i / 2) * (FBH + 16), FBW, FBH, AZUL, k));
texto(16, BY + BH - 52, C.notaFide.texto, { size: 16, color: '#1864ab' });

rect(PX, BY, PW, BH, VERDE_FONDO, { borde: '#2f9e44', grosor: 3 });
texto(PX + 16, BY + 12, C.plata.texto, { size: 22, color: '#2b8a3e' });
const PBW = (PW - 32 - 2 * 26) / 3, PBH = 185, PR1 = BY + 56, PR2 = PR1 + PBH + 26;
const col = (i) => PX + 16 + i * (PBW + 26);
caja(col(0), PR1, PBW, PBH, VERDE, 'b1');
caja(col(1), PR1, PBW, PBH, VERDE, 'b2');
caja(col(2), PR1, PBW, PBH, VERDE, 'b3');
caja(col(2), PR2, PBW, PBH, VERDE, 'b4');
caja(col(1), PR2, PBW, PBH, VERDE, 'b5');
caja(col(0), PR2, PBW, PBH, ROJO, 'b6');
flecha(col(1) - 24, PR1 + 92, col(1) - 3, PR1 + 92, { color: '#2f9e44' });
flecha(col(2) - 24, PR1 + 92, col(2) - 3, PR1 + 92, { color: '#2f9e44' });
flecha(col(2) + PBW / 2, PR1 + PBH + 3, col(2) + PBW / 2, PR2 - 3, { color: '#2f9e44' });
texto(PX + 16, BY + BH - 52, C.notaPlata.texto, { size: 16, color: '#2b8a3e' });

// Canales hacia las capas
const centroA = (i) => i * (AW + 30) + AW / 2;
flecha(centroA(1) - 40, AH + 4, FW - 120, BY - 4, { color: '#1971c2' });       // cliente → su tarjeta
flecha(centroA(1) + 40, AH + 4, PX + 80, BY - 4, { color: '#2f9e44' });        // cliente → cobro
flecha(centroA(2), AH + 4, centroA(2), BY - 4, { color: '#2f9e44', doble: true }); // dueño ↔ agente

// Franja: un solo sistema
const UY = BY + BH + 40, UH = 180;
rect(0, UY, W, UH, LILA_FONDO, { borde: '#7048e8', grosor: 3 });
texto(16, UY + 12, C.uno.texto, { size: 20, color: '#5f3dc4' });
const UW = (W - 32 - 4 * 16) / 5;
['u1', 'u2', 'u3', 'u4', 'u5'].forEach((k, i) => caja(16 + i * (UW + 16), UY + 50, UW, 116, LILA, k));
flecha(FW / 2, BY + BH + 4, FW / 2, UY - 4, { color: '#5f3dc4', doble: true });
flecha(PX + PW / 2, BY + BH + 4, PX + PW / 2, UY - 4, { color: '#5f3dc4', doble: true });

// C. Gestión (HiGestio reciclado)
const CY = UY + UH + 80, CH = 610;
flecha(W / 2, UY + UH + 6, W / 2, CY - 6, { doble: true, color: '#1971c2' });
texto(W / 2 + 20, UY + UH + 26, C.puente.texto, { size: 16, color: '#1971c2' });
rect(0, CY, W, CH, AZUL_FONDO, { borde: '#1971c2', grosor: 3 });
texto(16, CY + 12, C.gestion.texto, { size: 22, color: '#1864ab' });
texto(16, CY + 52, C.c1.texto, { size: 16, color: '#1971c2' });
const C1Y = CY + 78, C1H = 140;
caja(16, C1Y, 400, C1H, AZUL, 'ventas');
caja(436, C1Y, 520, C1H, AZUL_FUERTE, 'fiscal', { borde: '#1864ab' });
caja(976, C1Y, 320, C1H, AZUL, 'maquina');
caja(1316, C1Y, W - 16 - 1316, C1H, AZUL, 'web');
flecha(418, C1Y + 70, 434, C1Y + 70, { color: '#1864ab' });
texto(16, C1Y + C1H + 16, C.c2.texto, { size: 16, color: '#1971c2' });
const C2Y = C1Y + C1H + 42, C2H = 125, C2W = (W - 32 - 5 * 16) / 6;
['tesoreria', 'clientes', 'catalogo', 'inventario', 'compras', 'despacho'].forEach((k, i) =>
  caja(16 + i * (C2W + 16), C2Y, C2W, C2H, AZUL, k));
texto(16, C2Y + C2H + 16, C.c3.texto, { size: 16, color: '#1971c2' });
const C3Y = C2Y + C2H + 42, C3H = 110, C3W = (W - 32 - 4 * 16) / 5;
['identidad', 'tenancy', 'suscripciones', 'notificaciones', 'informes'].forEach((k, i) =>
  caja(16 + i * (C3W + 16), C3Y, C3W, C3H, AZUL, k));

// D. Datos y despliegue
const DY = CY + CH + 40;
texto(0, DY, C.datos.texto, { size: 20, color: '#1971c2' });
const DW = (W - 2 * 30) / 3, DBY = DY + 40, DH = 160;
caja(0, DBY, DW, DH, AZUL, 'postgres');
caja(DW + 30, DBY, DW, DH, AZUL, 'eventos');
caja(2 * (DW + 30), DBY, DW, DH, GRIS, 'dokploy');
flecha(DW / 2, CY + CH + 4, DW / 2, DBY - 4, { color: '#1971c2' });

// Columna derecha: sistemas externos, al lado de la parte que los usa
texto(XR, -36, 'SISTEMAS EXTERNOS', { size: 20, color: '#495057' });
caja(XR, 0, WR, AH, GRIS, 'wallets', { estilo: 'dashed' });
const externos = [
  ['whatsapp', BY, 150, 'solid'], ['payku', BY + 190, 150, 'solid'], ['velum', BY + 380, 150, 'solid'],
  ['sii', CY, 120, 'solid'], ['maquinas', CY + 135, 80, 'solid'], ['flow', CY + 230, 80, 'solid'],
  ['resend', CY + 325, 80, 'solid'], ['fintoc', CY + 420, 130, 'dashed'],
];
for (const [k, y, h, estilo] of externos) {
  caja(XR, y, WR, h, GRIS, k);
  flecha(W + 4, y + h / 2, XR - 4, y + h / 2, { color: '#495057', estilo });
}
caja(XR, DY, WR, 200, AMARILLO, 'reciclaje');

const alto = DBY + DH + 60 + 240;
const marco = { ...base(), id: id('f'), type: 'frame', x: -60, y: -240, width: XR + WR + 120, height: alto,
  roundness: null, name: 'Infrafuturo: un solo sistema v4 (diagrama Opus 5.5 · textos Fable 5.2)' };
for (const e of els) e.frameId = marco.id;

writeFileSync(new URL('./tablero-v4.json', import.meta.url),
  JSON.stringify({ type: 'excalidraw/clipboard', elements: [...els, marco], files: {} }));
console.log(`${els.length} elementos · marco ${marco.width}×${marco.height}`);
