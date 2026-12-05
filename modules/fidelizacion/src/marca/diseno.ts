// El diseño de la tarjeta del cliente: una sola fuente para la wallet de Apple, la de Google,
// la página web y la vista previa del panel. Diseño aprobado en el lienzo "LoyalGrowth · entrar",
// mesas "La base de la tarjeta" y "Hazla tuya" (forma A1, color del local).
import QRCode from 'qrcode';
import { e } from '../vistas.js';
import { LETRA_BASE, medidasImagen, medirTexto, png, type Letra } from '../wallet/imagenes.js';
import { SIMBOLO_TRAZOS, SIMBOLO_VIEWBOX } from './simbolo-lg.js';

export const ICONOS = {
  taza: ['Taza', 'M5 9h11v4a5.5 5.5 0 0 1-11 0zM16 10.5h1.5a2.5 2.5 0 0 1 0 5H16M8 6c.6-1 .6-2 0-3M11.5 6c.6-1 .6-2 0-3'],
  pan: ['Pan', 'M4 11a4 4 0 0 1 4-4h8a4 4 0 0 1 4 4 2 2 0 0 1-2 2v5H6v-5a2 2 0 0 1-2-2zM9.5 10v3M14.5 10v3'],
  pizza: ['Pizza', 'M12 3 4 18.5a16 16 0 0 0 16 0zM10 11.5h.01M14 13.5h.01M11 15.5h.01'],
  helado: ['Helado', 'M7.5 10a4.5 4.5 0 0 1 9 0zM7.5 10 12 21l4.5-11'],
  hamburguesa: ['Hamburguesa', 'M4 11a8 5.5 0 0 1 16 0zM3.5 14h17M5 17h14a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3z'],
  estrella: ['Estrella', 'M12 3.5l2.6 5.3 5.8.8-4.2 4.1 1 5.8L12 16.8l-5.2 2.7 1-5.8-4.2-4.1 5.8-.8z'],
  corazon: ['Corazón', 'M12 20s-7.5-4.6-7.5-10A4.2 4.2 0 0 1 12 7.6 4.2 4.2 0 0 1 19.5 10c0 5.4-7.5 10-7.5 10z'],
  hoja: ['Hoja', 'M5 19c0-8 5-13.5 14-14 0 9-5 14-14 14zM5 19l7-7'],
} as const;
export type Icono = keyof typeof ICONOS;
export const ESTILOS = { circulos: 'Círculos', timbres: 'Timbres', barra: 'Barra' } as const;
/** El fondo de la tarjeta: la aurora (los tonos del local fluyendo) o el color del local sólido, con la misma textura. */
export const FONDOS = { aurora: 'Aurora', liso: 'Sólido' } as const;
export const CODIGOS = { qr: 'QR', barras: 'Barras', ninguno: 'Sin código' } as const;
/** Qué tan rápido se mueve la aurora en la web. En la wallet siempre queda quieta. */
export const MOVIMIENTOS = { quieta: 'Quieta', suave: 'Suave', viva: 'Viva' } as const;
export type Movimiento = keyof typeof MOVIMIENTOS;
export type Estilo = keyof typeof ESTILOS;
export type Fondo = keyof typeof FONDOS;
export type Codigo = keyof typeof CODIGOS;
export const CABECERAS = { logo_nombre: 'Logo y nombre', logo: 'Solo el logo', nombre: 'Solo el nombre' } as const;
export const RELLENOS = { blanco: 'Blanco', tarjeta: 'Color de la tarjeta' } as const;
export type Relleno = keyof typeof RELLENOS;
export type Cabecera = keyof typeof CABECERAS;

/** Las letras para el nombre del local. Cada una con su archivo y, si tiene, su versión gruesa. css es el nombre en Google Fonts. */
export const LETRAS: Record<string, { nombre: string; css: string; normal: Letra; negrita?: Letra }> = {
  manrope: { nombre: 'Moderna', css: 'Manrope', normal: { archivo: 'manrope-400', familia: 'Manrope ExtraLight', peso: 400 }, negrita: { archivo: 'manrope-800', familia: 'Manrope ExtraLight', peso: 800 } },
  montserrat: { nombre: 'Geométrica', css: 'Montserrat', normal: { archivo: 'montserrat-500', familia: 'Montserrat Thin', peso: 500 }, negrita: { archivo: 'montserrat-800', familia: 'Montserrat Thin', peso: 800 } },
  nunito: { nombre: 'Redondeada', css: 'Nunito', normal: { archivo: 'nunito-500', familia: 'Nunito ExtraLight', peso: 500 }, negrita: { archivo: 'nunito-800', familia: 'Nunito ExtraLight', peso: 800 } },
  playfair: { nombre: 'Elegante', css: 'Playfair Display', normal: { archivo: 'playfair-display-400', familia: 'Playfair Display', peso: 400 }, negrita: { archivo: 'playfair-display-800', familia: 'Playfair Display', peso: 800 } },
  lora: { nombre: 'Clásica', css: 'Lora', normal: { archivo: 'lora-400', familia: 'Lora', peso: 400 }, negrita: { archivo: 'lora-700', familia: 'Lora', peso: 700 } },
  fraunces: { nombre: 'Retro', css: 'Fraunces', normal: { archivo: 'fraunces-400', familia: 'Fraunces', peso: 400 }, negrita: { archivo: 'fraunces-800', familia: 'Fraunces', peso: 800 } },
  dmserif: { nombre: 'Vitrina', css: 'DM Serif Display', normal: { archivo: 'dm-serif-display-400', familia: 'DM Serif Display', peso: 400 } },
  bebas: { nombre: 'Titular', css: 'Bebas Neue', normal: { archivo: 'bebas-neue-400', familia: 'Bebas Neue', peso: 400 } },
  pacifico: { nombre: 'Letrero', css: 'Pacifico', normal: { archivo: 'pacifico-400', familia: 'Pacifico', peso: 400 } },
  caveat: { nombre: 'A mano', css: 'Caveat', normal: { archivo: 'caveat-500', familia: 'Caveat', peso: 500 }, negrita: { archivo: 'caveat-700', familia: 'Caveat', peso: 700 } },
};

/** Sobre esta meta los sellos no caben en dos filas: se dibuja la barra. */
export const MAX_SELLOS_DIBUJADOS = 12;

export interface Diseno {
  nombre: string;
  color: string;
  icono: Icono;
  estilo: Estilo;
  fondo: Fondo;
  codigo: Codigo;
  datos: string | null;
  /** El logo como data URI (png o jpeg), o null para usar las iniciales. */
  logo: string | null;
  /** Qué va arriba: el logo, el nombre escrito o los dos. Sin logo, siempre el nombre. */
  cabecera: Cabecera;
  letra: keyof typeof LETRAS;
  negrita: boolean;
  mayusculas: boolean;
  /** Cómo encuadró el local su logo en el cuadrado: zoom (null es el logo entero) y el punto del logo que queda al centro, de 0 a 1. */
  encuadre: { zoom: number | null; x: number; y: number };
  /** Con qué se pinta lo que el logo no alcanza a cubrir. */
  relleno: Relleno;
  /** La aurora: qué tan rápido fluye en la web y si lleva el brillo que la cruza. */
  movimiento: Movimiento;
  brillo: boolean;
}

/** Lo que muestra la tarjeta en un momento dado. */
export type Momento =
  | { tipo: 'sellos'; llenos: number; meta: number; premio: string }
  | { tipo: 'premio'; premio: string; clave: string; vence: Date }
  | { tipo: 'vacia' };

// ---------- Color ----------
const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255) as [number, number, number];
const hex = (r: number, g: number, b: number) =>
  '#' + [r, g, b].map((v) => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, '0')).join('').toUpperCase();
