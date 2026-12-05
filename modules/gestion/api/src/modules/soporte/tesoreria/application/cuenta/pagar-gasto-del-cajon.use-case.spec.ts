import { InMemoryEventPublisher } from '@shared/infrastructure/in-memory-event-publisher';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Money } from '@shared/domain/value-objects/money.vo';
import { CierreCaja } from '../../domain/entities/cierre-caja.entity';
import { InMemoryCuentaRepository } from '../../infrastructure/persistence/in-memory/in-memory-cuenta.repository';
import { InMemoryMovimientoCuentaRepository } from '../../infrastructure/persistence/in-memory/in-memory-movimiento-cuenta.repository';
import { InMemoryCierreCajaRepository } from '../../infrastructure/persistence/in-memory/in-memory-cierre-caja.repository';
import { CuentaNoEncontradaException, MotivoObligatorioException, RetiroInvalidoException } from '../../tesoreria.exceptions';
import { RegistroDeGastosPort } from '../ports/registro-de-gastos.port';
import { CrearCuentaUseCase } from './crear-cuenta.use-case';
import { AplicarMovimientoCuentaUseCase } from './aplicar-movimiento-cuenta.use-case';
import { PagarGastoDelCajonUseCase } from './pagar-gasto-del-cajon.use-case';

/**
 * SACAR PLATA PARA UN GASTO, EN UN PASO. Antes eran "Sacar plata" en Caja y
 * después el gasto en Gastos: el cajón se descontaba dos veces, o el gasto no
 * aparecía en ningún informe.
 */
