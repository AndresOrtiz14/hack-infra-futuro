import { InMemoryEventPublisher } from '@shared/infrastructure/in-memory-event-publisher';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { InMemoryCuentaRepository } from '../../infrastructure/persistence/in-memory/in-memory-cuenta.repository';
import { InMemoryMovimientoCuentaRepository } from '../../infrastructure/persistence/in-memory/in-memory-movimiento-cuenta.repository';
import { LevantadaInvalidaException, MotivoObligatorioException } from '../../tesoreria.exceptions';
import { CrearCuentaUseCase } from './crear-cuenta.use-case';
import { LevantarPlataUseCase } from './levantar-plata.use-case';

/**
 * LEVANTAR PLATA: sacar el excedente del cajón antes de que sea un problema.
 *
 * A las seis de la tarde el cajón de un minimarket con buen día tiene más
 * plata de la que nadie quiere tener a mano. Esto la mueve a donde esté
 * segura y deja las dos filas que lo explican.
 */
describe('Levantar plata del cajón', () => {
  let cuentas: InMemoryCuentaRepository;
  let movimientos: InMemoryMovimientoCuentaRepository;
  let publisher: InMemoryEventPublisher;

  beforeEach(() => {
    movimientos = new InMemoryMovimientoCuentaRepository();
    cuentas = new InMemoryCuentaRepository(movimientos);
    publisher = new InMemoryEventPublisher();
  });

  const crearCuenta = (nombre: string, saldoInicial: number, tipo = 'caja') =>
    new CrearCuentaUseCase(cuentas, publisher).execute({ nombre, tipo, saldoInicial });

  const levantar = () => new LevantarPlataUseCase(cuentas, publisher);

  const saldoDe = async (id: string) =>
    (await cuentas.buscarPorId(UniqueEntityId.desde(id)))!.saldo.pesos;

  it('LA PLATA SALE DE UNA Y ENTRA EN LA OTRA: nunca desaparece del sistema', async () => {
    const caja = await crearCuenta('Caja mostrador', 500000);
    const banco = await crearCuenta('Banco', 0, 'banco');

    const salida = await levantar().execute({
      origenId: caja.id,
      destinoId: banco.id,
      monto: 400000,
      motivo: 'Depósito del mediodía',
    });

    expect(salida).toMatchObject({ saldoOrigen: 100000, saldoDestino: 400000 });
    // El invariante que importa: la suma total no cambió.
    expect((await saldoDe(caja.id)) + (await saldoDe(banco.id))).toBe(500000);
  });

  it('deja las DOS filas del kardex, con el motivo y hacia dónde fue', async () => {
    const caja = await crearCuenta('Caja mostrador', 500000);
    const banco = await crearCuenta('Banco', 0, 'banco');

    await levantar().execute({
      origenId: caja.id,
      destinoId: banco.id,
      monto: 400000,
      motivo: 'Depósito del mediodía',
    });

    const salidas = await movimientos.listarPorCuenta(UniqueEntityId.desde(caja.id));
    const entradas = await movimientos.listarPorCuenta(UniqueEntityId.desde(banco.id));
    const salida = salidas.find((m) => m.delta.pesos === -400000)!;
    const entrada = entradas.find((m) => m.delta.pesos === 400000)!;
    expect(salida.concepto).toBe('Depósito del mediodía → Banco');
    expect(entrada.concepto).toBe('Depósito del mediodía ← Caja mostrador');
    // Sale efectivo del cajón: si no quedara marcado, el arqueo del cierre
    // daría faltante por todo lo levantado.
    expect(salida.medioPago?.codigo).toBe('efectivo');
    // Y al banco llega por transferencia: ahí no hay billetes que contar.
    expect(entrada.medioPago?.codigo).toBe('transferencia');
  });

  it('de banco a banco no hay efectivo: los dos lados quedan como transferencia', async () => {
    const banco = await crearCuenta('Banco Estado', 300000, 'banco');
    const otro = await crearCuenta('Banco Chile', 0, 'banco');
    await levantar().execute({ origenId: banco.id, destinoId: otro.id, monto: 50000, motivo: 'Pagar la tarjeta' });

    const salida = (await movimientos.listarPorCuenta(UniqueEntityId.desde(banco.id))).find((m) => m.delta.pesos === -50000)!;
    const entrada = (await movimientos.listarPorCuenta(UniqueEntityId.desde(otro.id))).find((m) => m.delta.pesos === 50000)!;
    expect(salida.medioPago?.codigo).toBe('transferencia');
    expect(entrada.medioPago?.codigo).toBe('transferencia');
  });

  it('del banco a la caja, al cajón entra efectivo (lo cuenta el arqueo)', async () => {
    const banco = await crearCuenta('Banco', 300000, 'banco');
    const caja = await crearCuenta('Caja mostrador', 0);
    await levantar().execute({ origenId: banco.id, destinoId: caja.id, monto: 20000, motivo: 'Sencillo' });

    const entrada = (await movimientos.listarPorCuenta(UniqueEntityId.desde(caja.id))).find((m) => m.delta.pesos === 20000)!;
    expect(entrada.medioPago?.codigo).toBe('efectivo');
  });

  it('NO SE PUEDE LEVANTAR MÁS DE LO QUE HAY, y el intento no mueve nada', async () => {
    const caja = await crearCuenta('Caja mostrador', 50000);
    const banco = await crearCuenta('Banco', 0, 'banco');

    await expect(
      levantar().execute({ origenId: caja.id, destinoId: banco.id, monto: 80000 }),
    ).rejects.toThrow(LevantadaInvalidaException);

    expect(await saldoDe(caja.id)).toBe(50000);
    expect(await saldoDe(banco.id)).toBe(0);
  });

  it('es idempotente por clave: el doble clic del cajero levanta una sola vez', async () => {
    const caja = await crearCuenta('Caja mostrador', 500000);
    const banco = await crearCuenta('Banco', 0, 'banco');
    const mismaLevantada = {
      origenId: caja.id,
      destinoId: banco.id,
      monto: 100000,
      claveDeLevantada: 'una-sola-vez',
    };

    await levantar().execute(mismaLevantada);
    const segunda = await levantar().execute(mismaLevantada);

    expect(segunda).toMatchObject({ saldoOrigen: 400000, saldoDestino: 100000 });
    expect(await saldoDe(caja.id)).toBe(400000);
  });

  it('rechaza el monto en cero o negativo y la cuenta contra sí misma', async () => {
    const caja = await crearCuenta('Caja mostrador', 500000);
    const banco = await crearCuenta('Banco', 0, 'banco');

    await expect(
      levantar().execute({ origenId: caja.id, destinoId: banco.id, monto: 0 }),
    ).rejects.toThrow(LevantadaInvalidaException);
    await expect(
      levantar().execute({ origenId: caja.id, destinoId: banco.id, monto: -1000 }),
    ).rejects.toThrow(LevantadaInvalidaException);
    await expect(
      levantar().execute({ origenId: caja.id, destinoId: caja.id, monto: 1000 }),
    ).rejects.toThrow(LevantadaInvalidaException);
  });

  describe('entre dos cuentas cualesquiera', () => {
    it('del banco a la caja: la plata llega al cajón y dice de dónde vino', async () => {
      const banco = await crearCuenta('Banco', 200000, 'banco');
      const caja = await crearCuenta('Caja mostrador', 10000);
      const r = await levantar().execute({
        origenId: banco.id,
        destinoId: caja.id,
        monto: 30000,
        motivo: 'Sencillo para el mostrador',
        motivoObligatorio: true,
      });
      expect(r).toEqual({ saldoOrigen: 170000, saldoDestino: 40000, origen: 'Banco', destino: 'Caja mostrador' });
    });

    it('sin motivo no se mueve nada', async () => {
      const chica = await crearCuenta('Caja chica', 50000);
      const banco = await crearCuenta('Banco', 0, 'banco');
      await expect(
        levantar().execute({ origenId: chica.id, destinoId: banco.id, monto: 1000, motivo: ' ', motivoObligatorio: true }),
      ).rejects.toThrow(MotivoObligatorioException);
      expect(await saldoDe(chica.id)).toBe(50000);
    });
  });

  it('a ciegas, levantar de más no dice cuánto queda en la caja', async () => {
    const caja = await crearCuenta('Caja mostrador', 42_000);
    const banco = await crearCuenta('Banco', 0, 'banco');
    const intento = levantar().execute({ origenId: caja.id, destinoId: banco.id, monto: 900_000, motivo: 'x', aCiegas: true });
    await expect(intento).rejects.toThrow(LevantadaInvalidaException);
    await expect(
      levantar().execute({ origenId: caja.id, destinoId: banco.id, monto: 900_000, motivo: 'x', aCiegas: true }),
    ).rejects.not.toThrow(/42\.000/);
  });
});