function aHls(r: number, g: number, b: number): [number, number, number] {
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2;
  if (mx === mn) return [0, l, 0];
  const d = mx - mn;
  const s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
  const h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h / 6, l, s];
}
function deHls(h: number, l: number, s: number): [number, number, number] {
  if (!s) return [l, l, l];
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
  const t = (x: number) => { x = (x + 1) % 1; return x < 1 / 6 ? p + (q - p) * 6 * x : x < 1 / 2 ? q : x < 2 / 3 ? p + (q - p) * (2 / 3 - x) * 6 : p; };
  return [t(h + 1 / 3), t(h), t(h - 1 / 3)];
}
function ajustar(color: string, dl: number, ds = 0): string {
  const [h, l, s] = aHls(...rgb(color));
  return hex(...deHls(h, Math.max(0, Math.min(1, l + dl)), Math.max(0, Math.min(1, s + ds))));
}

export interface Aurora { tonos: [string, string, string, string, string]; texto: string; etiqueta: string; vidrio: string; claro: boolean }

/**
 * La aurora de la tarjeta, sacada del color del local: su tono y cuatro vecinos repartidos por el círculo de colores
 * (de -72° a +78°, sin llegar a verdes chillones). Según qué tan claro u oscuro sea el color cambia de registro:
 * los claros dan una aurora pastel con letra oscura, los oscuros una aurora profunda, y los del medio una saturada
 * con letra blanca. A un gris se le da un azul frío para que algo se mueva. Cambia el color y cambia toda la aurora.
 */
export function aurora(color: string, solido = false): Aurora {
  if (solido) return colorSolido(color);
  const [h0, l, s] = aHls(...rgb(color));
  const gris = s < 0.14;
  const h = gris ? 0.62 : h0;
  const giros = [-72, -30, 0, 36, 78];
  const tonos = (sat: number, luces: number[]) => giros.map((g, i) => hex(...deHls((h + g / 360 + 1) % 1, luces[i]!, sat))) as Aurora['tonos'];
  if (l > 0.74) {
    const sat = gris ? 0.35 : Math.max(0.45, Math.min(0.75, s));
    return { tonos: tonos(sat, [0.86, 0.82, Math.min(0.84, l), 0.8, 0.83]), texto: '#1B1B1B', etiqueta: 'rgba(27,27,27,.7)', vidrio: 'rgba(255,255,255,.45)', claro: true };
  }
  if (l < 0.2) {
    const sat = gris ? 0.45 : Math.max(0.55, Math.min(0.85, s + 0.2));
    return { tonos: tonos(sat, [0.24, 0.18, Math.max(0.12, l), 0.22, 0.28]), texto: '#FFFFFF', etiqueta: 'rgba(255,255,255,.82)', vidrio: 'rgba(0,0,0,.28)', claro: false };
  }
  const sat = gris ? 0.5 : Math.max(0.66, Math.min(0.86, s + 0.22));
  return { tonos: tonos(sat, [0.48, 0.47, Math.max(0.4, Math.min(0.52, l)), 0.43, 0.4]), texto: '#FFFFFF', etiqueta: 'rgba(255,255,255,.86)', vidrio: 'rgba(8,14,36,.3)', claro: false };
}
/**
 * El color sólido: el color del local tal cual, con apenas un poco más de luz en una punta y de sombra en la otra para
 * que tenga volumen. La textura (grano, bandas, brillo y luces) es la misma de la aurora. La letra sale del contraste.
 */
function colorSolido(color: string): Aurora {
  const c = color.toUpperCase();
  const [r, g, b] = rgb(c).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)) as [number, number, number];
  const claro = 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.4;
  return {
    tonos: [ajustar(c, 0.04), ajustar(c, 0.02), c, ajustar(c, -0.02), ajustar(c, -0.045)],
    texto: claro ? '#1B1B1B' : '#FFFFFF', etiqueta: claro ? 'rgba(27,27,27,.7)' : 'rgba(255,255,255,.82)',
    vidrio: claro ? 'rgba(255,255,255,.4)' : 'rgba(0,0,0,.22)', claro,
  };
}
/** Los cinco tonos de la aurora, solos. */
export const coloresAurora = (color: string) => aurora(color).tonos;

/** La tinta del código: el tono del local bien oscuro, siempre oscuro sobre blanco para que se lea. */
export function tintaCodigo(color: string): string {
  const [h, , s] = aHls(...rgb(color));
  return hex(...deHls(h, 0.2, Math.min(0.7, Math.max(0.35, s))));
}

export interface Paleta { fondo: string; franja: string; brillo: string; texto: string; etiqueta: string; sello: string; tic: string; hueco: string; linea: string }

/**
 * Los colores lisos de la tarjeta, para lo que no puede llevar la aurora (el fondo de Apple y Google, la cabecera,
 * los íconos): salen del tono central de la aurora, así la wallet y la web se ven de la misma familia.
 */
export function paleta(color: string, solido = false): Paleta {
  const a = aurora(color, solido);
  const fondo = a.tonos[2];
  return {
    fondo,
    franja: fondo,
    brillo: a.tonos[3],
    texto: a.texto,
    etiqueta: a.claro ? ajustar(fondo, -0.5, -0.1) : ajustar(fondo, 0.4, -0.2),
    // Los sellos van como en la web: llenos del color de la letra, con el ícono en el tono de la tarjeta.
    sello: a.texto,
    tic: fondo,
    hueco: a.claro ? 'rgba(0,0,0,0.3)' : 'rgba(255,255,255,0.55)',
    linea: a.claro ? 'rgba(0,0,0,0.10)' : 'rgba(255,255,255,0.14)',
  };
}

/** Los colores de un diseño, según su fondo. */
export const auroraDe = (d: Pick<Diseno, 'color' | 'fondo'>) => aurora(d.color, d.fondo === 'liso');
export const paletaDe = (d: Pick<Diseno, 'color' | 'fondo'>) => paleta(d.color, d.fondo === 'liso');

// Café del Centro → CC: las palabras chicas no cuentan.
const CHICAS = new Set(['de', 'del', 'la', 'las', 'el', 'los', 'y', 'e', 'en']);
export const iniciales = (nombre: string) =>
  nombre.split(/\s+/).filter((p) => p && !CHICAS.has(p.toLowerCase())).slice(0, 2).map((p) => p[0]!.toUpperCase()).join('') || 'L';

export const codigoLegible = (codigo: string) => `${codigo.slice(0, 3)} ${codigo.slice(3)}`;
export const fechaCorta = (d: Date) => new Date(d).toLocaleDateString('es-CL', { timeZone: 'America/Santiago', day: 'numeric', month: 'short' }).replace('.', '');

/** Si la meta no cabe en dos filas, el estilo pasa a barra. */
export const estiloReal = (d: Diseno, meta: number): Estilo => (meta > MAX_SELLOS_DIBUJADOS ? 'barra' : d.estilo);

// ---------- La franja (SVG) ----------
// Una sola franja para Apple y Google, igual al centro de la tarjeta web: la aurora quieta (las wallets no animan),
// lo que lleva juntado a la izquierda, los sellos a la derecha y el símbolo de LoyalGrowth abajo. Todo va dentro de la
// imagen, así se ve igual en las dos: Apple la pone arriba y Google abajo, pero el dibujo es el mismo.
// Mide 375 x 123 (Apple) y Google pide unas 3 veces más ancha que alta: la misma imagen sirve para las dos.
export const FRANJA = { ancho: 375, alto: 123 } as const;
const icono = (d: Diseno, x: number, y: number, lado: number, color: string, grosor = 1.8) =>
  `<g transform="translate(${x.toFixed(2)} ${y.toFixed(2)}) scale(${(lado / 24).toFixed(4)})"><path d="${ICONOS[d.icono][1]}" fill="none" stroke="${color}" stroke-width="${grosor}" stroke-linecap="round" stroke-linejoin="round"/></g>`;
