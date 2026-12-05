import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Money } from '@shared/domain/value-objects/money.vo';
import { ItemRemito } from '../../../domain/entities/item-remito.entity';
import { Remito } from '../../../domain/entities/remito.entity';
import {
  itemRemitoAOrm,
  itemRemitoDesdeOrm,
  remitoAOrm,
  remitoDesdeOrm,
} from './despacho-orm.mapper';

const CASA_MATRIZ = '11111111-1111-4111-8111-111111111111';

const ITEM_VALORIZADO = ItemRemito.crear({
  productoId: UniqueEntityId.crear(),
  descripcion: 'Papa granel',
  cantidad: 25,
  precioUnitario: Money.desdePesos(890),
});

const ITEM_SIN_PRECIO = ItemRemito.crear({ descripcion: 'Cebolla', cantidad: 10 });

describe('mapper ORM de despacho · ida y vuelta (domain ↔ TypeORM)', () => {
  it('ItemRemito valorizado sobrevive el viaje ida y vuelta con sus VOs intactos', () => {
    const fila = itemRemitoAOrm(ITEM_VALORIZADO, 'remito-1');
    const rehidratado = itemRemitoDesdeOrm(fila);

    expect(rehidratado.id.equals(ITEM_VALORIZADO.id)).toBe(true);
    expect(rehidratado.descripcion).toBe('Papa granel');
    expect(rehidratado.cantidad).toBe(25);
    expect(rehidratado.productoId?.equals(ITEM_VALORIZADO.productoId as UniqueEntityId)).toBe(true);
    expect(rehidratado.precioUnitario?.pesos).toBe(890);
    expect(fila.remitoId).toBe('remito-1');
  });

  it('ItemRemito sin precio (RN-04) sobrevive ida y vuelta sin inventar valorización', () => {
    const fila = itemRemitoAOrm(ITEM_SIN_PRECIO, 'remito-1');
    const rehidratado = itemRemitoDesdeOrm(fila);

    expect(rehidratado.productoId).toBeNull();
    expect(rehidratado.precioUnitario).toBeNull();
    expect(rehidratado.estaValorizado()).toBe(false);
  });

  it('Remito en borrador sobrevive ida y vuelta', () => {
    const remito = Remito.crear({
      clienteId: UniqueEntityId.crear(),
      fecha: new Date('2026-07-10T00:00:00.000Z'),
      items: [ITEM_VALORIZADO],
    });

    const fila = remitoAOrm(remito, 'eltrago', CASA_MATRIZ);
    const rehidratado = remitoDesdeOrm(fila, [ITEM_VALORIZADO]);

    expect(rehidratado.id.equals(remito.id)).toBe(true);
    expect(rehidratado.clienteId.equals(remito.clienteId)).toBe(true);
    expect(rehidratado.estado.codigo).toBe('borrador');
    expect(rehidratado.numero).toBeNull();
    expect(rehidratado.ventaId).toBeNull();
    expect(rehidratado.items).toHaveLength(1);
    expect(fila.tenantId).toBe('eltrago');
  });

  it('Remito emitido conserva correlativo y estado tras el viaje ida y vuelta', () => {
    const remito = Remito.crear({
      clienteId: UniqueEntityId.crear(),
      fecha: new Date('2026-07-10T00:00:00.000Z'),
      items: [ITEM_VALORIZADO],
    });
    remito.emitir(7);
    remito.pullDomainEvents();

    const fila = remitoAOrm(remito, 'eltrago', CASA_MATRIZ);
    const rehidratado = remitoDesdeOrm(fila, [ITEM_VALORIZADO]);

    expect(rehidratado.estado.codigo).toBe('emitido');
    expect(rehidratado.numero).toBe(7);
  });

  it('Remito facturado conserva la referencia a la venta tras el viaje ida y vuelta', () => {
    const remito = Remito.crear({
      clienteId: UniqueEntityId.crear(),
      fecha: new Date('2026-07-10T00:00:00.000Z'),
      items: [ITEM_VALORIZADO],
    });
    remito.emitir(3);
    remito.pullDomainEvents();
    const ventaId = UniqueEntityId.crear();
    remito.marcarFacturado(ventaId);

    const fila = remitoAOrm(remito, 'eltrago', CASA_MATRIZ);
    const rehidratado = remitoDesdeOrm(fila, [ITEM_VALORIZADO]);

    expect(rehidratado.estado.codigo).toBe('facturado');
    expect(rehidratado.ventaId?.equals(ventaId)).toBe(true);
  });
});
