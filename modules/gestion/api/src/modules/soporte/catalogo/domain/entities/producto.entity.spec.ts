import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Money } from '@shared/domain/value-objects/money.vo';
import { TasaIva } from '@shared/domain/value-objects/tasa-iva.vo';
import { Producto, ProductoProps } from './producto.entity';
import { CodigoProducto } from '../value-objects/codigo-producto.vo';
import { ProductoCreado } from '../events/producto-creado.event';
import { PrecioActualizado } from '../events/precio-actualizado.event';
import { StockMinimoCambiado } from '../events/stock-minimo-cambiado.event';
import { NombreProductoVacioException } from '../../catalogo.exceptions';
import { PrecioInvalidoException } from '../../catalogo.exceptions';
import { CostoInvalidoException } from '../../catalogo.exceptions';
import { CodigoIlaInvalidoException } from '../../catalogo.exceptions';
import { StockMinimoInvalidoException } from '../../catalogo.exceptions';
import { ProductoYaActivoException } from '../../catalogo.exceptions';
import { ProductoYaInactivoException } from '../../catalogo.exceptions';

function productoDePrueba(overrides: Partial<Parameters<typeof Producto.crear>[0]> = {}): Producto {
  return Producto.crear({
    nombre: 'Vino tinto reserva',
    precio: Money.desdePesos(5990),
    tasaIvaDefault: TasaIva.IVA_19,
    ...overrides,
  });
}