const GIROS = [-8, 5, -3, 9, -6, 4, -9, 6, -4, 7, -7, 3];
const textoSvg = (t: string, x: number, y: number, tam: number, color: string, o: { opacidad?: number; espacio?: number; ancla?: string } = {}) =>
  `<text x="${x.toFixed(2)}" y="${y.toFixed(2)}" font-family="${LETRA_BASE.familia}" font-weight="${LETRA_BASE.peso}" font-size="${tam.toFixed(2)}"${o.espacio ? ` letter-spacing="${o.espacio}"` : ''}${o.ancla ? ` text-anchor="${o.ancla}"` : ''} fill="${color}"${o.opacidad !== undefined ? ` fill-opacity="${o.opacidad}"` : ''}>${e(t)}</text>`;

/** Un texto grande que cabe en el ancho: una línea si se lee bien; si no, dos. Devuelve el dibujo y dónde termina. */
function textoQueCabe(t: string, x: number, arriba: number, ancho: number, maximo: number, color: string): { svg: string; abajo: number } {
  const m1 = medirTexto(t, LETRA_BASE);
  const tam1 = Math.min(maximo, (ancho / m1.ancho) * 100);
  const palabras = t.split(/\s+/);
  if (tam1 < maximo * 0.72 && palabras.length > 1) {
    let mejor = { a: t, b: '', tam: 0 };
    for (let i = 1; i < palabras.length; i++) {
      const a = palabras.slice(0, i).join(' '), b = palabras.slice(i).join(' ');
      const tam = Math.min(maximo * 0.86, (ancho / Math.max(medirTexto(a, LETRA_BASE).ancho, medirTexto(b, LETRA_BASE).ancho)) * 100);
      if (tam > mejor.tam) mejor = { a, b, tam };
    }
    if (mejor.tam > tam1) {
      const t2 = Math.max(11, mejor.tam), l1 = arriba + t2 * 0.78, l2 = l1 + t2 * 1.08;
      return { svg: textoSvg(mejor.a, x, l1, t2, color) + textoSvg(mejor.b, x, l2, t2, color), abajo: l2 + t2 * 0.22 };
    }
  }
  const tam = Math.max(11, tam1);
  return { svg: textoSvg(t, x, arriba + tam * 0.78, tam, color), abajo: arriba + tam };
}

export function franjaSvg(d: Diseno, m: Momento, opciones: { animar?: boolean; sinFondo?: boolean } = {}): string {
  const p = paletaDe(d);
  const au = auroraDe(d);
  const { ancho: W, alto: H } = FRANJA;
  const a = au.tonos;
  const tinta = au.texto, suave = au.claro ? 0.7 : 0.82;
  // El id sale de los colores: dibujos iguales dan lo mismo y la imagen ya dibujada se reutiliza.
  const id = `lgf${a[0].slice(1)}${a[4].slice(1)}`;
  const fondo = opciones.sinFondo ? ''
    : `<defs><linearGradient id="${id}a" x1="0" y1="0" x2="1" y2="0.55"><stop offset="0" stop-color="${a[0]}"/><stop offset="0.3" stop-color="${a[1]}"/><stop offset="0.55" stop-color="${a[2]}"/><stop offset="0.78" stop-color="${a[3]}"/><stop offset="1" stop-color="${a[4]}"/></linearGradient>`
      // Con brillo, la misma textura de la web, quieta: las bandas finas en diagonal y el brillo que cruza.
      + (d.brillo ? `<linearGradient id="${id}b" x1="0" y1="0" x2="1" y2="1"><stop offset="0.38" stop-color="#FFFFFF" stop-opacity="0"/><stop offset="0.47" stop-color="#FFFFFF" stop-opacity="0.3"/><stop offset="0.56" stop-color="#FFFFFF" stop-opacity="0"/></linearGradient>`
        + `<pattern id="${id}c" width="16" height="16" patternUnits="userSpaceOnUse" patternTransform="rotate(25)"><rect x="14" width="2" height="16" fill="#FFFFFF" fill-opacity="0.05"/></pattern>` : '')
      + `</defs><rect width="${W}" height="${H}" fill="url(#${id}a)"/>${d.brillo ? `<rect width="${W}" height="${H}" fill="url(#${id}c)"/><rect width="${W}" height="${H}" fill="url(#${id}b)"/>` : ''}`;
  const X = 18;
  const etiqueta = (t: string, y: number) => textoSvg(t.toLocaleUpperCase('es-CL'), X, y, 10, tinta, { opacidad: suave, espacio: 0.8 });
  const numero = (llenos: number, meta: number, base: number) => {
    const ancho = (medirTexto(String(llenos), LETRA_BASE).ancho * 44) / 100;
    return textoSvg(String(llenos), X, base, 44, tinta) + textoSvg(`/ ${meta}`, X + ancho + 6, base, 21, tinta, { opacidad: suave });
  };
  let dentro = '';
  if (m.tipo === 'premio') {
    const r = 27, cx = W - 22 - r, cy = H / 2 - 4;
    const t = textoQueCabe(m.premio, X, 40, W - X - 2 * r - 50, 25, tinta);
    dentro = etiqueta('Tu premio', 32) + t.svg + textoSvg('Muestra la clave al pagar', X, Math.min(H - 14, t.abajo + 17), 11, tinta, { opacidad: suave })
      // El sello del premio va envuelto: el editor lo estampa sin tocar la posición del ícono.
      + `<g data-sello="1"><circle cx="${cx}" cy="${cy}" r="${r}" fill="${p.sello}"/>${icono(d, cx - 15, cy - 15, 30, p.tic, 1.9)}</g>`;
  } else if (m.tipo === 'sellos') {
    const llenos = Math.max(0, Math.min(m.llenos, m.meta));
    const titulo = llenos >= m.meta ? 'Completaste' : m.meta - llenos === 1 ? 'Te falta 1' : 'Sellos';
    if (estiloReal(d, m.meta) === 'barra') {
      dentro = etiqueta(titulo, 30) + numero(llenos, m.meta, 72);
      const x0 = X, x1 = W - 44, gap = m.meta > 20 ? 2 : 5, y = H - 30;
      const tramo = (x1 - x0 - gap * (m.meta - 1)) / m.meta;
      for (let i = 0; i < m.meta; i++) {
        dentro += `<rect x="${(x0 + i * (tramo + gap)).toFixed(2)}" y="${y}" width="${tramo.toFixed(2)}" height="8" rx="4" fill="${tinta}"${i < llenos ? '' : ' fill-opacity="0.32"'}/>`;
      }
    } else {
      dentro = etiqueta(titulo, 44) + numero(llenos, m.meta, 88);
      const timbres = d.estilo === 'timbres';
      const cols = m.meta <= 5 ? m.meta : Math.ceil(m.meta / 2), filas = m.meta <= 5 ? 1 : 2;
      const gap = 7, area = 196;
      const lado = Math.min(32, (area - (cols - 1) * gap) / cols);
      const totalW = cols * lado + (cols - 1) * gap, totalH = filas * lado + (filas - 1) * gap;
      const ox = W - 18 - totalW, oy = (H - totalH) / 2 - 3;
      for (let i = 0; i < m.meta; i++) {
        const cx = ox + (i % cols) * (lado + gap) + lado / 2, cy = oy + Math.floor(i / cols) * (lado + gap) + lado / 2, r = lado / 2;
        const lleno = i < llenos;
        const clase = opciones.animar && lleno ? ` class="lgt-estampa" style="animation-delay:${(0.4 + i * 0.18).toFixed(2)}s"` : '';
        const ic = lado * 0.58;
        if (timbres) {
          dentro += lleno
            ? `<g${clase} transform="rotate(${GIROS[i % 12]} ${cx.toFixed(2)} ${cy.toFixed(2)})"><circle cx="${cx}" cy="${cy}" r="${r - 1}" fill="none" stroke="${tinta}" stroke-width="2"/><circle cx="${cx}" cy="${cy}" r="${r - 4.4}" fill="none" stroke="${tinta}" stroke-width="1.2"/>${icono(d, cx - ic / 2, cy - ic / 2, ic, tinta)}</g>`
            : `<circle cx="${cx}" cy="${cy}" r="${r - 0.75}" fill="none" stroke="${tinta}" stroke-opacity="0.75" stroke-width="1.5"/>${textoSvg(String(i + 1), cx, cy + 3.5, 10, tinta, { ancla: 'middle', opacidad: 0.85 })}`;
        } else {
          dentro += lleno
            ? `<g${clase}><circle cx="${cx}" cy="${cy}" r="${r}" fill="${p.sello}"/>${icono(d, cx - ic / 2, cy - ic / 2, ic, p.tic, 2)}</g>`
            : `<circle cx="${cx}" cy="${cy}" r="${r - 1}" fill="none" stroke="${tinta}" stroke-opacity="0.9" stroke-width="2"/>`;
        }
      }
    }
  } else {
    dentro = etiqueta('Sellos', 44) + textoSvg('Pronto', X, 82, 30, tinta);
  }
  // El símbolo de LoyalGrowth abajo a la derecha, como en la tarjeta de la web.
  const [, , vbW, vbH] = SIMBOLO_VIEWBOX.split(' ').map(Number) as [number, number, number, number];
  const mh = 14, mw = (mh * vbW) / vbH;
  const marca = `<svg x="${(W - 12 - mw).toFixed(2)}" y="${H - 7 - mh}" width="${mw.toFixed(2)}" height="${mh}" viewBox="${SIMBOLO_VIEWBOX}" color="${tinta}" opacity="0.75">${SIMBOLO_TRAZOS}</svg>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" aria-hidden="true">${fondo}${dentro}${marca}</svg>`;
}

