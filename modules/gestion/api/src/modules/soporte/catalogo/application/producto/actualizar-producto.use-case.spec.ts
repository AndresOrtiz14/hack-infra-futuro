import { InMemoryEventPublisher } from '@shared/infrastructure/in-memory-event-publisher';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { InMemoryProductoRepository } from '../../infrastructure/persistence/in-memory/in-memory-producto.repository';
import { CodigoProductoDuplicadoException } from '../../catalogo.exceptions';
import { ProductoNoEncontradoException } from '../../catalogo.exceptions';
import { CrearProductoUseCase } from './crear-producto.use-case';
import { ActualizarProductoUseCase } from './actualizar-producto.use-case';

/**
 * Corregir un producto mal cargado es de las cosas más frecuentes del día a
 * día: el IVA quedó afecto cuando el producto es exento, el lector leyó el
 * código del envase de al lado, el kilo se cargó como unidad. Antes nada de
 * eso se podía tocar sin borrar el producto y cargarlo de nuevo.
 */
describe('ActualizarProductoUseCase', () => {
  let productos: InMemoryProductoRepository;
  let publisher: InMemoryEventPublisher;
  let actualizar: ActualizarProductoUseCase;

  const crear = (input: Partial<Parameters<CrearProductoUseCase['execute']>[0]> = {}) =>
    new CrearProductoUseCase(productos, publisher).execute({
      nombre: 'Pan',
      precio: 1000,
      tasaIva: '19',
      ...input,
    });

  const leer = async (id: string) => {
    const p = await productos.buscarPorId(UniqueEntityId.desde(id));
    if (p === null) throw new Error('no encontrado');
    return p;
  };

  beforeEach(() => {
    productos = new InMemoryProductoRepository();
    publisher = new InMemoryEventPublisher();
    actualizar = new ActualizarProductoUseCase(productos, publisher);
  });

  it('corrige la tasa de IVA de un producto cargado como afecto', async () => {
    const { id } = await crear({ nombre: 'Revista', tasaIva: '19' });

    await actualizar.execute({ id, tasaIva: '0' });

    expect((await leer(id)).tasaIvaDefault.codigo).toBe('0');
  });

  it('le pone y le saca el impuesto a las bebidas, sin tocar lo demás', async () => {
    const { id } = await crear({ nombre: 'Pisco 35°', precio: 7990, codigoIla: '25' });

    await actualizar.execute({ id, codigoIla: '24' });
    expect((await leer(id)).codigoIla).toBe('24');

    await actualizar.execute({ id, precio: 8990 });
    expect((await leer(id)).codigoIla).toBe('24');

    await actualizar.execute({ id, codigoIla: null });
    expect((await leer(id)).codigoIla).toBeNull();
  });

  it('corrige el código de barras mal leído', async () => {
    const { id } = await crear({ codigo: '7801111111111' });

    await actualizar.execute({ id, codigo: '7802222222222' });

    expect((await leer(id)).codigo?.valor).toBe('7802222222222');
  });

  it('le saca el código a un producto que no debía tenerlo', async () => {
    const { id } = await crear({ codigo: '7801111111111' });

    await actualizar.execute({ id, codigo: null });

    expect((await leer(id)).codigo).toBeNull();
  });

  it('corrige la unidad: lo que se vende por kilo estaba cargado por unidad', async () => {
    const { id } = await crear({ nombre: 'Papa', unidad: 'un' });

    await actualizar.execute({ id, unidad: 'kg' });

    expect((await leer(id)).unidad).toBe('kg');
  });

  it('cambia el stock mínimo y rechaza uno negativo', async () => {
    const { id } = await crear();

    await actualizar.execute({ id, stockMinimo: 12 });
    expect((await leer(id)).stockMinimo).toBe(12);

    await expect(actualizar.execute({ id, stockMinimo: -1 })).rejects.toThrow();
  });

  it('lo que no viene NO se toca', async () => {
    const { id } = await crear({ nombre: 'Pan', precio: 1000, codigo: 'PAN', costo: 400 });

    await actualizar.execute({ id, precio: 1200 });

    const p = await leer(id);
    expect(p.precio.pesos).toBe(1200);
    expect(p.nombre).toBe('Pan');
    expect(p.codigo?.valor).toBe('PAN');
    expect(p.costo?.pesos).toBe(400);
  });

  it('guardar sin tocar el código no choca contra sí mismo', async () => {
    // El caso que rompía: reenviar la ficha entera desde el formulario incluía
    // el mismo código y la validación de unicidad lo tomaba como duplicado.
    const { id } = await crear({ codigo: 'PAN' });

    await expect(actualizar.execute({ id, codigo: 'PAN', precio: 1500 })).resolves.toBeUndefined();
    expect((await leer(id)).precio.pesos).toBe(1500);
  });

  it('no deja pisar el código de otro producto', async () => {
    await crear({ nombre: 'Leche', codigo: 'LECHE' });
    const { id } = await crear({ nombre: 'Pan', codigo: 'PAN' });

    await expect(actualizar.execute({ id, codigo: 'LECHE' })).rejects.toThrow(
      CodigoProductoDuplicadoException,
    );
  });

  it('cuando el código lo tiene un producto desactivado, lo dice y sugiere activarlo', async () => {
    // Antes el mensaje era "ya existe un producto con ese código" y el que
    // cargaba mercadería lo buscaba en una lista donde no aparecía.
    const viejo = await crear({ nombre: 'Leche 1L', codigo: 'LECHE' });
    const p = await leer(viejo.id);
    p.desactivar();
    await productos.guardar(p);
    const { id } = await crear({ nombre: 'Leche entera' });

    await expect(actualizar.execute({ id, codigo: 'LECHE' })).rejects.toThrow(/desactivado/i);
  });

  it('un id que no existe da el error de siempre, no uno raro', async () => {
    await expect(
      actualizar.execute({ id: '00000000-0000-4000-8000-000000000099', nombre: 'X' }),
    ).rejects.toThrow(ProductoNoEncontradoException);
  });

  it('si un campo es inválido NO guarda ninguno de los otros', async () => {
    // Todo o nada: antes eran llamadas separadas y el producto quedaba a medio
    // corregir, con el nombre nuevo y el precio viejo.
    const { id } = await crear({ nombre: 'Pan', precio: 1000 });

    await expect(actualizar.execute({ id, nombre: 'Pan de molde', stockMinimo: -5 })).rejects.toThrow();

    expect((await leer(id)).nombre).toBe('Pan');
  });

  it('publica el cambio de precio una sola vez, con el resto de la corrección', async () => {
    const { id } = await crear({ precio: 1000 });
    publisher.limpiar();

    await actualizar.execute({ id, precio: 2000, nombre: 'Pan grande' });

    expect(publisher.nombres.filter((n) => n === 'producto.precio-actualizado')).toHaveLength(1);
  });
});
