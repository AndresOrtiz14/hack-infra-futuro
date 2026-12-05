import { InMemoryEventPublisher } from '@shared/infrastructure/in-memory-event-publisher';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { StockProducto } from '../domain/entities/stock-producto.entity';
import { MotivoMovimiento } from '../domain/value-objects/motivo-movimiento.vo';
import { InMemoryStockRepository } from '../infrastructure/persistence/in-memory/in-memory-stock.repository';
import { InMemoryMovimientoStockRepository } from '../infrastructure/persistence/in-memory/in-memory-movimiento-stock.repository';
import { CostoDelProductoPort } from './ports/costo-del-producto.port';
import { RegistrarEntradaStockUseCase } from './registrar-entrada-stock.use-case';
import { SucursalContext } from '@shared/infrastructure/sucursal-context';

const HARINA = 'harina-1';

/**
 * Un catálogo de mentira que hace la MISMA cuenta que el de verdad
 * (`Producto.ponderarCostoPorCompra`), para poder mirar con qué números lo
 * llaman: el promedio ponderado sale de un saldo previo y de un costo actual, y
 * todo el hallazgo es que esos dos pueden ser de épocas distintas.
 */
class CatalogoDeMentira implements CostoDelProductoPort {
  costo: number | null;
  readonly llamadas: Array<{ saldoPrevio: number; unidadesIngresadas: number; netoPagado: number }> = [];
  private readonly marcas = new Set<string>();

  constructor(costoInicial: number | null) {
    this.costo = costoInicial;
  }

  async loActualizaLaCompra(): Promise<boolean> {
    return true;
  }

  corregirPorNotaDeCredito(): Promise<void> {
    return Promise.resolve();
  }

  async ponderarPorCompra(input: {
    productoId: string;
    saldoPrevio: number;
    unidadesIngresadas: number;
    netoPagado: number;
    referenciaId: string | null;
  }): Promise<void> {
    this.llamadas.push({
      saldoPrevio: input.saldoPrevio,
      unidadesIngresadas: input.unidadesIngresadas,
      netoPagado: input.netoPagado,
    });
    // La marca de idempotencia de la ponderación, igual que en el repositorio.
    if (input.referenciaId !== null) {
      if (this.marcas.has(input.referenciaId)) return;
      this.marcas.add(input.referenciaId);
    }
    const sePondera = this.costo !== null && input.saldoPrevio > 0;
    this.costo = sePondera
      ? Math.round(
          (input.saldoPrevio * (this.costo as number) + input.netoPagado) /
            (input.saldoPrevio + input.unidadesIngresadas),
        )
      : Math.round(input.netoPagado / input.unidadesIngresadas);
  }
}

/**
 * EL HALLAZGO (revisión adversaria del 25-08): el reintento TARDÍO de una
 * entrada ponderaba con el saldo previo HISTÓRICO del movimiento contra el
 * costo ACTUAL. Dos épocas en la misma fórmula: no es doble aplicación (la
 * marca lo impide), es una cuenta con pesos de otro momento.
 */