// ---------- Logo e ícono ----------
/** El logo redondo: la imagen del local o sus iniciales en el color de la tarjeta. */
export function logoSvg(d: Diseno, lado = 100): string {
  const p = paletaDe(d);
  const r = lado / 2;
  const dentro = d.logo
    ? logoCuadrado(d, 0, 0, lado)
    : `<circle cx="${r}" cy="${r}" r="${r}" fill="${p.texto}"/><text x="${r}" y="${r + lado * 0.135}" text-anchor="middle" font-family="Manrope" font-weight="800" font-size="${(lado * 0.38).toFixed(1)}" letter-spacing="${(lado * 0.008).toFixed(2)}" fill="${p.fondo}">${e(iniciales(d.nombre))}</text>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${lado} ${lado}" width="${lado}" height="${lado}">${dentro}</svg>`;
}

/** El ícono de las notificaciones: el sello del local sobre su color. */
export function iconoSvg(d: Diseno, lado = 87): string {
  const p = paletaDe(d);
  const ic = lado * 0.6;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${lado} ${lado}" width="${lado}" height="${lado}"><rect width="${lado}" height="${lado}" fill="${p.fondo}"/>${icono(d, (lado - ic) / 2, (lado - ic) / 2, ic, p.texto, 1.9)}</svg>`;
}


// ---------- La cabecera: logo, nombre o los dos ----------
// Apple deja arriba a la izquierda una imagen de hasta 160 x 50 puntos. Ahí va todo como imagen, así el
// nombre sale con la letra que eligió el local (el texto de Apple siempre usa la letra del teléfono).
export const CABECERA = { ancho: 160, alto: 50 } as const;
export const letraDe = (d: Diseno): Letra => { const l = LETRAS[d.letra] ?? LETRAS.manrope!; return (d.negrita && l.negrita) || l.normal; };
const datosDeUri = (uri: string) => Buffer.from(uri.slice(uri.indexOf(',') + 1), 'base64');

// Las medidas se leen de la cabecera de la imagen: no hace falta decodificar el mega entero.
const medidasDe = (uri: string) => medidasImagen(Buffer.from(uri.slice(uri.indexOf(',') + 1, uri.indexOf(',') + 1 + 160_000), 'base64'))
  ?? medidasImagen(datosDeUri(uri)) ?? { ancho: 1, alto: 1 };

/**
 * Dónde queda la imagen dentro del cuadrado. La escala base cubre el cuadrado entero; el zoom va desde
 * "el logo entero a la vista" hasta 4 veces. El punto elegido del logo queda al centro, sin dejar bordes vacíos
 * cuando la imagen alcanza a cubrir.
 */
export function encuadrar(medidas: { ancho: number; alto: number }, e: Diseno['encuadre'], lado: number) {
  const minimo = Math.min(medidas.ancho, medidas.alto) / Math.max(medidas.ancho, medidas.alto);
  const zoom = Math.min(4, Math.max(minimo, e.zoom ?? minimo));
  const escala = (lado / Math.min(medidas.ancho, medidas.alto)) * zoom;
  const ancho = medidas.ancho * escala, alto = medidas.alto * escala;
  const centro = (v: number, largo: number) => (largo <= lado ? 0.5 : Math.min(1 - lado / 2 / largo, Math.max(lado / 2 / largo, v)));
  const cx = centro(e.x, ancho), cy = centro(e.y, alto);
  return { x: lado / 2 - cx * ancho, y: lado / 2 - cy * alto, ancho, alto, zoom, minimo };
}

/** El logo en su cuadrado fijo, con las puntas redondeadas como un ícono de app. */
export function logoCuadrado(d: Diseno, x0: number, y0: number, lado: number): string {
  const p = paletaDe(d);
  const r = encuadrar(medidasDe(d.logo!), d.encuadre, lado);
  const id = `lgc${lado}`;
  return `<defs><clipPath id="${id}"><rect x="${x0}" y="${y0}" width="${lado}" height="${lado}" rx="${(lado * 0.23).toFixed(2)}"/></clipPath></defs>`
    + `<g clip-path="url(#${id})"><rect x="${x0}" y="${y0}" width="${lado}" height="${lado}" fill="${d.relleno === 'tarjeta' ? p.fondo : '#FFFFFF'}"/>`
    + `<image href="${d.logo}" x="${(x0 + r.x).toFixed(2)}" y="${(y0 + r.y).toFixed(2)}" width="${r.ancho.toFixed(2)}" height="${r.alto.toFixed(2)}" preserveAspectRatio="none"/></g>`;
}

