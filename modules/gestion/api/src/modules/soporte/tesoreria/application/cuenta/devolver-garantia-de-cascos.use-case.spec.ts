import { InMemoryEventPublisher } from '@shared/infrastructure/in-memory-event-publisher';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Money } from '@shared/domain/value-objects/money.vo';
import { CierreCaja } from '../../domain/entities/cierre-caja.entity';
import { InMemoryCuentaRepository } from '../../infrastructure/persistence/in-memory/in-memory-cuenta.repository';
import { InMemoryMovimientoCuentaRepository } from '../../infrastructure/persistence/in-memory/in-memory-movimiento-cuenta.repository';
import { InMemoryCierreCajaRepository } from '../../infrastructure/persistence/in-memory/in-memory-cierre-caja.repository';
import { DevolucionDeGarantiaInvalidaException } from '../../tesoreria.exceptions';
import { GarantiaDelEnvasePort } from '../ports/garantia-del-envase.port';
import { CrearCuentaUseCase } from './crear-cuenta.use-case';
import { DevolverGarantiaDeCascosUseCase } from './devolver-garantia-de-cascos.use-case';

const CERVEZA = '7f000000-0000-4000-8000-0000000000c1';
const PAN = '7f000000-0000-4000-8000-0000000000c2';

/**
 * "DEVOLVER CASCOS" (#31 de la lista del 29-11). El cliente trae 6 cascos y no
 * compra nada: no había cómo pagarle la garantía sin descuadrar la caja.
 */
describe('Devolver la garantía de los cascos sin compra', () => {
  let cuentas: InMemoryCuentaRepository;
  let movimientos: InMemoryMovimientoCuentaRepository;
  let cierres: InMemoryCierreCajaRepository;
  let publisher: InMemoryEventPublisher;
  const envases: GarantiaDelEnvasePort = {
    de: (id: string) => Promise.resolve(id === CERVEZA ? { nombre: 'Cerveza 1 L', deposito: 300 } : null),
  };

  beforeEach(() => {
    movimientos = new InMemoryMovimientoCuentaRepository();
    cuentas = new InMemoryCuentaRepository(movimientos);
    cierres = new InMemoryCierreCajaRepository();
    publisher = new InMemoryEventPublisher();
  });

  async function caja(saldo: number, conTurno = true): Promise<string> {
    const { id } = await new CrearCuentaUseCase(cuentas, publisher).execute({ nombre: 'Caja', tipo: 'caja', saldoInicial: saldo });
    if (conTurno) {
      await cierres.guardar(
        CierreCaja.crear({ cuentaId: UniqueEntityId.desde(id), fecha: new Date(Date.now() - 60_000), saldoAlAbrir: Money.desdePesos(saldo) }),
      );
    }
    return id;
  }

  const devolver = () => new DevolverGarantiaDeCascosUseCase(cuentas, cierres, envases, publisher, movimientos);
  const kardex = (id: string) => movimientos.listarPorCuenta(UniqueEntityId.desde(id));

  it('6 cascos de $300 sacan $1.800 del cajón, en efectivo y como devolución de garantía', async () => {
    const id = await caja(10_000);

    const r = await devolver().execute({ cuentaId: id, productoId: CERVEZA, cantidad: 6, claveDeDevolucion: 'g-1' });

    expect(r).toEqual({ saldo: 8_200, monto: 1_800, concepto: 'Devolución de garantía: 6 cascos de Cerveza 1 L' });
    const fila = (await kardex(id)).find((m) => m.referenciaId === 'garantia-envase:g-1');
    expect(fila?.delta.pesos).toBe(-1_800);
    expect(fila?.medioPago?.codigo).toBe('efectivo');
    // No es un retiro suelto: ni su concepto ni su referencia.
    expect(fila?.concepto.startsWith('Retiro')).toBe(false);
  });

  it('el reintento con la misma clave no saca dos veces', async () => {
    const id = await caja(10_000);

    await devolver().execute({ cuentaId: id, productoId: CERVEZA, cantidad: 2, claveDeDevolucion: 'g-2' });
    const otraVez = await devolver().execute({ cuentaId: id, productoId: CERVEZA, cantidad: 2, claveDeDevolucion: 'g-2' });

    expect(otraVez.saldo).toBe(9_400);
    expect((await kardex(id)).filter((m) => m.referenciaId === 'garantia-envase:g-2')).toHaveLength(1);
  });

  // Hallazgo C de la revisión del 30-11: tras un corte, la cajera corrige la
  // cantidad y reintenta con la misma clave. Salió UNA vez, con la cantidad de
  // la primera: la pantalla tiene que decir eso, no lo que diría la nueva.
  it('el reintento con otra cantidad devuelve lo que salió la primera vez, no lo que daría la nueva', async () => {
    const id = await caja(10_000);

    await devolver().execute({ cuentaId: id, productoId: CERVEZA, cantidad: 6, claveDeDevolucion: 'g-3' });
    const corregido = await devolver().execute({ cuentaId: id, productoId: CERVEZA, cantidad: 2, claveDeDevolucion: 'g-3' });

    expect(corregido).toEqual({ saldo: 8_200, monto: 1_800, concepto: 'Devolución de garantía: 6 cascos de Cerveza 1 L' });
    expect((await kardex(id)).filter((m) => m.referenciaId === 'garantia-envase:g-3')).toHaveLength(1);
  });

  it('un producto sin envase, cero cascos o la caja cerrada no sacan nada', async () => {
    const abierta = await caja(10_000);
    const cerrada = await caja(10_000, false);

    await expect(devolver().execute({ cuentaId: abierta, productoId: PAN, cantidad: 1 })).rejects.toThrow(/no tiene envase/);
    await expect(devolver().execute({ cuentaId: abierta, productoId: CERVEZA, cantidad: 0 })).rejects.toThrow(
      DevolucionDeGarantiaInvalidaException,
    );
    await expect(devolver().execute({ cuentaId: cerrada, productoId: CERVEZA, cantidad: 1 })).rejects.toThrow(/abre la caja/);
    expect((await cuentas.buscarPorId(UniqueEntityId.desde(abierta)))?.saldo.pesos).toBe(10_000);
  });

  it('si no alcanza lo del cajón, al cajero no le dice cuánto hay', async () => {
    const id = await caja(500);

    await expect(
      devolver().execute({ cuentaId: id, productoId: CERVEZA, cantidad: 6, aCiegas: true }),
    ).rejects.toThrow('No alcanza lo que hay en el cajón para devolver esa garantía: revisa la cantidad');
  });
});
