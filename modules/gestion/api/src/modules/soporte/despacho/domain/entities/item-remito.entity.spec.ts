import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Money } from '@shared/domain/value-objects/money.vo';
import { ItemRemito } from './item-remito.entity';
import {
  CantidadItemRemitoInvalidaException,
  DescripcionItemRemitoVaciaException,
  PrecioUnitarioRemitoNegativoException,
} from '../../despacho.exceptions';

describe('ItemRemito', () => {
  const productoId = UniqueEntityId.crear();

  describe('crear', () => {
    it('crea un ítem valorizado con producto del catálogo', () => {
      const item = ItemRemito.crear({
        productoId,
        descripcion: 'Papa granel',
        cantidad: 25.5,
        precioUnitario: Money.desdePesos(890),
      });
      expect(item.productoId?.equals(productoId)).toBe(true);
      expect(item.descripcion).toBe('Papa granel');
      expect(item.cantidad).toBe(25.5);
      expect(item.precioUnitario?.pesos).toBe(890);
      expect(item.estaValorizado()).toBe(true);
    });

    it('RN-04: crea un ítem SIN precio (se valoriza al facturar) — subtotal null', () => {
      const item = ItemRemito.crear({ productoId, descripcion: 'Papa granel', cantidad: 10 });
      expect(item.precioUnitario).toBeNull();
      expect(item.estaValorizado()).toBe(false);
      expect(item.subtotal()).toBeNull();
    });

    it('crea un renglón libre (sin productoId): no referencia al catálogo', () => {
      const item = ItemRemito.crear({ descripcion: 'Flete zona sur', cantidad: 1 });
      expect(item.productoId).toBeNull();
    });

    it('RN-03: recorta los espacios de la descripción (snapshot limpio)', () => {
      const item = ItemRemito.crear({ descripcion: '  Cebolla malla 20kg  ', cantidad: 3 });
      expect(item.descripcion).toBe('Cebolla malla 20kg');
    });

    it('RN-03: rechaza descripción vacía o con puros espacios', () => {
      expect(() => ItemRemito.crear({ descripcion: '', cantidad: 1 })).toThrow(
        DescripcionItemRemitoVaciaException,
      );
      expect(() => ItemRemito.crear({ descripcion: '   ', cantidad: 1 })).toThrow(
        DescripcionItemRemitoVaciaException,
      );
    });

    it('RN-02: rechaza cantidad cero, negativa, NaN o infinita', () => {
      for (const cantidad of [0, -3, NaN, Infinity]) {
        expect(() => ItemRemito.crear({ descripcion: 'Papa', cantidad })).toThrow(
          CantidadItemRemitoInvalidaException,
        );
      }
    });

    it('RN-02: acepta cantidad decimal (kg)', () => {
      expect(ItemRemito.crear({ descripcion: 'Tomate', cantidad: 0.75 }).cantidad).toBe(0.75);
    });

    it('RN-04: rechaza precio unitario negativo', () => {
      expect(() =>
        ItemRemito.crear({ descripcion: 'Papa', cantidad: 1, precioUnitario: Money.desdePesos(-10) }),
      ).toThrow(PrecioUnitarioRemitoNegativoException);
    });

    it('RN-04: precio $0 explícito cuenta como valorizado (regalía ≠ sin valorizar)', () => {
      const item = ItemRemito.crear({ descripcion: 'Muestra', cantidad: 2, precioUnitario: Money.cero() });
      expect(item.estaValorizado()).toBe(true);
      expect(item.subtotal()?.esCero()).toBe(true);
    });
  });

  describe('subtotal', () => {
    it('RN-04: subtotal = precio × cantidad', () => {
      const item = ItemRemito.crear({
        descripcion: 'Papa',
        cantidad: 4,
        precioUnitario: Money.desdePesos(1250),
      });
      expect(item.subtotal()?.pesos).toBe(5000);
    });

    it('RN-04: redondea al peso con cantidad decimal (CLP sin centavos)', () => {
      // 333 × 1.5 = 499.5 → 500
      const item = ItemRemito.crear({
        descripcion: 'Zanahoria',
        cantidad: 1.5,
        precioUnitario: Money.desdePesos(333),
      });
      expect(item.subtotal()?.pesos).toBe(500);
    });
  });

  describe('desdePersistencia', () => {
    it('rehidrata sin validar (el estado guardado ya fue válido)', () => {
      const id = UniqueEntityId.desde('22222222-2222-4222-8222-222222222222');
      const item = ItemRemito.desdePersistencia(
        { productoId: null, descripcion: 'Papa', cantidad: 5, precioUnitario: null },
        id,
      );
      expect(item.id.equals(id)).toBe(true);
      expect(item.estaValorizado()).toBe(false);
    });

    it('dos instancias con el mismo id son la misma entidad (equals por identidad)', () => {
      const id = UniqueEntityId.desde('22222222-2222-4222-8222-222222222222');
      const props = { productoId: null, descripcion: 'Papa', cantidad: 5, precioUnitario: null };
      const a = ItemRemito.desdePersistencia({ ...props }, id);
      const b = ItemRemito.desdePersistencia({ ...props, cantidad: 9 }, id);
      expect(a.equals(b)).toBe(true);
      expect(a.equals(ItemRemito.crear({ descripcion: 'Papa', cantidad: 5 }))).toBe(false);
    });
  });
});