/** El nombre del local en el espacio que queda: una línea si se lee bien; si no, dos. */
function nombreEnCaja(d: Diseno, x0: number, color: string, maxUna: number): string {
  const letra = letraDe(d);
  const texto = d.mayusculas ? d.nombre.toLocaleUpperCase('es-CL') : d.nombre;
  const esp = d.mayusculas ? 4 : 0;
  const { ancho: W, alto: H } = CABECERA;
  const libre = W - x0;
  const linea = (t: string, tam: number, base: number) => {
    const m = medirTexto(t, letra, esp);
    return `<text x="${(x0 - (m.izquierda * tam) / 100).toFixed(2)}" y="${base.toFixed(2)}" font-family="${letra.familia}" font-weight="${letra.peso}" font-size="${tam.toFixed(2)}" letter-spacing="${((esp * tam) / 100).toFixed(2)}" fill="${color}">${e(t)}</text>`;
  };
  const m1 = medirTexto(texto, letra, esp);
  const alto1 = (m1.abajo - m1.arriba) / 100;
  const tam1 = Math.min(maxUna, (libre / m1.ancho) * 100, (H * 0.86) / alto1);
  // Dos líneas solo si la palabra se achica demasiado y hay donde cortar: se corta donde las mitades quedan más parejas.
  const palabras = texto.split(/\s+/);
  if (tam1 < 15 && palabras.length > 1) {
    let mejor: { a: string; b: string; tam: number } | null = null;
    for (let i = 1; i < palabras.length; i++) {
      const a = palabras.slice(0, i).join(' '), b = palabras.slice(i).join(' ');
      const [ma, mb] = [medirTexto(a, letra, esp), medirTexto(b, letra, esp)];
      const alto = (Math.max(ma.abajo, mb.abajo) - Math.min(ma.arriba, mb.arriba)) / 100;
      const tam = Math.min(maxUna * 0.78, (libre / Math.max(ma.ancho, mb.ancho)) * 100, (H * 0.92) / (alto * 2.05));
      if (!mejor || tam > mejor.tam) mejor = { a, b, tam };
    }
    if (mejor && mejor.tam > tam1) {
      const [ma, mb] = [medirTexto(mejor.a, letra, esp), medirTexto(mejor.b, letra, esp)];
      const t = mejor.tam, sep = t * 0.12;
      const h1 = ((ma.abajo - ma.arriba) * t) / 100, h2 = ((mb.abajo - mb.arriba) * t) / 100;
      const arriba = (H - (h1 + sep + h2)) / 2;
      return linea(mejor.a, t, arriba - (ma.arriba * t) / 100) + linea(mejor.b, t, arriba + h1 + sep - (mb.arriba * t) / 100);
    }
  }
  const tam = Math.max(tam1, 8);
  return linea(texto, tam, H / 2 - (((m1.arriba + m1.abajo) / 2) * tam) / 100);
}

/** El cuadrado del logo mide 44 de lado; el nombre va al lado, en lo que queda de los 160 de ancho. */
export const LADO_LOGO = 44;

/**
 * "Solo el logo": el logo entero en los 160 x 50, sin recortarlo ni deformarlo, pegado a la izquierda.
 * Con relleno blanco lleva una placa blanca detrás (para logos oscuros); con el color de la tarjeta va sin placa.
 */
function logoAncho(d: Diseno): string {
  const { ancho: W, alto: H } = CABECERA;
  const m = medidasDe(d.logo!);
  const pad = d.relleno === 'blanco' ? 6 : 0;
  const razon = m.ancho / m.alto;
  let ancho = W - pad * 2, alto = ancho / razon;
  if (alto > H - pad * 2) { alto = H - pad * 2; ancho = alto * razon; }
  const y = (H - alto) / 2;
  const placa = pad ? `<rect x="0" y="${(y - pad).toFixed(2)}" width="${(ancho + pad * 2).toFixed(2)}" height="${(alto + pad * 2).toFixed(2)}" rx="${Math.min(11, (alto + pad * 2) * 0.23).toFixed(2)}" fill="#FFFFFF"/>` : '';
  return `${placa}<image href="${d.logo}" x="${pad}" y="${y.toFixed(2)}" width="${ancho.toFixed(2)}" height="${alto.toFixed(2)}" preserveAspectRatio="none"/>`;
}

export function cabeceraSvg(d: Diseno): string {
  const p = paletaDe(d);
  const { ancho: W, alto: H } = CABECERA;
  const modo = d.logo ? d.cabecera : 'nombre';
  const dentro = modo === 'logo' ? logoAncho(d)
    : modo === 'logo_nombre' ? logoCuadrado(d, 0, (H - LADO_LOGO) / 2, LADO_LOGO) + nombreEnCaja(d, LADO_LOGO + 10, p.texto, 21)
    : nombreEnCaja(d, 0, p.texto, 26);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">${dentro}</svg>`;
}

/** La cabecera como PNG en data URI, para la web y la vista previa: así se ve igual que en la wallet. */
export const cabeceraUri = (d: Diseno) => `data:image/png;base64,${png(cabeceraSvg(d), CABECERA.ancho * 3, letraDe(d)).toString('base64')}`;

// ---------- Código de barras ----------
const C128 = '212222,222122,222221,121223,121322,131222,122213,122312,132212,221213,221312,231212,112232,122132,122231,113222,123122,123221,223211,221132,221231,213212,223112,312131,311222,321122,321221,312212,322112,322211,212123,212321,232121,111323,131123,131321,112313,132113,132311,211313,231113,231311,112133,112331,132131,113123,113321,133121,313121,211331,231131,213113,213311,213131,311123,311321,331121,312113,312311,332111,314111,221411,431111,111224,111422,121124,121421,141122,141221,112214,112412,122114,122411,142112,142211,241211,221114,413111,241112,134111,111242,121142,121241,114212,124112,124211,411212,421112,421211,212141,214121,412121,111143,111341,131141,114113,114311,411113,411311,113141,114131,311141,411131,211412,211214,211232'.split(',');

/** Code 128 juego C: el ID de 6 dígitos en tres pares. Es el mismo que dibuja la wallet. */
export function barrasSvg(codigo: string, alto = 46, o: { color?: string; clase?: string } = {}): string {
  const pares = codigo.match(/\d\d/g)!.map(Number);
  const valores = [105, ...pares];
  const control = valores.reduce((s, v, i) => s + v * (i || 1), 0) % 103;
  const anchos = [...valores, control].map((v) => C128[v]!).join('') + '2331112';
  let x = 10, barras = '';
  [...anchos].forEach((w, i) => { if (i % 2 === 0) barras += `<rect x="${x}" y="0" width="${w}" height="${alto}"/>`; x += Number(w); });
  const forma = o.clase ? `class="${o.clase}"` : 'style="width:100%;max-width:186px;display:block"';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${x + 10} ${alto}" height="${alto}" preserveAspectRatio="none" ${forma} aria-hidden="true" fill="${o.color ?? '#111'}">${barras}</svg>`;
}

/** El QR del ID como SVG, sin esperar: la misma información que lee la caja. */
export function qrSvg(codigo: string): string {
  const { modules } = QRCode.create(codigo, { errorCorrectionLevel: 'M' });
  const n = modules.size;
  let d = '';
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (modules.get(x, y)) d += `M${x} ${y}h1v1h-1z`;
  return `<svg class="qr" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n} ${n}" shape-rendering="crispEdges" aria-hidden="true"><path d="${d}" fill="#111"/></svg>`;
}

/**
 * El QR de la tarjeta web: puntos redondos y los tres ojos redondeados, en la tinta del local sobre blanco.
 * La cámara lo lee igual que uno cuadrado. En la wallet el QR lo dibuja Apple o Google, cuadrado y negro.
 */
export function qrPuntos(codigo: string, color: string): string {
  const { modules } = QRCode.create(codigo, { errorCorrectionLevel: 'M' });
  const n = modules.size;
  const ojo = (x: number, y: number) => (x < 7 && y < 7) || (x >= n - 7 && y < 7) || (x < 7 && y >= n - 7);
  let puntos = '';
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (modules.get(x, y) && !ojo(x, y)) puntos += `<circle cx="${x + 0.5}" cy="${y + 0.5}" r="0.42"/>`;
  const ojoSvg = (x: number, y: number) => `<rect x="${x + 0.5}" y="${y + 0.5}" width="6" height="6" rx="1.8" fill="none" stroke="${color}" stroke-width="1"/><rect x="${x + 2}" y="${y + 2}" width="3" height="3" rx="0.9" fill="${color}"/>`;
  return `<svg class="qr-p" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n} ${n}" aria-hidden="true"><g fill="${color}">${puntos}</g>${ojoSvg(0, 0)}${ojoSvg(n - 7, 0)}${ojoSvg(0, n - 7)}</svg>`;
}

