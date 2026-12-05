import { InMemoryEventPublisher } from '@shared/infrastructure/in-memory-event-publisher';
import { InMemoryClienteRepository } from '../infrastructure/persistence/in-memory/in-memory-cliente.repository';
import { FilaImportacionCliente, ImportarClientesUseCase } from './importar-clientes.use-case';

/**
 * LA VISTA PREVIA DE LA CARTERA DE CLIENTES (O7-RF3): dice exactamente lo que va
 * a pasar y no escribe nada, tampoco los eventos del buzón (O7-RN1).
 */
describe('ImportarClientesUseCase · vista previa', () => {
  const ARCHIVO: FilaImportacionCliente[] = [
    { nombre: 'Almacén Lila', rut: '76.123.456-0', email: 'lila@almacen.cl' },
    { nombre: 'Sin RUT válido', rut: '11.111.111-2' },
    { nombre: 'Doña Rosa', telefono: '+56 9 1234 5678' },
  ];

  let repo: InMemoryClienteRepository;
  let publisher: InMemoryEventPublisher;
  let importar: ImportarClientesUseCase;

  beforeEach(() => {
    repo = new InMemoryClienteRepository();
    publisher = new InMemoryEventPublisher();
    importar = new ImportarClientesUseCase(repo, publisher);
  });

  it('simular responde lo mismo que la importación de verdad, sin escribir ni publicar nada', async () => {
    const guardar = jest.spyOn(repo, 'guardar');

    const vistaPrevia = await importar.execute(ARCHIVO, { simular: true });

    expect(vistaPrevia).toMatchObject({ creados: 2, actualizados: 0, errores: 1 });
    expect(guardar).not.toHaveBeenCalled();
    expect(publisher.publicados).toHaveLength(0);
    expect(await repo.listar()).toHaveLength(0);

    expect(await importar.execute(ARCHIVO)).toEqual(vistaPrevia);
    expect(await repo.listar()).toHaveLength(2);
  });

  it.each([
    ['vacías', ''],
    ['con solo espacios', '   '],
  ])('con las opcionales %s el cliente se crea igual, simulando y de verdad', async (_, celda) => {
    const filas: FilaImportacionCliente[] = [
      {
        nombre: 'Doña Rosa',
        rut: celda,
        email: celda,
        telefono: celda,
        direccion: celda,
        razonSocial: celda,
        giro: celda,
        comuna: celda,
        ciudad: celda,
      },
    ];

    const vistaPrevia = await importar.execute(filas, { simular: true });

    expect(vistaPrevia).toEqual({
      creados: 1,
      actualizados: 0,
      errores: 0,
      filas: [{ fila: 1, resultado: 'creado', nombre: 'Doña Rosa' }],
    });
    expect(await importar.execute(filas)).toEqual(vistaPrevia);
    const [rosa] = await repo.listar();
    expect(rosa.rut).toBeNull();
    expect(rosa.datosContacto.email).toBeNull();
  });

  it('al actualizar, las celdas vacías o con espacios no borran el contacto que ya tenía', async () => {
    await importar.execute([{ nombre: 'Almacén Lila', rut: '76.123.456-0', email: 'lila@almacen.cl', telefono: '+56 9 1234 5678' }]);

    const resumen = await importar.execute([{ nombre: 'Almacén Lila', rut: '76.123.456-0', email: '  ', telefono: '', direccion: ' ' }]);

    expect(resumen.filas).toEqual([{ fila: 1, resultado: 'actualizado', nombre: 'Almacén Lila' }]);
    const [lila] = await repo.listar();
    expect(lila.datosContacto.email?.valor).toBe('lila@almacen.cl');
    expect(lila.datosContacto.telefono).toBe('+56 9 1234 5678');
  });

  it('simular sobre una cartera ya cargada dice cuáles se actualizan, sin tocarlos', async () => {
    await importar.execute(ARCHIVO);
    const guardar = jest.spyOn(repo, 'guardar');
    publisher.limpiar();

    const vistaPrevia = await importar.execute(ARCHIVO, { simular: true });

    expect(vistaPrevia).toMatchObject({ creados: 0, actualizados: 2, errores: 1 });
    expect(guardar).not.toHaveBeenCalled();
    expect(publisher.publicados).toHaveLength(0);
  });
});

/**
 * DOS "JUAN PÉREZ" CON RUT DISTINTO SON DOS CLIENTES (29-11-2026). Antes la fila
 * con RUT que no calzaba caía a buscar por nombre y se juntaban, con las deudas
 * mezcladas.
 */
describe('ImportarClientesUseCase · a quién se reconoce', () => {
  let repo: InMemoryClienteRepository;
  let importar: ImportarClientesUseCase;

  beforeEach(() => {
    repo = new InMemoryClienteRepository();
    importar = new ImportarClientesUseCase(repo, new InMemoryEventPublisher());
  });

  it('con RUT distinto son dos clientes, aunque se llamen igual', async () => {
    await importar.execute([{ nombre: 'Juan Pérez', rut: '76.123.456-0' }]);

    const resumen = await importar.execute([{ nombre: 'Juan Pérez', rut: '12.345.678-5' }]);

    expect(resumen).toMatchObject({ creados: 1, actualizados: 0 });
    expect((await repo.listar()).map((c) => c.rut?.valor).sort()).toEqual(['12345678-5', '76123456-0']);
  });

  it('la fila sin RUT sí se reconoce por el nombre', async () => {
    await importar.execute([{ nombre: 'Doña Rosa', telefono: '+56 9 1111 1111' }]);

    const resumen = await importar.execute([{ nombre: 'doña  rosa', telefono: '+56 9 2222 2222' }]);

    expect(resumen).toMatchObject({ creados: 0, actualizados: 1 });
    expect(await repo.listar()).toHaveLength(1);
  });

  it('el mismo RUT es el mismo cliente, se llame como se llame en el archivo', async () => {
    await importar.execute([{ nombre: 'Almacén Lila', rut: '76.123.456-0' }]);

    const resumen = await importar.execute([{ nombre: 'Lila SpA', rut: '76123456-0' }]);

    expect(resumen).toMatchObject({ creados: 0, actualizados: 1 });
  });
});
