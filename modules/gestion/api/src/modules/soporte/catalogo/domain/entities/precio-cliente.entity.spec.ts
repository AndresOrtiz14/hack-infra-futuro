import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Money } from '@shared/domain/value-objects/money.vo';
import { PrecioCliente } from './precio-cliente.entity';
import { PrecioClienteEnCeroException, PrecioInvalidoException } from '../../catalogo.exceptions';

describe('PrecioCliente (override de precio por cliente)', () => {
  const productoId = UniqueEntityId.desde('producto-1');
  const clienteId = UniqueEntityId.desde('cliente-9');

  describe('creación', () => {
    it('crea el override referenciando producto y cliente por id', () => {
      const override = PrecioCliente.crear(productoId, clienteId, Money.desdePesos(4500));
      expect(override.productoId.equals(productoId)).toBe(true);
      expect(override.clienteId.equals(clienteId)).toBe(true);
      expect(override.precio.pesos).toBe(4500);
    });

    it('no registra eventos de dominio (decisión documentada en el spec)', () => {
      const override = PrecioCliente.crear(productoId, clienteId, Money.desdePesos(4500));
      expect(override.domainEvents).toHaveLength(0);
    });

    // Auditoría del 12-11-2026: con el pactado en $0, el tope de descuento dejaba
    // de comparar cualquier precio de ese producto para ese cliente.
    it('rechaza el precio en $0, al crear y al cambiar, sin tocar el que tenía', () => {
      expect(() => PrecioCliente.crear(productoId, clienteId, Money.cero())).toThrow(PrecioClienteEnCeroException);
      const override = PrecioCliente.crear(productoId, clienteId, Money.desdePesos(4500));
      expect(() => override.actualizarPrecio(Money.cero())).toThrow(PrecioClienteEnCeroException);
      expect(override.precio.pesos).toBe(4500);
    });
  });

  describe('RN-11: precio del override ≥ 0', () => {
    it('rechaza crear con precio negativo', () => {
      expect(() => PrecioCliente.crear(productoId, clienteId, Money.desdePesos(-100))).toThrow(
        PrecioInvalidoException,
      );
    });

    it('rechaza actualizar a un precio negativo sin tocar el actual', () => {
      const override = PrecioCliente.crear(productoId, clienteId, Money.desdePesos(4500));
      expect(() => override.actualizarPrecio(Money.desdePesos(-1))).toThrow(
        PrecioInvalidoException,
      );
      expect(override.precio.pesos).toBe(4500);
    });
  });

  describe('actualizarPrecio', () => {
    it('actualiza el precio del override', () => {
      const override = PrecioCliente.crear(productoId, clienteId, Money.desdePesos(4500));
      override.actualizarPrecio(Money.desdePesos(4200));
      expect(override.precio.pesos).toBe(4200);
    });
  });

  describe('desdePersistencia', () => {
    it('rehidrata sin eventos y conserva el id', () => {
      const id = UniqueEntityId.desde('override-3');
      const override = PrecioCliente.desdePersistencia(
        { productoId, clienteId, precio: Money.desdePesos(3990) },
        id,
      );
      expect(override.domainEvents).toHaveLength(0);
      expect(override.id.toString()).toBe('override-3');
      expect(override.precio.pesos).toBe(3990);
    });
  });
});
