import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { TesoreriaEncargoAdapter } from './tesoreria-encargo.adapter';

/**
 * LA SEÑA DEL ENCARGO ENTRA A LA CAJA DEL MEDIO.
 *
 * Desde que cada medio va a su cuenta (C1), la pantalla de Encargos manda solo
 * el medio. El adaptador le pasaba la cuenta vacía a tesorería y la seña
 * reventaba con "Id de entidad inválido": el encargo quedaba guardado sin su
 * seña, y al retirarlo la caja recibía el total sin descontar la seña.
 */
describe('TesoreriaEncargoAdapter · la seña sin cuenta', () => {
  const cuentaDeCaja = UniqueEntityId.crear();

  function armar() {
    const movimiento = { execute: jest.fn((): Promise<void> => Promise.resolve()) };
    const cobrar = { execute: jest.fn((): Promise<void> => Promise.resolve()) };
    const cuentaPorMedio = { resolver: jest.fn((): Promise<UniqueEntityId> => Promise.resolve(cuentaDeCaja)) };
    const cuentas = { buscarPorId: jest.fn((): Promise<unknown> => Promise.resolve(null)) };
    const adaptador = new TesoreriaEncargoAdapter(movimiento as never, cobrar as never, cuentaPorMedio, cuentas as never);
    return { adaptador, movimiento, cuentaPorMedio };
  }

  it('sin cuenta, la seña va a la cuenta que le corresponde al medio', async () => {
    const { adaptador, movimiento, cuentaPorMedio } = armar();

    await adaptador.registrarMovimiento({
      delta: 3000,
      concepto: 'Abono de encargo',
      medioPago: 'efectivo',
      referenciaId: 'encargo:1:senia',
    });

    expect(cuentaPorMedio.resolver).toHaveBeenCalledWith('efectivo');
    expect(movimiento.execute).toHaveBeenCalledWith(
      expect.objectContaining({ cuentaId: cuentaDeCaja.toString(), delta: 3000, referenciaId: 'encargo:1:senia' }),
    );
  });

  it('con cuenta elegida, se respeta y no se resuelve nada', async () => {
    const { adaptador, movimiento, cuentaPorMedio } = armar();
    const elegida = UniqueEntityId.crear().toString();

    await adaptador.registrarMovimiento({ cuentaId: elegida, delta: -3000, concepto: 'Abono ya cobrado', medioPago: 'debito' });

    expect(cuentaPorMedio.resolver).not.toHaveBeenCalled();
    expect(movimiento.execute).toHaveBeenCalledWith(expect.objectContaining({ cuentaId: elegida, delta: -3000 }));
  });
});

/**
 * LA CUENTA ELEGIDA SE MIRA ANTES DE EMITIR (flujos del 02-12-2026). Retirar
 * un encargo con una cuenta que no existe, o que está desactivada, recién
 * fallaba al cobrar, con la boleta ya emitida.
 */
describe('TesoreriaEncargoAdapter · comprobar la cuenta elegida', () => {
  function armar(cuenta: { activa: boolean; nombre: string } | null) {
    const cuentaPorMedio = { resolver: jest.fn((): Promise<UniqueEntityId> => Promise.resolve(UniqueEntityId.crear())) };
    const cuentas = { buscarPorId: jest.fn((): Promise<unknown> => Promise.resolve(cuenta)) };
    const adaptador = new TesoreriaEncargoAdapter({} as never, {} as never, cuentaPorMedio, cuentas as never);
    return { adaptador, cuentas };
  }

  it('una cuenta que no existe (o es de otro negocio o local) se rechaza', async () => {
    const { adaptador } = armar(null);
    await expect(adaptador.comprobarCuentas([], undefined, [UniqueEntityId.crear().toString()])).rejects.toMatchObject({
      code: 'CUENTA_NO_ENCONTRADA',
    });
  });

  it('una cuenta desactivada se rechaza', async () => {
    const { adaptador } = armar({ activa: false, nombre: 'Banco viejo' });
    await expect(adaptador.comprobarCuentas([], undefined, [UniqueEntityId.crear().toString()])).rejects.toMatchObject({
      code: 'CUENTA_INACTIVA',
    });
  });

  it('una cuenta activa pasa', async () => {
    const { adaptador, cuentas } = armar({ activa: true, nombre: 'Caja' });
    await expect(adaptador.comprobarCuentas(['efectivo'], undefined, [UniqueEntityId.crear().toString()])).resolves.toBeUndefined();
    expect(cuentas.buscarPorId).toHaveBeenCalledTimes(1);
  });
});
