import { esMotivoAMano } from './movimiento-a-mano';

describe('esMotivoAMano · lo que se puede anotar a mano en Stock', () => {
  it('la entrada a mano es compra, reposición, stock inicial, corrección o producción', () => {
    for (const motivo of ['compra', 'reposicion', 'inicial', 'ajuste_manual', 'produccion']) {
      expect(esMotivoAMano('entrada', motivo)).toBe(true);
    }
    for (const motivo of ['venta', 'anulacion_venta', 'conteo', 'receta', 'merma']) {
      expect(esMotivoAMano('entrada', motivo)).toBe(false);
    }
  });

  it('la salida a mano es merma o corrección (y la venta de las integraciones de antes)', () => {
    for (const motivo of ['merma', 'ajuste_manual', 'venta']) {
      expect(esMotivoAMano('salida', motivo)).toBe(true);
    }
    for (const motivo of ['conteo', 'receta', 'anulacion_compra', 'compra', 'devolucion_compra']) {
      expect(esMotivoAMano('salida', motivo)).toBe(false);
    }
  });
});
