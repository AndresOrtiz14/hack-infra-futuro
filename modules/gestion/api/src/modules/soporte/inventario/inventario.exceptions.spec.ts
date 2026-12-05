import {
  AjusteSinCambioException,
  CantidadMovimientoInvalidaException,
  CantidadStockInvalidaException,
  StockInsuficienteException,
  StockNoEncontradoException,
  StockYaAbiertoException,
} from './inventario.exceptions';

const ID_INTERNO = '4d8314b4-3a4e-4c62-9a1d-0b5e1f2c3d44';
/** Lo que nunca puede aparecer en algo que se lee en el mostrador. */
const PARECE_UN_ID = /[0-9a-f]{8}-[0-9a-f]{4}/i;

/**
 * Revisión del front del 15-09: "Se perdió" respondía "Stock insuficiente del
 * producto 4d8314b4...: hay -3". Ni decía qué hacer, ni hablaba en castellano
 * del mostrador.
 */
describe('los mensajes de stock hablan como el negocio', () => {
  it('con faltante manda a contar, en vez de repetir que no alcanza', () => {
    const mensaje = new StockInsuficienteException(ID_INTERNO, -3, 2).message;

    expect(mensaje).toContain('-3');
    expect(mensaje).toContain('Cuenta lo que hay');
    // Y que sume lo perdido antes de corregir: contando solo lo que quedó en la
    // repisa, la pérdida se descontaría dos veces (la corrección y la merma).
    expect(mensaje).toContain('súmale lo que se perdió');
    expect(mensaje).not.toMatch(PARECE_UN_ID);
  });

  it('sin faltante dice cuánto hay y cuánto se está sacando', () => {
    const mensaje = new StockInsuficienteException(ID_INTERNO, 5, 8).message;

    expect(mensaje).toContain('5');
    expect(mensaje).toContain('8');
    expect(mensaje).not.toMatch(PARECE_UN_ID);
  });

  it('ninguno de los mensajes de stock lleva el id interno del producto', () => {
    const mensajes = [
      new StockNoEncontradoException(ID_INTERNO).message,
      new StockYaAbiertoException(ID_INTERNO).message,
      new AjusteSinCambioException(12).message,
    ];

    for (const mensaje of mensajes) {
      expect(mensaje).not.toMatch(PARECE_UN_ID);
    }
  });

  // Auditoría del 19-10: escribir 0 en una llegada o una merma contestaba
  // 'Cantidad de movimiento inválida: "0" (debe ser un número finito mayor que 0)'.
  it('la cantidad en cero o negativa se explica en palabras del mostrador', () => {
    const cero = new CantidadMovimientoInvalidaException(0).message;
    const negativo = new CantidadStockInvalidaException(-2).message;
    const vacio = new CantidadMovimientoInvalidaException(Number.NaN).message;

    expect(cero).toContain('mayor que cero');
    expect(negativo).toContain('escribe 0');
    expect(vacio).toContain('Falta la cantidad');
    for (const mensaje of [cero, negativo, vacio]) {
      expect(mensaje).not.toMatch(/inválida|finito|"0"/);
    }
  });
});
