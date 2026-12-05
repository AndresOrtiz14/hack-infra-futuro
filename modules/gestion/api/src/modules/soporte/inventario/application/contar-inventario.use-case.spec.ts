import { InMemoryEventPublisher } from '@shared/infrastructure/in-memory-event-publisher';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { InMemoryStockRepository } from '../infrastructure/persistence/in-memory/in-memory-stock.repository';
import { InMemoryMovimientoStockRepository } from '../infrastructure/persistence/in-memory/in-memory-movimiento-stock.repository';
import { AbrirStockProductoUseCase } from './abrir-stock-producto.use-case';
import { RegistrarSalidaStockUseCase } from './registrar-salida-stock.use-case';
import { RegistrarEntradaStockUseCase } from './registrar-entrada-stock.use-case';
import { AjustarStockUseCase } from './ajustar-stock.use-case';
import { ContarInventarioUseCase } from './contar-inventario.use-case';
import { MomentoDelConteoInvalidoException } from '../inventario.exceptions';

const COCA = '11111111-1111-4111-8111-111111111111';
const PAN = '22222222-2222-4222-8222-222222222222';
const SIN_FICHA = '33333333-3333-4333-8333-333333333333';

const A_LAS = (hora: string) => new Date(`2026-10-19T${hora}:00-03:00`);

