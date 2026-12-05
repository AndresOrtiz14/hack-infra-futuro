import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { Resvg } from '@resvg/resvg-js';

const carpeta = fileURLToPath(new URL('../marca/fuentes/', import.meta.url));

/** Una letra para dibujar: el archivo, el nombre con que viene adentro y su grosor. Se carga sola, así no se confunde con otra. */
export interface Letra { archivo: string; familia: string; peso: number }
export const LETRA_BASE: Letra = { archivo: 'manrope-800', familia: 'Manrope ExtraLight', peso: 800 };

const opciones = (letra: Letra) => ({
  font: { fontFiles: [`${carpeta}${letra.archivo}.ttf`], loadSystemFonts: false, defaultFontFamily: letra.familia },
});

const guardadas = new Map<string, Buffer>();

/** Dibuja un SVG como PNG del ancho pedido. Recuerda las últimas 300: una franja se repite en miles de tarjetas. */
export function png(svg: string, ancho: number, letra: Letra = LETRA_BASE): Buffer {
  // La clave es un resumen: el SVG puede traer el logo adentro y pesar casi un mega.
  const clave = `${ancho}:${letra.archivo}:${createHash('sha1').update(svg).digest('base64')}`;
  const lista = guardadas.get(clave);
  if (lista) return lista;
  const imagen = new Resvg(svg, { fitTo: { mode: 'width', value: ancho }, ...opciones(letra) }).render().asPng();
  if (guardadas.size >= 300) guardadas.delete(guardadas.keys().next().value!);
  guardadas.set(clave, imagen);
  return imagen;
}

export interface Medida { ancho: number; izquierda: number; arriba: number; abajo: number }
const medidas = new Map<string, Medida>();

/** Mide un texto escrito a 100 px con la línea base en 0: cuánto ocupa a lo ancho y cuánto sube y baja. */
export function medirTexto(texto: string, letra: Letra, espaciado = 0): Medida {
  const clave = `${letra.archivo}:${espaciado}:${texto}`;
  const guardada = medidas.get(clave);
  if (guardada) return guardada;
  const esc = texto.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="6000" height="400"><text x="0" y="200" font-family="${letra.familia}" font-weight="${letra.peso}" font-size="100" letter-spacing="${espaciado}">${esc}</text></svg>`;
  const caja = new Resvg(svg, opciones(letra)).getBBox();
  const medida = caja ? { ancho: caja.width, izquierda: caja.x, arriba: caja.y - 200, abajo: caja.y + caja.height - 200 } : { ancho: texto.length * 55, izquierda: 0, arriba: -72, abajo: 0 };
  if (medidas.size >= 2000) medidas.delete(medidas.keys().next().value!);
  medidas.set(clave, medida);
  return medida;
}

/** ¿La imagen se puede dibujar? Una que no se entiende queda transparente, así que se mira si pintó algo. */
export function imagenLegible(uri: string): boolean {
  try {
    const { pixels } = new Resvg(`<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24"><image href="${uri}" width="24" height="24"/></svg>`).render();
    for (let i = 3; i < pixels.length; i += 4) if (pixels[i]! > 0) return true;
    return false;
  } catch {
    return false;
  }
}

/** Ancho y alto de un PNG o JPG, leídos de su cabecera. */
export function medidasImagen(datos: Buffer): { ancho: number; alto: number } | null {
  if (datos.length > 24 && datos.readUInt32BE(12) === 0x49484452) return { ancho: datos.readUInt32BE(16), alto: datos.readUInt32BE(20) };
  if (datos[0] === 0xff && datos[1] === 0xd8) {
    let i = 2;
    while (i + 9 < datos.length) {
      if (datos[i] !== 0xff) { i += 1; continue; }
      const marca = datos[i + 1]!;
      // SOF0 a SOF15, menos DHT (C4), JPG (C8) y DAC (CC): ahí vienen las medidas.
      if (marca >= 0xc0 && marca <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marca)) return { alto: datos.readUInt16BE(i + 5), ancho: datos.readUInt16BE(i + 7) };
      i += 2 + datos.readUInt16BE(i + 2);
    }
  }
  return null;
}
