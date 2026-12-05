import { CodigoRubro } from './value-objects/rubro.vo';

/**
 * Presets de personalización por rubro.
 *
 * Nacieron portados de `core/rubros.py` de la referencia Django (biobio-saas).
 * Cada preset define la terminología y los colores de ese tipo de negocio; se
 * aplica sobre ConfiguracionTenant al dar de alta la empresa (o al cambiar el
 * rubro). Todo es ajustable después: el preset es solo el punto de partida.
 *
 * LOS MÓDULOS YA NO ESTÁN ACÁ (24-10-2026). Los encienden las respuestas a las
 * preguntas del alta, y el rubro solo deja marcadas las más comunes: ver
 * `preguntas-del-alta.ts`.
 *
 * Diseño data-driven: agregar un rubro nuevo es agregar una
 * entrada acá (más su código en el VO Rubro), sin tocar el resto del sistema.
 */
export interface PresetRubro {
  terminoProducto?: string;
  terminoUnidad?: string;
  terminoCliente?: string;
  terminoVenta?: string;
  terminoRemito?: string;
  colorPrimario?: string;
  colorSecundario?: string;
}

/** La base de todos los rubros, completa: cada rubro pisa solo lo suyo. */
export type PresetRubroCompleto = Required<PresetRubro>;

export const PRESET_BASE: PresetRubroCompleto = {
  terminoProducto: 'Producto',
  // "Unidad" PARA TODOS desde el 24-10-2026. Cada rubro decía la suya
  // (Botella, Bulto, Cajón, Kilo), y cada producto ya dice si se vende por
  // kilo, por litro o por mililitro: la palabra del rubro solo confundía al
  // que vende de las dos cosas.
  terminoUnidad: 'Unidad',
  terminoCliente: 'Cliente',
  // "Venta" y no "Factura": la mayoría vende con boleta, y acá el término es el
  // sustantivo genérico del negocio, no el tipo de documento.
  terminoVenta: 'Venta',
  // "Guía de despacho" y no "Remito": en Chile el papel que acompaña la
  // mercadería es la guía de despacho, y así lo llama el SII.
  terminoRemito: 'Guía de despacho',
  colorPrimario: '#1E8E5A',
  colorSecundario: '#43D188', // verde fresco
};

export const PRESETS_RUBRO: Record<CodigoRubro, PresetRubro> = {
  // Almacén, minimarket o verdulería: el negocio de barrio que vende de todo.
  almacen: {
    colorPrimario: '#1E8E5A',
    colorSecundario: '#43D188', // verde fresco
  },
  botilleria: {
    colorPrimario: '#8E2D4D',
    colorSecundario: '#D14D4D', // vino → rojo
  },
  panaderia: {
    colorPrimario: '#A9714B',
    colorSecundario: '#E8C39E', // pan → miga
  },
  // Mayorista o distribuidora: vive del reparto, y la guía sale antes que la
  // factura.
  distribuidora: {
    terminoRemito: 'Guía de reparto',
    colorPrimario: '#1F4E79',
    colorSecundario: '#4A90D9', // azul logístico
  },
};

/**
 * Preset efectivo de un rubro (RN-13): parte de la base (completa) y le
 * superpone el del rubro, así un preset que omita alguna clave no deja pegado
 * el valor del rubro anterior.
 */
export function presetPara(rubro: CodigoRubro): PresetRubroCompleto {
  return { ...PRESET_BASE, ...PRESETS_RUBRO[rubro] };
}
