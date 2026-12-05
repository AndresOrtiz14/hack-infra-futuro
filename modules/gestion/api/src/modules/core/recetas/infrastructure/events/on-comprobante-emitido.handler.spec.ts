import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { DomainEventBus } from '@shared/infrastructure/nest/domain-event-bus';
import { ExplotarRecetaService } from '../../application/explotar-receta.service';
import { RecetaRepository } from '../../domain/repositories/receta.repository';
import { AlcanceDelNegocio, AlcanceDelNegocioPort } from '@modules/identidad/application/ports/alcance-del-negocio.port';
import { OnComprobanteEmitidoHandler } from './on-comprobante-emitido.handler';

const SANDWICH = '0b6c1c3e-1111-4000-8000-000000000001';
const BEBIDA = '0b6c1c3e-1111-4000-8000-000000000002';
const QUESO = '0b6c1c3e-1111-4000-8000-000000000003';

describe('OnComprobanteEmitidoHandler (recetas): al vender solo se mira lo que tiene receta', () => {
  let bus: { subscribe: jest.Mock<void, [string, (e: unknown) => Promise<void>]> };
  let explotar: { explotarAlVender: jest.Mock };
  let insumos: { descontar: jest.Mock };
  let platosConReceta: string[];

  function armar(): OnComprobanteEmitidoHandler {
    const recetas = {
      listarPlatosConReceta: jest.fn(() => Promise.resolve(platosConReceta.map((id) => UniqueEntityId.desde(id)))),
    } as unknown as RecetaRepository;
    const handler = new OnComprobanteEmitidoHandler(
      bus as unknown as DomainEventBus,
      explotar as unknown as ExplotarRecetaService,
      insumos,
      recetas,
    );
    handler.onModuleInit();
    return handler;
  }

  const vender = (lineas: Array<{ numeroLinea: number; cantidad: number; productoId: string | null }>) => {
    const [, manejar] = bus.subscribe.mock.calls.find(([nombre]) => nombre === 'comprobante.emitido')!;
    return manejar({
      eventName: 'comprobante.emitido',
      aggregateId: 'venta-1',
      occurredOn: new Date(),
      snapshot: { lineas },
    });
  };

  beforeEach(() => {
    bus = { subscribe: jest.fn<void, [string, (e: unknown) => Promise<void>]>() };
    explotar = { explotarAlVender: jest.fn().mockResolvedValue([{ insumoId: QUESO, cantidad: 0.05 }]) };
    insumos = { descontar: jest.fn().mockResolvedValue(undefined) };
    platosConReceta = [];
  });

  it('el negocio sin recetas no pregunta nada más: ni el catálogo ni el descuento', async () => {
    // Es el minimarket de producción: 785 productos y ninguna receta. Antes
    // cada renglón vendido leía el catálogo entero para nada.
    armar();
    await vender([
      { numeroLinea: 1, cantidad: 2, productoId: BEBIDA },
      { numeroLinea: 2, cantidad: 1, productoId: SANDWICH },
    ]);

    expect(explotar.explotarAlVender).not.toHaveBeenCalled();
    expect(insumos.descontar).not.toHaveBeenCalled();
  });

  it('con recetas, explota solo los renglones cuyo producto tiene una', async () => {
    platosConReceta = [SANDWICH];
    armar();
    await vender([
      { numeroLinea: 1, cantidad: 2, productoId: BEBIDA },
      { numeroLinea: 2, cantidad: 3, productoId: SANDWICH },
      { numeroLinea: 3, cantidad: 1, productoId: null },
    ]);

    expect(explotar.explotarAlVender).toHaveBeenCalledTimes(1);
    expect(explotar.explotarAlVender).toHaveBeenCalledWith(SANDWICH, 3);
    expect(insumos.descontar).toHaveBeenCalledWith([
      { insumoId: QUESO, cantidad: 0.05, referencia: `venta:venta-1:2:receta:${QUESO}` },
    ]);
  });
});

describe('OnComprobanteEmitidoHandler (recetas): con Recetas apagado no se descuentan insumos', () => {
  let bus: { subscribe: jest.Mock<void, [string, (e: unknown) => Promise<void>]> };
  let explotar: { explotarAlVender: jest.Mock };
  let insumos: { descontar: jest.Mock };

  function armar(alcance?: AlcanceDelNegocio | null): void {
    const puerto =
      alcance === undefined ? undefined : ({ alcanceDe: jest.fn().mockResolvedValue(alcance) } as unknown as AlcanceDelNegocioPort);
    new OnComprobanteEmitidoHandler(
      bus as unknown as DomainEventBus,
      explotar as unknown as ExplotarRecetaService,
      insumos,
      { listarPlatosConReceta: jest.fn().mockResolvedValue([UniqueEntityId.desde(SANDWICH)]) } as unknown as RecetaRepository,
      puerto,
    ).onModuleInit();
  }

  const venderUnSandwich = () => {
    const [, manejar] = bus.subscribe.mock.calls.find(([nombre]) => nombre === 'comprobante.emitido')!;
    return manejar({
      eventName: 'comprobante.emitido',
      aggregateId: 'venta-1',
      occurredOn: new Date(),
      snapshot: { lineas: [{ numeroLinea: 1, cantidad: 2, productoId: SANDWICH }] },
    });
  };

  beforeEach(() => {
    bus = { subscribe: jest.fn<void, [string, (e: unknown) => Promise<void>]>() };
    explotar = { explotarAlVender: jest.fn().mockResolvedValue([{ insumoId: QUESO, cantidad: 0.1 }]) };
    insumos = { descontar: jest.fn().mockResolvedValue(undefined) };
  });

  it('con el módulo apagado en Configuración, la venta no baja el queso del sandwich', async () => {
    armar({ plan: 'pyme', modulosActivos: ['ventas', 'inventario'] });
    await venderUnSandwich();

    expect(explotar.explotarAlVender).not.toHaveBeenCalled();
    expect(insumos.descontar).not.toHaveBeenCalled();
  });

  it('con el módulo encendido, descuenta como siempre', async () => {
    armar({ plan: 'pyme', modulosActivos: ['ventas', 'inventario', 'recetas'] });
    await venderUnSandwich();

    expect(insumos.descontar).toHaveBeenCalledWith([
      { insumoId: QUESO, cantidad: 0.1, referencia: `venta:venta-1:1:receta:${QUESO}` },
    ]);
  });

  it('si no se sabe qué tiene encendido el negocio, se descuenta: se decide como el candado', async () => {
    armar(null);
    await venderUnSandwich();

    expect(insumos.descontar).toHaveBeenCalledTimes(1);
  });
});
