import { InMemoryEventPublisher } from '@shared/infrastructure/in-memory-event-publisher';
import { InMemoryProductoRepository } from '../../infrastructure/persistence/in-memory/in-memory-producto.repository';
import { ProductoNoEncontradoException } from '../../catalogo.exceptions';
import { CrearProductoUseCase } from './crear-producto.use-case';
import { DesactivarProductoUseCase } from './desactivar-producto.use-case';
import { AgregarCodigoProductoUseCase } from './codigos-producto.use-cases';
import { AgregarPresentacionUseCase } from './presentaciones.use-cases';
import {
  ListarPaginaDeProductosUseCase,
  MAXIMO_POR_PAGINA,
} from './listar-pagina-de-productos.use-case';
import { ListarCategoriasUseCase } from './listar-categorias.use-case';
import { VerProductoUseCase } from './ver-producto.use-case';

describe('La lista de productos de a una página', () => {
  let repo: InMemoryProductoRepository;
  let listar: ListarPaginaDeProductosUseCase;

  beforeEach(() => {
    repo = new InMemoryProductoRepository();
    listar = new ListarPaginaDeProductosUseCase(repo);
  });

  const crear = (
    nombre: string,
    over: Partial<Parameters<CrearProductoUseCase['execute']>[0]> = {},
  ) =>
    new CrearProductoUseCase(repo, new InMemoryEventPublisher()).execute({
      nombre,
      precio: 1000,
      tasaIva: '19',
      ...over,
    });
  const nombres = (pagina: { productos: Array<{ nombre: string }> }) =>
    pagina.productos.map((p) => p.nombre);

  it('corta en páginas en orden alfabético y dice cuántas hay', async () => {
    for (const nombre of ['Pan', 'Arroz', 'Leche', 'Huevos', 'Café']) await crear(nombre);

    const primera = await listar.execute({ porPagina: 2 });
    const tercera = await listar.execute({ porPagina: 2, pagina: 3 });

    expect(nombres(primera)).toEqual(['Arroz', 'Café']);
    expect(primera).toMatchObject({
      pagina: 1,
      porPagina: 2,
      paginas: 3,
      total: 5,
      activos: 5,
      inactivos: 0,
    });
    expect(nombres(tercera)).toEqual(['Pan']);
  });

  it('pedir una página después de la última devuelve la última, no una vacía', async () => {
    for (const nombre of ['A', 'B', 'C']) await crear(nombre);

    const pagina = await listar.execute({ porPagina: 2, pagina: 9 });

    expect(pagina.pagina).toBe(2);
    expect(nombres(pagina)).toEqual(['C']);
  });

  it('sin nada que calce: cero productos, una página y los números de las pestañas igual', async () => {
    await crear('Arroz');

    const pagina = await listar.execute({ buscar: 'whisky' });

    expect(pagina).toMatchObject({
      productos: [],
      pagina: 1,
      paginas: 1,
      total: 0,
      activos: 1,
      inactivos: 0,
    });
  });

  it('la pestaña de inactivos trae solo los desactivados, y las dos cuentan sin la búsqueda', async () => {
    await crear('Arroz');
    const { id } = await crear('Azúcar vieja');
    await new DesactivarProductoUseCase(repo).execute({ id });

    const inactivos = await listar.execute({ estado: 'inactivos' });
    const buscando = await listar.execute({ buscar: 'arroz' });

    expect(nombres(inactivos)).toEqual(['Azúcar vieja']);
    expect(buscando).toMatchObject({ total: 1, activos: 1, inactivos: 1 });
  });

  it('busca sin tildes, en cualquier orden, por código, por SKU y por presentación', async () => {
    const fideos = await crear('Fideos Spaghetti 400 g', {
      codigo: '7801234500012',
      sku: 'fid-400',
    });
    await new AgregarCodigoProductoUseCase(repo).execute({
      id: fideos.id,
      codigo: '7809999000011',
    });
    const cerveza = await crear('Cerveza Royal lata');
    await new AgregarPresentacionUseCase(repo).execute({
      id: cerveza.id,
      nombre: 'Six-pack',
      equivalencia: 6,
      codigo: '7805555000017',
      paraVender: true,
      paraComprar: false,
    });
    await crear('Azúcar IANSA 1 kg');

    expect(nombres(await listar.execute({ buscar: 'AZUCAR' }))).toEqual(['Azúcar IANSA 1 kg']);
    expect(nombres(await listar.execute({ buscar: '400 fideos' }))).toEqual([
      'Fideos Spaghetti 400 g',
    ]);
    expect(nombres(await listar.execute({ buscar: '9999000' }))).toEqual([
      'Fideos Spaghetti 400 g',
    ]);
    expect(nombres(await listar.execute({ buscar: 'FID-400' }))).toEqual([
      'Fideos Spaghetti 400 g',
    ]);
    expect(nombres(await listar.execute({ buscar: 'six-pack' }))).toEqual(['Cerveza Royal lata']);
    expect(nombres(await listar.execute({ buscar: '7805555000017' }))).toEqual([
      'Cerveza Royal lata',
    ]);
    // Con dos palabras no se mira el código: el 500 está adentro del de los fideos.
    expect(nombres(await listar.execute({ buscar: 'fideos 500' }))).toEqual([]);
  });

  it('la categoría filtra escrita de cualquier forma, y entra en la búsqueda', async () => {
    await crear('Leche entera', { categoria: 'Lácteos' });
    await crear('Yogur', { categoria: 'lacteos ' });
    await crear('Pan', { categoria: 'Panadería' });

    expect(nombres(await listar.execute({ categoria: 'LACTEOS' }))).toEqual([
      'Leche entera',
      'Yogur',
    ]);
    expect(nombres(await listar.execute({ buscar: 'panaderia' }))).toEqual(['Pan']);
    expect(nombres(await listar.execute({ categoria: '' }))).toHaveLength(3);
  });

  describe('ordenar y filtrar por columna', () => {
    beforeEach(async () => {
      await crear('Aceite', { precio: 3290, costo: 2500, categoria: 'Abarrotes' });
      await crear('Pan', { precio: 2190, costo: 1300, tasaIva: '0' });
      await crear('Agua', { precio: 890, categoria: 'Bebidas' });
    });

    it('ordena por precio en los dos sentidos', async () => {
      expect(nombres(await listar.execute({ orden: 'precio' }))).toEqual(['Agua', 'Pan', 'Aceite']);
      expect(nombres(await listar.execute({ orden: 'precio', sentido: 'baja' }))).toEqual(['Aceite', 'Pan', 'Agua']);
    });

    it('lo que no tiene el dato va al final en los dos sentidos', async () => {
      expect(nombres(await listar.execute({ orden: 'costo' }))).toEqual(['Pan', 'Aceite', 'Agua']);
      expect(nombres(await listar.execute({ orden: 'costo', sentido: 'baja' }))).toEqual(['Aceite', 'Pan', 'Agua']);
      expect(nombres(await listar.execute({ orden: 'categoria', sentido: 'baja' }))).toEqual(['Agua', 'Aceite', 'Pan']);
    });

    it('el margen es el de la pantalla: sobre el costo, sin IVA, y el exento no lo descuenta', async () => {
      // Aceite: (2765 - 2500) / 2500 = 11 %. Pan exento: (2190 - 1300) / 1300 = 68 %.
      expect(nombres(await listar.execute({ rangos: 'margen:11:11' }))).toEqual(['Aceite']);
      expect(nombres(await listar.execute({ rangos: 'margen:68:68' }))).toEqual(['Pan']);
      expect(nombres(await listar.execute({ orden: 'margen' }))).toEqual(['Aceite', 'Pan', 'Agua']);
    });

    it('los rangos se suman, y el total y las páginas cuentan solo lo que calza', async () => {
      const pagina = await listar.execute({ rangos: 'precio:1000:,costo::2000' });

      expect(nombres(pagina)).toEqual(['Pan']);
      expect(pagina).toMatchObject({ total: 1, paginas: 1, activos: 3 });
    });

    it('lo que no se entiende no filtra', async () => {
      expect(nombres(await listar.execute({ rangos: 'color:1:2,precio::' }))).toHaveLength(3);
    });

    it('quien no ve el costo no lo puede averiguar ordenando ni filtrando', async () => {
      const deNombre = ['Aceite', 'Agua', 'Pan'];
      for (const pedido of [{ orden: 'costo' }, { orden: 'margen' }, { rangos: 'costo:2000:' }, { rangos: 'margen:50:' }] as const) {
        expect(nombres(await listar.execute({ ...pedido, veElCosto: false }))).toEqual(deNombre);
      }
      expect(nombres(await listar.execute({ rangos: 'costo:2000:,precio:3000:', veElCosto: false }))).toEqual(['Aceite']);
    });
  });

  it('un tamaño de página fuera de rango se acota', async () => {
    await crear('Arroz');

    expect((await listar.execute({ porPagina: 0 })).porPagina).toBe(1);
    expect((await listar.execute({ porPagina: 10_000 })).porPagina).toBe(MAXIMO_POR_PAGINA);
  });

  it('las categorías: una por estante, como los botones de la pantalla', async () => {
    await crear('Leche', { categoria: 'lacteos' });
    await crear('Yogur', { categoria: 'Lácteos' });
    await crear('Pan', { categoria: 'Panadería' });
    await crear('Sin estante');

    expect(await new ListarCategoriasUseCase(repo).execute()).toEqual(['Lácteos', 'Panadería']);
  });

  describe('la ficha suelta', () => {
    it('trae el producto aunque esté desactivado, con la forma de la lista', async () => {
      const { id } = await crear('Azúcar vieja', { categoria: 'Abarrotes' });
      await new DesactivarProductoUseCase(repo).execute({ id });

      expect(await new VerProductoUseCase(repo).execute(id)).toMatchObject({
        id,
        nombre: 'Azúcar vieja',
        categoria: 'Abarrotes',
        activo: false,
      });
    });

    it('un id que no existe, o que no es un id, es un producto no encontrado', async () => {
      const ver = new VerProductoUseCase(repo);
      await expect(ver.execute('00000000-0000-4000-8000-000000000000')).rejects.toThrow(
        ProductoNoEncontradoException,
      );
      await expect(ver.execute('no-es-un-id')).rejects.toThrow(ProductoNoEncontradoException);
    });
  });
});
