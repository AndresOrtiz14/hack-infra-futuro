import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Money } from '@shared/domain/value-objects/money.vo';
import { Cuenta } from '../../../domain/entities/cuenta.entity';
import { CierreCaja } from '../../../domain/entities/cierre-caja.entity';
import { TipoCuenta } from '../../../domain/value-objects/tipo-cuenta.vo';
import { InMemoryCuentaRepository } from './in-memory-cuenta.repository';
import { InMemoryCierreCajaRepository } from './in-memory-cierre-caja.repository';

describe('InMemoryCuentaRepository', () => {
  it('listarActivas excluye a las desactivadas', async () => {
    const repo = new InMemoryCuentaRepository();
    const activa = Cuenta.crear({ nombre: 'Caja', tipo: TipoCuenta.CAJA });
    const inactiva = Cuenta.crear({ nombre: 'Vieja', tipo: TipoCuenta.BANCO, saldoInicial: Money.cero() });
    inactiva.desactivar();
    await repo.guardar(activa);
    await repo.guardar(inactiva);
    expect(await repo.listarActivas()).toHaveLength(1);
  });
});

describe('InMemoryCierreCajaRepository', () => {
  it('buscarAbiertoPorCuenta devuelve la caja abierta de esa cuenta', async () => {
    const repo = new InMemoryCierreCajaRepository();
    const cuentaId = UniqueEntityId.desde('cuenta-1');
    await repo.guardar(CierreCaja.crear({ cuentaId, fecha: new Date('2026-05-01'), saldoAlAbrir: Money.desdePesos(5000) }));
    expect(await repo.buscarAbiertoPorCuenta(cuentaId)).not.toBeNull();
    expect(await repo.buscarAbiertoPorCuenta(UniqueEntityId.desde('otra'))).toBeNull();
  });
});