/** El símbolo de LoyalGrowth, en el color de la letra de la tarjeta. */
export const simboloLg = (clase = 'au-lg') => `<svg class="${clase}" viewBox="${SIMBOLO_VIEWBOX}" role="img" aria-label="LoyalGrowth">${SIMBOLO_TRAZOS}</svg>`;

// ---------- La tarjeta en HTML (web y vista previa) ----------
// Tres formas: la aurora de la web (la que ve el cliente, con movimiento) y dos vistas fieles de la wallet para el
// editor: Apple (la franja con la aurora quieta y el resto liso) y Google (la franja abajo, sin texto encima).
export const CSS_TARJETA = `
.lgt{width:100%;max-width:358px;border-radius:15px;overflow:hidden;font-family:-apple-system,BlinkMacSystemFont,Manrope,system-ui,sans-serif}
.lgt-marca{width:44.7%;max-width:160px;height:auto;display:block;flex:none}
/* ---- La aurora (web) ---- */
.au{position:relative;isolation:isolate;border-radius:16px;color:var(--t);font-family:Manrope,system-ui,sans-serif;font-size:16px;
  background:linear-gradient(115deg,var(--a1) 0%,var(--a2) 22%,var(--a3) 42%,var(--a4) 62%,var(--a5) 82%,var(--a1) 100%);background-size:260% 100%;
  box-shadow:0 1px 0 rgba(255,255,255,.35) inset,0 22px 48px rgba(11,21,51,.28),0 6px 14px rgba(11,21,51,.16);animation:au-fluir 12s ease-in-out infinite alternate}
.au::before{content:"";position:absolute;inset:-40%;z-index:0;pointer-events:none;mix-blend-mode:soft-light;background:repeating-linear-gradient(115deg,rgba(255,255,255,0) 0 14px,rgba(255,255,255,.12) 14px 16px),linear-gradient(115deg,transparent 42%,rgba(255,255,255,.95) 48%,transparent 54%);background-size:100% 100%,300% 100%;animation:au-brillo 7s linear infinite}
.au::after{content:"";position:absolute;inset:0;z-index:0;pointer-events:none;opacity:.2;mix-blend-mode:overlay;background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='160' height='160'%3E%3Cfilter id='g'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.9' numOctaves='2' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23g)'/%3E%3C/svg%3E")}
.au-luz{position:absolute;inset:0;z-index:0;pointer-events:none;mix-blend-mode:screen;filter:blur(10px);background:radial-gradient(35% 40% at 25% 35%,rgba(255,255,255,.32),transparent 70%),radial-gradient(30% 35% at 78% 65%,rgba(255,255,255,.26),transparent 70%);animation:au-luces 13s ease-in-out infinite alternate}
.au>:not(.au-luz){position:relative;z-index:1}
.au.sin-brillo::before,.au.sin-brillo .au-luz{display:none}
.au.mov-quieta,.au.mov-quieta::before,.au.mov-quieta .au-luz{animation:none}
.au.mov-viva{animation-duration:6s}.au.mov-viva::before{animation-duration:3.5s}.au.mov-viva .au-luz{animation-duration:6s}
.au .lgt-cab{display:flex;justify-content:space-between;align-items:center;gap:10px;padding:10px 16px 6px}
.au:not(.claro) .lgt-marca{filter:drop-shadow(0 1px 2px rgba(10,20,50,.18))}
.au-campo{display:flex;flex-direction:column;gap:2px;min-width:0}.au-campo.der{align-items:flex-end;text-align:right}
.au-lab{font-weight:700;font-size:10.5px;letter-spacing:.07em;text-transform:uppercase;color:var(--e);white-space:nowrap}
.au-val{font-weight:600;font-size:16px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.au .lgt-campos .au-campo.der .au-val{max-width:100%;white-space:normal;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;line-height:1.25}
.au .mono{font-family:'JetBrains Mono',ui-monospace,Menlo,monospace;font-weight:700;letter-spacing:.04em}
.au .lgt-franja{display:flex;align-items:center;justify-content:space-between;gap:13px;padding:10px 16px;min-height:120px}
.au-prim{display:flex;flex-direction:column;gap:3px;flex:none;max-width:52%}
.au-num{font:800 42px/1 Gabarito,Manrope,sans-serif;white-space:nowrap}.au-num small{font-size:21px;color:var(--e)}
.au-premio{font:800 25px/1.06 Gabarito,Manrope,sans-serif;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.au-nota{font-size:12.5px;font-weight:600;color:var(--e)}
.au-sellos{display:grid;gap:7px;flex:1;max-width:216px}
.au-sellos i,.au-sello-grande i{aspect-ratio:1;border-radius:50%;box-shadow:inset 0 0 0 2px var(--t);opacity:.9;display:flex;align-items:center;justify-content:center;color:var(--a3)}
.au-sellos i.si,.au-sello-grande i.si{background:var(--t);box-shadow:0 2px 6px rgba(0,0,0,.18);opacity:1}
.au-sellos i svg{width:60%;height:60%}
.au-sellos.timbres i{box-shadow:inset 0 0 0 1.5px var(--t);opacity:.75}
.au-sellos.timbres i.si{background:none;box-shadow:inset 0 0 0 2px var(--t),inset 0 0 0 4px transparent,inset 0 0 0 5px var(--t);color:var(--t);opacity:1;transform:rotate(-8deg)}
.au-sellos.timbres i b{font:800 10px Manrope,sans-serif;color:var(--t)}
.au-sello-grande i{width:62px}.au-sello-grande i svg{width:58%;height:58%}
.au-barra{display:flex;gap:4px;flex:1;align-self:flex-end;margin-bottom:8px}.au-barra i{flex:1;height:8px;border-radius:9px;background:var(--t);opacity:.32}.au-barra i.si{opacity:1}
.au .lgt-campos{display:flex;justify-content:space-between;gap:13px;margin:0 12px;padding:10px 12px;border-radius:13px;background:var(--v);-webkit-backdrop-filter:blur(10px);backdrop-filter:blur(10px)}
.au .lgt-campos .au-campo{flex:1 1 0}.au .lgt-campos .au-campo:first-child{flex:1.2 1 0}
.au .lgt-cod{display:flex;align-items:center;gap:12px;padding:12px 16px 14px}
.placa{background:#fff;border-radius:12px;display:flex;align-items:center;justify-content:center;flex:none;box-shadow:0 3px 10px rgba(0,0,0,.12)}
.placa.qr{width:74px;height:74px;padding:6px}.placa.qr svg{width:100%;height:100%;display:block}
.placa.barras{gap:10px;height:48px;padding:0 14px;flex:1;justify-content:flex-start;min-width:0}.placa.barras svg{height:34px;width:auto;flex:1;max-width:176px;min-width:0}.placa.barras .mono{font-size:11.5px;letter-spacing:.08em;white-space:nowrap}
.au-id{display:flex;flex-direction:column;gap:1px;flex:1;min-width:0}
.au-id b{font-size:17px}.au-id small{font-size:11px;color:var(--e);font-weight:600}
.au-id.grande b{font-size:26px;letter-spacing:.08em}
.au-lg{width:30px;height:30px;flex:none;color:var(--t);opacity:.75;margin-left:auto;align-self:flex-end}
@keyframes au-fluir{from{background-position:0% 50%}to{background-position:100% 50%}}
@keyframes au-brillo{from{background-position:0 0,120% 0}to{background-position:0 0,-60% 0}}
@keyframes au-luces{from{transform:translate(-6%,-4%) scale(1)}to{transform:translate(6%,5%) scale(1.12)}}
/* ---- La wallet (vista previa del editor): fondo liso; la aurora va en la franja, quieta ---- */
.wl{background:var(--f);color:var(--t);box-shadow:0 18px 40px rgba(11,21,51,.22),0 0 0 .5px rgba(0,0,0,.15);container-type:inline-size}
.wl .lgt-cab{display:flex;justify-content:space-between;align-items:center;gap:10px;padding:8px 16px 7px}
.lgt-campo{display:flex;flex-direction:column;gap:2px;min-width:0;flex:0 1 auto}.lgt-campo.der{align-items:flex-end;text-align:right;flex:0 1 auto}
.wl .lgt-campos .lgt-campo{flex:1 1 0}.wl .lgt-campos .lgt-campo:first-child{flex:1.2 1 0}
.wl .lgt-campos .lgt-campo.der .lgt-val{white-space:normal;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;line-height:1.25}
.lgt-lab{font-weight:600;font-size:10.5px;letter-spacing:.06em;text-transform:uppercase;color:var(--e);white-space:nowrap}
.lgt-val{font-weight:500;font-size:16px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.wl .lgt-franja{position:relative;line-height:0}.wl .lgt-franja>svg{width:100%;height:auto;display:block}
.lgt-prim{position:absolute;left:5%;top:0;bottom:0;display:flex;flex-direction:column;justify-content:center;gap:4px;line-height:1.1;max-width:44%}
.lgt-prim.barra{bottom:30%;max-width:90%}.lgt-prim.premio{max-width:70%}
.lgt-grande{font-weight:300;font-size:40px;line-height:1}.lgt-grande small{font-size:22px;color:var(--e)}
.lgt-titulo{font:800 26px/1.05 Gabarito,Manrope,sans-serif;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.lgt-titulo.largo{font-size:19px;line-height:1.12;white-space:normal;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical}
.lgt-nota{font-weight:500;font-size:12.5px;color:var(--e)}
.wl .lgt-campos{display:flex;justify-content:space-between;gap:10px;padding:13px 16px 14px}
.lgt-clave{font:600 20px ui-monospace,Menlo,monospace;letter-spacing:.22em}
.wl .lgt-cod{display:flex;justify-content:center;padding:4px 0 18px}
.wl .lgt-cod>div{background:#fff;border-radius:8px;padding:9px 12px 6px;display:flex;flex-direction:column;align-items:center;gap:4px;min-width:150px}
.wl .lgt-cod>div>span{font-weight:500;font-size:11.5px;color:#111;letter-spacing:.1em;line-height:1.3}
.wl .lgt-cod .qr{width:92px;height:92px;display:block;padding:0;margin:0;background:none}
.wl .lgt-dicta{text-align:center;padding:0 16px 18px;font-weight:500;font-size:13px;color:var(--e)}
.wl.gg{border-radius:22px}
.gg .lgt-cab{padding:16px 18px 8px}
.gg .lgt-campos{flex-wrap:wrap;row-gap:12px;padding:8px 18px 14px}
.wl.gg .lgt-campos .lgt-campo,.wl.gg .lgt-campos .lgt-campo:first-child{flex:1 1 40%}
.wl.gg .lgt-campos .lgt-campo:has(.ancho){flex:1 1 100%}.wl.gg .ancho{white-space:normal;font-size:18px;font-weight:600;line-height:1.2}
.wl .lgt-franja text{font-family:Manrope,system-ui,sans-serif;font-weight:800}
.gg .lgt-cod{padding:2px 0 16px}
@keyframes lgt-estampa{0%{opacity:0;transform:scale(1.9) rotate(-18deg)}60%{opacity:1;transform:scale(.9) rotate(4deg)}100%{opacity:1;transform:none}}
.lgt-estampa{animation:lgt-estampa .5s cubic-bezier(.3,1.4,.5,1) both;transform-box:fill-box;transform-origin:center}
@media (prefers-reduced-motion: reduce){.au,.au::before,.au-luz,.lgt-estampa{animation:none}}
`;

