import { InMemoryEventPublisher } from '@shared/infrastructure/in-memory-event-publisher';
import { InMemoryProductoRepository } from '../../infrastructure/persistence/in-memory/in-memory-producto.repository';
import { InMemoryPrecioClienteRepository } from '../../infrastructure/persistence/in-memory/in-memory-precio-cliente.repository';
import { CrearProductoUseCase } from '../producto/crear-producto.use-case';
import { FijarPrecioClienteUseCase } from './fijar-precio-cliente.use-case';
import { QuitarPrecioClienteUseCase } from './quitar-precio-cliente.use-case';
import { ResolverPrecioUseCase } from './resolver-precio.use-case';
import { ProductoNoEncontradoException } from '../../catalogo.exceptions';

describe('PrecioCliente · casos de uso', () => {
  let productos: InMemoryProductoRepository;
  let precios: InMemoryPrecioClienteRepository;
  const CLIENTE = 'cliente-1';

  beforeEach(() => {
    productos = new InMemoryProductoRepository();
    precios = new InMemoryPrecioClienteRepository();
  });

  const crearProducto = () =>
    new CrearProductoUseCase(productos, new InMemoryEventPublisher()).execute({
      nombre: 'Harina',
      precio: 1000,
      tasaIva: '19',
    });

  it('FijarPrecioCliente es upsert (crea y luego actualiza)', async () => {
    const { id: productoId } = await crearProducto();
    const fijar = new FijarPrecioClienteUseCase(precios);
    await fijar.execute({ productoId, clienteId: CLIENTE, precio: 800 });
    await fijar.execute({ productoId, clienteId: CLIENTE, precio: 700 });

    const resuelto = await new ResolverPrecioUseCase(productos, precios).execute({
      productoId,
      clienteId: CLIENTE,
    });
    expect(resuelto).toEqual({ productoId, precio: 700, especial: true, escalonDesde: null });
  });

  // Lo que la bitácora anota: el precio que tenía y el que quedó.
  it('fijar y quitar dicen qué precio especial tenía el cliente', async () => {
    const { id: productoId } = await crearProducto();
    const fijar = new FijarPrecioClienteUseCase(precios);

    expect(await fijar.execute({ productoId, clienteId: CLIENTE, precio: 800 })).toEqual({
      productoId,
      clienteId: CLIENTE,
      precioAnterior: null,
      precio: 800,
    });
    expect(await fijar.execute({ productoId, clienteId: CLIENTE, precio: 700 })).toMatchObject({
      precioAnterior: 800,
      precio: 700,
    });
    const quitar = new QuitarPrecioClienteUseCase(precios);
    expect(await quitar.execute({ productoId, clienteId: CLIENTE })).toMatchObject({ precioAnterior: 700 });
    expect(await quitar.execute({ productoId, clienteId: CLIENTE })).toMatchObject({ precioAnterior: null });
  });

  it('ResolverPrecio cae al precio de lista sin precio especial', async () => {
    const { id: productoId } = await crearProducto();
    const resuelto = await new ResolverPrecioUseCase(productos, precios).execute({
      productoId,
      clienteId: CLIENTE,
    });
    expect(resuelto).toEqual({ productoId, precio: 1000, especial: false, escalonDesde: null });
  });

  it('QuitarPrecioCliente devuelve al cliente al precio de lista', async () => {
    const { id: productoId } = await crearProducto();
    await new FijarPrecioClienteUseCase(precios).execute({ productoId, clienteId: CLIENTE, precio: 800 });
    await new QuitarPrecioClienteUseCase(precios).execute({ productoId, clienteId: CLIENTE });
    const resuelto = await new ResolverPrecioUseCase(productos, precios).execute({
      productoId,
      clienteId: CLIENTE,
    });
    expect(resuelto.especial).toBe(false);
    expect(resuelto.precio).toBe(1000);
  });

  it('ResolverPrecio lanza si el producto no existe y no hay precio especial', async () => {
    await expect(
      new ResolverPrecioUseCase(productos, precios).execute({ productoId: 'no-existe' }),
    ).rejects.toThrow(ProductoNoEncontradoException);
  });
});
