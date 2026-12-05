import { AnularPagoDeFiadoUseCase } from './anular-pago-de-fiado.use-case';
import { PagoDeFiadoNoEncontradoException, PagoDeFiadoNoSeAnulaAquiException } from '../../tesoreria.exceptions';

/**
 * Auditoría del 03-11-2026: un pago de fiado mal anotado no se podía deshacer.
 * Hubo que cargarle a la vecina una "deuda de antes" con clave y sacar la plata
 * de la Caja con un ajuste.
 */
describe('AnularPagoDeFiado', () => {
  function armar(movimientos: Array<{ referenciaId: string; cargo: boolean; monto: number }>, cajaDeLaIda: string | null = 'caja-1') {
    const cuenta = {
      movimientos: movimientos.map((m) => ({
        referenciaId: m.referenciaId,
        tipo: { esCargo: () => m.cargo },
        monto: { pesos: m.monto },
      })),
      yaAplico: (ref: string) => movimientos.some((m) => m.referenciaId === ref),
    };
    const cuentas = { buscarPorClienteId: jest.fn(() => Promise.resolve(cuenta)) };
    const movimientosDeCaja = {
      buscarPorReferencia: jest.fn(() =>
        Promise.resolve(cajaDeLaIda === null ? null : { cuentaId: { toString: () => cajaDeLaIda } }),
      ),
    };
    const aplicarCobro = { revertir: jest.fn(() => Promise.resolve({ estado: 'aplicado' })) };
    const cargar = { execute: jest.fn((): Promise<void> => Promise.resolve()) };
    const uc = new AnularPagoDeFiadoUseCase(cuentas as never, movimientosDeCaja as never, aplicarCobro as never, cargar as never);
    return { uc, aplicarCobro, cargar, movimientosDeCaja };
  }

  it('el pago con plata vuelve la deuda y saca la plata de la caja donde entró, en un paso', async () => {
    const { uc, aplicarCobro, cargar, movimientosDeCaja } = armar([
      { referenciaId: 'venta-1', cargo: true, monto: 21_750 },
      { referenciaId: 'fiado:k1', cargo: false, monto: 217_505_000 },
    ]);

    await uc.execute({ clienteId: 'c1', referenciaId: 'fiado:k1', nombreCliente: 'Carmen Soto' });

    expect(movimientosDeCaja.buscarPorReferencia).toHaveBeenCalledWith('cobro:fiado:k1');
    expect(aplicarCobro.revertir).toHaveBeenCalledWith({
      cobroId: 'fiado:k1',
      clienteId: 'c1',
      cuentaDestinoId: 'caja-1',
      monto: 217_505_000,
      concepto: 'Pago de fiado anulado: Carmen Soto',
    });
    expect(cargar.execute).not.toHaveBeenCalled();
  });

  it('la rebaja (sin plata) solo vuelve la deuda', async () => {
    const { uc, aplicarCobro, cargar } = armar([{ referenciaId: 'rebaja:k2', cargo: false, monto: 5_000 }]);

    await uc.execute({ clienteId: 'c1', referenciaId: 'rebaja:k2' });

    expect(aplicarCobro.revertir).not.toHaveBeenCalled();
    expect(cargar.execute).toHaveBeenCalledWith({
      clienteId: 'c1',
      monto: 5_000,
      origen: 'anulacion',
      referenciaId: 'rebaja:k2:anulacion',
    });
  });

  it('dos veces es una', async () => {
    const { uc, aplicarCobro } = armar([
      { referenciaId: 'fiado:k1', cargo: false, monto: 5_000 },
      { referenciaId: 'fiado:k1:anulacion', cargo: true, monto: 5_000 },
    ]);
    await uc.execute({ clienteId: 'c1', referenciaId: 'fiado:k1' });
    expect(aplicarCobro.revertir).not.toHaveBeenCalled();
  });

  it('no anula lo que no es un pago de Fiado, ni un pago que no está', async () => {
    const { uc } = armar([
      { referenciaId: 'nc-7', cargo: false, monto: 1_000 },
      { referenciaId: 'venta-1', cargo: true, monto: 1_000 },
    ]);
    await expect(uc.execute({ clienteId: 'c1', referenciaId: 'nc-7' })).rejects.toThrow(PagoDeFiadoNoSeAnulaAquiException);
    await expect(uc.execute({ clienteId: 'c1', referenciaId: 'venta-1' })).rejects.toThrow(PagoDeFiadoNoEncontradoException);
    await expect(uc.execute({ clienteId: 'c1', referenciaId: 'fiado:otro' })).rejects.toThrow(PagoDeFiadoNoEncontradoException);
  });

  it('si no se sabe a qué caja entró, no inventa de dónde sacar la plata', async () => {
    const { uc, aplicarCobro, cargar } = armar([{ referenciaId: 'fiado:k1', cargo: false, monto: 5_000 }], null);
    await expect(uc.execute({ clienteId: 'c1', referenciaId: 'fiado:k1' })).rejects.toThrow(PagoDeFiadoNoSeAnulaAquiException);
    expect(aplicarCobro.revertir).not.toHaveBeenCalled();
    expect(cargar.execute).not.toHaveBeenCalled();
  });
});