describe('Producto (catálogo global por tenant)', () => {
  describe('creación', () => {
    it('crea con defaults: sin código, sin costo, stock mínimo 0, activo', () => {
      const producto = productoDePrueba();
      expect(producto.nombre).toBe('Vino tinto reserva');
      expect(producto.codigo).toBeNull();
      expect(producto.unidad).toBe('');
      expect(producto.precio.pesos).toBe(5990);
      expect(producto.costo).toBeNull();
      expect(producto.tasaIvaDefault.codigo).toBe('19');
      expect(producto.stockMinimo).toBe(0);
      expect(producto.activo).toBe(true);
    });

    it('crea con todos los datos y recorta nombre y unidad', () => {
      const producto = productoDePrueba({
        nombre: '  Harina  ',
        codigo: CodigoProducto.crear('har-25'),
        unidad: ' KG ',
        costo: Money.desdePesos(800),
        stockMinimo: 12.5,
      });
      expect(producto.nombre).toBe('Harina');
      expect(producto.codigo?.valor).toBe('HAR-25');
      expect(producto.unidad).toBe('KG');
      expect(producto.costo?.pesos).toBe(800);
      expect(producto.stockMinimo).toBe(12.5);
    });

    it('registra el evento producto.creado con payload de id, nombre, código y precio', () => {
      const producto = productoDePrueba({ codigo: CodigoProducto.crear('V-750') });
      const eventos = producto.pullDomainEvents();
      expect(eventos).toHaveLength(1);
      const evento = eventos[0] as ProductoCreado;
      expect(evento.eventName).toBe('producto.creado');
      expect(evento.aggregateId).toBe(producto.id.toString());
      expect(evento.nombre).toBe('Vino tinto reserva');
      expect(evento.codigo).toBe('V-750');
      expect(evento.precio.pesos).toBe(5990);
      expect(evento.occurredOn).toBeInstanceOf(Date);
    });

    it('admite precio cero (producto a definir) pero lo registra', () => {
      expect(productoDePrueba({ precio: Money.cero() }).precio.esCero()).toBe(true);
    });
  });

  describe('RN-01: nombre no vacío', () => {
    it('rechaza crear con nombre vacío o solo espacios', () => {
      expect(() => productoDePrueba({ nombre: '' })).toThrow(NombreProductoVacioException);
      expect(() => productoDePrueba({ nombre: '   ' })).toThrow(NombreProductoVacioException);
    });

    it('rechaza renombrar a vacío y acepta un nombre válido', () => {
      const producto = productoDePrueba();
      expect(() => producto.renombrar('  ')).toThrow(NombreProductoVacioException);
      producto.renombrar('  Vino blanco  ');
      expect(producto.nombre).toBe('Vino blanco');
    });
  });

  describe('RN-04: precio ≥ 0', () => {
    it('rechaza crear con precio negativo', () => {
      expect(() => productoDePrueba({ precio: Money.desdePesos(-1) })).toThrow(
        PrecioInvalidoException,
      );
    });

    it('rechaza actualizar a un precio negativo sin tocar el actual', () => {
      const producto = productoDePrueba();
      expect(() => producto.actualizarPrecio(Money.desdePesos(-100))).toThrow(
        PrecioInvalidoException,
      );
      expect(producto.precio.pesos).toBe(5990);
    });
  });

  describe('RN-05: costo opcional ≥ 0', () => {
    it('rechaza crear con costo negativo', () => {
      expect(() => productoDePrueba({ costo: Money.desdePesos(-500) })).toThrow(
        CostoInvalidoException,
      );
    });

    it('actualizarCosto acepta un costo válido y también null (sin definir)', () => {
      const producto = productoDePrueba();
      producto.actualizarCosto(Money.desdePesos(3000));
      expect(producto.costo?.pesos).toBe(3000);
      producto.actualizarCosto(null);
      expect(producto.costo).toBeNull();
    });

    it('rechaza actualizar a un costo negativo', () => {
      const producto = productoDePrueba();
      expect(() => producto.actualizarCosto(Money.desdePesos(-1))).toThrow(
        CostoInvalidoException,
      );
    });
  });

  describe('RN-06: margenPct sobre el costo', () => {
    it('calcula (precio − costo) / costo × 100', () => {
      const producto = productoDePrueba({
        precio: Money.desdePesos(1500),
        costo: Money.desdePesos(1000),
      });
      expect(producto.margenPct()).toBe(50);
    });

    it('devuelve margen negativo si se vende bajo el costo', () => {
      const producto = productoDePrueba({
        precio: Money.desdePesos(800),
        costo: Money.desdePesos(1000),
      });
      expect(producto.margenPct()).toBeCloseTo(-20);
    });

    it('devuelve null si el costo no está definido', () => {
      expect(productoDePrueba().margenPct()).toBeNull();
    });

    it('devuelve null (no excepción) si el costo es cero — margen indefinido', () => {
      expect(productoDePrueba({ costo: Money.cero() }).margenPct()).toBeNull();
    });
  });

  describe('RN-07: stockMinimo ≥ 0 y finito', () => {
    it('rechaza negativos, NaN e infinitos', () => {
      expect(() => productoDePrueba({ stockMinimo: -1 })).toThrow(StockMinimoInvalidoException);
      expect(() => productoDePrueba({ stockMinimo: NaN })).toThrow(StockMinimoInvalidoException);
      expect(() => productoDePrueba({ stockMinimo: Infinity })).toThrow(
        StockMinimoInvalidoException,
      );
    });

    it('admite decimales (kg)', () => {
      expect(productoDePrueba({ stockMinimo: 0.5 }).stockMinimo).toBe(0.5);
    });

    // Revisión del front del 15-09: el mínimo de la ficha nunca llegaba a Stock.
    it('cambiarlo al corregir avisa a inventario con el número nuevo', () => {
      const producto = productoDePrueba();
      producto.pullDomainEvents();

      producto.corregir({ stockMinimo: 12 });

      const eventos = producto.pullDomainEvents();
      expect(eventos).toHaveLength(1);
      expect(eventos[0]).toBeInstanceOf(StockMinimoCambiado);
      expect(eventos[0]).toMatchObject({ eventName: 'producto.stock-minimo-cambio', stockMinimo: 12 });
    });

    it('reenviar el mismo mínimo no avisa nada', () => {
      const producto = productoDePrueba({ stockMinimo: 12 });
      producto.pullDomainEvents();

      producto.corregir({ stockMinimo: 12, nombre: 'Otro nombre' });

      expect(producto.pullDomainEvents()).toEqual([]);
    });
  });

  describe('RN-08: actualizarPrecio y su evento', () => {
    it('actualiza y registra producto.precio-actualizado con anterior y nuevo', () => {
      const producto = productoDePrueba();
      producto.pullDomainEvents(); // drena el de creación
      producto.actualizarPrecio(Money.desdePesos(6490));

      expect(producto.precio.pesos).toBe(6490);
      const eventos = producto.pullDomainEvents();
      expect(eventos).toHaveLength(1);
      const evento = eventos[0] as PrecioActualizado;
      expect(evento.eventName).toBe('producto.precio-actualizado');
      expect(evento.aggregateId).toBe(producto.id.toString());
      expect(evento.precioAnterior.pesos).toBe(5990);
      expect(evento.precioNuevo.pesos).toBe(6490);
    });

    it('con el mismo precio es no-op: no registra evento', () => {
      const producto = productoDePrueba();
      producto.pullDomainEvents();
      producto.actualizarPrecio(Money.desdePesos(5990));
      expect(producto.pullDomainEvents()).toHaveLength(0);
    });
  });

  describe('RN-09: activar/desactivar', () => {
    it('desactivar y reactivar recorren la transición completa', () => {
      const producto = productoDePrueba();
      producto.desactivar();
      expect(producto.activo).toBe(false);
      producto.activar();
      expect(producto.activo).toBe(true);
    });

    it('rechaza desactivar un producto ya inactivo', () => {
      const producto = productoDePrueba();
      producto.desactivar();
      expect(() => producto.desactivar()).toThrow(ProductoYaInactivoException);
    });

    it('rechaza activar un producto ya activo', () => {
      const producto = productoDePrueba();
      expect(() => producto.activar()).toThrow(ProductoYaActivoException);
    });
  });

  describe('RN-10: un producto inactivo se puede seguir editando', () => {
    it('permite renombrar y actualizar precio estando inactivo', () => {
      const producto = productoDePrueba();
      producto.desactivar();
      producto.renombrar('Vino tinto gran reserva');
      producto.actualizarPrecio(Money.desdePesos(7990));
      expect(producto.nombre).toBe('Vino tinto gran reserva');
      expect(producto.precio.pesos).toBe(7990);
    });
  });

  describe('desdePersistencia', () => {
    it('rehidrata sin eventos, conservando id y props tal cual', () => {
      const id = UniqueEntityId.desde('producto-77');
      const props: ProductoProps = {
        nombre: 'Pisco 35°',
        codigo: CodigoProducto.crear('PIS-35'),
        codigosAlternativos: [],
        marca: null,
        categoria: null,
        unidad: 'Botella',
        precio: Money.desdePesos(8990),
        costo: Money.desdePesos(6000),
        tasaIvaDefault: TasaIva.desdeCodigo('19'),
        stockMinimo: 6,
        activo: false,
      presentaciones: [],
      sku: null,
      esAlcohol: false,
      depositoEnvase: null,
      sePrepara: false,
      escalonesDePrecio: [],
      minimoDeVenta: null,
      ubicacion: null,
      codigoIla: '24',
      };
      const producto = Producto.desdePersistencia(props, id);
      expect(producto.domainEvents).toHaveLength(0);
      expect(producto.id.toString()).toBe('producto-77');
      expect(producto.activo).toBe(false);
      expect(producto.margenPct()).toBeCloseTo(49.83, 2);
      expect(producto.codigoIla).toBe('24');
    });
  });

  describe('el impuesto a las bebidas', () => {
    it('nace sin impuesto, salvo que se diga', () => {
      expect(productoDePrueba().codigoIla).toBeNull();
      const pisco = Producto.crear({
        nombre: 'Pisco 35°',
        precio: Money.desdePesos(8990),
        tasaIvaDefault: TasaIva.desdeCodigo('19'),
        codigoIla: '24',
      });
      expect(pisco.codigoIla).toBe('24');
    });

    it('se corrige y se saca desde la ficha', () => {
      const producto = productoDePrueba();
      producto.corregir({ codigoIla: '25' });
      expect(producto.codigoIla).toBe('25');
      producto.corregir({ nombre: 'Vino tinto' });
      expect(producto.codigoIla).toBe('25');
      producto.corregir({ codigoIla: null });
      expect(producto.codigoIla).toBeNull();
    });

    it('rechaza un código que no es del SII sin tocar nada más', () => {
      const producto = productoDePrueba();
      expect(() =>
        producto.corregir({ nombre: 'Otro nombre', codigoIla: '19' as never }),
      ).toThrow(CodigoIlaInvalidoException);
      expect(producto.nombre).not.toBe('Otro nombre');
      expect(producto.codigoIla).toBeNull();
    });
  });

  /**
   * EL COSTO PONDERADO POR LA COMPRA.
   *
   * La cuenta vive acá, en el dueño del costo, y estos tests cubren las ramas
   * que por HTTP no se pueden montar. En particular el saldo NEGATIVO: la
   * salida por HTTP no deja dejar el stock bajo cero a propósito, pero el
   * kardex sí lo permite cuando la venta ya se emitió (RN-02), así que es un
   * estado real y no una hipótesis.
   */
  // Auditoría del 19-10: la nota de crédito del proveedor no tocaba el costo.
  describe('corregirCostoPorNotaDeCredito', () => {
    const conCosto = (costo: number) => {
      const p = productoDePrueba();
      p.actualizarCosto(Money.desdePesos(costo));
      p.pullDomainEvents();
      return p;
    };

    it('una rebaja de precio sin devolución baja el costo de lo que hay', () => {
      const p = conCosto(1000);
      p.corregirCostoPorNotaDeCredito({ saldoAntes: 10, unidadesQueSalen: 0, netoDevuelto: 2000, unidadesDeLaFactura: 10 });
      expect(p.costo?.pesos).toBe(800);
    });

    // Revisión del 28-11-2026: compraste 10 a $1.000, vendiste 9 y llega una
    // nota por $2.000. Toda la rebaja caía en la que quedaba: costo $0.
    it('la rebaja de precio se reparte entre las unidades de la factura: solo baja la parte de lo que queda', () => {
      const p = conCosto(1000);
      p.corregirCostoPorNotaDeCredito({ saldoAntes: 1, unidadesQueSalen: 0, netoDevuelto: 2000, unidadesDeLaFactura: 10 });
      expect(p.costo?.pesos).toBe(800);
    });

    it('con más stock que el de la factura, la rebaja entera se reparte entre todo lo que hay', () => {
      const p = conCosto(1000);
      p.corregirCostoPorNotaDeCredito({ saldoAntes: 20, unidadesQueSalen: 0, netoDevuelto: 2000, unidadesDeLaFactura: 10 });
      // (20 × 1.000 − 2.000) / 20
      expect(p.costo?.pesos).toBe(900);
    });

    it('sin saber cuántas unidades traía la factura, la rebaja de precio no mueve el costo', () => {
      const p = conCosto(1000);
      p.corregirCostoPorNotaDeCredito({ saldoAntes: 1, unidadesQueSalen: 0, netoDevuelto: 2000 });
      p.corregirCostoPorNotaDeCredito({ saldoAntes: 1, unidadesQueSalen: 0, netoDevuelto: 2000, unidadesDeLaFactura: null });
      expect(p.costo?.pesos).toBe(1000);
    });

    it('devolver al mismo precio que se pagó no mueve el costo', () => {
      const p = conCosto(1000);
      p.corregirCostoPorNotaDeCredito({ saldoAntes: 10, unidadesQueSalen: 2, netoDevuelto: 2000 });
      expect(p.costo?.pesos).toBe(1000);
    });

    it('sin costo, sin stock o sin nada que quede, no se mueve', () => {
      const sinCosto = productoDePrueba();
      sinCosto.corregirCostoPorNotaDeCredito({ saldoAntes: 10, unidadesQueSalen: 0, netoDevuelto: 2000 });
      expect(sinCosto.costo).toBeNull();
      const p = conCosto(1000);
      p.corregirCostoPorNotaDeCredito({ saldoAntes: 0, unidadesQueSalen: 0, netoDevuelto: 2000 });
      p.corregirCostoPorNotaDeCredito({ saldoAntes: 2, unidadesQueSalen: 2, netoDevuelto: 2000 });
      expect(p.costo?.pesos).toBe(1000);
    });

    it('nunca baja de cero', () => {
      const p = conCosto(100);
      p.corregirCostoPorNotaDeCredito({ saldoAntes: 1, unidadesQueSalen: 0, netoDevuelto: 5000, unidadesDeLaFactura: 1 });
      expect(p.costo?.pesos).toBe(0);
    });
  });

  describe('ponderarCostoPorCompra', () => {
    const conCosto = (costo: number | null) =>
      productoDePrueba({ costo: costo === null ? null : Money.desdePesos(costo) });

    it('promedia contra lo que quedaba', () => {
      const producto = conCosto(600);

      producto.ponderarCostoPorCompra({ saldoPrevio: 5, unidadesIngresadas: 10, netoPagado: 8000 });

      // (5 * 600 + 8000) / 15 = 733,33
      expect(producto.costo?.pesos).toBe(733);
    });

    it('sin costo cargado, la primera compra lo fija', () => {
      const producto = conCosto(null);

      producto.ponderarCostoPorCompra({ saldoPrevio: 0, unidadesIngresadas: 10, netoPagado: 8000 });

      expect(producto.costo?.pesos).toBe(800);
    });

    it('con el saldo en cero no pondera', () => {
      const producto = conCosto(600);

      producto.ponderarCostoPorCompra({ saldoPrevio: 0, unidadesIngresadas: 10, netoPagado: 9000 });

      expect(producto.costo?.pesos).toBe(900);
    });

    // Ponderar contra un saldo bajo cero da un número sin significado: con
    // saldo -5 y 10 que entran, el divisor sería 5 y el costo saldría al doble.
    it('con el saldo en negativo no pondera: el negativo es la señal de que hay que contar', () => {
      const producto = conCosto(600);

      producto.ponderarCostoPorCompra({ saldoPrevio: -5, unidadesIngresadas: 10, netoPagado: 9000 });

      expect(producto.costo?.pesos).toBe(900);
    });

    it('no hace nada si no entró nada: no hay divisor', () => {
      const producto = conCosto(600);

      producto.ponderarCostoPorCompra({ saldoPrevio: 5, unidadesIngresadas: 0, netoPagado: 9000 });

      expect(producto.costo?.pesos).toBe(600);
    });

    it('registra de dónde salió el costo nuevo', () => {
      const producto = conCosto(600);
      producto.pullDomainEvents();

      producto.ponderarCostoPorCompra({ saldoPrevio: 5, unidadesIngresadas: 10, netoPagado: 8000 });

      const [evento] = producto.pullDomainEvents();
      expect(evento).toMatchObject({
        eventName: 'producto.costo-actualizado',
        origen: 'compra',
      });
    });

    // Sin esta guarda, cada compra al mismo precio dejaría un renglón en el
    // historial que no cuenta nada.
    it('comprar al mismo precio no registra ningún cambio', () => {
      const producto = conCosto(800);
      producto.pullDomainEvents();

      producto.ponderarCostoPorCompra({ saldoPrevio: 5, unidadesIngresadas: 10, netoPagado: 8000 });

      expect(producto.costo?.pesos).toBe(800);
      expect(producto.pullDomainEvents()).toHaveLength(0);
    });
  });
});