const campo = (lab: string, val: string, der = false, claseVal = '') =>
  `<div class="lgt-campo${der ? ' der' : ''}"><span class="lgt-lab">${e(lab)}</span><span class="lgt-val ${claseVal}">${val}</span></div>`;

/** Lo que dice la tarjeta en cada zona según el momento: cabecera, campo principal y campos de abajo. */
export function textosTarjeta(m: Momento, cliente: string, codigo: string, estilo: Estilo) {
  if (m.tipo === 'premio') {
    return {
      cabecera: ['Premio', 'Listo'] as [string, string],
      principal: { etiqueta: 'Tu premio', valor: m.premio, nota: 'Muestra la clave al pagar' },
      campos: [['Clave', m.clave, false], ['Vence', fechaCorta(m.vence), true]] as [string, string, boolean][],
    };
  }
  if (m.tipo === 'vacia') {
    return { cabecera: ['ID', codigoLegible(codigo)] as [string, string], principal: { etiqueta: 'Sellos', valor: 'Pronto', nota: '' }, campos: [['Nombre', cliente, false]] as [string, string, boolean][] };
  }
  const faltan = Math.max(m.meta - m.llenos, 0);
  const casi = faltan === 1;
  return {
    cabecera: (casi ? ['Sellos', `${m.llenos} de ${m.meta}`] : ['ID', codigoLegible(codigo)]) as [string, string],
    principal: estilo === 'barra'
      ? { etiqueta: faltan === 0 ? 'Completaste' : `Te ${casi ? 'falta 1' : `faltan ${faltan}`} para`, valor: m.premio, nota: '' }
      : { etiqueta: 'Sellos', valor: `${m.llenos} / ${m.meta}`, nota: '' },
    // "Te falta 1" ya lo dice la franja, en grande: abajo van siempre el nombre y el premio.
    campos: [['Nombre', cliente, false], ['Premio', m.premio, true]] as [string, string, boolean][],
  };
}

/** Los sellos de la aurora: llenos del color de la letra con el ícono en el tono de la tarjeta; vacíos, solo el borde. */
function sellosAurora(d: Diseno, llenos: number, meta: number, animar = false): string {
  if (estiloReal(d, meta) === 'barra') return `<div class="au-barra">${Array.from({ length: meta }, (_, i) => `<i class="${i < llenos ? 'si' : ''}"></i>`).join('')}</div>`;
  const ic = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONOS[d.icono][1]}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  const timbres = d.estilo === 'timbres';
  // Hasta cinco van en una fila; más, en dos.
  const cols = meta <= 5 ? meta : Math.ceil(meta / 2);
  return `<div class="au-sellos${timbres ? ' timbres' : ''}" style="grid-template-columns:repeat(${cols},minmax(0,1fr));max-width:${Math.min(216, cols * 40)}px">${Array.from({ length: meta }, (_, i) => i < llenos
    ? `<i class="si${animar ? ' lgt-estampa' : ''}"${animar ? ` style="animation-delay:${(0.4 + i * 0.18).toFixed(2)}s"` : ''}>${ic}</i>`
    : `<i>${timbres ? `<b>${i + 1}</b>` : ''}</i>`).join('')}</div>`;
}