describe('RegistrarEntradaStock · el reintento tardío no pondera con el saldo de otra época', () => {
  let stocks: InMemoryStockRepository;
  let movimientos: InMemoryMovimientoStockRepository;
  let catalogo: CatalogoDeMentira;

  const entradaCon = (costoInicial: number | null) => {
    catalogo = new CatalogoDeMentira(costoInicial);
    return new RegistrarEntradaStockUseCase(
      stocks,
      movimientos,
      new InMemoryEventPublisher(),
      undefined,
      catalogo,
    );
  };

  beforeEach(async () => {
    movimientos = new InMemoryMovimientoStockRepository();
    stocks = new InMemoryStockRepository(movimientos);
    await stocks.guardar(
      StockProducto.crear({ productoId: UniqueEntityId.desde(HARINA), cantidadInicial: 0 }),
    );
  });

  it('la escena de las dos épocas: E1 cae antes de ponderar, E2 corre entera, y el reintento de E1 cuenta las dos', async () => {
    const entrada = entradaCon(null);

    // 1. E1: 10 unidades a $100. Se simula la caída aplicando SOLO el
    //    movimiento (lo que quedaba commiteado cuando el proceso moría).
    await stocks.aplicarMovimientoAtomico(
      UniqueEntityId.desde(HARINA),
      'compra:e1:0',
      (stock) => stock.registrarEntrada(10, MotivoMovimiento.desdeCodigo('compra'), 'compra:e1:0'),
    );
    expect(catalogo.costo).toBeNull();

    // 2. E2: 10 a $200, entera. Su saldo previo (10) incluye las unidades de
    //    E1, que todavía no están valorizadas: el costo queda en $200.
    await entrada.execute({
      productoId: HARINA,
      cantidad: 10,
      motivo: 'compra',
      referenciaId: 'compra:e2:0',
      precioUnitarioNeto: 200,
    });
    expect(catalogo.costo).toBe(200);

    // 3. El buzón reentrega E1, tarde.
    const resultado = await entrada.execute({
      productoId: HARINA,
      cantidad: 10,
      motivo: 'compra',
      referenciaId: 'compra:e1:0',
      precioUnitarioNeto: 100,
    });

    expect(resultado).toBe('ya-estaba');
    // El saldo previo que se usa es el de AHORA menos lo de esta entrada
    // (20 − 10 = 10), no el histórico (0). Con el histórico, la cuenta decía
    // "no hay con qué promediar" y el costo quedaba en $100: las 10 unidades
    // de E2 desaparecían del divisor.
    expect(catalogo.llamadas.at(-1)).toEqual({
      saldoPrevio: 10,
      unidadesIngresadas: 10,
      netoPagado: 1000,
    });
    // (10 * 200 + 1000) / 20 = 150. Veinte unidades, mitad a $100 y mitad a
    // $200: eso es lo que de verdad se pagó.
    expect(catalogo.costo).toBe(150);
    // Y el stock no se sumó dos veces.
    expect((await stocks.buscarPorProducto(UniqueEntityId.desde(HARINA)))?.cantidad).toBe(20);
  });

  it('el reintento INMEDIATO sigue completando la ponderación como siempre', async () => {
    // Sin nada en el medio, el saldo de ahora y el del movimiento son el mismo
    // número: el camino que arregló el reintento perdido no cambia.
    const entrada = entradaCon(600);
    await stocks.aplicarMovimientoAtomico(
      UniqueEntityId.desde(HARINA),
      'compra:caida:0',
      (stock) => stock.registrarEntrada(10, MotivoMovimiento.desdeCodigo('compra'), 'compra:caida:0'),
    );

    const resultado = await entrada.execute({
      productoId: HARINA,
      cantidad: 10,
      motivo: 'compra',
      referenciaId: 'compra:caida:0',
      precioUnitarioNeto: 800,
    });

    expect(resultado).toBe('ya-estaba');
    // Saldo previo 0 (la ficha arrancó vacía): la primera compra fija el costo.
    expect(catalogo.costo).toBe(800);
    expect(catalogo.llamadas.at(-1)?.saldoPrevio).toBe(0);
  });

  it('la entrada nueva pondera con el saldo que dejó su propio movimiento', async () => {
    const entrada = entradaCon(600);
    await entrada.execute({ productoId: HARINA, cantidad: 5, motivo: 'compra' });

    await entrada.execute({
      productoId: HARINA,
      cantidad: 10,
      motivo: 'compra',
      referenciaId: 'compra:normal:0',
      precioUnitarioNeto: 800,
    });

    expect(catalogo.llamadas.at(-1)).toEqual({
      saldoPrevio: 5,
      unidadesIngresadas: 10,
      netoPagado: 8000,
    });
    // (5 * 600 + 8000) / 15 = 733
    expect(catalogo.costo).toBe(733);
  });
});

/**
 * AUDITORÍA DEL 19-10: el costo es uno por negocio, pero la compra lo
 * promediaba con el saldo de UN local. Con 100 kilos en la bodega a $100 y la
 * sucursal en cero, 10 kilos a $200 que llegaban a la sucursal dejaban el
 * costo de los 110 kilos en $200.
 */
describe('RegistrarEntradaStock · el costo se promedia con todo el negocio', () => {
  const BODEGA = '0a000000-0000-4000-8000-00000000000b';
  const SUCURSAL = '0a000000-0000-4000-8000-00000000000c';

  it('la compra que llega a un local pondera contra lo que hay en los demás', async () => {
    const movimientos = new InMemoryMovimientoStockRepository();
    const stocks = new InMemoryStockRepository(movimientos);
    const catalogo = new CatalogoDeMentira(100);
    const entrada = new RegistrarEntradaStockUseCase(stocks, movimientos, new InMemoryEventPublisher(), undefined, catalogo);

    await SucursalContext.runEn(BODEGA, () =>
      stocks.guardar(StockProducto.crear({ productoId: UniqueEntityId.desde(HARINA), cantidadInicial: 100 })),
    );
    await SucursalContext.runEn(SUCURSAL, async () => {
      await stocks.guardar(StockProducto.crear({ productoId: UniqueEntityId.desde(HARINA), cantidadInicial: 0 }));
      await entrada.execute({
        productoId: HARINA,
        cantidad: 10,
        motivo: 'compra',
        referenciaId: 'compra:sucursal:0',
        precioUnitarioNeto: 200,
      });
    });

    expect(catalogo.llamadas.at(-1)?.saldoPrevio).toBe(100);
    // (100 * 100 + 10 * 200) / 110 = 109
    expect(catalogo.costo).toBe(109);
  });

  it('un local en negativo no resta: el faltante no es mercadería con la que promediar', async () => {
    const movimientos = new InMemoryMovimientoStockRepository();
    const stocks = new InMemoryStockRepository(movimientos);
    const catalogo = new CatalogoDeMentira(100);
    const entrada = new RegistrarEntradaStockUseCase(stocks, movimientos, new InMemoryEventPublisher(), undefined, catalogo);

    await SucursalContext.runEn(BODEGA, () =>
      stocks.guardar(StockProducto.crear({ productoId: UniqueEntityId.desde(HARINA), cantidadInicial: 20 })),
    );
    await SucursalContext.runEn(SUCURSAL, async () => {
      await stocks.guardar(
        StockProducto.desdePersistencia(
          { productoId: UniqueEntityId.desde(HARINA), cantidad: -5, stockMinimo: 0 },
          UniqueEntityId.desde('0a000000-0000-4000-8000-0000000000ff'),
        ),
      );
      await entrada.execute({ productoId: HARINA, cantidad: 10, motivo: 'compra', precioUnitarioNeto: 200 });
    });

    expect(catalogo.llamadas.at(-1)?.saldoPrevio).toBe(20);
  });
});
