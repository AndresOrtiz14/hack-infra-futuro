import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Money } from '@shared/domain/value-objects/money.vo';
import { ItemRemito } from './item-remito.entity';
import { Remito } from './remito.entity';
import { RemitoAnulado } from '../events/remito-anulado.event';
import { RemitoEmitido } from '../events/remito-emitido.event';
import { RemitoFacturado } from '../events/remito-facturado.event';
import {
  ItemRemitoNoEncontradoException,
  NumeroRemitoInvalidoException,
  RemitoNoAnulableException,
  RemitoNoFacturableException,
  RemitoSinItemsException,
  RemitoYaEmitidoException,
} from '../../despacho.exceptions';
import { EstadoRemito } from '../value-objects/estado-remito.vo';

describe('Remito', () => {
  const clienteId = UniqueEntityId.crear();
  const fecha = new Date('2026-07-10T00:00:00Z');

  const itemPapa = (productoId?: UniqueEntityId) =>
    ItemRemito.crear({
      productoId: productoId ?? UniqueEntityId.crear(),
      descripcion: 'Papa granel',
      cantidad: 25,
      precioUnitario: Money.desdePesos(890),
    });

  const itemSinPrecio = () =>
    ItemRemito.crear({ productoId: UniqueEntityId.crear(), descripcion: 'Cebolla', cantidad: 10 });

  const remitoEmitido = (items = [itemPapa()], numero = 1): Remito => {
    const remito = Remito.crear({ clienteId, fecha, items });
    remito.emitir(numero);
    remito.pullDomainEvents(); // drena remito.emitido para los asserts que siguen
    return remito;
  };

  describe('crear', () => {
    it('nace en borrador, sin número, sin venta y sin eventos (recién "pasa algo" al emitir)', () => {
      const remito = Remito.crear({ clienteId, fecha, items: [itemPapa()] });
      expect(remito.estado.esBorrador()).toBe(true);
      expect(remito.numero).toBeNull();
      expect(remito.ventaId).toBeNull();
      expect(remito.clienteId.equals(clienteId)).toBe(true);
      expect(remito.fecha).toBe(fecha);
      expect(remito.items).toHaveLength(1);
      expect(remito.pullDomainEvents()).toHaveLength(0);
    });

    it('puede nacer sin ítems (se cargan después, en borrador)', () => {
      const remito = Remito.crear({ clienteId, fecha });
      expect(remito.items).toHaveLength(0);
    });
  });

  describe('agregarItem / quitarItem', () => {
    it('agrega y quita ítems mientras es borrador', () => {
      const remito = Remito.crear({ clienteId, fecha });
      const item = itemPapa();
      remito.agregarItem(item);
      remito.agregarItem(itemSinPrecio());
      expect(remito.items).toHaveLength(2);
      remito.quitarItem(item.id);
      expect(remito.items).toHaveLength(1);
      expect(remito.items[0].descripcion).toBe('Cebolla');
    });

    it('quitar un ítem que no pertenece al remito lanza ItemRemitoNoEncontradoException', () => {
      const remito = Remito.crear({ clienteId, fecha, items: [itemPapa()] });
      expect(() => remito.quitarItem(UniqueEntityId.crear())).toThrow(ItemRemitoNoEncontradoException);
    });

    it('RN-01: agregar un ítem a un remito emitido lanza RemitoYaEmitidoException', () => {
      const remito = remitoEmitido();
      expect(() => remito.agregarItem(itemPapa())).toThrow(RemitoYaEmitidoException);
      expect(remito.items).toHaveLength(1);
    });

    it('RN-01: quitar un ítem de un remito emitido lanza RemitoYaEmitidoException', () => {
      const remito = remitoEmitido();
      const itemId = remito.items[0].id;
      expect(() => remito.quitarItem(itemId)).toThrow(RemitoYaEmitidoException);
      expect(remito.items).toHaveLength(1);
    });
  });

  describe('emitir', () => {
    it('RN-06: pasa a emitido y fija el correlativo', () => {
      const remito = Remito.crear({ clienteId, fecha, items: [itemPapa()] });
      remito.emitir(42);
      expect(remito.estado.esEmitido()).toBe(true);
      expect(remito.numero).toBe(42);
    });

    it("RN-07: registra 'remito.emitido' con los ítems para que inventario descuente stock", () => {
      const productoId = UniqueEntityId.crear();
      const remito = Remito.crear({
        clienteId,
        fecha,
        items: [itemPapa(productoId), ItemRemito.crear({ descripcion: 'Flete', cantidad: 1 })],
      });
      remito.emitir(7);
      const eventos = remito.pullDomainEvents();
      expect(eventos).toHaveLength(1);
      const evento = eventos[0] as RemitoEmitido;
      expect(evento.eventName).toBe('remito.emitido');
      expect(evento.aggregateId).toBe(remito.id.toString());
      expect(evento.clienteId).toBe(clienteId.toString());
      expect(evento.numero).toBe(7);
      expect(evento.occurredOn).toBeInstanceOf(Date);
      expect(evento.items).toEqual([
        { productoId: productoId.toString(), cantidad: 25 },
        { productoId: null, cantidad: 1 }, // renglón libre: inventario lo ignora
      ]);
      // Y lo que dice el papel, para la guía electrónica: con el precio con
      // IVA que se le prometió al cliente, y sin precio el que no lo tiene.
      // Con el producto, para que la guía sepa si va sin IVA (24-10-2026).
      expect(evento.lineas).toEqual([
        { numeroLinea: 1, productoId: productoId.toString(), descripcion: 'Papa granel', cantidad: 25, precioUnitarioBruto: 890 },
        { numeroLinea: 2, productoId: null, descripcion: 'Flete', cantidad: 1, precioUnitarioBruto: null },
      ]);
    });

    it('RN-05: emitir sin ítems lanza RemitoSinItemsException y sigue en borrador', () => {
      const remito = Remito.crear({ clienteId, fecha });
      expect(() => remito.emitir(1)).toThrow(RemitoSinItemsException);
      expect(remito.estado.esBorrador()).toBe(true);
      expect(remito.pullDomainEvents()).toHaveLength(0);
    });

    it('RN-06: rechaza correlativo cero, negativo o no entero', () => {
      for (const numero of [0, -5, 1.5, NaN]) {
        const remito = Remito.crear({ clienteId, fecha, items: [itemPapa()] });
        expect(() => remito.emitir(numero)).toThrow(NumeroRemitoInvalidoException);
        expect(remito.estado.esBorrador()).toBe(true);
      }
    });

    it('RN-06: emitir dos veces lanza RemitoYaEmitidoException y conserva el número original', () => {
      const remito = remitoEmitido([itemPapa()], 42);
      expect(() => remito.emitir(43)).toThrow(RemitoYaEmitidoException);
      expect(remito.numero).toBe(42);
      expect(remito.pullDomainEvents()).toHaveLength(0);
    });

    it('RN-04: se puede emitir sin valorizar (el precio se pone al facturar)', () => {
      const remito = Remito.crear({ clienteId, fecha, items: [itemSinPrecio()] });
      expect(() => remito.emitir(1)).not.toThrow();
      expect(remito.estado.esEmitido()).toBe(true);
    });
  });

  describe('marcarFacturado', () => {
    it('RN-08: pasa de emitido a facturado guardando la venta', () => {
      const remito = remitoEmitido();
      const ventaId = UniqueEntityId.crear();
      remito.marcarFacturado(ventaId);
      expect(remito.estado.esFacturado()).toBe(true);
      expect(remito.ventaId?.equals(ventaId)).toBe(true);
    });

    it("RN-08: registra 'remito.facturado' con ventaId y número", () => {
      const remito = remitoEmitido([itemPapa()], 42);
      const ventaId = UniqueEntityId.crear();
      remito.marcarFacturado(ventaId);
      const eventos = remito.pullDomainEvents();
      expect(eventos).toHaveLength(1);
      const evento = eventos[0] as RemitoFacturado;
      expect(evento.eventName).toBe('remito.facturado');
      expect(evento.aggregateId).toBe(remito.id.toString());
      expect(evento.ventaId).toBe(ventaId.toString());
      expect(evento.numero).toBe(42);
      expect(evento.occurredOn).toBeInstanceOf(Date);
    });

    it('RN-08: un borrador no se puede facturar', () => {
      const remito = Remito.crear({ clienteId, fecha, items: [itemPapa()] });
      expect(() => remito.marcarFacturado(UniqueEntityId.crear())).toThrow(RemitoNoFacturableException);
      expect(remito.ventaId).toBeNull();
    });

    it('RN-08: un remito ya facturado no se factura de nuevo', () => {
      const remito = remitoEmitido();
      const ventaOriginal = UniqueEntityId.crear();
      remito.marcarFacturado(ventaOriginal);
      expect(() => remito.marcarFacturado(UniqueEntityId.crear())).toThrow(RemitoNoFacturableException);
      expect(remito.ventaId?.equals(ventaOriginal)).toBe(true);
    });

    it('RN-08: un remito anulado no se factura', () => {
      const remito = remitoEmitido();
      remito.anular();
      expect(() => remito.marcarFacturado(UniqueEntityId.crear())).toThrow(RemitoNoFacturableException);
    });
  });

  describe('anular', () => {
    it('RN-09: anula un remito emitido', () => {
      const remito = remitoEmitido();
      remito.anular();
      expect(remito.estado.esAnulado()).toBe(true);
    });

    it("RN-09: registra 'remito.anulado' con los ítems para la reversa de stock", () => {
      const productoId = UniqueEntityId.crear();
      const remito = remitoEmitido([itemPapa(productoId)], 9);
      remito.anular();
      const eventos = remito.pullDomainEvents();
      expect(eventos).toHaveLength(1);
      const evento = eventos[0] as RemitoAnulado;
      expect(evento.eventName).toBe('remito.anulado');
      expect(evento.aggregateId).toBe(remito.id.toString());
      expect(evento.numero).toBe(9);
      expect(evento.items).toEqual([{ productoId: productoId.toString(), cantidad: 25 }]);
      expect(evento.occurredOn).toBeInstanceOf(Date);
    });

    it('RN-09: un remito FACTURADO no se anula (primero se anula la venta)', () => {
      const remito = remitoEmitido();
      remito.marcarFacturado(UniqueEntityId.crear());
      remito.pullDomainEvents();
      expect(() => remito.anular()).toThrow(RemitoNoAnulableException);
      expect(remito.estado.esFacturado()).toBe(true);
      expect(remito.pullDomainEvents()).toHaveLength(0);
    });

    it('RN-09: un borrador no se anula — se descarta', () => {
      const remito = Remito.crear({ clienteId, fecha, items: [itemPapa()] });
      expect(() => remito.anular()).toThrow(RemitoNoAnulableException);
    });

    it('RN-09: anular dos veces lanza (no duplica la reversa de stock)', () => {
      const remito = remitoEmitido();
      remito.anular();
      remito.pullDomainEvents();
      expect(() => remito.anular()).toThrow(RemitoNoAnulableException);
      expect(remito.pullDomainEvents()).toHaveLength(0);
    });
  });

  describe('total / estaValorizado', () => {
    it('RN-10: total = suma de subtotales cuando TODOS los ítems tienen precio', () => {
      const remito = Remito.crear({
        clienteId,
        fecha,
        items: [
          itemPapa(), // 25 × 890 = 22.250
          ItemRemito.crear({ descripcion: 'Tomate', cantidad: 1.5, precioUnitario: Money.desdePesos(333) }), // 500 (redondeo CLP)
        ],
      });
      expect(remito.estaValorizado()).toBe(true);
      expect(remito.total()?.pesos).toBe(22750);
    });

    it('RN-10: con algún ítem sin precio el total es null (un total parcial mentiría)', () => {
      const remito = Remito.crear({ clienteId, fecha, items: [itemPapa(), itemSinPrecio()] });
      expect(remito.estaValorizado()).toBe(false);
      expect(remito.total()).toBeNull();
    });

    it('RN-10: un remito sin ítems está trivialmente valorizado y su total es $0', () => {
      const remito = Remito.crear({ clienteId, fecha });
      expect(remito.estaValorizado()).toBe(true);
      expect(remito.total()?.esCero()).toBe(true);
    });
  });

  describe('desdePersistencia', () => {
    it('rehidrata un emitido SIN eventos ni validaciones de transición', () => {
      const id = UniqueEntityId.desde('33333333-3333-4333-8333-333333333333');
      const remito = Remito.desdePersistencia(
        {
          clienteId,
          fecha,
          items: [itemPapa()],
          estado: EstadoRemito.EMITIDO,
          ventaId: null,
          numero: 15,
        },
        id,
      );
      expect(remito.id.equals(id)).toBe(true);
      expect(remito.estado.esEmitido()).toBe(true);
      expect(remito.numero).toBe(15);
      expect(remito.pullDomainEvents()).toHaveLength(0);
      // Y las reglas siguen vivas sobre lo rehidratado:
      expect(() => remito.agregarItem(itemPapa())).toThrow(RemitoYaEmitidoException);
    });

    it('dos instancias con el mismo id son la misma entidad (equals por identidad)', () => {
      const id = UniqueEntityId.desde('33333333-3333-4333-8333-333333333333');
      const props = {
        clienteId,
        fecha,
        items: [] as ItemRemito[],
        estado: EstadoRemito.BORRADOR,
        ventaId: null,
        numero: null,
      };
      const a = Remito.desdePersistencia({ ...props }, id);
      const b = Remito.desdePersistencia({ ...props, estado: EstadoRemito.ANULADO }, id);
      expect(a.equals(b)).toBe(true);
      expect(a.equals(Remito.crear({ clienteId, fecha }))).toBe(false);
    });
  });
});
