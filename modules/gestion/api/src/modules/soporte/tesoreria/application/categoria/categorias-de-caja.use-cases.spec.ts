import { InMemoryEventPublisher } from '@shared/infrastructure/in-memory-event-publisher';
import { InMemoryCategoriaDeCajaRepository } from '../../infrastructure/persistence/in-memory/in-memory-categoria-de-caja.repository';
import { InMemoryCuentaRepository } from '../../infrastructure/persistence/in-memory/in-memory-cuenta.repository';
import { InMemoryMovimientoCuentaRepository } from '../../infrastructure/persistence/in-memory/in-memory-movimiento-cuenta.repository';
import {
  NombreCategoriaVacioException,
  CategoriaDuplicadaException,
  CategoriaPredefinidaException,
  CategoriaNoEncontradaException,
} from '../../tesoreria.exceptions';
import { CrearCuentaUseCase } from '../cuenta/crear-cuenta.use-case';
import { ListarCuentasActivasUseCase } from '../cuenta/listar-cuentas-activas.use-case';
import { CambiarCategoriaDeCuentaUseCase } from '../cuenta/cambiar-categoria-de-cuenta.use-case';
import { CATEGORIAS_PREDEFINIDAS, ListarCategoriasUseCase } from './listar-categorias.use-case';
import { CrearCategoriaUseCase } from './crear-categoria.use-case';
import { EliminarCategoriaUseCase } from './eliminar-categoria.use-case';

/**
 * PARA QUÉ SE USA CADA CAJA.
 *
 * El negocio con tres cuentas necesita saber cuál es cuál de un vistazo: la
 * del mostrador, la caja chica de los gastos menudos, la reserva que no se
 * toca. Es organización, no contabilidad — no mueve un peso — pero sin ella
 * el dueño mira tres nombres inventados y adivina.
 */
describe('Categorías de caja', () => {
  let categorias: InMemoryCategoriaDeCajaRepository;
  let cuentas: InMemoryCuentaRepository;
  let publisher: InMemoryEventPublisher;

  beforeEach(() => {
    categorias = new InMemoryCategoriaDeCajaRepository();
    cuentas = new InMemoryCuentaRepository(new InMemoryMovimientoCuentaRepository());
    publisher = new InMemoryEventPublisher();
  });

  const listar = () => new ListarCategoriasUseCase(categorias).execute();
  const crear = (nombre: string) => new CrearCategoriaUseCase(categorias).execute({ nombre });
  const crearCuenta = (nombre = 'Caja') =>
    new CrearCuentaUseCase(cuentas, publisher).execute({ nombre, tipo: 'caja' });

  it('EL NEGOCIO NUEVO YA LLEGA CON CATEGORÍAS: se siembran solas la primera vez', async () => {
    const primeras = await listar();
    // Salen alfabéticas, no en el orden en que se sembraron: la pantalla las
    // muestra en una lista y ahí lo que sirve es poder buscarlas con el ojo.
    expect(primeras.map((c) => c.nombre)).toEqual([...CATEGORIAS_PREDEFINIDAS].sort((a, b) => a.localeCompare(b)));
    expect(primeras.every((c) => c.predefinida)).toBe(true);
  });

  it('sembrar es idempotente: pedirlas dos veces no las duplica', async () => {
    await listar();
    const segundas = await listar();
    expect(segundas).toHaveLength(CATEGORIAS_PREDEFINIDAS.length);
  });

  it('el negocio crea las suyas y conviven con las del sistema', async () => {
    await listar();
    await crear('Delivery');
    const todas = await listar();
    expect(todas.map((c) => c.nombre)).toContain('Delivery');
    // Las predefinidas van primero: son el vocabulario común.
    expect(todas.filter((c) => c.predefinida)).toHaveLength(CATEGORIAS_PREDEFINIDAS.length);
    expect(todas.find((c) => c.nombre === 'Delivery')?.predefinida).toBe(false);
  });

  it('el nombre no puede ir vacío ni repetido (da igual cómo se escriba)', async () => {
    await expect(crear('   ')).rejects.toThrow(NombreCategoriaVacioException);
    await crear('Delivery');
    await expect(crear('  delivery ')).rejects.toThrow(CategoriaDuplicadaException);
  });

  it('LAS PREDEFINIDAS NO SE ELIMINAN: son el vocabulario del sistema', async () => {
    const [mostrador] = await listar();
    await expect(
      new EliminarCategoriaUseCase(categorias).execute({ categoriaId: mostrador.id }),
    ).rejects.toThrow(CategoriaPredefinidaException);
  });

  it('la propia sí se elimina, y la que no existe avisa', async () => {
    const { id } = await crear('Delivery');
    await new EliminarCategoriaUseCase(categorias).execute({ categoriaId: id });
    expect((await listar()).find((c) => c.id === id)).toBeUndefined();
    await expect(
      new EliminarCategoriaUseCase(categorias).execute({ categoriaId: id }),
    ).rejects.toThrow(CategoriaNoEncontradaException);
  });

  it('la cuenta se etiqueta y el listado muestra el NOMBRE, no un id', async () => {
    const mostrador = (await listar()).find((c) => c.nombre === 'Mostrador')!;
    const cuenta = await crearCuenta('Caja 1');
    await new CambiarCategoriaDeCuentaUseCase(cuentas, categorias).execute({
      cuentaId: cuenta.id,
      categoriaId: mostrador.id,
    });
    const listado = await new ListarCuentasActivasUseCase(cuentas, categorias).execute();
    expect(listado[0].categoria).toEqual({ id: mostrador.id, nombre: 'Mostrador' });
  });

  it('se le puede quitar la categoría a una cuenta (vuelve a sin categorizar)', async () => {
    const mostrador = (await listar()).find((c) => c.nombre === 'Mostrador')!;
    const cuenta = await crearCuenta('Caja 1');
    const cambiar = new CambiarCategoriaDeCuentaUseCase(cuentas, categorias);
    await cambiar.execute({ cuentaId: cuenta.id, categoriaId: mostrador.id });
    await cambiar.execute({ cuentaId: cuenta.id, categoriaId: null });
    const listado = await new ListarCuentasActivasUseCase(cuentas, categorias).execute();
    expect(listado[0].categoria).toBeNull();
  });

  it('no se etiqueta con una categoría que no existe', async () => {
    const cuenta = await crearCuenta('Caja 1');
    await expect(
      new CambiarCategoriaDeCuentaUseCase(cuentas, categorias).execute({
        cuentaId: cuenta.id,
        categoriaId: '00000000-0000-4000-8000-000000000999',
      }),
    ).rejects.toThrow(CategoriaNoEncontradaException);
  });

  /**
   * La categoría borrada no puede dejar cuentas apuntando a un id muerto: el
   * listado se rompería o mostraría un hueco raro. Acá se comprueba el efecto
   * VISIBLE (la cuenta queda sin categoría); que la desvinculación y el borrado
   * se commiteen juntos lo cubre el e2e contra Postgres.
   */
  it('borrar la categoría deja a sus cuentas sin categoría, no rotas', async () => {
    const { id } = await crear('Delivery');
    const cuenta = await crearCuenta('Caja 1');
    await new CambiarCategoriaDeCuentaUseCase(cuentas, categorias).execute({
      cuentaId: cuenta.id,
      categoriaId: id,
    });
    await new EliminarCategoriaUseCase(categorias).execute({ categoriaId: id });
    const listado = await new ListarCuentasActivasUseCase(cuentas, categorias).execute();
    expect(listado[0].categoria).toBeNull();
  });
});
