import { plataQueSePuedeDevolver } from './plata-que-se-puede-devolver';

describe('plataQueSePuedeDevolver (P8: en plata sale solo lo que entró por la venta)', () => {
  const cobro = (medio: 'efectivo' | 'debito' | 'credito' | 'transferencia', monto: number) => ({ cuentaId: 'c', medio, monto });
  const devuelto = (medio: 'efectivo' | 'debito' | 'credito' | null, monto: number) => ({ referenciaId: 'r', medio, monto });

  it('una venta nunca cobrada no devuelve nada en plata', () => {
    expect(plataQueSePuedeDevolver('efectivo', 10000, [], [])).toBe(0);
    expect(plataQueSePuedeDevolver('tarjeta', 10000, [], [])).toBe(0);
  });

  it('en efectivo, hasta lo cobrado por cualquier medio: la venta con débito se puede devolver en billetes', () => {
    expect(plataQueSePuedeDevolver('efectivo', 10000, [cobro('efectivo', 4000)], [])).toBe(4000);
    expect(plataQueSePuedeDevolver('efectivo', 10000, [cobro('debito', 10000)], [])).toBe(10000);
    expect(plataQueSePuedeDevolver('efectivo', 3000, [cobro('efectivo', 10000)], [])).toBe(3000);
  });

  it('descuenta lo que ya se devolvió en plata por otra nota', () => {
    expect(plataQueSePuedeDevolver('efectivo', 5000, [cobro('efectivo', 5000)], [devuelto('efectivo', 5000)])).toBe(0);
    expect(plataQueSePuedeDevolver('efectivo', 5000, [cobro('efectivo', 8000)], [devuelto('debito', 5000)])).toBe(3000);
  });

  it('a la tarjeta, además, hasta lo que pasó por la tarjeta y no se le devolvió', () => {
    expect(plataQueSePuedeDevolver('tarjeta', 10000, [cobro('debito', 4000), cobro('efectivo', 6000)], [])).toBe(4000);
    expect(plataQueSePuedeDevolver('tarjeta', 4000, [cobro('credito', 4000)], [devuelto('credito', 1000)])).toBe(3000);
    // Lo que ya salió en billetes también cuenta: entre las dos no pasan lo cobrado.
    expect(plataQueSePuedeDevolver('tarjeta', 5000, [cobro('debito', 5000)], [devuelto('efectivo', 5000)])).toBe(0);
  });
});
