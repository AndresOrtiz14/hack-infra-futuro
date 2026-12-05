import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Money } from '@shared/domain/value-objects/money.vo';
import { TasaIva } from '@shared/domain/value-objects/tasa-iva.vo';
import { Producto } from '../../../domain/entities/producto.entity';
import { PrecioCliente } from '../../../domain/entities/precio-cliente.entity';
import { CodigoProducto } from '../../../domain/value-objects/codigo-producto.vo';
import { InMemoryProductoRepository } from './in-memory-producto.repository';
import { InMemoryPrecioClienteRepository } from './in-memory-precio-cliente.repository';

const crearProducto = (nombre: string, codigo?: string) =>
  Producto.crear({
    nombre,
    precio: Money.desdePesos(1000),
    tasaIvaDefault: TasaIva.IVA_19,
    codigo: codigo ? CodigoProducto.crear(codigo) : null,
  });

describe('InMemoryProductoRepository', () => {
  let repo: InMemoryProductoRepository;

  beforeEach(() => {
    repo = new InMemoryProductoRepository();
  });

  it('buscarPorCodigo / existeCodigo (RN-03)', async () => {
    await repo.guardar(crearProducto('Harina', 'HAR-25'));
    expect((await repo.buscarPorCodigo(CodigoProducto.crear('HAR-25')))?.nombre).toBe('Harina');
    expect(await repo.existeCodigo(CodigoProducto.crear('har-25'))).toBe(true);
    expect(await repo.existeCodigo(CodigoProducto.crear('OTRO'))).toBe(false);
  });

  it('listarActivos excluye a los desactivados', async () => {
    const activo = crearProducto('Activo', 'A1');
    const inactivo = crearProducto('Inactivo', 'B1');
    inactivo.desactivar();
    await repo.guardar(activo);
    await repo.guardar(inactivo);
    expect(await repo.listarActivos()).toHaveLength(1);
  });
});

describe('InMemoryPrecioClienteRepository', () => {
  let repo: InMemoryPrecioClienteRepository;
  const PROD = UniqueEntityId.desde('prod-1');
  const CLI = UniqueEntityId.desde('cli-1');

  beforeEach(() => {
    repo = new InMemoryPrecioClienteRepository();
  });

  it('guarda y recupera por (producto, cliente); null si no hay', async () => {
    await repo.guardar(PrecioCliente.crear(PROD, CLI, Money.desdePesos(800)));
    expect((await repo.precioPara(PROD, CLI))?.precio.pesos).toBe(800);
    expect(await repo.precioPara(PROD, UniqueEntityId.desde('otro'))).toBeNull();
  });

  it('eliminarPara quita el precio especial', async () => {
    await repo.guardar(PrecioCliente.crear(PROD, CLI, Money.desdePesos(800)));
    await repo.eliminarPara(PROD, CLI);
    expect(await repo.precioPara(PROD, CLI)).toBeNull();
  });
});
