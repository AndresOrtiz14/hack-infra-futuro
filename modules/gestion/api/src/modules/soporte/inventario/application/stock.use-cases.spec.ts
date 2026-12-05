import { InMemoryEventPublisher } from '@shared/infrastructure/in-memory-event-publisher';
import { InMemoryStockRepository } from '../infrastructure/persistence/in-memory/in-memory-stock.repository';
import { InMemoryMovimientoStockRepository } from '../infrastructure/persistence/in-memory/in-memory-movimiento-stock.repository';
import { StockInsuficienteException } from '../inventario.exceptions';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { AbrirStockProductoUseCase } from './abrir-stock-producto.use-case';
import { RegistrarEntradaStockUseCase } from './registrar-entrada-stock.use-case';
import { RegistrarSalidaStockUseCase } from './registrar-salida-stock.use-case';
import { RegistrarSalidasStockUseCase } from './registrar-salidas-stock.use-case';
import { AjustarStockUseCase } from './ajustar-stock.use-case';
import { ConsultarStockUseCase } from './consultar-stock.use-case';
import { ListarStockBajoMinimoUseCase } from './listar-stock-bajo-minimo.use-case';
import { ListarMovimientosProductoUseCase } from './listar-movimientos-producto.use-case';
import { ActualizarStockMinimoUseCase } from './actualizar-stock-minimo.use-case';
import { StockNoEncontradoException } from '../inventario.exceptions';
import { StockYaAbiertoException } from '../inventario.exceptions';
import { StockMinimoInvalidoException } from '../inventario.exceptions';

const PROD = 'prod-1';

