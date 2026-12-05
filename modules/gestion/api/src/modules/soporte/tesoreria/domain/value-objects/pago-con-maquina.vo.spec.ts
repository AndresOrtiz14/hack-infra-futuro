import { PagoConMaquina } from './pago-con-maquina.vo';

describe('PagoConMaquina: lo que la máquina contó del pago', () => {
  const intentoPosId = '5b0f2c1e-3d4a-4b5c-8d6e-7f8091a2b3c4';

  it('guarda el intento, la autorización, la marca y los últimos 4 tal como llegaron', () => {
    const pago = PagoConMaquina.crear({
      intentoPosId,
      autorizacion: 'A1B2C3',
      marca: 'Visa',
      ultimos4: '4242',
    });

    expect(pago.intentoPosId).toBe(intentoPosId);
    expect(pago.autorizacion).toBe('A1B2C3');
    expect(pago.marca).toBe('Visa');
    expect(pago.ultimos4).toBe('4242');
  });

  it('lo que la máquina no informó queda vacío, no como texto en blanco', () => {
    const pago = PagoConMaquina.crear({ intentoPosId, autorizacion: '  ', marca: undefined, ultimos4: null });

    expect(pago.autorizacion).toBeNull();
    expect(pago.marca).toBeNull();
    expect(pago.ultimos4).toBeNull();
  });

  /**
   * NUNCA FRENA EL COBRO. Son datos para el papel y para cruzar el cierre: la
   * plata ya se cobró en la máquina. Un número de tarjeta mal formado se
   * descarta, y un texto más largo que su columna se corta, en vez de lanzar y
   * dejar la venta cobrada sin registrar en la caja.
   */
  it('los últimos 4 que no son 4 dígitos se descartan en vez de rechazar el cobro', () => {
    expect(PagoConMaquina.crear({ intentoPosId, ultimos4: '************4242' }).ultimos4).toBeNull();
    expect(PagoConMaquina.crear({ intentoPosId, ultimos4: '42a2' }).ultimos4).toBeNull();
  });

  it('una marca o una autorización más larga que su columna se corta, no revienta', () => {
    const pago = PagoConMaquina.crear({ intentoPosId, marca: 'M'.repeat(80), autorizacion: '9'.repeat(200) });

    expect(pago.marca).toHaveLength(30);
    expect(pago.autorizacion).toHaveLength(64);
  });

  it('sin intento no hay pago con máquina', () => {
    expect(() => PagoConMaquina.crear({ intentoPosId: ' ' })).toThrow();
  });
});
