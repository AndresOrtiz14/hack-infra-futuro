import { Money } from '@shared/domain/value-objects/money.vo';
import { TasaIva } from '@shared/domain/value-objects/tasa-iva.vo';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Producto } from '../../domain/entities/producto.entity';
import { InMemoryProductoRepository } from '../../infrastructure/persistence/in-memory/in-memory-producto.repository';
import { PonderarCostoPorCompraUseCase } from './ponderar-costo-por-compra.use-case';

/**
 * Lo que fija este spec: la ponderación lleva su PROPIA marca de idempotencia
 * (la referencia de la entrada), separada de la del movimiento de stock. Sin
 * ella, el reintento de una compra caída entre el commit del stock y el costo
 * lo aplicaba dos veces — o, con el `return` temprano de antes, nunca.
 */
describe('PonderarCostoPorCompra · la marca propia de la ponderación', () => {
  let productos: InMemoryProductoRepository;
  let ponderar: PonderarCostoPorCompraUseCase;
  let productoId: string;

  beforeEach(async () => {
    productos = new InMemoryProductoRepository();
    ponderar = new PonderarCostoPorCompraUseCase(productos);
    const producto = Producto.crear({
      nombre: 'Harina',
      precio: Money.desdePesos(1500),
      tasaIvaDefault: TasaIva.IVA_19,
      costo: Money.desdePesos(600),
    });
    producto.pullDomainEvents();
    await productos.guardar(producto);
    productoId = producto.id.toString();
  });

  const costoActual = async () =>
    (await productos.buscarPorId(UniqueEntityId.desde(productoId)))?.costo?.pesos ?? null;

  it('pondera contra lo que quedaba y escribe el costo', async () => {
    await ponderar.execute({
      productoId,
      saldoPrevio: 5,
      unidadesIngresadas: 10,
      netoPagado: 8000,
      referenciaId: 'compra:f1:0',
    });
    // (5 * 600 + 8000) / 15 = 733,33 -> 733
    expect(await costoActual()).toBe(733);
  });

  it('la MISMA referencia dos veces pondera UNA: la reentrega del evento no mueve el costo de nuevo', async () => {
    const entrada = {
      productoId,
      saldoPrevio: 5,
      unidadesIngresadas: 10,
      netoPagado: 8000,
      referenciaId: 'compra:f1:0',
    };
    await ponderar.execute(entrada);
    await ponderar.execute(entrada);
    expect(await costoActual()).toBe(733);
  });

  it('referencias DISTINTAS ponderan las dos: son dos facturas de verdad', async () => {
    await ponderar.execute({
      productoId,
      saldoPrevio: 5,
      unidadesIngresadas: 10,
      netoPagado: 8000,
      referenciaId: 'compra:f1:0',
    });
    await ponderar.execute({
      productoId,
      saldoPrevio: 15,
      unidadesIngresadas: 5,
      netoPagado: 5000,
      referenciaId: 'compra:f2:0',
    });
    // (15 * 733 + 5000) / 20 = 799,75 -> 800
    expect(await costoActual()).toBe(800);
  });

  it('el producto que no existe no revienta: la mercadería ya entró y eso no se toca', async () => {
    await expect(
      ponderar.execute({
        productoId: UniqueEntityId.crear().toString(),
        saldoPrevio: 0,
        unidadesIngresadas: 10,
        netoPagado: 8000,
        referenciaId: 'compra:f3:0',
      }),
    ).resolves.toBeUndefined();
  });

  it('la compra al mismo costo no mueve el número, pero SÍ deja su marca', async () => {
    // 10 unidades a $600 sobre un costo de $600: sin cambio.
    const entrada = {
      productoId,
      saldoPrevio: 5,
      unidadesIngresadas: 10,
      netoPagado: 6000,
      referenciaId: 'compra:f4:0',
    };
    await ponderar.execute(entrada);
    expect(await costoActual()).toBe(600);
    // Y una segunda pasada (reentrega) tampoco cambia nada.
    await ponderar.execute(entrada);
    expect(await costoActual()).toBe(600);
  });

  /**
   * EL HALLAZGO (revisión adversaria del 25-08). El camino "sin cambio" salía
   * SIN escribir el renglón del historial, que es la marca de idempotencia, con
   * el argumento de que reaplicarlo daría lo mismo. Solo da lo mismo si nada
   * cambió en el medio — que es exactamente lo que una reentrega tardía no
   * puede garantizar.
   *
   * Tres tiempos, y el más común de todos en el tiempo 1: la factura del mismo
   * proveedor a la misma lista de precios.
   */
  it('la reentrega TARDÍA de una compra al mismo precio no pisa el costo que otra compra ya movió', async () => {
    // 1. F1: harina al MISMO precio del costo vigente ($600). Sin cambio.
    const f1 = {
      productoId,
      saldoPrevio: 5,
      unidadesIngresadas: 10,
      netoPagado: 6000,
      referenciaId: 'compra:f1-sin-cambio:0',
    };
    await ponderar.execute(f1);
    expect(await costoActual()).toBe(600);

    // 2. F2, de otro proveedor y más cara, mueve el costo de verdad.
    await ponderar.execute({
      productoId,
      saldoPrevio: 15,
      unidadesIngresadas: 5,
      netoPagado: 5000,
      referenciaId: 'compra:f2:0',
    });
    // (15 * 600 + 5000) / 20 = 700
    expect(await costoActual()).toBe(700);

    // 3. El buzón reentrega F1 (su evento había quedado pendiente porque otra
    //    línea de la misma factura falló). Sin la marca, esto reponderaba con
    //    el saldo previo histórico de F1 y su precio viejo CONTRA el costo
    //    nuevo: (5 * 700 + 6000) / 15 = 633, y el costo retrocedía.
    await ponderar.execute(f1);

    expect(await costoActual()).toBe(700);
  });
});
