import { InMemoryEventPublisher } from '@shared/infrastructure/in-memory-event-publisher';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Money } from '@shared/domain/value-objects/money.vo';
import { CierreCaja } from '../../domain/entities/cierre-caja.entity';
import { InMemoryCuentaRepository } from '../../infrastructure/persistence/in-memory/in-memory-cuenta.repository';
import { InMemoryMovimientoCuentaRepository } from '../../infrastructure/persistence/in-memory/in-memory-movimiento-cuenta.repository';
import { InMemoryCierreCajaRepository } from '../../infrastructure/persistence/in-memory/in-memory-cierre-caja.repository';
import { RetiroInvalidoException } from '../../tesoreria.exceptions';
import { CrearCuentaUseCase } from './crear-cuenta.use-case';
import { RetirarDelCajonUseCase } from './retirar-del-cajon.use-case';
import { AnularRetiroDelCajonUseCase } from './anular-retiro-del-cajon.use-case';

/**
 * UN "SAQUÉ PLATA" MAL ANOTADO SE ANULA CON UNA REVERSA, NUNCA BORRANDO.
 *
 * El caso: el cajero anota $50.000 cuando sacó $5.000 para el pan. Sin esto,
 * lo que debería haber en el cajón quedaba $45.000 corto y el cierre daba un
 * sobrante que nadie sabía explicar.
 */
describe('Anular un retiro del cajón', () => {
  let cuentas: InMemoryCuentaRepository;
  let movimientos: InMemoryMovimientoCuentaRepository;
  let cierres: InMemoryCierreCajaRepository;
  let publisher: InMemoryEventPublisher;

  beforeEach(() => {
    movimientos = new InMemoryMovimientoCuentaRepository();
    cuentas = new InMemoryCuentaRepository(movimientos);
    cierres = new InMemoryCierreCajaRepository();
    publisher = new InMemoryEventPublisher();
  });

  async function cajaConTurnoAbierto(saldo: number) {
    const caja = await new CrearCuentaUseCase(cuentas, publisher).execute({ nombre: 'Caja', tipo: 'caja', saldoInicial: saldo });
    const turno = CierreCaja.crear({
      cuentaId: UniqueEntityId.desde(caja.id),
      fecha: new Date(Date.now() - 60_000),
      saldoAlAbrir: Money.desdePesos(saldo),
    });
    await cierres.guardar(turno);
    return { cajaId: caja.id, turno };
  }

  const retirar = () => new RetirarDelCajonUseCase(cuentas, cierres, publisher);
  const anular = () => new AnularRetiroDelCajonUseCase(cuentas, movimientos, cierres, publisher);
  const kardex = (cajaId: string) => movimientos.listarPorCuenta(UniqueEntityId.desde(cajaId));
  const saldo = async (cajaId: string) => (await cuentas.buscarPorId(UniqueEntityId.desde(cajaId)))!.saldo.pesos;

  it('la plata vuelve a contarse en el cajón, y quedan las dos filas: el retiro y su anulación', async () => {
    const { cajaId } = await cajaConTurnoAbierto(100_000);
    await retirar().execute({ cuentaId: cajaId, monto: 50_000, motivo: 'pan', claveDeRetiro: 'r-1' });
    expect(await saldo(cajaId)).toBe(50_000);
    const elRetiro = (await kardex(cajaId)).find((m) => m.concepto === 'Retiro: pan')!;

    const r = await anular().execute({ cuentaId: cajaId, movimientoId: elRetiro.id.toString() });

    expect(r).toEqual({ saldo: 100_000, concepto: 'Retiro anulado: pan' });
    const filas = await kardex(cajaId);
    // El retiro sigue ahí, tal cual: no se borra ni se edita.
    expect(filas.find((m) => m.id.equals(elRetiro.id))!.delta.pesos).toBe(-50_000);
    const reversa = filas.find((m) => m.concepto === 'Retiro anulado: pan')!;
    expect(reversa.delta.pesos).toBe(50_000);
    expect(reversa.referenciaId).toBe('anula-retiro:r-1');
    // En efectivo: si no, el arqueo no la contaría como plata del cajón.
    expect(reversa.medioPago?.codigo).toBe('efectivo');
  });

  it('anular dos veces el mismo retiro deja UNA sola reversa', async () => {
    const { cajaId } = await cajaConTurnoAbierto(100_000);
    await retirar().execute({ cuentaId: cajaId, monto: 5_000, motivo: 'pan', claveDeRetiro: 'r-2' });
    const elRetiro = (await kardex(cajaId)).find((m) => m.concepto === 'Retiro: pan')!;

    await anular().execute({ cuentaId: cajaId, movimientoId: elRetiro.id.toString() });
    const otraVez = await anular().execute({ cuentaId: cajaId, movimientoId: elRetiro.id.toString() });

    expect(otraVez.saldo).toBe(100_000);
    expect((await kardex(cajaId)).filter((m) => m.concepto === 'Retiro anulado: pan')).toHaveLength(1);
  });

  it('solo se anula un "Sacar plata": una venta o un ajuste no', async () => {
    const { cajaId } = await cajaConTurnoAbierto(10_000);
    const [apertura] = await kardex(cajaId);

    await expect(anular().execute({ cuentaId: cajaId, movimientoId: apertura.id.toString() })).rejects.toThrow(
      RetiroInvalidoException,
    );
    expect(await saldo(cajaId)).toBe(10_000);
  });

  it('un retiro de un turno ya cerrado no se anula acá: quedó en su cierre', async () => {
    const { cajaId } = await cajaConTurnoAbierto(10_000);
    await retirar().execute({ cuentaId: cajaId, monto: 1_000, motivo: 'pan', claveDeRetiro: 'r-3' });
    const elRetiro = (await kardex(cajaId)).find((m) => m.concepto === 'Retiro: pan')!;
    // La misma caja, ya sin turno abierto.
    const sinTurno = new AnularRetiroDelCajonUseCase(cuentas, movimientos, new InMemoryCierreCajaRepository(), publisher);

    await expect(sinTurno.execute({ cuentaId: cajaId, movimientoId: elRetiro.id.toString() })).rejects.toThrow(
      /reabriendo ese cierre/,
    );
    expect(await saldo(cajaId)).toBe(9_000);
  });

  /**
   * CONTEO A CIEGAS DE VERDAD: al cajero el error de "sacar de más" no le dice
   * cuánto queda. Si se lo decía, bastaba con probar un monto grande para saber
   * lo que debería haber en el cajón antes de contar.
   */
  it('a ciegas, sacar de más no dice cuánto queda; al administrador sí', async () => {
    const { cajaId } = await cajaConTurnoAbierto(37_500);
    const intento = (aCiegas: boolean) =>
      retirar().execute({ cuentaId: cajaId, monto: 1_000_000, motivo: 'prueba', aCiegas });
    await expect(intento(true)).rejects.toThrow(RetiroInvalidoException);
    await expect(intento(true)).rejects.not.toThrow(/37\.500/);
    await expect(intento(false)).rejects.toThrow(/37\.500/);
    expect(await saldo(cajaId)).toBe(37_500);
  });
});
