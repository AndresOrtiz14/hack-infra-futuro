import { PagoMayorQueLaDeudaException } from '../../tesoreria.exceptions';
import { CobrarLaLibretaUseCase } from './cobrar-la-libreta.use-case';

/**
 * Revisión del front del 15-09: en la cuenta del cliente, un pago en efectivo
 * y una deuda perdonada se veían iguales ("Pago registrado a mano"). Las dos
 * bajan la deuda con origen 'ajuste'; lo que las separa es la referencia.
 */
describe('CobrarLaLibreta · el pago y la rebaja se distinguen', () => {
  function armar() {
    const abonar = { execute: jest.fn((): Promise<void> => Promise.resolve()) };
    const aplicarCobro = { aplicar: jest.fn((): Promise<void> => Promise.resolve()) };
    const cuentaPorMedio = { resolver: jest.fn() };
    // Sin cuenta anotada no hay deuda contra la que comparar el monto.
    const cuentas = { buscarPorClienteId: jest.fn(() => Promise.resolve(null)) };
    const uc = new CobrarLaLibretaUseCase(abonar as never, aplicarCobro as never, cuentaPorMedio, cuentas as never);
    return { uc, abonar, aplicarCobro };
  }

  it('sin caja (ajuste o deuda perdonada) la referencia empieza con rebaja:', async () => {
    const { uc, abonar, aplicarCobro } = armar();

    await uc.execute({ clienteId: 'c1', monto: 5000, claveIdempotencia: 'k1' });

    expect(aplicarCobro.aplicar).not.toHaveBeenCalled();
    expect(abonar.execute).toHaveBeenCalledWith(expect.objectContaining({ referenciaId: 'rebaja:k1' }));
  });

  it('con caja (pagó de verdad) la referencia sigue siendo fiado:, la de siempre', async () => {
    const { uc, abonar, aplicarCobro } = armar();

    await uc.execute({ clienteId: 'c1', monto: 5000, cuentaId: 'caja', medioPago: 'efectivo', claveIdempotencia: 'k1' });

    expect(abonar.execute).not.toHaveBeenCalled();
    expect(aplicarCobro.aplicar).toHaveBeenCalledWith(expect.objectContaining({ cobroId: 'fiado:k1' }));
  });

  it('la misma clave dos veces es la misma rebaja (la idempotencia no cambia)', async () => {
    const { uc, abonar } = armar();

    await uc.execute({ clienteId: 'c1', monto: 5000, claveIdempotencia: 'k1' });
    await uc.execute({ clienteId: 'c1', monto: 5000, claveIdempotencia: 'k1' });

    const refs = abonar.execute.mock.calls.map((c) => (c as unknown as [{ referenciaId: string }])[0].referenciaId);
    expect(refs[0]).toBe(refs[1]);
  });
});

/**
 * Auditoría del 03-11-2026: un pago de $5.000 sobre una deuda de $21.750 se
 * pegó al monto propuesto y quedó en $217.505.000, sin una pregunta.
 */
describe('CobrarLaLibreta · un pago mayor que la deuda se pregunta', () => {
  function armar(deuda: number, yaAplicadas: string[] = []) {
    const abonar = { execute: jest.fn((): Promise<void> => Promise.resolve()) };
    const aplicarCobro = { aplicar: jest.fn((): Promise<void> => Promise.resolve()) };
    const cuenta = {
      saldoDeudor: { pesos: deuda },
      yaAplico: (ref: string) => yaAplicadas.includes(ref),
    };
    const cuentas = { buscarPorClienteId: jest.fn(() => Promise.resolve(cuenta)) };
    const uc = new CobrarLaLibretaUseCase(abonar as never, aplicarCobro as never, { resolver: jest.fn() }, cuentas as never);
    return { uc, aplicarCobro };
  }
  const pago = { clienteId: 'c1', cuentaId: 'caja', medioPago: 'efectivo', claveIdempotencia: 'k1' };

  it('no anota el pago ni mete plata a la caja, y dice cuánto quedaría a favor', async () => {
    const { uc, aplicarCobro } = armar(21_750);

    const error = await uc.execute({ ...pago, monto: 217_505_000 }).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(PagoMayorQueLaDeudaException);
    expect((error as PagoMayorQueLaDeudaException).datosParaLaPantalla).toEqual({
      monto: 217_505_000,
      deuda: 21_750,
      aFavor: 217_483_250,
    });
    expect((error as Error).message).toBe(
      'Paga $217.505.000 y debe $21.750: le quedarían $217.483.250 a favor. Revisa el monto; si está bien, confírmalo.',
    );
    expect(aplicarCobro.aplicar).not.toHaveBeenCalled();
  });

  it('pagar justo lo que debe, o menos, pasa sin preguntar', async () => {
    const { uc, aplicarCobro } = armar(21_750);
    await uc.execute({ ...pago, monto: 21_750 });
    await uc.execute({ ...pago, monto: 5_000, claveIdempotencia: 'k2' });
    expect(aplicarCobro.aplicar).toHaveBeenCalledTimes(2);
  });

  it('confirmado, le queda a favor', async () => {
    const { uc, aplicarCobro } = armar(21_750);
    await uc.execute({ ...pago, monto: 30_000, aceptaSaldoAFavor: true });
    expect(aplicarCobro.aplicar).toHaveBeenCalledWith(expect.objectContaining({ monto: 30_000 }));
  });

  it('el reintento del mismo pago no pregunta aunque la deuda ya haya bajado', async () => {
    const { uc, aplicarCobro } = armar(0, ['fiado:k1']);
    await uc.execute({ ...pago, monto: 21_750 });
    expect(aplicarCobro.aplicar).toHaveBeenCalled();
  });
});
