import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { InMemoryEventPublisher } from '@shared/infrastructure/in-memory-event-publisher';
import { InMemoryProductoRepository } from '../../infrastructure/persistence/in-memory/in-memory-producto.repository';
import { ProductoYaInactivoException } from '../../catalogo.exceptions';
import { CrearProductoUseCase } from './crear-producto.use-case';
import { ActualizarPrecioProductoUseCase } from './actualizar-precio-producto.use-case';
import { RenombrarProductoUseCase } from './renombrar-producto.use-case';
import { DesactivarProductoUseCase } from './desactivar-producto.use-case';
import { ActivarProductoUseCase } from './activar-producto.use-case';
import { ListarProductosActivosUseCase } from './listar-productos-activos.use-case';
import { ProductoNoEncontradoException } from '../../catalogo.exceptions';
import { CodigoProductoDuplicadoException } from '../../catalogo.exceptions';
import { PrecioFueraDeRangoException } from '../../catalogo.exceptions';
import { ActualizarProductoUseCase } from './actualizar-producto.use-case';
import { PRECIO_EN_CERO, RepreciarProductosUseCase } from './repreciar-productos.use-case';

describe('Producto · casos de uso', () => {
  let repo: InMemoryProductoRepository;
  let publisher: InMemoryEventPublisher;

  beforeEach(() => {
    repo = new InMemoryProductoRepository();
    publisher = new InMemoryEventPublisher();
  });

  const crear = (over: Partial<Parameters<CrearProductoUseCase['execute']>[0]> = {}) =>
    new CrearProductoUseCase(repo, publisher).execute({
      nombre: 'Harina 25kg',
      precio: 1000,
      tasaIva: '19',
      ...over,
    });

  describe('CrearProducto', () => {
    it('crea el producto y publica producto.creado', async () => {
      const { id } = await crear({ codigo: 'HAR-25' });
      expect(publisher.nombres).toEqual(['producto.creado']);
      expect(await repo.buscarPorId(UniqueEntityId.desde(id))).not.toBeNull();
    });

    it('RN-03: rechaza código duplicado', async () => {
      await crear({ codigo: 'HAR-25' });
      await expect(crear({ nombre: 'Otra', codigo: 'har-25' })).rejects.toThrow(
        CodigoProductoDuplicadoException,
      );
    });
  });

  describe('ActualizarPrecioProducto', () => {
    it('publica producto.precio-actualizado cuando el precio cambia', async () => {
      const { id } = await crear();
      publisher.limpiar();
      await new ActualizarPrecioProductoUseCase(repo, publisher).execute({ id, precio: 1200 });
      expect(publisher.nombres).toEqual(['producto.precio-actualizado']);
    });

    it('no publica evento si el precio no cambia', async () => {
      const { id } = await crear();
      publisher.limpiar();
      await new ActualizarPrecioProductoUseCase(repo, publisher).execute({ id, precio: 1000 });
      expect(publisher.nombres).toEqual([]);
    });

    it('lanza si el producto no existe', async () => {
      await expect(
        new ActualizarPrecioProductoUseCase(repo, publisher).execute({ id: 'no-existe', precio: 1 }),
      ).rejects.toThrow(ProductoNoEncontradoException);
    });
  });

  describe('Precio fuera de rango (auditoría del 03-11-2026)', () => {
    it('el cambio rápido a más de 3 veces el precio no se guarda sin confirmar, y dice los dos números', async () => {
      const { id } = await crear({ precio: 22_900 });
      const cambio = new ActualizarPrecioProductoUseCase(repo, publisher);
      const error = await cambio.execute({ id, precio: 229_002_290 }).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(PrecioFueraDeRangoException);
      expect((error as PrecioFueraDeRangoException).datosParaLaPantalla).toEqual({
        precioNuevo: 229_002_290,
        precioAnterior: 22_900,
        costo: null,
        motivo: 'mucho-mas-que-antes',
      });
      expect((error as Error).message).toBe('¿$229.002.290? Antes era $22.900. Revisa el precio; si está bien, confírmalo.');
      expect((await repo.buscarPorId(UniqueEntityId.desde(id)))?.precio.pesos).toBe(22_900);
    });

    it('confirmado, se guarda', async () => {
      const { id } = await crear({ precio: 22_900 });
      await new ActualizarPrecioProductoUseCase(repo, publisher).execute({ id, precio: 229_002_290, confirmarPrecio: true });
      expect((await repo.buscarPorId(UniqueEntityId.desde(id)))?.precio.pesos).toBe(229_002_290);
    });

    it('crear con un margen de más de 300 % pregunta; confirmado, crea', async () => {
      await expect(crear({ nombre: 'Pan amasado', precio: 22_900, costo: 1_500 })).rejects.toThrow(PrecioFueraDeRangoException);
      await expect(crear({ nombre: 'Pan amasado', precio: 22_900, costo: 1_500, confirmarPrecio: true })).resolves.toHaveProperty('id');
    });

    it('corregir la ficha mide el margen contra el costo que llega en la misma llamada', async () => {
      const { id } = await crear({ precio: 2_290, costo: 1_500 });
      const corregir = new ActualizarProductoUseCase(repo, publisher);
      // Sube el precio dentro de 3 veces, pero el costo nuevo deja más de 300 %.
      await expect(corregir.execute({ id, precio: 6_000, costo: 900 })).rejects.toThrow(PrecioFueraDeRangoException);
      // Sin tocar el precio, no pregunta nada.
      await expect(corregir.execute({ id, nombre: 'Pan amasado' })).resolves.toBeUndefined();
    });

    it('Cambiar precios (varios de una vez) sigue guardando como antes', async () => {
      const { id } = await crear({ precio: 1_000 });
      const resultado = await new RepreciarProductosUseCase(repo, publisher).execute([{ productoId: id, precio: 9_000 }]);
      expect(JSON.stringify(resultado)).not.toContain('confírmalo');
      expect((await repo.buscarPorId(UniqueEntityId.desde(id)))?.precio.pesos).toBe(9_000);
    });

    // Auditorías del 12-11-2026 (S21 y S29): la Coca-Cola quedó en $0 sin una pregunta.
    it('Cambiar precios no deja un precio en $0: lo informa y guarda los demás', async () => {
      const coca = await crear({ nombre: 'Coca-Cola', precio: 1_990, costo: 1_000 });
      const pan = await crear({ nombre: 'Pan', precio: 2_290 });

      const resultado = await new RepreciarProductosUseCase(repo, publisher).execute([
        { productoId: coca.id, precio: 0, costo: 1_100 },
        { productoId: pan.id, precio: 2_390 },
      ]);

      expect(resultado).toEqual({ actualizados: 1, fallidos: [{ productoId: coca.id, motivo: PRECIO_EN_CERO }] });
      const fichaDeLaCoca = await repo.buscarPorId(UniqueEntityId.desde(coca.id));
      expect(fichaDeLaCoca?.precio.pesos).toBe(1_990);
      // Nada de ese producto se guardó: tampoco el costo que venía con el precio en cero.
      expect(fichaDeLaCoca?.costo?.pesos).toBe(1_000);
      expect((await repo.buscarPorId(UniqueEntityId.desde(pan.id)))?.precio.pesos).toBe(2_390);
    });
  });

  describe('Renombrar / Desactivar / Activar', () => {
    it('renombra y alterna activo/inactivo', async () => {
      const { id } = await crear();
      await new RenombrarProductoUseCase(repo).execute({ id, nuevoNombre: 'Harina Premium' });
      await new DesactivarProductoUseCase(repo).execute({ id });
      expect((await repo.buscarPorId(UniqueEntityId.desde(id)))?.activo).toBe(false);
      await new ActivarProductoUseCase(repo).execute({ id });
      expect((await repo.buscarPorId(UniqueEntityId.desde(id)))?.nombre).toBe('Harina Premium');
    });

    it('desactivar dos veces lanza (dominio)', async () => {
      const { id } = await crear();
      const uc = new DesactivarProductoUseCase(repo);
      await uc.execute({ id });
      await expect(uc.execute({ id })).rejects.toThrow(ProductoYaInactivoException);
    });
  });

  describe('ListarProductosActivos', () => {
    it('devuelve solo activos como DTO', async () => {
      const a = await crear({ nombre: 'Activo', codigo: 'A1' });
      const b = await crear({ nombre: 'Inactivo', codigo: 'B1' });
      await new DesactivarProductoUseCase(repo).execute({ id: b.id });
      const lista = await new ListarProductosActivosUseCase(repo).execute();
      expect(lista).toHaveLength(1);
      expect(lista[0]).toMatchObject({ id: a.id, nombre: 'Activo', codigo: 'A1', precio: 1000 });
    });
  });
});
