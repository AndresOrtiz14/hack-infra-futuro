import { PRESET_BASE, PRESETS_RUBRO, presetPara } from './rubro-presets';

describe('Presets de rubro', () => {
  it('la base está completa', () => {
    expect(PRESET_BASE).toEqual({
      terminoProducto: 'Producto',
      terminoUnidad: 'Unidad',
      terminoCliente: 'Cliente',
      terminoVenta: 'Venta',
      terminoRemito: 'Guía de despacho',
      colorPrimario: '#1E8E5A',
      colorSecundario: '#43D188',
    });
  });

  it('son cuatro rubros, y ninguno pisa la palabra de la unidad', () => {
    // "Unidad" para todos desde el 24-10-2026: cada producto ya dice si es
    // kilo, litro o mililitro.
    expect(Object.keys(PRESETS_RUBRO).sort()).toEqual(['almacen', 'botilleria', 'distribuidora', 'panaderia']);
    for (const rubro of ['almacen', 'botilleria', 'distribuidora', 'panaderia'] as const) {
      expect(presetPara(rubro).terminoUnidad).toBe('Unidad');
    }
  });

  it('conserva los colores de cada rubro', () => {
    expect(PRESETS_RUBRO.botilleria.colorPrimario).toBe('#8E2D4D');
    expect(PRESETS_RUBRO.almacen.colorSecundario).toBe('#43D188');
    expect(PRESETS_RUBRO.distribuidora.colorPrimario).toBe('#1F4E79');
  });

  it('ya no traen módulos: los encienden las respuestas del alta (24-10-2026)', () => {
    for (const rubro of ['almacen', 'botilleria', 'distribuidora', 'panaderia'] as const) {
      expect(Object.keys(presetPara(rubro))).not.toContain('modulos');
    }
  });

  describe('RN-13: la base + el rubro', () => {
    it('completa lo que el rubro omite con lo de la base', () => {
      const distribuidora = presetPara('distribuidora');
      expect(distribuidora.terminoRemito).toBe('Guía de reparto'); // propio del rubro
      expect(distribuidora.terminoCliente).toBe('Cliente'); // de la base
      expect(distribuidora.terminoVenta).toBe('Venta'); // de la base
    });
  });
});
