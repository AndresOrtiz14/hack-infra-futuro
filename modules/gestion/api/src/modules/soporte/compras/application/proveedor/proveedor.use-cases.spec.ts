import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { RutInvalidoException } from '@shared/shared.exceptions';
import { InMemoryProveedorRepository } from '../../infrastructure/persistence/in-memory/in-memory-proveedor.repository';
import {
  ProveedorYaInactivoException,
  NombreProveedorVacioException,
  ProveedorNoEncontradoException,
  ProveedorYaActivoException,
  RutDeProveedorQuitadoException,
  RutProveedorDuplicadoException,
} from '../../compras.exceptions';
import { RegistrarProveedorUseCase } from './registrar-proveedor.use-case';
import { ActualizarProveedorUseCase } from './actualizar-proveedor.use-case';
import { DesactivarProveedorUseCase } from './desactivar-proveedor.use-case';
import { ListarProveedoresActivosUseCase } from './listar-proveedores-activos.use-case';
import { ReactivarProveedorUseCase } from './reactivar-proveedor.use-case';

describe('Proveedor · casos de uso', () => {
  let repo: InMemoryProveedorRepository;

  beforeEach(() => {
    repo = new InMemoryProveedorRepository();
  });

  describe('RegistrarProveedor', () => {
    it('crea un proveedor y lo persiste, devolviendo su id', async () => {
      const { id } = await new RegistrarProveedorUseCase(repo).execute({
        nombre: 'Distribuidora Sur',
        rut: '76.123.456-0',
        contacto: { telefono: '412345678', email: 'ventas@sur.cl', notas: 'paga a 30' },
      });
      const proveedor = await repo.buscarPorId(UniqueEntityId.desde(id));
      expect(proveedor).not.toBeNull();
      expect(proveedor!.nombre).toBe('Distribuidora Sur');
      expect(proveedor!.rut!.valor).toBe('76123456-0');
      expect(proveedor!.datosContacto!.email!.valor).toBe('ventas@sur.cl');
    });

    it('RN-02: permite proveedor informal sin RUT ni contacto', async () => {
      const { id } = await new RegistrarProveedorUseCase(repo).execute({ nombre: 'Feria Local' });
      const proveedor = await repo.buscarPorId(UniqueEntityId.desde(id));
      expect(proveedor!.rut).toBeNull();
      expect(proveedor!.datosContacto).toBeNull();
    });

    it('RN-02: rechaza un RUT inválido (VO Rut)', async () => {
      await expect(
        new RegistrarProveedorUseCase(repo).execute({ nombre: 'X', rut: '76.123.456-9' }),
      ).rejects.toThrow(RutInvalidoException);
    });

    it('RN-01: rechaza nombre vacío', async () => {
      await expect(
        new RegistrarProveedorUseCase(repo).execute({ nombre: '   ' }),
      ).rejects.toThrow(NombreProveedorVacioException);
    });
  });

  describe('ActualizarProveedor', () => {
    it('actualiza nombre y RUT de un proveedor existente', async () => {
      const { id } = await new RegistrarProveedorUseCase(repo).execute({ nombre: 'Vieja SA' });
      await new ActualizarProveedorUseCase(repo).execute({
        id,
        nombre: 'Nueva SA',
        rut: '12.345.678-5',
      });
      const proveedor = await repo.buscarPorId(UniqueEntityId.desde(id));
      expect(proveedor!.nombre).toBe('Nueva SA');
      expect(proveedor!.rut!.valor).toBe('12345678-5');
    });

    it('lanza si el proveedor no existe', async () => {
      await expect(
        new ActualizarProveedorUseCase(repo).execute({ id: 'no-existe', nombre: 'X' }),
      ).rejects.toThrow(ProveedorNoEncontradoException);
    });
  });

  describe('DesactivarProveedor', () => {
    it('RN-03: desactiva un proveedor activo', async () => {
      const { id } = await new RegistrarProveedorUseCase(repo).execute({ nombre: 'Baja SA' });
      await new DesactivarProveedorUseCase(repo).execute({ id });
      const proveedor = await repo.buscarPorId(UniqueEntityId.desde(id));
      expect(proveedor!.activo).toBe(false);
    });

    it('RN-03: desactivar dos veces lanza (dominio)', async () => {
      const { id } = await new RegistrarProveedorUseCase(repo).execute({ nombre: 'Baja SA' });
      const uc = new DesactivarProveedorUseCase(repo);
      await uc.execute({ id });
      await expect(uc.execute({ id })).rejects.toThrow(ProveedorYaInactivoException);
    });

    it('lanza si el proveedor no existe', async () => {
      await expect(
        new DesactivarProveedorUseCase(repo).execute({ id: 'no-existe' }),
      ).rejects.toThrow(ProveedorNoEncontradoException);
    });
  });

  // RN-01. Antes el RUT repetido lo frenaba solo el índice de la base: la
  // persona leía "El sistema tuvo un problema", y si el dueño del RUT estaba
  // quitado no había cómo volver a comprarle.
  describe('el RUT no se repite', () => {
    it('crear con el RUT de uno que está en la lista dice de quién es', async () => {
      const registrar = new RegistrarProveedorUseCase(repo);
      await registrar.execute({ nombre: 'Distribuidora Sur', rut: '76.123.456-0' });

      const repetido = registrar.execute({ nombre: 'Dist. Sur', rut: '76123456-0' });

      await expect(repetido).rejects.toThrow(RutProveedorDuplicadoException);
      await expect(
        registrar.execute({ nombre: 'Dist. Sur', rut: '76123456-0' }),
      ).rejects.toThrow('El RUT 76.123.456-0 ya lo tiene "Distribuidora Sur"');
    });

    it('crear con el RUT de uno quitado ofrece volver a ponerlo', async () => {
      const registrar = new RegistrarProveedorUseCase(repo);
      const { id } = await registrar.execute({ nombre: 'Verduras del Valle', rut: '76.123.456-0' });
      await new DesactivarProveedorUseCase(repo).execute({ id });

      const repetido = registrar.execute({ nombre: 'Verduras Valle', rut: '76.123.456-0' });

      await expect(repetido).rejects.toThrow(RutDeProveedorQuitadoException);
      await expect(
        registrar.execute({ nombre: 'Verduras Valle', rut: '76.123.456-0' }),
      ).rejects.toThrow(/Verduras del Valle", que quitaste de la lista/);
    });

    it('al crear, dice dónde está el quitado con las palabras que tiene la pantalla', async () => {
      // Decía "en Quitados", y no hay ninguna sección que se llame así: el
      // botón, al final de la lista, dice "Ver los N proveedores quitados".
      const registrar = new RegistrarProveedorUseCase(repo);
      const { id } = await registrar.execute({ nombre: 'Verduras del Valle', rut: '76.123.456-0' });
      await new DesactivarProveedorUseCase(repo).execute({ id });

      const repetido = registrar.execute({ nombre: 'Verduras Valle', rut: '76.123.456-0' });

      await expect(repetido).rejects.toThrow(
        'Vuelve a ponerlo en vez de crearlo de nuevo: está al final de Proveedores, en los proveedores quitados, con sus facturas.',
      );
    });

    it('al corregir otro con el RUT de un quitado, no le dice que lo cree: le da la salida', async () => {
      // El proveedor parche sin RUT que se creó porque el RUT no se podía
      // reusar. Corregirlo con el RUT de verdad no es crear, y reactivar al
      // quitado le partiría la deuda en dos: lo que puede hacer es guardarlo
      // sin RUT.
      const registrar = new RegistrarProveedorUseCase(repo);
      const quitado = await registrar.execute({ nombre: 'Verduras del Valle', rut: '76.123.456-0' });
      await new DesactivarProveedorUseCase(repo).execute({ id: quitado.id });
      const parche = await registrar.execute({ nombre: 'Verduras Valle' });

      const corregir = new ActualizarProveedorUseCase(repo).execute({
        id: parche.id,
        nombre: 'Verduras Valle',
        rut: '76.123.456-0',
      });

      await expect(corregir).rejects.toThrow(
        'El RUT 76.123.456-0 es de "Verduras del Valle", que quitaste de la lista, y no puede quedar en dos proveedores. Para guardar este, deja el RUT vacío.',
      );
    });

    it('corregir un proveedor dejándole su propio RUT no choca', async () => {
      const { id } = await new RegistrarProveedorUseCase(repo).execute({
        nombre: 'Distribuidora Sur',
        rut: '76.123.456-0',
      });

      await new ActualizarProveedorUseCase(repo).execute({
        id,
        nombre: 'Distribuidora Sur SpA',
        rut: '76.123.456-0',
      });

      expect((await repo.buscarPorId(UniqueEntityId.desde(id)))!.nombre).toBe('Distribuidora Sur SpA');
    });

    it('corregir un proveedor poniéndole el RUT de otro se rechaza', async () => {
      const registrar = new RegistrarProveedorUseCase(repo);
      await registrar.execute({ nombre: 'Distribuidora Sur', rut: '76.123.456-0' });
      const { id } = await registrar.execute({ nombre: 'Otro' });

      await expect(
        new ActualizarProveedorUseCase(repo).execute({ id, nombre: 'Otro', rut: '76.123.456-0' }),
      ).rejects.toThrow(RutProveedorDuplicadoException);
    });

    it('sin RUT no hay nada que comparar: dos informales conviven', async () => {
      const registrar = new RegistrarProveedorUseCase(repo);
      await registrar.execute({ nombre: 'Feria Local' });

      await expect(registrar.execute({ nombre: 'Feria Local' })).resolves.toEqual({
        id: expect.any(String),
      });
    });
  });

  describe('ReactivarProveedor', () => {
    it('vuelve a poner en la lista al quitado, con su RUT y su contacto', async () => {
      const { id } = await new RegistrarProveedorUseCase(repo).execute({
        nombre: 'Verduras del Valle',
        rut: '76.123.456-0',
        contacto: { telefono: '412345678' },
      });
      await new DesactivarProveedorUseCase(repo).execute({ id });

      await new ReactivarProveedorUseCase(repo).execute({ id });

      const [vuelto] = await new ListarProveedoresActivosUseCase(repo).execute();
      expect(vuelto).toMatchObject({ id, rut: '76123456-0', telefono: '412345678', activo: true });
    });

    it('reactivar uno que ya está en la lista lanza', async () => {
      const { id } = await new RegistrarProveedorUseCase(repo).execute({ nombre: 'Activo' });

      await expect(new ReactivarProveedorUseCase(repo).execute({ id })).rejects.toThrow(
        ProveedorYaActivoException,
      );
    });

    it('lanza si el proveedor no existe', async () => {
      await expect(
        new ReactivarProveedorUseCase(repo).execute({ id: 'no-existe' }),
      ).rejects.toThrow(ProveedorNoEncontradoException);
    });
  });

  describe('ListarProveedoresActivos', () => {
    it('con incluirQuitados trae también los quitados, marcados', async () => {
      const registrar = new RegistrarProveedorUseCase(repo);
      await registrar.execute({ nombre: 'En la lista' });
      const quitado = await registrar.execute({ nombre: 'Quitado' });
      await new DesactivarProveedorUseCase(repo).execute({ id: quitado.id });

      const todos = await new ListarProveedoresActivosUseCase(repo).execute({ incluirQuitados: true });

      expect(todos).toHaveLength(2);
      expect(todos.find((p) => p.id === quitado.id)).toMatchObject({ nombre: 'Quitado', activo: false });
    });

    it('devuelve solo activos como DTO', async () => {
      const registrar = new RegistrarProveedorUseCase(repo);
      const a = await registrar.execute({ nombre: 'Activa', rut: '76.123.456-0' });
      const b = await registrar.execute({ nombre: 'Inactiva' });
      await new DesactivarProveedorUseCase(repo).execute({ id: b.id });

      const lista = await new ListarProveedoresActivosUseCase(repo).execute();
      expect(lista).toHaveLength(1);
      expect(lista[0]).toEqual({
        id: a.id,
        nombre: 'Activa',
        rut: '76123456-0',
        activo: true,
        telefono: null,
        email: null,
        notas: null,
      });
    });

    it('trae el contacto: la pantalla de edición lo necesita para no borrarlo', async () => {
      // `ActualizarProveedor` reemplaza la ficha completa, así que el formulario
      // tiene que llegar prellenado con lo que ya estaba. Sin esto, corregirle
      // el nombre a un proveedor le borraba el teléfono.
      const registrar = new RegistrarProveedorUseCase(repo);
      await registrar.execute({
        nombre: 'Con contacto',
        contacto: { telefono: '+56 9 1234 5678', email: 'ventas@proveedor.cl', notas: 'Martes' },
      });

      const [item] = await new ListarProveedoresActivosUseCase(repo).execute();

      expect(item.telefono).toBe('+56 9 1234 5678');
      expect(item.email).toBe('ventas@proveedor.cl');
      expect(item.notas).toBe('Martes');
    });
  });
});
