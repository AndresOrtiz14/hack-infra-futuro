import { InMemoryEventPublisher } from '@shared/infrastructure/in-memory-event-publisher';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { StockProducto } from '../domain/entities/stock-producto.entity';
import { InMemoryStockRepository } from '../infrastructure/persistence/in-memory/in-memory-stock.repository';
import { InMemoryMovimientoStockRepository } from '../infrastructure/persistence/in-memory/in-memory-movimiento-stock.repository';
import { RegistrarEntradaStockUseCase } from './registrar-entrada-stock.use-case';
import { RegistrarProduccionUseCase } from './registrar-produccion.use-case';
import { ProduccionSinClaveDeCargaException } from '../inventario.exceptions';

const PAN = 'pan-1';

/**
 * El hallazgo que fija estos tests: la referencia de la producción se cortaba
 * al MINUTO ('YYYY-MM-DDTHHmm'), así que dos horneadas del mismo producto en el
 * mismo minuto entraban una sola vez — y la pantalla decía que entraron las
 * dos. La identidad de la carga ahora es del cliente (la clave) o un uuid,
 * nunca del reloj.
 */
describe('RegistrarProduccion · la identidad de la carga es del cliente, no del reloj', () => {
  let stocks: InMemoryStockRepository;
  let produccion: RegistrarProduccionUseCase;

  beforeEach(async () => {
    const movimientos = new InMemoryMovimientoStockRepository();
    stocks = new InMemoryStockRepository(movimientos);
    const entrada = new RegistrarEntradaStockUseCase(stocks, movimientos, new InMemoryEventPublisher());
    produccion = new RegistrarProduccionUseCase(entrada);
    await stocks.guardar(
      StockProducto.crear({ productoId: UniqueEntityId.desde(PAN), cantidadInicial: 0 }),
    );
  });

  const saldo = async () =>
    (await stocks.buscarPorProducto(UniqueEntityId.desde(PAN)))?.cantidad ?? null;

  it('dos cargas del mismo producto con claves DISTINTAS entran las dos, aunque sea el mismo minuto', async () => {
    // Las 20 marraquetas y las 10 de la bandeja mal contada, cuarenta segundos
    // después: antes la segunda se perdía en silencio.
    const primera = await produccion.execute([{ productoId: PAN, cantidad: 20 }], null, 'carga-aaaa-1111');
    const segunda = await produccion.execute([{ productoId: PAN, cantidad: 10 }], null, 'carga-bbbb-2222');
    expect(primera).toEqual({ registrados: 1, yaEstaban: 0, fallidos: [] });
    expect(segunda).toEqual({ registrados: 1, yaEstaban: 0, fallidos: [] });
    expect(await saldo()).toBe(30);
  });

  it('la MISMA clave dos veces entra una: la segunda informa "ya estaba", no "registrado"', async () => {
    const primera = await produccion.execute([{ productoId: PAN, cantidad: 20 }], null, 'carga-aaaa-1111');
    const reintento = await produccion.execute([{ productoId: PAN, cantidad: 20 }], null, 'carga-aaaa-1111');
    expect(primera).toEqual({ registrados: 1, yaEstaban: 0, fallidos: [] });
    // La mentira del hallazgo: antes esto respondía registrados: 1.
    expect(reintento).toEqual({ registrados: 0, yaEstaban: 1, fallidos: [] });
    expect(await saldo()).toBe(20);
  });

  /**
   * SIN CLAVE NO SE ANOTA (29-11-2026). El respaldo de antes armaba la
   * identidad con el contenido y el minuto: dos envíos iguales que caían en
   * minutos distintos eran dos horneadas, con los insumos descontados dos
   * veces. Pasó en la prueba de concurrencia con la máquina cargada.
   */
  describe('sin clave de carga', () => {
    it('la horneada se rechaza entera y no anota nada', async () => {
      const items = [{ productoId: PAN, cantidad: 20 }];

      await expect(produccion.execute(items)).rejects.toBeInstanceOf(ProduccionSinClaveDeCargaException);
      await expect(produccion.execute(items, 'Primera', '   ')).rejects.toBeInstanceOf(
        ProduccionSinClaveDeCargaException,
      );
      expect(await saldo()).toBe(0);
    });
  });

  it('dos renglones del MISMO producto en una carga entran los dos: no comparten referencia entre sí', async () => {
    // La bandeja grande y la chica, anotadas por separado en la misma
    // horneada. Sin el índice de línea las dos armaban la misma referencia y
    // la segunda se descartaba como duplicada de la primera — con clave y sin
    // clave por igual.
    const resultado = await produccion.execute(
      [
        { productoId: PAN, cantidad: 20 },
        { productoId: PAN, cantidad: 12 },
      ],
      'Primera',
      'carga-eeee-5555',
    );

    expect(resultado).toEqual({ registrados: 2, yaEstaban: 0, fallidos: [] });
    expect(await saldo()).toBe(32);
  });

  it('y esa misma carga reintentada entera sigue sin duplicar: los índices se repiten igual', async () => {
    const items = [
      { productoId: PAN, cantidad: 20 },
      { productoId: PAN, cantidad: 12 },
    ];
    await produccion.execute(items, 'Primera', 'carga-ffff-6666');
    const reintento = await produccion.execute(items, 'Primera', 'carga-ffff-6666');

    expect(reintento).toEqual({ registrados: 0, yaEstaban: 2, fallidos: [] });
    expect(await saldo()).toBe(32);
  });

  it('los productos de la misma carga comparten la clave: el reintento del lote entero no duplica ninguno', async () => {
    await stocks.guardar(
      StockProducto.crear({ productoId: UniqueEntityId.desde('dulce-1'), cantidadInicial: 0 }),
    );
    const items = [
      { productoId: PAN, cantidad: 20 },
      { productoId: 'dulce-1', cantidad: 5 },
    ];
    await produccion.execute(items, 'Primera', 'carga-cccc-3333');
    const reintento = await produccion.execute(items, 'Primera', 'carga-cccc-3333');
    expect(reintento).toEqual({ registrados: 0, yaEstaban: 2, fallidos: [] });
    expect(await saldo()).toBe(20);
  });

  it('el producto que falla no frena el resto: se informa en fallidos', async () => {
    const resultado = await produccion.execute(
      [
        { productoId: PAN, cantidad: 20 },
        { productoId: 'sin-ficha', cantidad: 10 },
      ],
      null,
      'carga-dddd-4444',
    );
    expect(resultado.registrados).toBe(1);
    expect(resultado.fallidos).toHaveLength(1);
    expect(resultado.fallidos[0].productoId).toBe('sin-ficha');
    expect(await saldo()).toBe(20);
  });

  it('los dos puntos de la clave se limpian: la referencia se parte por posición para leer la tanda', async () => {
    // Una clave con ':' correría a la tanda de lugar en el reporte por
    // horneadas. No revienta: se sanea.
    const resultado = await produccion.execute(
      [{ productoId: PAN, cantidad: 5 }],
      'Primera',
      'clave:con:puntos',
    );
    expect(resultado.registrados).toBe(1);
  });
});