/** El pie de la tarjeta: el código que eligió el local (QR de puntos, barras finas o ninguno) y el símbolo de LoyalGrowth. */
function pieAurora(d: Diseno, codigo: string): string {
  const tinta = tintaCodigo(d.color);
  const legible = e(codigoLegible(codigo));
  if (d.codigo === 'barras') {
    return `<div class="lgt-cod"><span class="placa barras">${barrasSvg(codigo, 34, { color: tinta, clase: 'barras-f' })}<span class="mono" style="color:${tinta}">${legible}</span></span>${simboloLg()}</div>`;
  }
  if (d.codigo === 'qr') {
    return `<div class="lgt-cod"><span class="placa qr">${qrPuntos(codigo, tinta)}</span><span class="au-id"><span class="au-lab">Tu ID</span><b class="mono">${legible}</b><small>Muéstralo al pagar</small></span>${simboloLg()}</div>`;
  }
  return `<div class="lgt-cod"><span class="au-id grande"><span class="au-lab">Tu ID</span><b class="mono">${legible}</b><small>Dilo al pagar</small></span>${simboloLg()}</div>`;
}

type OpcionesTarjeta = { cliente: string; codigo: string; momento: Momento; animar?: boolean };
const etiquetaDe = (d: Diseno, o: OpcionesTarjeta) => {
  const m = o.momento;
  const que = m.tipo === 'sellos' ? `${m.llenos} de ${m.meta} sellos` : m.tipo === 'premio' ? `premio listo: ${m.premio}` : 'sin sellos todavía';
  return `Tarjeta de ${e(d.nombre)}: ${e(que)}, ID ${e(o.codigo)}`;
};

/**
 * La tarjeta del cliente (18-11): horizontal, con la forma que tiene en la wallet, y la aurora del local fluyendo.
 * Tiene cuatro partes (cabecera, sellos, datos, código) que el editor toca por separado.
 */
export function tarjetaHtml(d: Diseno, o: OpcionesTarjeta): string {
  const m = o.momento;
  const a = auroraDe(d);
  const t = textosTarjeta(m, o.cliente, o.codigo, m.tipo === 'sellos' ? estiloReal(d, m.meta) : d.estilo);
  const franja = m.tipo === 'premio'
    ? `<div class="au-prim"><span class="au-lab">Tu premio</span><span class="au-premio">${e(m.premio)}</span><span class="au-nota">Muestra la clave al pagar</span></div><div class="au-sello-grande"><i class="si"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONOS[d.icono][1]}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg></i></div>`
    : m.tipo === 'sellos'
    ? `<div class="au-prim"><span class="au-lab">${m.llenos >= m.meta ? 'Completaste' : m.meta - m.llenos === 1 ? 'Te falta 1' : 'Sellos'}</span><span class="au-num">${m.llenos}<small> / ${m.meta}</small></span></div>${sellosAurora(d, Math.min(m.llenos, m.meta), m.meta, o.animar)}`
    : `<div class="au-prim"><span class="au-lab">Sellos</span><span class="au-premio">Pronto</span><span class="au-nota">Tu primer sello llega con tu próxima compra</span></div>`;
  const esId = t.cabecera[0] === 'ID';
  const clases = `lgt au mov-${d.movimiento}${d.brillo ? '' : ' sin-brillo'}${a.claro ? ' claro' : ''}`;
  return `<div class="${clases}" style="--a1:${a.tonos[0]};--a2:${a.tonos[1]};--a3:${a.tonos[2]};--a4:${a.tonos[3]};--a5:${a.tonos[4]};--t:${a.texto};--e:${a.etiqueta};--v:${a.vidrio}" role="img" aria-label="${etiquetaDe(d, o)}"><span class="au-luz" aria-hidden="true"></span>
  <div class="lgt-cab"><img class="lgt-marca" src="${cabeceraUri(d)}" width="160" height="50" alt="${e(d.nombre)}"><span class="au-campo der"><span class="au-lab">${e(t.cabecera[0])}</span><span class="au-val${esId ? ' mono' : ''}">${e(t.cabecera[1])}</span></span></div>
  <div class="lgt-franja">${franja}</div>
  <div class="lgt-campos">${t.campos.map(([l, v, der]) => `<div class="au-campo${der ? ' der' : ''}"><span class="au-lab">${e(l)}</span><span class="au-val${l === 'Clave' ? ' mono' : ''}">${e(v)}</span></div>`).join('')}</div>
  ${pieAurora(d, o.codigo)}
</div>`;
}

/**
 * Cómo se ve en la wallet, para el editor, armado igual que el pase de verdad. Las dos llevan la misma franja quieta
 * (la del centro de la web), el mismo fondo y los mismos datos; lo único que cambia es el orden, que lo fija cada
 * wallet: Apple pone la franja arriba y Google abajo. El código lo dibuja la wallet, cuadrado y negro.
 */
export function tarjetaWalletHtml(d: Diseno, o: OpcionesTarjeta, canal: 'apple' | 'google'): string {
  const p = paletaDe(d);
  const m = o.momento;
  const estilo = m.tipo === 'sellos' ? estiloReal(d, m.meta) : d.estilo;
  const t = textosTarjeta(m, o.cliente, o.codigo, estilo);
  const codigo = d.codigo === 'ninguno'
    ? `<div class="lgt-cod lgt-dicta">Al pagar, di tu ID ${e(codigoLegible(o.codigo))}</div>`
    : `<div class="lgt-cod"><div>${d.codigo === 'qr' ? qrSvg(o.codigo) : barrasSvg(o.codigo)}<span>${e(codigoLegible(o.codigo))}</span></div></div>`;
  const estilos = `--f:${p.fondo};--t:${p.texto};--e:${p.etiqueta}`;
  const franja = `<div class="lgt-franja">${franjaSvg(d, m, { animar: o.animar })}</div>`;
  const marca = `<img class="lgt-marca" src="${cabeceraUri(d)}" width="160" height="50" alt="${e(d.nombre)}">`;
  if (canal === 'google') {
    // Google: arriba el logo; después el premio (o la clave) y el nombre con el ID; el código; la franja al final.
    const filas: [string, string, boolean][] = m.tipo === 'premio'
      ? [['Clave', m.clave, false], ['Vence', fechaCorta(m.vence), true], ['Nombre', o.cliente, false], ['ID', codigoLegible(o.codigo), true]]
      : [['Premio', m.tipo === 'sellos' ? m.premio : 'Pronto', false], ['Nombre', o.cliente, false], ['ID', codigoLegible(o.codigo), true]];
    return `<div class="lgt wl gg" style="${estilos}" role="img" aria-label="${etiquetaDe(d, o)}, en Google Wallet">
  <div class="lgt-cab">${marca}</div>
  <div class="lgt-campos">${filas.map(([l, v, der], i) => campo(l, e(v), der, m.tipo !== 'premio' && i === 0 ? 'ancho' : l === 'Clave' ? 'lgt-clave' : '')).join('')}</div>
  ${codigo}
  ${franja}
</div>`;
  }
  // Apple: arriba el logo y el ID (o lo que le falta); la franja; el nombre y el premio; el código.
  const auxiliar = d.codigo === 'ninguno' && t.cabecera[0] !== 'ID' ? `<div class="lgt-campos">${campo('ID', e(codigoLegible(o.codigo)))}</div>` : '';
  return `<div class="lgt wl" style="${estilos}" role="img" aria-label="${etiquetaDe(d, o)}, en Apple Wallet">
  <div class="lgt-cab">${marca}${campo(t.cabecera[0], e(t.cabecera[1]), true)}</div>
  ${franja}
  <div class="lgt-campos">${t.campos.map(([l, v, der]) => campo(l, e(v), der, l === 'Clave' ? 'lgt-clave' : '')).join('')}</div>
  ${auxiliar}${codigo}
</div>`;
}