describe('Pagar un gasto con la plata del cajón', () => {
  let cuentas: InMemoryCuentaRepository;
  let movimientos: InMemoryMovimientoCuentaRepository;
  let cierres: InMemoryCierreCajaRepository;
  let publisher: InMemoryEventPublisher;
  let registrados: Array<Record<string, unknown>>;
  let rechazar: Error | null;

  /** Compras de mentira: registra el gasto y descuenta la cuenta como lo haría `gasto.registrado`. */
  const compras = (): RegistroDeGastosPort => ({
    asegurarCategoria: () => Promise.resolve({ id: 'cat-x' }),
    listarCategorias: () => Promise.resolve([{ id: 'cat-luz', nombre: 'Luz' }]),
    anularGasto: () => Promise.resolve(),
    registrarGasto: async (input) => {
      if (rechazar) throw rechazar;
      const id = input.id ?? input.claveIdempotencia ?? UniqueEntityId.crear().toString();
      if (!registrados.some((g) => g.id === id)) {
        registrados.push({ ...input, id });
        await new AplicarMovimientoCuentaUseCase(cuentas, movimientos, publisher).execute({
          cuentaId: input.cuentaId,
          delta: -input.monto,
          concepto: `Gasto ${id}`,
          medioPago: input.medioPago,
          referenciaId: `gasto:${id}`,
        });
      }
      return { id };
    },
  });

  beforeEach(() => {
    movimientos = new InMemoryMovimientoCuentaRepository();
    cuentas = new InMemoryCuentaRepository(movimientos);
    cierres = new InMemoryCierreCajaRepository();
    publisher = new InMemoryEventPublisher();
    registrados = [];
    rechazar = null;
  });

  async function caja(saldo: number, conTurno = true) {
    const c = await new CrearCuentaUseCase(cuentas, publisher).execute({ nombre: 'Caja', tipo: 'caja', saldoInicial: saldo });
    if (conTurno) {
      await cierres.guardar(
        CierreCaja.crear({ cuentaId: UniqueEntityId.desde(c.id), fecha: new Date(Date.now() - 60_000), saldoAlAbrir: Money.desdePesos(saldo) }),
      );
    }
    return c.id;
  }
  const pagar = () => new PagarGastoDelCajonUseCase(cuentas, cierres, compras(), publisher, movimientos);
  const saldo = async (id: string) => (await cuentas.buscarPorId(UniqueEntityId.desde(id)))!.saldo.pesos;

  it('queda como gasto del local, en efectivo, y el cajón baja UNA vez (aunque se toque dos veces)', async () => {
    const cajaId = await caja(50_000);
    const gasto = { cuentaId: cajaId, monto: 12_000, categoriaId: 'cat-luz', descripcion: 'Boleta de la luz', claveDeGasto: 'k1' };
    await pagar().execute(gasto);
    await pagar().execute(gasto);
    expect(await saldo(cajaId)).toBe(38_000);
    expect(registrados).toEqual([
      expect.objectContaining({ categoriaId: 'cat-luz', medioPago: 'efectivo', delLocal: true, monto: 12_000, cuentaId: cajaId }),
    ]);
  });

  it('sin turno abierto, sin descripción o por más de lo que hay, no se anota nada', async () => {
    const sinTurno = await caja(50_000, false);
    await expect(pagar().execute({ cuentaId: sinTurno, monto: 1000, categoriaId: 'cat-luz', descripcion: 'luz' })).rejects.toThrow(
      RetiroInvalidoException,
    );
    const cajaId = await caja(5_000);
    await expect(pagar().execute({ cuentaId: cajaId, monto: 1000, categoriaId: 'cat-luz', descripcion: ' ' })).rejects.toThrow(
      MotivoObligatorioException,
    );
    const deMas = pagar().execute({ cuentaId: cajaId, monto: 9000, categoriaId: 'cat-luz', descripcion: 'luz', aCiegas: true });
    await expect(deMas).rejects.toThrow(RetiroInvalidoException);
    expect(registrados).toEqual([]);
  });

  it('el cajón baja antes de anotar el gasto, con la misma referencia que usa gasto.registrado', async () => {
    const cajaId = await caja(50_000);
    const { gastoId } = await pagar().execute({ cuentaId: cajaId, monto: 12_000, categoriaId: 'cat-luz', descripcion: 'luz', claveDeGasto: 'k2' });
    const kardex = await movimientos.listarPorCuenta(UniqueEntityId.desde(cajaId));
    expect(kardex.filter((m) => m.referenciaId === `gasto:${gastoId}`)).toHaveLength(1);
    expect(await saldo(cajaId)).toBe(38_000);
  });

  it('si compras no acepta el gasto por una regla del negocio, la plata vuelve al cajón', async () => {
    const cajaId = await caja(50_000);
    rechazar = new CuentaNoEncontradaException('cat-borrada');
    await expect(
      pagar().execute({ cuentaId: cajaId, monto: 12_000, categoriaId: 'cat-borrada', descripcion: 'luz', claveDeGasto: 'k3' }),
    ).rejects.toThrow(CuentaNoEncontradaException);
    expect(await saldo(cajaId)).toBe(50_000);
    expect(registrados).toEqual([]);
  });

  it('si compras lo rechazó y la plata volvió, el reintento con la misma clave sí la saca del cajón', async () => {
    // Antes el reintento encontraba el descuento "ya hecho" (y devuelto) y
    // anotaba el gasto sin que la plata saliera del cajón.
    const cajaId = await caja(50_000);
    const gasto = { cuentaId: cajaId, monto: 12_000, categoriaId: 'cat-luz', descripcion: 'luz', claveDeGasto: 'k4' };
    rechazar = new CuentaNoEncontradaException('cat-borrada');
    await expect(pagar().execute(gasto)).rejects.toThrow(CuentaNoEncontradaException);
    expect(await saldo(cajaId)).toBe(50_000);

    rechazar = null;
    await pagar().execute(gasto);
    expect(await saldo(cajaId)).toBe(38_000);
    expect(registrados).toHaveLength(1);
  });

  it('si se perdió la respuesta y se cambió el monto, dice cuánto salió de verdad y no saca otra vez', async () => {
    const cajaId = await caja(50_000);
    await pagar().execute({ cuentaId: cajaId, monto: 12_000, categoriaId: 'cat-luz', descripcion: 'luz', claveDeGasto: 'k5' });

    await expect(
      pagar().execute({ cuentaId: cajaId, monto: 15_000, categoriaId: 'cat-luz', descripcion: 'luz', claveDeGasto: 'k5' }),
    ).rejects.toThrow(/ya se anotó por \$12\.000/);
    expect(await saldo(cajaId)).toBe(38_000);
    expect(registrados).toEqual([expect.objectContaining({ monto: 12_000 })]);
  });
});
