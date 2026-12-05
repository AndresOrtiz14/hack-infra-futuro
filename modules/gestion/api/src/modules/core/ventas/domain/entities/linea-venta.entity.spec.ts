import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Money } from '@shared/domain/value-objects/money.vo';
import { TasaIva } from '@shared/domain/value-objects/tasa-iva.vo';



import { LineaVenta } from './linea-venta.entity';
import { CantidadInvalidaException, DescripcionVaciaException, PrecioUnitarioNegativoException } from '../../ventas.exceptions';


const base = () => ({
  descripcion: 'Palta Hass',
  cantidad: 2,
  precioUnitario: Money.desdePesos(1000),
  tasaIva: TasaIva.IVA_19,
});

describe('LineaVenta', () => {
  describe('creación', () => {
    it('crea un ítem válido con producto del catálogo', () => {
      const productoId = UniqueEntityId.crear();
      const linea = LineaVenta.crear({ ...base(), productoId });
      expect(linea.productoId?.equals(productoId)).toBe(true);
      expect(linea.descripcion).toBe('Palta Hass');
      expect(linea.cantidad).toBe(2);
      expect(linea.precioUnitario.pesos).toBe(1000);
      expect(linea.tasaIva.equals(TasaIva.IVA_19)).toBe(true);
    });

    it('crea un ítem de renglón libre (sin productoId → null)', () => {
      const linea = LineaVenta.crear(base());
      expect(linea.productoId).toBeNull();
    });

    it('normaliza la descripción con trim', () => {
      const linea = LineaVenta.crear({ ...base(), descripcion: '  Palta Hass  ' });
      expect(linea.descripcion).toBe('Palta Hass');
    });

    it('RN-02: admite cantidades decimales (1.5 kg)', () => {
      const linea = LineaVenta.crear({ ...base(), cantidad: 1.5 });
      expect(linea.cantidad).toBe(1.5);
    });

    it('RN-03: admite precio unitario cero (regalías, bonificaciones)', () => {
      const linea = LineaVenta.crear({ ...base(), precioUnitario: Money.cero() });
      expect(linea.subtotal().esCero()).toBe(true);
    });
  });

  describe('invariantes', () => {
    it('RN-01: rechaza descripción vacía o solo espacios', () => {
      expect(() => LineaVenta.crear({ ...base(), descripcion: '' })).toThrow(DescripcionVaciaException);
      expect(() => LineaVenta.crear({ ...base(), descripcion: '   ' })).toThrow(DescripcionVaciaException);
    });

    it('RN-02: rechaza cantidad cero, negativa, NaN e infinita', () => {
      expect(() => LineaVenta.crear({ ...base(), cantidad: 0 })).toThrow(CantidadInvalidaException);
      expect(() => LineaVenta.crear({ ...base(), cantidad: -3 })).toThrow(CantidadInvalidaException);
      expect(() => LineaVenta.crear({ ...base(), cantidad: NaN })).toThrow(CantidadInvalidaException);
      expect(() => LineaVenta.crear({ ...base(), cantidad: Infinity })).toThrow(CantidadInvalidaException);
    });

    it('RN-03: rechaza precio unitario negativo', () => {
      expect(() => LineaVenta.crear({ ...base(), precioUnitario: Money.desdePesos(-1) })).toThrow(
        PrecioUnitarioNegativoException,
      );
    });
  });

  /**
   * F3.4 del ciclo fiscal (01-12-2026, F7 punto 6 del 12-11): la base guarda
   * la cantidad con 3 decimales. Una menor a 0,0005 quedaba en 0,000 y el SII
   * botaba el sobre entero de boletas.
   */
  describe('la cantidad, como la guarda la base y la recibe el SII', () => {
    it('rechaza una cantidad menor a 0,001, al crear y al corregir', () => {
      expect(() => LineaVenta.crear({ ...base(), cantidad: 0.0004 })).toThrow(CantidadInvalidaException);
      expect(() => LineaVenta.crear({ ...base(), cantidad: 0.0004 })).toThrow('tiene que ser al menos 0,001');
      const linea = LineaVenta.crear(base());
      expect(() => linea.actualizar({ cantidad: 0.0004 })).toThrow(CantidadInvalidaException);
      expect(linea.cantidad).toBe(2);
    });

    it('rechaza un cuarto decimal de verdad', () => {
      expect(() => LineaVenta.crear({ ...base(), cantidad: 1.2345 })).toThrow('3 decimales como máximo');
    });

    it('acepta 0,001 y redondea el ruido de la cuenta: la palta de 0,35 kg por 3 es 1,05', () => {
      expect(0.35 * 3).not.toBe(1.05);
      expect(LineaVenta.crear({ ...base(), cantidad: 0.001 }).cantidad).toBe(0.001);
      const palta = LineaVenta.crear({ ...base(), cantidad: 0.35 * 3, precioUnitarioBruto: Money.desdePesos(3990) });
      expect(palta.cantidad).toBe(1.05);
      expect(palta.subtotalBruto().pesos).toBe(4190);
      const corregida = LineaVenta.crear(base());
      corregida.actualizar({ cantidad: 0.1 + 0.2 });
      expect(corregida.cantidad).toBe(0.3);
    });
  });

  describe('RN-04: subtotal = precio × cantidad redondeado al peso CLP', () => {
    it('calcula el subtotal entero exacto', () => {
      const linea = LineaVenta.crear(base());
      expect(linea.subtotal().pesos).toBe(2000);
    });

    it('redondea al peso con cantidad decimal y precio impar (1.5 kg × $333 = $499.5 → $500)', () => {
      const linea = LineaVenta.crear({ ...base(), cantidad: 1.5, precioUnitario: Money.desdePesos(333) });
      expect(linea.subtotal().pesos).toBe(500);
    });

    it('redondea hacia abajo cuando corresponde (1.2 kg × $333 = $399.6 → $400 y 1.1 × $333 = $366.3 → $366)', () => {
      const arriba = LineaVenta.crear({ ...base(), cantidad: 1.2, precioUnitario: Money.desdePesos(333) });
      expect(arriba.subtotal().pesos).toBe(400);
      const abajo = LineaVenta.crear({ ...base(), cantidad: 1.1, precioUnitario: Money.desdePesos(333) });
      expect(abajo.subtotal().pesos).toBe(366);
    });
  });

  describe('actualizar', () => {
    it('actualiza solo los campos entregados', () => {
      const linea = LineaVenta.crear(base());
      linea.actualizar({ cantidad: 3, precioUnitario: Money.desdePesos(1200) });
      expect(linea.cantidad).toBe(3);
      expect(linea.precioUnitario.pesos).toBe(1200);
      expect(linea.descripcion).toBe('Palta Hass');
    });

    it('permite cambiar la tasa de IVA y volver exento el ítem', () => {
      const linea = LineaVenta.crear(base());
      linea.actualizar({ tasaIva: TasaIva.EXENTO });
      expect(linea.esExento()).toBe(true);
    });

    it('RN-01/RN-02/RN-03: valida los campos actualizados igual que al crear', () => {
      const linea = LineaVenta.crear(base());
      expect(() => linea.actualizar({ descripcion: ' ' })).toThrow(DescripcionVaciaException);
      expect(() => linea.actualizar({ cantidad: 0 })).toThrow(CantidadInvalidaException);
      expect(() => linea.actualizar({ precioUnitario: Money.desdePesos(-5) })).toThrow(
        PrecioUnitarioNegativoException,
      );
    });
  });

  describe('identidad y rehidratación', () => {
    it('dos ítems con el mismo id son iguales aunque cambien sus atributos', () => {
      const id = UniqueEntityId.crear();
      const a = LineaVenta.desdePersistencia(
        { ...base(), productoId: null, unidadMedida: 'un', precioUnitarioBruto: null, descuento: Money.cero(), costoUnitario: null },
        id,
      );
      const b = LineaVenta.desdePersistencia(
        { productoId: null, descripcion: 'Otra cosa', cantidad: 9, unidadMedida: 'kg', precioUnitario: Money.desdePesos(1), precioUnitarioBruto: null, tasaIva: TasaIva.EXENTO, descuento: Money.cero(), costoUnitario: null },
        id,
      );
      expect(a.equals(b)).toBe(true);
    });

    it('desdePersistencia rehidrata sin re-validar (estado guardado ya fue válido)', () => {
      const linea = LineaVenta.desdePersistencia(
        { productoId: null, descripcion: 'Histórico', cantidad: 1, unidadMedida: 'un', precioUnitario: Money.desdePesos(500), precioUnitarioBruto: null, tasaIva: TasaIva.IVA_19, descuento: Money.cero(), costoUnitario: null },
        UniqueEntityId.desde('item-legacy-1'),
      );
      expect(linea.id.toString()).toBe('item-legacy-1');
      expect(linea.subtotal().pesos).toBe(500);
    });
  });

  /**
   * EL CASCO SIN IVA (24-10-2026): la garantía del envase retornable se
   * devuelve al traer el casco, no es una venta (Art. 28 inc. 3 del
   * Reglamento del DL 825). Antes copiaba la tasa de la bebida.
   */
  describe('la garantía del envase', () => {
    const casco = () =>
      LineaVenta.crear({
        descripcion: 'Envase en garantía (Bebida 1,5 L)',
        cantidad: 2,
        precioUnitario: Money.desdePesos(252),
        precioUnitarioBruto: Money.desdePesos(300),
        tasaIva: TasaIva.IVA_19,
        garantiaEnvase: true,
      });

    it('va sin IVA aunque traiga la tasa de la bebida', () => {
      const linea = casco();
      expect(linea.esGarantiaDeEnvase()).toBe(true);
      expect(linea.esExento()).toBe(true);
      expect(linea.subtotal().pesos).toBe(600);
      expect(linea.ivaLinea().pesos).toBe(0);
    });

    it('cambiarle la tasa no le pone IVA', () => {
      const linea = casco();
      linea.actualizar({ tasaIva: TasaIva.IVA_19 });
      expect(linea.esExento()).toBe(true);
    });

    it('una línea cualquiera no es garantía', () => {
      expect(LineaVenta.crear(base()).esGarantiaDeEnvase()).toBe(false);
    });
  });
});
