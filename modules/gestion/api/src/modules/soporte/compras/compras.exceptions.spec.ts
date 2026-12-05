import { CompraNoAnulableException, CompraNoPagableException } from './compras.exceptions';

const ID_INTERNO = '4d8314b4-3a4e-4c62-9a1d-0b5e1f2c3d44';
const PARECE_UN_ID = /[0-9a-f]{8}-[0-9a-f]{4}/i;

/** Revisión del front del 15-09: los avisos traían el id interno y el estado en código. */
describe('los avisos de una compra que no se puede anular ni pagar', () => {
  it('dicen qué pasó, sin id interno ni nombres de estado', () => {
    const anulada = new CompraNoAnulableException(ID_INTERNO, 'anulada').message;
    const pagada = new CompraNoAnulableException(ID_INTERNO, 'pagada').message;
    const pagar = new CompraNoPagableException(ID_INTERNO, 'pagada').message;

    expect(anulada).toBe('Esa compra ya estaba anulada.');
    expect(pagada).toContain('ya está pagada');
    expect(pagar).toBe('Esa compra ya está pagada.');
    for (const mensaje of [anulada, pagada, pagar]) {
      expect(mensaje).not.toMatch(PARECE_UN_ID);
      expect(mensaje).not.toContain("'");
    }
  });
});
