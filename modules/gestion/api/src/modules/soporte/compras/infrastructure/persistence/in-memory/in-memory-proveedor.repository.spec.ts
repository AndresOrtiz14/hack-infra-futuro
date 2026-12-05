import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Rut } from '@shared/domain/value-objects/rut.vo';
import { Proveedor } from '../../../domain/entities/proveedor.entity';
import { InMemoryProveedorRepository } from './in-memory-proveedor.repository';

describe('InMemoryProveedorRepository', () => {
  let repo: InMemoryProveedorRepository;

  beforeEach(() => {
    repo = new InMemoryProveedorRepository();
  });

  it('guarda y recupera por id; devuelve null si no existe', async () => {
    const proveedor = Proveedor.crear({ nombre: 'Sur', rut: Rut.crear('76.123.456-0') });
    await repo.guardar(proveedor);
    expect((await repo.buscarPorId(proveedor.id))?.nombre).toBe('Sur');
    expect(await repo.buscarPorId(UniqueEntityId.desde('otro'))).toBeNull();
  });

  it('guardar es upsert por id (no duplica)', async () => {
    const proveedor = Proveedor.crear({ nombre: 'Sur' });
    await repo.guardar(proveedor);
    proveedor.actualizar({ nombre: 'Sur 2' });
    await repo.guardar(proveedor);
    expect(await repo.listarActivos()).toHaveLength(1);
    expect((await repo.buscarPorId(proveedor.id))?.nombre).toBe('Sur 2');
  });

  describe('buscarPorRut', () => {
    it('encuentra por RUT y devuelve null para uno no cargado', async () => {
      await repo.guardar(Proveedor.crear({ nombre: 'Sur', rut: Rut.crear('76.123.456-0') }));
      expect((await repo.buscarPorRut(Rut.crear('76.123.456-0')))?.nombre).toBe('Sur');
      expect(await repo.buscarPorRut(Rut.crear('12.345.678-5'))).toBeNull();
    });

    it('ignora a los proveedores informales sin RUT', async () => {
      await repo.guardar(Proveedor.crear({ nombre: 'Feria' }));
      expect(await repo.buscarPorRut(Rut.crear('76.123.456-0'))).toBeNull();
    });
  });

  it('listarActivos excluye a los desactivados', async () => {
    const activo = Proveedor.crear({ nombre: 'Activo' });
    const inactivo = Proveedor.crear({ nombre: 'Inactivo' });
    inactivo.desactivar();
    await repo.guardar(activo);
    await repo.guardar(inactivo);
    const activos = await repo.listarActivos();
    expect(activos).toHaveLength(1);
    expect(activos[0].nombre).toBe('Activo');
  });
});