describe('Contar inventario: lo contado vale para la hora en que se contó', () => {
  let stocks: InMemoryStockRepository;
  let movimientos: InMemoryMovimientoStockRepository;
  let publisher: InMemoryEventPublisher;

  beforeEach(() => {
    jest.useFakeTimers({ now: A_LAS('08:00') });
    movimientos = new InMemoryMovimientoStockRepository();
    stocks = new InMemoryStockRepository(movimientos);
    publisher = new InMemoryEventPublisher();
  });
  afterEach(() => jest.useRealTimers());

  const mercaderia = { loArmaLaCocina: () => Promise.resolve(false), minimoParaAvisar: () => Promise.resolve(0) };
  const abrir = (productoId: string, cantidadInicial: number) =>
    new AbrirStockProductoUseCase(stocks, movimientos, publisher, mercaderia).execute({ productoId, cantidadInicial });
  const vender = (productoId: string, cantidad: number) =>
    new RegistrarSalidaStockUseCase(stocks, movimientos, publisher).execute({ productoId, cantidad, motivo: 'venta' });
  const contar = () => new ContarInventarioUseCase(stocks, publisher);
  const saldo = async (productoId: string) =>
    (await stocks.buscarPorProducto(UniqueEntityId.desde(productoId)))?.cantidad;
  const kardexDe = (productoId: string) => movimientos.listarPorProducto(UniqueEntityId.desde(productoId));

  it('respeta lo vendido entre contar y guardar: contó 10 a las 9, vendió 3 a las 9:40, queda en 7', async () => {
    await abrir(COCA, 12);
    jest.setSystemTime(A_LAS('09:40'));
    await vender(COCA, 3);
    jest.setSystemTime(A_LAS('10:00'));

    const resultado = await contar().execute(
      { momento: A_LAS('09:00'), clave: 'toma-del-lunes', lineas: [{ productoId: COCA, contado: 10 }] },
      A_LAS('10:00'),
    );

    expect(resultado.lineas[0]).toMatchObject({
      estado: 'corregido',
      saldoAlMomento: 12,
      diferencia: -2,
      quedo: 7,
    });
    expect(await saldo(COCA)).toBe(7);
  });

  it('el reconteo de siempre, en el mismo caso, deja 10 y borra las 3 vendidas (por eso existe el conteo)', async () => {
    await abrir(COCA, 12);
    jest.setSystemTime(A_LAS('09:40'));
    await vender(COCA, 3);
    await new AjustarStockUseCase(stocks, movimientos, publisher).execute({ productoId: COCA, cantidadNueva: 10 });
    expect(await saldo(COCA)).toBe(10);
  });

  it('cada producto puede traer su propia hora: la Coca contada a las 9:30 no descuenta lo vendido a las 9:10', async () => {
    await abrir(COCA, 12);
    jest.setSystemTime(A_LAS('09:10'));
    await vender(COCA, 2);
    jest.setSystemTime(A_LAS('09:40'));
    await vender(COCA, 1);

    const resultado = await contar().execute(
      {
        momento: A_LAS('09:00'),
        clave: 'toma-del-lunes',
        lineas: [{ productoId: COCA, contado: 10, momento: A_LAS('09:30') }],
      },
      A_LAS('10:00'),
    );

    // A las 9:30 el sistema tenía 10 (12 menos 2): coincide, y la venta de las 9:40 se queda.
    expect(resultado.lineas[0]).toMatchObject({ estado: 'coincide', saldoAlMomento: 10, quedo: 9 });
  });

  it('lo que llegó después del conteo también se respeta', async () => {
    await abrir(COCA, 12);
    jest.setSystemTime(A_LAS('09:30'));
    await new RegistrarEntradaStockUseCase(stocks, movimientos, publisher).execute({
      productoId: COCA,
      cantidad: 24,
      motivo: 'compra',
    });

    const resultado = await contar().execute(
      { momento: A_LAS('09:00'), clave: 'toma-del-lunes', lineas: [{ productoId: COCA, contado: 11 }] },
      A_LAS('10:00'),
    );

    expect(resultado.lineas[0]).toMatchObject({ estado: 'corregido', diferencia: -1, quedo: 35 });
  });

  it('lo que coincide no es un error ni anota nada', async () => {
    await abrir(PAN, 30);
    const antes = (await kardexDe(PAN)).length;

    const resultado = await contar().execute(
      { momento: A_LAS('08:00'), clave: 'toma-del-lunes', lineas: [{ productoId: PAN, contado: 30 }] },
      A_LAS('08:30'),
    );

    expect(resultado.lineas[0].estado).toBe('coincide');
    expect(resultado.coinciden).toBe(1);
    expect(resultado.corregidos).toBe(0);
    expect((await kardexDe(PAN)).length).toBe(antes);
  });

  it('guarda varios a la vez y cada uno dice lo suyo, sin que uno malo frene a los demás', async () => {
    await abrir(COCA, 12);
    await abrir(PAN, 30);

    const resultado = await contar().execute(
      {
        momento: A_LAS('08:00'),
        clave: 'toma-del-lunes',
        lineas: [
          { productoId: COCA, contado: 15 },
          { productoId: SIN_FICHA, contado: 4 },
          { productoId: PAN, contado: 28.5 },
        ],
      },
      A_LAS('08:30'),
    );

    expect(resultado.lineas.map((l) => [l.productoId, l.estado, l.diferencia])).toEqual([
      [COCA, 'corregido', 3],
      [SIN_FICHA, 'sin-ficha', 0],
      [PAN, 'corregido', -1.5],
    ]);
    expect(resultado.corregidos).toBe(2);
  });

  it('el mismo conteo mandado dos veces no corrige dos veces', async () => {
    await abrir(COCA, 12);
    const toma = { momento: A_LAS('08:00'), clave: 'toma-del-lunes', lineas: [{ productoId: COCA, contado: 10 }] };

    await contar().execute(toma, A_LAS('08:30'));
    const otraVez = await contar().execute(toma, A_LAS('08:31'));

    expect(otraVez.lineas[0].estado).toBe('ya-estaba');
    expect(await saldo(COCA)).toBe(10);
  });

  it('el conteo queda en el historial con su propio motivo', async () => {
    await abrir(COCA, 12);
    jest.setSystemTime(A_LAS('08:30'));
    await contar().execute(
      { momento: A_LAS('08:00'), clave: 'toma-del-lunes', lineas: [{ productoId: COCA, contado: 10 }] },
      A_LAS('08:30'),
    );
    const kardex = await kardexDe(COCA);
    const ultimo = kardex[kardex.length - 1];
    expect(ultimo.motivo.codigo).toBe('conteo');
    expect(ultimo.cantidad).toBe(2);
    expect(ultimo.cantidadResultante).toBe(10);
  });

  /**
   * EL RELOJ DEL APARATO (revisión del 28-11-2026, #112). El PC del mostrador
   * va diez minutos atrasado: la Coca se contó a las 9:00 de verdad, pero el
   * aparato marcó 8:50, y la venta de las 8:55 (que ya no estaba en el
   * estante) se tomaba como posterior al conteo y se descontaba dos veces.
   */
  describe('la hora del conteo es la del servidor', () => {
    beforeEach(async () => {
      await abrir(COCA, 12);
      jest.setSystemTime(A_LAS('08:55'));
      await vender(COCA, 2);
      jest.setSystemTime(A_LAS('09:30'));
    });

    it('con el aparato diez minutos atrasado, lo vendido antes de contar no se descuenta dos veces', async () => {
      const resultado = await contar().execute(
        {
          momento: A_LAS('08:50'),
          clave: 'toma-con-el-pc-atrasado',
          lineas: [{ productoId: COCA, contado: 10, momento: A_LAS('08:50') }],
          relojDelAparato: A_LAS('09:20'),
        },
        A_LAS('09:30'),
      );

      expect(resultado.lineas[0]).toMatchObject({ estado: 'coincide', saldoAlMomento: 10 });
      expect(await saldo(COCA)).toBe(10);
    });

    it('sin la hora del aparato (pantallas de antes) las horas valen tal cual', async () => {
      await contar().execute(
        {
          momento: A_LAS('08:50'),
          clave: 'toma-de-antes',
          lineas: [{ productoId: COCA, contado: 10, momento: A_LAS('08:50') }],
        },
        A_LAS('09:30'),
      );

      expect(await saldo(COCA)).toBe(8);
    });
  });

  it('no acepta un conteo de hace más de una semana ni uno en el futuro', async () => {
    await abrir(COCA, 12);
    const lineas = [{ productoId: COCA, contado: 10 }];
    await expect(
      contar().execute({ momento: new Date('2026-10-01T09:00:00-03:00'), clave: 'toma-vieja', lineas }, A_LAS('10:00')),
    ).rejects.toThrow(MomentoDelConteoInvalidoException);
    await expect(
      contar().execute({ momento: A_LAS('12:00'), clave: 'toma-futura', lineas }, A_LAS('10:00')),
    ).rejects.toThrow(MomentoDelConteoInvalidoException);
  });

  // Re-auditoría del 19-10: la diferencia grande se le avisa al dueño.
  describe('la diferencia grande', () => {
    const catalogo = (costo: number | null) => ({
      datos: (ids: string[]) =>
        Promise.resolve(new Map(ids.map((id) => [id, { nombre: id === COCA ? 'Coca' : 'Pan', unidad: 'unidad', costo }]))),
    });

    it('con más de $20.000 a costo publica el aviso, con los productos y la plata', async () => {
      await abrir(COCA, 40);
      const resultado = await new ContarInventarioUseCase(stocks, publisher, catalogo(1000)).execute(
        { momento: A_LAS('08:00'), clave: 'toma-grande', lineas: [{ productoId: COCA, contado: 10 }] },
        A_LAS('08:00'),
      );

      expect(resultado.diferencia).toMatchObject({ plata: -30000, grande: true });
      const aviso = publisher.publicados.find((e) => e.eventName === 'stock.diferencia-grande');
      expect(aviso).toMatchObject({
        aggregateId: 'conteo:toma-grande',
        origen: 'conteo',
        plata: -30000,
        productos: [{ productoId: COCA, descripcion: 'Coca', diferencia: -30, plata: -30000 }],
      });
    });

    it('lo chico no avisa, pero igual dice la plata', async () => {
      await abrir(COCA, 40);
      const resultado = await new ContarInventarioUseCase(stocks, publisher, catalogo(100)).execute(
        { momento: A_LAS('08:00'), clave: 'toma-chica', lineas: [{ productoId: COCA, contado: 39 }] },
        A_LAS('08:00'),
      );

      expect(resultado.diferencia).toMatchObject({ plata: -100, grande: false });
      expect(publisher.nombres).not.toContain('stock.diferencia-grande');
    });

    it('el porcentaje se mide contra todo lo contado, también lo que calzó (revisión del 24-10)', async () => {
      // Faltan 3 Cocas de $2.000 ($6.000, el 30 % de las Cocas), pero se contó
      // también un pan que calzó con $100.000: es el 5 % de lo contado.
      await abrir(COCA, 10);
      await abrir(PAN, 50);
      const precios = {
        datos: (ids: string[]) =>
          Promise.resolve(
            new Map(ids.map((id) => [id, { nombre: id === COCA ? 'Coca' : 'Pan', unidad: 'unidad', costo: id === COCA ? 2000 : 2000 }])),
          ),
      };
      const resultado = await new ContarInventarioUseCase(stocks, publisher, precios).execute(
        {
          momento: A_LAS('08:00'),
          clave: 'toma-entera',
          lineas: [
            { productoId: COCA, contado: 7 },
            { productoId: PAN, contado: 50 },
          ],
        },
        A_LAS('08:00'),
      );

      expect(resultado.diferencia).toMatchObject({ plata: -6000, porcentaje: 5, grande: false });
      expect(publisher.nombres).not.toContain('stock.diferencia-grande');
    });

    it('el ajuste a mano con diferencia grande también avisa', async () => {
      await abrir(PAN, 30);
      const ajuste = await new AjustarStockUseCase(stocks, movimientos, publisher, catalogo(2000)).ajustarConDiferencia({
        productoId: PAN,
        cantidadNueva: 10,
        referenciaId: 'ajuste-1',
      });

      expect(ajuste).toMatchObject({ resultado: 'registrado', diferencia: -20, medida: { plata: -40000, grande: true } });
      expect(publisher.publicados.find((e) => e.eventName === 'stock.diferencia-grande')).toMatchObject({ origen: 'ajuste' });
    });
  });
});
