import { ProductoController } from './producto.controller';
import { ActualizarPrecioProductoDto } from './dto/actualizar-precio-producto.dto';
import { ActualizarCostoProductoDto } from './dto/actualizar-costo-producto.dto';
import { RenombrarProductoDto } from './dto/renombrar-producto.dto';

// Stub genérico: alcanza con un `execute` espiable, no hace falta instanciar
// los casos de uso reales (no hay lógica de dominio que testear acá, solo la
// traducción HTTP -> caso de uso que hace el controller).
const stubUseCase = () => ({ execute: jest.fn() });

describe('ProductoController', () => {
  const construirController = () => {
    const crear = stubUseCase();
    const importar = stubUseCase();
    const listar = stubUseCase();
    const actualizarPrecio = stubUseCase();
    const actualizarCosto = stubUseCase();
    const activar = stubUseCase();
    const desactivar = stubUseCase();
    const renombrar = stubUseCase();
    const actualizar = stubUseCase();
    const repreciar = stubUseCase();
    const preciosDelDia = { listar: jest.fn() };
    const listarPagina = stubUseCase();
    const ver = stubUseCase();
    const historialDeCostos = { delProducto: jest.fn().mockResolvedValue([{ fecha: '2026-11-25T12:00:00.000Z', antes: 800, despues: 850 }]) };
    const controller = new ProductoController(
      crear as any,
      importar as any,
      listar as any,
      actualizarPrecio as any,
      actualizarCosto as any,
      activar as any,
      desactivar as any,
      renombrar as any,
      actualizar as any,
      repreciar as any,
      preciosDelDia as any,
      stubUseCase() as any,
      stubUseCase() as any,
      stubUseCase() as any,
      stubUseCase() as any,
      stubUseCase() as any,
      stubUseCase() as any,
      stubUseCase() as any,
      stubUseCase() as never,
      stubUseCase() as never,
      stubUseCase() as never,
      listarPagina as never,
      stubUseCase() as never,
      ver as never,
      historialDeCostos as never,
    );
    return { controller, crear, listar, actualizarPrecio, actualizarCosto, activar, desactivar, renombrar, actualizar, listarPagina, ver, historialDeCostos };
  };

  // Lo mismo que `GET /productos` (ver `quien-ve-el-costo.ts`): la lista de a
  // una página y la ficha suelta no pueden ser la puerta de atrás del costo.
  describe('el historial de costos de la ficha (#115)', () => {
    it('quien ve el costo ve de dónde salió', async () => {
      const { controller, historialDeCostos } = construirController();

      const cambios = await controller.historialDeCostosDelProducto('p1', undefined, { user: { esAdmin: false, modulos: ['inventario'] } });

      expect(cambios).toHaveLength(1);
      expect(historialDeCostos.delProducto).toHaveBeenCalledWith('p1', undefined);
    });

    it('quien no puede ver el costo recibe la lista vacía, sin preguntarle a la base', async () => {
      const { controller, historialDeCostos } = construirController();

      const cambios = await controller.historialDeCostosDelProducto('p1', '10', { user: { esAdmin: false, modulos: ['ventas'] } });

      expect(cambios).toEqual([]);
      expect(historialDeCostos.delProducto).not.toHaveBeenCalled();
    });
  });

  describe('el costo en la página y en la ficha suelta', () => {
    const cajero = { user: { esAdmin: false, modulos: ['ventas'] } };
    const deStock = { user: { esAdmin: false, modulos: ['inventario'] } };

    it('al que no ve el costo, la página le llega sin él y con los mismos números', async () => {
      const { controller, listarPagina } = construirController();
      listarPagina.execute.mockResolvedValue({
        productos: [{ id: 'p1', costo: 700 }],
        pagina: 1,
        porPagina: 50,
        paginas: 1,
        total: 1,
        activos: 1,
        inactivos: 0,
      });

      const respuesta = await controller.paginaDeProductos({ buscar: 'leche' }, cajero);

      // Sin el costo tampoco puede ordenar ni filtrar por él.
      expect(listarPagina.execute).toHaveBeenCalledWith({ buscar: 'leche', veElCosto: false });
      expect(respuesta).toEqual({
        productos: [{ id: 'p1', costo: null }],
        pagina: 1,
        porPagina: 50,
        paginas: 1,
        total: 1,
        activos: 1,
        inactivos: 0,
      });
    });

    it('al de Stock la página le llega con el costo', async () => {
      const { controller, listarPagina } = construirController();
      listarPagina.execute.mockResolvedValue({ productos: [{ id: 'p1', costo: 700 }] });

      const respuesta = await controller.paginaDeProductos({}, deStock);

      expect(respuesta.productos).toEqual([{ id: 'p1', costo: 700 }]);
    });

    it('la ficha suelta tampoco le trae el costo al que no lo ve', async () => {
      const { controller, ver } = construirController();
      ver.execute.mockResolvedValue({ id: 'p1', costo: 700 });

      expect(await controller.verProducto('p1', cajero)).toEqual({ id: 'p1', costo: null });
      expect(await controller.verProducto('p1', deStock)).toEqual({ id: 'p1', costo: 700 });
      expect(ver.execute).toHaveBeenCalledWith('p1');
    });
  });

  describe('actualizarPrecioProducto', () => {
    it('traduce el id de @Param y el precio (number) del DTO al input del caso de uso', async () => {
      const { controller, actualizarPrecio } = construirController();
      const dto: ActualizarPrecioProductoDto = { precio: 2590 };

      await controller.actualizarPrecioProducto('prod-1', dto);

      expect(actualizarPrecio.execute).toHaveBeenCalledWith({ id: 'prod-1', precio: 2590 });
    });
  });

  describe('actualizarCostoProducto', () => {
    it('pasa el costo numérico tal cual cuando viene en el DTO', async () => {
      const { controller, actualizarCosto } = construirController();
      const dto: ActualizarCostoProductoDto = { costo: 1200 };

      await controller.actualizarCostoProducto('prod-1', dto);

      expect(actualizarCosto.execute).toHaveBeenCalledWith({ id: 'prod-1', costo: 1200 });
    });

    it('traduce costo ausente en el DTO a null (deja el costo sin definir)', async () => {
      const { controller, actualizarCosto } = construirController();
      const dto: ActualizarCostoProductoDto = {};

      await controller.actualizarCostoProducto('prod-1', dto);

      expect(actualizarCosto.execute).toHaveBeenCalledWith({ id: 'prod-1', costo: null });
    });
  });

  describe('activarProducto', () => {
    it('traduce el id de @Param al input del caso de uso', async () => {
      const { controller, activar } = construirController();

      await controller.activarProducto('prod-1');

      expect(activar.execute).toHaveBeenCalledWith({ id: 'prod-1' });
    });
  });

  describe('desactivarProducto', () => {
    it('traduce el id de @Param al input del caso de uso', async () => {
      const { controller, desactivar } = construirController();

      await controller.desactivarProducto('prod-1');

      expect(desactivar.execute).toHaveBeenCalledWith({ id: 'prod-1' });
    });
  });

  describe('renombrarProducto', () => {
    it('traduce el id de @Param y nuevoNombre del DTO al input del caso de uso', async () => {
      const { controller, renombrar } = construirController();
      const dto: RenombrarProductoDto = { nuevoNombre: 'Cerveza Cristal 1L retornable' };

      await controller.renombrarProducto('prod-1', dto);

      expect(renombrar.execute).toHaveBeenCalledWith({ id: 'prod-1', nuevoNombre: 'Cerveza Cristal 1L retornable' });
    });
  });
});
