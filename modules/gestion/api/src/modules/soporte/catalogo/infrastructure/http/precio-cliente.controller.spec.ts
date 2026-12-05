import { GUARDS_METADATA } from '@nestjs/common/constants';
import { AdminGuard } from '@modules/identidad/infrastructure/nest/guards/admin.guard';
import { AUDITAR_KEY, type OpcionesDeAuditar } from '@modules/identidad/infrastructure/nest/auditoria/auditar.decorator';
import { PrecioClienteController } from './precio-cliente.controller';
import { FijarPrecioClienteDto } from './dto/fijar-precio-cliente.dto';

// Stub genérico: alcanza con un `execute` espiable, no hace falta instanciar
// los casos de uso reales (no hay lógica de dominio que testear acá, solo la
// traducción HTTP -> caso de uso que hace el controller).
const stubUseCase = () => ({ execute: jest.fn() });

describe('PrecioClienteController', () => {
  const construirController = () => {
    const fijar = stubUseCase();
    const quitar = stubUseCase();
    const resolver = stubUseCase();
    const controller = new PrecioClienteController(fijar as any, quitar as any, resolver as any,
    { execute: jest.fn() } as any,
  );
    return { controller, fijar, quitar, resolver };
  };

  describe('fijarPrecio', () => {
    it('pasa productoId, clienteId y precio del DTO tal cual al caso de uso', async () => {
      const { controller, fijar } = construirController();
      const dto: FijarPrecioClienteDto = { productoId: 'prod-1', clienteId: 'cli-1', precio: 2200 };

      await controller.fijarPrecio(dto);

      expect(fijar.execute).toHaveBeenCalledWith({ productoId: 'prod-1', clienteId: 'cli-1', precio: 2200 });
    });
  });

  describe('quitarPrecio', () => {
    it('traduce los query params productoId y clienteId al input del caso de uso', async () => {
      const { controller, quitar } = construirController();

      await controller.quitarPrecio('prod-1', 'cli-1');

      expect(quitar.execute).toHaveBeenCalledWith({ productoId: 'prod-1', clienteId: 'cli-1' });
    });
  });

  describe('resolverPrecio', () => {
    it('traduce productoId y clienteId de la query al input del caso de uso', async () => {
      const { controller, resolver } = construirController();
      resolver.execute.mockResolvedValue({ productoId: 'prod-1', precio: 2200, especial: true });

      const resultado = await controller.resolverPrecio('prod-1', 'cli-1');

      expect(resolver.execute).toHaveBeenCalledWith({
        productoId: 'prod-1',
        clienteId: 'cli-1',
        cantidad: null,
      });
      expect(resultado).toEqual({ productoId: 'prod-1', precio: 2200, especial: true });
    });

    it('traduce clienteId ausente en la query a null (resuelve el precio de lista)', async () => {
      const { controller, resolver } = construirController();
      resolver.execute.mockResolvedValue({ productoId: 'prod-1', precio: 2490, especial: false });

      await controller.resolverPrecio('prod-1');

      expect(resolver.execute).toHaveBeenCalledWith({
        productoId: 'prod-1',
        clienteId: null,
        cantidad: null,
      });
    });

    // LA CANTIDAD ES LO QUE DECIDE EL ESCALÓN MAYORISTA: sin pasarla, la bodega
    // cotizaría siempre al precio de lista.
    it('pasa la cantidad al caso de uso, que es lo que elige el escalón', async () => {
      const { controller, resolver } = construirController();
      resolver.execute.mockResolvedValue({ productoId: 'prod-1', precio: 1050, especial: false });

      await controller.resolverPrecio('prod-1', undefined, '24');

      expect(resolver.execute).toHaveBeenCalledWith({
        productoId: 'prod-1',
        clienteId: null,
        cantidad: 24,
      });
    });
  });
});

/**
 * EL PRECIO ESPECIAL LO PONE UN ADMINISTRADOR (auditoría del 12-11-2026). Con
 * el permiso de Ventas, un cajero le pactaba $1 a un conocido y el tope de
 * descuento dejaba de mirar, sin que quedara quién lo había pactado.
 */
describe('PrecioClienteController · quién pone el precio especial', () => {
  const metodo = (nombre: keyof PrecioClienteController) =>
    Object.getOwnPropertyDescriptor(PrecioClienteController.prototype, nombre)?.value as object;
  const guardias = (nombre: keyof PrecioClienteController) =>
    (Reflect.getMetadata(GUARDS_METADATA, metodo(nombre)) as unknown[] | undefined) ?? [];
  const auditoria = (nombre: keyof PrecioClienteController) =>
    Reflect.getMetadata(AUDITAR_KEY, metodo(nombre)) as OpcionesDeAuditar | undefined;

  it('fijar y quitar piden ser administrador y quedan en la bitácora', () => {
    for (const nombre of ['fijarPrecio', 'quitarPrecio'] as const) {
      expect(guardias(nombre)).toContain(AdminGuard);
      expect(auditoria(nombre)?.entidad).toBe('producto');
    }
    expect(auditoria('fijarPrecio')?.que).toBe('precio-cliente.fijado');
    expect(auditoria('quitarPrecio')?.que).toBe('precio-cliente.quitado');
  });

  it('verlos y resolverlos sigue abierto para el que vende: los necesita para cobrar', () => {
    expect(guardias('listarPrecios')).not.toContain(AdminGuard);
    expect(guardias('resolverPrecio')).not.toContain(AdminGuard);
  });
});
