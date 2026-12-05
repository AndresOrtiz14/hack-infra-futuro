import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { InMemoryEventPublisher } from '@shared/infrastructure/in-memory-event-publisher';
import { InMemoryProductoRepository } from '../../infrastructure/persistence/in-memory/in-memory-producto.repository';
import { CrearProductoUseCase } from './crear-producto.use-case';
import { ActualizarProductoUseCase } from './actualizar-producto.use-case';
import { ListarProductosActivosUseCase } from './listar-productos-activos.use-case';
import { ImportarProductosUseCase } from './importar-productos.use-case';
import { AgregarCodigoProductoUseCase } from './codigos-producto.use-cases';
import { AgregarPresentacionUseCase, DefinirPresentacionesUseCase } from './presentaciones.use-cases';
import { JuntarComoPresentacionUseCase } from './juntar-como-presentacion.use-case';
import { DefinirPackUseCase } from './definir-pack.use-case';
import { CodigoProductoDuplicadoException, NoSePuedeJuntarException, SkuDuplicadoException } from '../../catalogo.exceptions';
import { ProductoJuntado } from '../../domain/events/producto-juntado.event';

describe('Presentaciones y SKU · casos de uso', () => {
  let repo: InMemoryProductoRepository;
  let publisher: InMemoryEventPublisher;

  beforeEach(() => {
    repo = new InMemoryProductoRepository();
    publisher = new InMemoryEventPublisher();
  });

  const crear = (over: Partial<Parameters<CrearProductoUseCase['execute']>[0]> = {}) =>
    new CrearProductoUseCase(repo, publisher).execute({ nombre: 'Cristal lata 470', precio: 1200, tasaIva: '19', ...over });
  const listar = async () => new ListarProductosActivosUseCase(repo).execute({ incluirInactivos: true });
  const buscar = (id: string) => repo.buscarPorId(UniqueEntityId.desde(id));

  describe('la lista de la ficha', () => {
    it('guarda el six-pack y la caja con su código, y el listado los trae con lo que se cobra', async () => {
      const { id } = await crear({ codigo: '7802100000005' });
      await new DefinirPresentacionesUseCase(repo).execute({
        id,
        presentaciones: [
          { nombre: 'Six-pack', equivalencia: 6, precio: 6500, codigo: '7802100000012', paraVender: true, paraComprar: false },
          { nombre: 'Pack de 4', equivalencia: 4, paraVender: true, paraComprar: false },
        ],
      });
      const [item] = await listar();
      expect(item.presentaciones.map((p) => [p.nombre, p.equivalencia, p.precioDeVenta, p.codigo])).toEqual([
        ['Six-pack', 6, 6500, '7802100000012'],
        ['Pack de 4', 4, 4800, null],
      ]);
    });

    it('no le roba el código a otro producto, y dice cuál lo tiene', async () => {
      await crear({ nombre: 'Escudo lata', codigo: '7802100000012' });
      const { id } = await crear({ codigo: '7802100000005' });
      await expect(
        new DefinirPresentacionesUseCase(repo).execute({
          id,
          presentaciones: [{ nombre: 'Six-pack', equivalencia: 6, codigo: '7802100000012', paraVender: true, paraComprar: false }],
        }),
      ).rejects.toThrow(/lo tiene "Escudo lata"/);
    });

    it('y al revés: el código de una caja no se le puede sumar a otro producto', async () => {
      const { id } = await crear({ codigo: '7802100000005' });
      await new AgregarPresentacionUseCase(repo).execute({
        id,
        nombre: 'Caja',
        equivalencia: 24,
        codigo: '17802100000002',
        paraVender: true,
        paraComprar: true,
      });
      const otro = await crear({ nombre: 'Escudo lata' });
      await expect(
        new AgregarCodigoProductoUseCase(repo).execute({ id: otro.id, codigo: '17802100000002' }),
      ).rejects.toThrow(CodigoProductoDuplicadoException);
      await expect(crear({ nombre: 'Otra', codigo: '17802100000002' })).rejects.toThrow(/lo tiene "Cristal lata 470"/);
    });

    it('cambiar el código de la caja en la ficha conserva los que trajo al juntar', async () => {
      const { id } = await crear();
      await new DefinirPresentacionesUseCase(repo).execute({
        id,
        presentaciones: [{ nombre: 'Six-pack', equivalencia: 6, codigos: ['111', '222'], paraVender: true, paraComprar: false }],
      });
      const [seis] = (await buscar(id))!.presentaciones;
      await new DefinirPresentacionesUseCase(repo).execute({
        id,
        presentaciones: [{ id: seis.id, nombre: 'Six-pack', equivalencia: 6, codigo: '333', paraVender: true, paraComprar: false }],
      });
      expect((await buscar(id))!.presentaciones[0].codigos.map((c) => c.valor)).toEqual(['333', '222']);
    });

    it('la ruta vieja del pack escribe una presentación y el listado la sigue mostrando como pack', async () => {
      const { id } = await crear();
      await new DefinirPackUseCase(repo).execute({ id, unidades: 6, precio: 6500 });
      const [item] = await listar();
      expect(item.unidadesPorPack).toBe(6);
      expect(item.precioPack).toBe(6500);
      expect(item.presentaciones.map((p) => p.nombre)).toEqual(['Pack de 6']);
    });
  });

  describe('juntar fichas cargadas por separado', () => {
    it('el six-pack que tenía su ficha pasa a ser presentación de la lata: sus códigos, su precio, y queda inactivo', async () => {
      const lata = await crear({ codigo: '7802100000005' });
      const seis = await crear({ nombre: 'Cristal six-pack', precio: 6500, codigo: '7802100000012' });
      await new AgregarCodigoProductoUseCase(repo).execute({ id: seis.id, codigo: '7802100000029' });
      publisher.limpiar();

      const presentacion = await new JuntarComoPresentacionUseCase(repo, publisher).execute({
        id: seis.id,
        productoBaseId: lata.id,
        nombre: 'Six-pack',
        equivalencia: 6,
        paraVender: true,
        paraComprar: false,
      });

      expect(presentacion).toMatchObject({ nombre: 'Six-pack', equivalencia: 6, precioDeVenta: 6500 });
      expect(presentacion.codigos).toEqual(['7802100000012', '7802100000029']);
      const viejo = (await buscar(seis.id))!;
      expect(viejo.activo).toBe(false);
      expect(viejo.todosLosCodigos).toEqual([]);
      const juntado = publisher.publicados.find((e) => e.eventName === 'producto.juntado') as ProductoJuntado;
      expect(juntado).toMatchObject({ aggregateId: lata.id, productoViejoId: seis.id, equivalencia: 6 });
      // La pistola encuentra la lata con el código del six-pack.
      expect((await repo.buscarPorCodigo((await buscar(lata.id))!.presentaciones[0].codigos[0]))?.id.toString()).toBe(lata.id);
    });

    it('no junta un producto consigo mismo, ni uno que tiene sus propias presentaciones', async () => {
      const lata = await crear();
      const juntar = new JuntarComoPresentacionUseCase(repo, publisher);
      const base = { equivalencia: 6, paraVender: true, paraComprar: false };
      await expect(juntar.execute({ ...base, id: lata.id, productoBaseId: lata.id })).rejects.toThrow(NoSePuedeJuntarException);
      const caja = await crear({ nombre: 'Caja cristal' });
      await new DefinirPackUseCase(repo).execute({ id: caja.id, unidades: 2, precio: 10 });
      await expect(juntar.execute({ ...base, id: caja.id, productoBaseId: lata.id })).rejects.toThrow(/propias presentaciones/);
    });
  });

  describe('el SKU', () => {
    it('es único en el negocio, sin importar mayúsculas, y se dice quién lo tiene', async () => {
      await crear({ sku: 'cr-470' });
      await expect(crear({ nombre: 'Otra', sku: 'CR-470' })).rejects.toThrow(SkuDuplicadoException);
      const otra = await crear({ nombre: 'Escudo', sku: 'ES-350' });
      await expect(new ActualizarProductoUseCase(repo, publisher).execute({ id: otra.id, sku: 'Cr-470 ' })).rejects.toThrow(
        /lo tiene "Cristal lata 470"/,
      );
      // Guardarse a sí mismo no choca.
      await new ActualizarProductoUseCase(repo, publisher).execute({ id: otra.id, sku: 'es-350', nombre: 'Escudo 350' });
      expect((await buscar(otra.id))!.sku).toBe('ES-350');
    });

    it('entra por el Excel, reconoce la fila y no se le roba a otro', async () => {
      const importar = new ImportarProductosUseCase(repo, publisher);
      const primera = await importar.execute([{ nombre: 'Cristal lata 470', precio: '1.200', sku: 'cr-470' }]);
      expect(primera.creados).toBe(1);
      // La segunda vez la reconoce por el SKU aunque el nombre cambió.
      const segunda = await importar.execute([{ nombre: 'Cristal 470 lata', precio: '1.300', sku: 'CR-470' }]);
      expect(segunda.actualizados).toBe(1);
      const [item] = await listar();
      expect(item).toMatchObject({ sku: 'CR-470', precio: 1300 });
      // Un SKU que ya tiene otro se salta con aviso.
      await crear({ nombre: 'Escudo', codigo: 'ESC' });
      const tercera = await importar.execute([{ nombre: 'Escudo', precio: '900', codigo: 'ESC', sku: 'CR-470' }]);
      expect(tercera.filas[0].resultado).toBe('actualizado');
      expect(tercera.filas[0].aviso).toMatch(/SKU CR-470 ya lo tiene/);
    });

    it('el código de una presentación en el Excel no le cambia el precio a la lata', async () => {
      const { id } = await crear({ codigo: '7802100000005' });
      await new AgregarPresentacionUseCase(repo).execute({
        id,
        nombre: 'Caja',
        equivalencia: 24,
        codigo: '17802100000002',
        paraVender: true,
        paraComprar: true,
      });
      const r = await new ImportarProductosUseCase(repo, publisher).execute([
        { nombre: 'Caja cristal', precio: '24.000', codigo: '17802100000002' },
      ]);
      expect(r.filas[0].resultado).toBe('error');
      expect(r.filas[0].motivo).toMatch(/es de "Caja" de "Cristal lata 470"/);
      expect((await buscar(id))!.precio.pesos).toBe(1200);
    });
  });
});