describe('Inventory · casos de uso', () => {
  let stocks: InMemoryStockRepository;
  let movimientos: InMemoryMovimientoStockRepository;
  let publisher: InMemoryEventPublisher;

  beforeEach(() => {
    movimientos = new InMemoryMovimientoStockRepository();
    // El stock recibe el kardex, igual que en Postgres el saldo y su movimiento
    // se escriben en la misma transacción.
    stocks = new InMemoryStockRepository(movimientos);
    publisher = new InMemoryEventPublisher();
  });

  /** En estos tests ningún producto lo arma la cocina: todos llevan su propio stock. */
  const mercaderiaDeVerdad = { loArmaLaCocina: () => Promise.resolve(false), minimoParaAvisar: () => Promise.resolve(0) };

  const abrir = (cantidadInicial?: number, stockMinimo?: number) =>
    new AbrirStockProductoUseCase(stocks, movimientos, publisher, mercaderiaDeVerdad).execute({
      productoId: PROD,
      cantidadInicial,
      stockMinimo,
    });
  const entrada = () => new RegistrarEntradaStockUseCase(stocks, movimientos, publisher);
  const salida = () => new RegistrarSalidaStockUseCase(stocks, movimientos, publisher);
  const consultar = () => new ConsultarStockUseCase(stocks).execute({ productoId: PROD });

  describe('AbrirStockProducto', () => {
    it('abre con cantidad inicial como movimiento inicial', async () => {
      const out = await abrir(10);
      expect(out.cantidad).toBe(10);
      const movs = await new ListarMovimientosProductoUseCase(movimientos).execute({ productoId: PROD });
      expect(movs).toHaveLength(1);
      expect(movs[0].motivo).toBe('inicial');
    });

    it('no se abre dos veces para el mismo producto', async () => {
      await abrir();
      await expect(abrir()).rejects.toThrow(StockYaAbiertoException);
    });

    // Revisión del front del 15-09: "avisar cuando queden 12" en la ficha del
    // producto no llegaba a Stock, que nacía siempre en 0.
    it('sin mínimo explícito, la ficha nace con el mínimo del producto', async () => {
      const conMinimo = { loArmaLaCocina: () => Promise.resolve(false), minimoParaAvisar: () => Promise.resolve(12) };
      await new AbrirStockProductoUseCase(stocks, movimientos, publisher, conMinimo).execute({
        productoId: PROD,
        cantidadInicial: 3,
      });

      expect(await consultar()).toMatchObject({ stockMinimo: 12, bajoMinimo: true });
    });

    it('el mínimo explícito manda sobre el del producto', async () => {
      const conMinimo = { loArmaLaCocina: () => Promise.resolve(false), minimoParaAvisar: () => Promise.resolve(12) };
      await new AbrirStockProductoUseCase(stocks, movimientos, publisher, conMinimo).execute({
        productoId: PROD,
        stockMinimo: 4,
      });

      expect(await consultar()).toMatchObject({ stockMinimo: 4 });
    });
  });

  describe('Entrada / Salida', () => {
    it('entrada suma y publica stock.ajustado', async () => {
      await abrir(0);
      publisher.limpiar();
      await entrada().execute({ productoId: PROD, cantidad: 5, motivo: 'compra' });
      expect((await consultar())!.cantidad).toBe(5);
      expect(publisher.nombres).toContain('stock.ajustado');
    });

    it('salida descuenta y el dominio impide dejarlo negativo', async () => {
      await abrir(3);
      await salida().execute({ productoId: PROD, cantidad: 2, motivo: 'venta' });
      expect((await consultar())!.cantidad).toBe(1);
      await expect(
        salida().execute({ productoId: PROD, cantidad: 5, motivo: 'venta' }),
      ).rejects.toThrow(StockInsuficienteException);
    });

    it('lanza si no hay stock abierto', async () => {
      await expect(
        entrada().execute({ productoId: 'otro', cantidad: 1, motivo: 'compra' }),
      ).rejects.toThrow(StockNoEncontradoException);
    });

    it('RN-02: la salida manual (sin permitirNegativo) sigue rechazando dejar el stock negativo', async () => {
      await abrir(3);
      await expect(
        salida().execute({ productoId: PROD, cantidad: 5, motivo: 'venta' }),
      ).rejects.toThrow(StockInsuficienteException);
      expect((await consultar())!.cantidad).toBe(3);
    });

    it('RN-02: con permitirNegativo la venta descuenta igual y el stock queda negativo', async () => {
      await abrir(1);
      await salida().execute({
        productoId: PROD,
        cantidad: 5,
        motivo: 'venta',
        permitirNegativo: true,
      });
      expect((await consultar())!.cantidad).toBe(-4);
    });
  });

  describe('Idempotencia por referenciaId (reentrega del bus: camino rápido + outbox)', () => {
    it('entrada: la misma referenciaId aplicada dos veces solo suma una vez', async () => {
      await abrir(0);
      const referenciaId = 'compra:c1:0';
      await entrada().execute({ productoId: PROD, cantidad: 5, motivo: 'compra', referenciaId });
      await entrada().execute({ productoId: PROD, cantidad: 5, motivo: 'compra', referenciaId });
      expect((await consultar())!.cantidad).toBe(5);
      const movs = await new ListarMovimientosProductoUseCase(movimientos).execute({ productoId: PROD });
      expect(movs.filter((m) => m.referenciaId === referenciaId)).toHaveLength(1);
    });

    it('entrada: referenciaId distinta sí aplica dos veces', async () => {
      await abrir(0);
      await entrada().execute({ productoId: PROD, cantidad: 5, motivo: 'compra', referenciaId: 'compra:c1:0' });
      await entrada().execute({ productoId: PROD, cantidad: 5, motivo: 'compra', referenciaId: 'compra:c2:0' });
      expect((await consultar())!.cantidad).toBe(10);
    });

    it('entrada: sin referenciaId (uso manual HTTP) nunca es idempotente, como antes', async () => {
      await abrir(0);
      await entrada().execute({ productoId: PROD, cantidad: 5, motivo: 'compra' });
      await entrada().execute({ productoId: PROD, cantidad: 5, motivo: 'compra' });
      expect((await consultar())!.cantidad).toBe(10);
    });

    it('salida: la misma referenciaId aplicada dos veces solo descuenta una vez', async () => {
      await abrir(10);
      const referenciaId = 'venta:v1:1';
      const primera = await salida().execute({ productoId: PROD, cantidad: 4, motivo: 'venta', referenciaId });
      const segunda = await salida().execute({ productoId: PROD, cantidad: 4, motivo: 'venta', referenciaId });
      expect((await consultar())!.cantidad).toBe(6);
      // Y lo dice: la pantalla no puede anunciar "falló" ni "se descontó otra vez".
      expect([primera, segunda]).toEqual(['registrado', 'ya-estaba']);
    });

    it('RN-02: la doble entrega de una venta con permitirNegativo sigue siendo idempotente (no descuenta dos veces)', async () => {
      await abrir(1);
      const referenciaId = 'venta:v1:1';
      await salida().execute({
        productoId: PROD,
        cantidad: 5,
        motivo: 'venta',
        referenciaId,
        permitirNegativo: true,
      });
      await salida().execute({
        productoId: PROD,
        cantidad: 5,
        motivo: 'venta',
        referenciaId,
        permitirNegativo: true,
      });
      expect((await consultar())!.cantidad).toBe(-4);
    });
  });

  describe('AjustarStock', () => {
    it('ajusta a la cantidad contada', async () => {
      await abrir(10);
      await new AjustarStockUseCase(stocks, movimientos, publisher).execute({
        productoId: PROD,
        cantidadNueva: 8,
      });
      expect((await consultar())!.cantidad).toBe(8);
    });

    it('el mismo conteo con su referencia se aplica una vez y la segunda dice que ya estaba', async () => {
      await abrir(10);
      const ajustar = () =>
        new AjustarStockUseCase(stocks, movimientos, publisher).execute({
          productoId: PROD,
          cantidadNueva: 8,
          referenciaId: 'ajuste-manual:conteo-1',
        });
      // La segunda NO revienta con "no cambia nada": el conteo ya estaba aplicado.
      expect([await ajustar(), await ajustar()]).toEqual(['registrado', 'ya-estaba']);
      expect((await consultar())!.cantidad).toBe(8);
    });

    // Auditoría del 19-10: recontar y encontrar lo mismo salía como error rojo
    // ("no hay nada que corregir"). Contar y que calce es la mejor noticia del
    // día: se contesta "sin cambio" y no se anota nada.
    it('recontar el mismo número no es un error: contesta sin-cambio y no anota nada', async () => {
      await abrir(10);
      const antes = (await movimientos.listarPorProducto(UniqueEntityId.desde(PROD))).length;
      await expect(
        new AjustarStockUseCase(stocks, movimientos, publisher).execute({
          productoId: PROD,
          cantidadNueva: 10,
        }),
      ).resolves.toBe('sin-cambio');
      expect((await movimientos.listarPorProducto(UniqueEntityId.desde(PROD))).length).toBe(antes);
      expect((await consultar())!.cantidad).toBe(10);
    });
  });

  describe('stock bajo mínimo (P7)', () => {
    it('publica stock.bajo-detectado al cruzar el mínimo y lo lista', async () => {
      await abrir(10, 5);
      publisher.limpiar();
      await salida().execute({ productoId: PROD, cantidad: 6, motivo: 'venta' }); // 10 -> 4 <= 5
      expect(publisher.nombres).toContain('stock.bajo-detectado');
      const bajos = await new ListarStockBajoMinimoUseCase(stocks).execute();
      expect(bajos).toHaveLength(1);
      expect(bajos[0].bajoMinimo).toBe(true);
    });
  });

  it('ConsultarStock devuelve null si el producto no tiene stock', async () => {
    expect(await consultar()).toBeNull();
  });

  describe('ActualizarStockMinimo', () => {
    it('cambia el mínimo de una ficha ya abierta', async () => {
      await abrir(10, 0);
      const out = await new ActualizarStockMinimoUseCase(stocks, publisher).execute({
        productoId: PROD,
        stockMinimo: 3,
      });
      expect(out.stockMinimo).toBe(3);
      expect((await consultar())!.stockMinimo).toBe(3);
    });

    it('lanza si no hay stock abierto para el producto', async () => {
      await expect(
        new ActualizarStockMinimoUseCase(stocks, publisher).execute({ productoId: 'otro', stockMinimo: 1 }),
      ).rejects.toThrow(StockNoEncontradoException);
    });

    it('rechaza un mínimo negativo o no finito', async () => {
      await abrir(10, 0);
      await expect(
        new ActualizarStockMinimoUseCase(stocks, publisher).execute({ productoId: PROD, stockMinimo: -1 }),
      ).rejects.toThrow(StockMinimoInvalidoException);
    });

    it('subir el mínimo por sobre el stock actual cruza la alerta y publica stock.bajo-detectado', async () => {
      await abrir(4, 0); // sin alerta (mínimo 0)
      publisher.limpiar();
      const out = await new ActualizarStockMinimoUseCase(stocks, publisher).execute({
        productoId: PROD,
        stockMinimo: 5,
      });
      expect(out.bajoMinimo).toBe(true);
      expect(publisher.nombres).toContain('stock.bajo-detectado');
    });

    it('bajar el mínimo sin cruzar la alerta no publica nada', async () => {
      await abrir(10, 5); // 10 > 5: no está bajo mínimo
      publisher.limpiar();
      const out = await new ActualizarStockMinimoUseCase(stocks, publisher).execute({
        productoId: PROD,
        stockMinimo: 2,
      });
      expect(out.bajoMinimo).toBe(false);
      expect(publisher.nombres).not.toContain('stock.bajo-detectado');
    });
  });

  describe('RegistrarSalidasStock (el lote de la receta: todo o nada)', () => {
    const abrirOtro = (productoId: string, cantidadInicial: number) =>
      new AbrirStockProductoUseCase(stocks, movimientos, publisher, mercaderiaDeVerdad).execute({
        productoId,
        cantidadInicial,
      });
    const lote = () => new RegistrarSalidasStockUseCase(stocks, publisher);
    const consultarDe = (productoId: string) =>
      new ConsultarStockUseCase(stocks).execute({ productoId });

    it('descuenta todos los renglones del lote', async () => {
      await abrir(10);
      await abrirOtro('prod-2', 8);
      const out = await lote().execute({
        salidas: [
          { productoId: PROD, cantidad: 2, referenciaId: 'receta:l1:prod-1' },
          { productoId: 'prod-2', cantidad: 3, referenciaId: 'receta:l1:prod-2' },
        ],
        motivo: 'receta',
        permitirNegativo: true,
      });
      expect(out).toEqual({ aplicados: 2, yaAplicados: 0, sinFicha: [] });
      expect((await consultar())!.cantidad).toBe(8);
      expect((await consultarDe('prod-2'))!.cantidad).toBe(5);
    });

    it('todo o nada: si un renglón revienta (cantidad 0), NINGÚN insumo queda descontado', async () => {
      await abrir(10);
      await abrirOtro('prod-2', 8);
      await expect(
        lote().execute({
          salidas: [
            { productoId: PROD, cantidad: 2, referenciaId: 'receta:l2:prod-1' },
            // La pizca que explotó a 0,000: el dominio la rechaza, y el lote
            // entero tiene que revertirse — el fallo parcial es justo lo que
            // dejaba al depósito mintiendo plato por plato.
            { productoId: 'prod-2', cantidad: 0, referenciaId: 'receta:l2:prod-2' },
          ],
          motivo: 'receta',
          permitirNegativo: true,
        }),
      ).rejects.toThrow();
      expect((await consultar())!.cantidad).toBe(10);
      expect((await consultarDe('prod-2'))!.cantidad).toBe(8);
      // Y el reintento del lote corregido entra completo: nada quedó marcado.
      const out = await lote().execute({
        salidas: [{ productoId: PROD, cantidad: 2, referenciaId: 'receta:l2:prod-1' }],
        motivo: 'receta',
        permitirNegativo: true,
      });
      expect(out.aplicados).toBe(1);
    });

    it('el producto sin ficha se informa y EL RESTO entra igual', async () => {
      await abrir(10);
      const out = await lote().execute({
        salidas: [
          { productoId: PROD, cantidad: 2, referenciaId: 'receta:l3:prod-1' },
          { productoId: 'sin-ficha', cantidad: 1, referenciaId: 'receta:l3:sin-ficha' },
        ],
        motivo: 'receta',
        permitirNegativo: true,
      });
      expect(out.aplicados).toBe(1);
      expect(out.sinFicha).toEqual(['sin-ficha']);
      expect((await consultar())!.cantidad).toBe(8);
    });

    it('la reentrega del mismo lote no descuenta de nuevo: informa yaAplicados', async () => {
      await abrir(10);
      const salidas = [{ productoId: PROD, cantidad: 2, referenciaId: 'receta:l4:prod-1' }];
      await lote().execute({ salidas, motivo: 'receta', permitirNegativo: true });
      const out = await lote().execute({ salidas, motivo: 'receta', permitirNegativo: true });
      expect(out).toEqual({ aplicados: 0, yaAplicados: 1, sinFicha: [] });
      expect((await consultar())!.cantidad).toBe(8);
    });
  });
});
