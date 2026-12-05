import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Money } from '@shared/domain/value-objects/money.vo';
import { TasaIva } from '@shared/domain/value-objects/tasa-iva.vo';
import { LineaCompra } from '../../../domain/entities/linea-compra.entity';
import { FacturaCompra } from '../../../domain/entities/factura-compra.entity';
import { MedioPago } from '../../../domain/value-objects/medio-pago.vo';
import { InMemoryFacturaCompraRepository } from './in-memory-factura-compra.repository';

const crearFactura = (proveedorId: string) =>
  FacturaCompra.crear({
    proveedorId: UniqueEntityId.desde(proveedorId),
    fecha: new Date('2026-01-01'),
    numeroDocumento: 'F1',
    items: [
      LineaCompra.crear({
        productoId: UniqueEntityId.crear(),
        descripcion: 'x',
        cantidad: 1,
        precioUnitario: Money.desdePesos(1000),
        tasaIva: TasaIva.IVA_19,
      }),
    ],
  });

describe('InMemoryFacturaCompraRepository', () => {
  let repo: InMemoryFacturaCompraRepository;

  beforeEach(() => {
    repo = new InMemoryFacturaCompraRepository();
  });

  it('guarda y recupera por id; null si no existe', async () => {
    const factura = crearFactura('prov-1');
    await repo.guardar(factura);
    expect((await repo.buscarPorId(factura.id))?.numeroDocumento).toBe('F1');
    expect(await repo.buscarPorId(UniqueEntityId.desde('otro'))).toBeNull();
  });

  it('listarPorProveedor filtra por proveedor', async () => {
    await repo.guardar(crearFactura('prov-1'));
    await repo.guardar(crearFactura('prov-2'));
    const delUno = await repo.listarPorProveedor(UniqueEntityId.desde('prov-1'));
    expect(delUno).toHaveLength(1);
    expect(delUno[0].proveedorId.toString()).toBe('prov-1');
  });

  it('listarPendientes excluye las pagadas', async () => {
    const pendiente = crearFactura('prov-1');
    const pagada = crearFactura('prov-1');
    pagada.pagar(UniqueEntityId.desde('cuenta-1'), MedioPago.EFECTIVO);
    await repo.guardar(pendiente);
    await repo.guardar(pagada);
    const pendientes = await repo.listarPendientes();
    expect(pendientes).toHaveLength(1);
    expect(pendientes[0].id.equals(pendiente.id)).toBe(true);
  });
});
