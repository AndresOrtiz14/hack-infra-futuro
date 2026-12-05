import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { InMemoryEventPublisher } from '@shared/infrastructure/in-memory-event-publisher';
import { InMemoryClienteRepository } from '../infrastructure/persistence/in-memory/in-memory-cliente.repository';
import {
  ConsumidorFinalConRutException,
  ConsumidorFinalIntocableException,
  ClienteNoEncontradoException,
  RutClienteDuplicadoException,
} from '../clientes.exceptions';
import { RegistrarClienteUseCase } from './registrar-cliente.use-case';
import { SembrarConsumidorFinalUseCase } from './sembrar-consumidor-final.use-case';
import { RenombrarClienteUseCase } from './renombrar-cliente.use-case';
import { EditarContactoClienteUseCase } from './editar-contacto-cliente.use-case';
import { AsignarRutClienteUseCase } from './asignar-rut-cliente.use-case';
import { DesactivarClienteUseCase } from './desactivar-cliente.use-case';
import { ReactivarClienteUseCase } from './reactivar-cliente.use-case';
import { ResolverContraparteUseCase } from './resolver-contraparte.use-case';
import { ListarClientesUseCase } from './listar-clientes.use-case';
import { ConsultarClienteUseCase } from './consultar-cliente.use-case';
import { FijarTopeFiadoUseCase } from './fijar-tope-fiado.use-case';
import { ClaveDeAdminIncorrectaException } from '../clientes.exceptions';

describe('Cliente · casos de uso', () => {
  let repo: InMemoryClienteRepository;
  let publisher: InMemoryEventPublisher;

  beforeEach(() => {
    repo = new InMemoryClienteRepository();
    publisher = new InMemoryEventPublisher();
  });

  const registrar = (over: Partial<Parameters<RegistrarClienteUseCase['execute']>[0]> = {}) =>
    new RegistrarClienteUseCase(repo, publisher).execute({ nombre: 'Almacén Lila', ...over });

  describe('RegistrarCliente', () => {
    it('crea el cliente y publica cliente.creado', async () => {
      const { id } = await registrar({ rut: '76.123.456-0' });
      expect(publisher.nombres).toEqual(['cliente.creado']);
      expect(await repo.buscarPorId(UniqueEntityId.desde(id))).not.toBeNull();
    });

    it('RN-06: rechaza un RUT ya usado por otro cliente', async () => {
      await registrar({ rut: '76.123.456-0' });
      await expect(registrar({ nombre: 'Otro', rut: '76.123.456-0' })).rejects.toThrow(
        RutClienteDuplicadoException,
      );
    });
  });

  describe('SembrarConsumidorFinal', () => {
    it('RN-07: crea el Consumidor Final la primera vez y es idempotente después', async () => {
      const uc = new SembrarConsumidorFinalUseCase(repo, publisher);
      const primera = await uc.execute();
      const segunda = await uc.execute();
      expect(primera.creado).toBe(true);
      expect(segunda.creado).toBe(false);
      expect(segunda.id).toBe(primera.id);
    });
  });

  describe('AsignarRutCliente', () => {
    it('RN-06: rechaza asignar un RUT que ya tiene otro cliente', async () => {
      await registrar({ rut: '76.123.456-0' });
      const { id } = await registrar({ nombre: 'Sin rut' });
      await expect(
        new AsignarRutClienteUseCase(repo).execute({ id, rut: '76.123.456-0' }),
      ).rejects.toThrow(RutClienteDuplicadoException);
    });

    it('RN-03: el Consumidor Final no puede recibir RUT', async () => {
      const { id } = await new SembrarConsumidorFinalUseCase(repo, publisher).execute();
      await expect(
        new AsignarRutClienteUseCase(repo).execute({ id, rut: '76.123.456-0' }),
      ).rejects.toThrow(ConsumidorFinalConRutException);
    });
  });

  describe('Renombrar / EditarContacto / Reactivar', () => {
    it('renombra, edita contacto y reactiva un cliente existente', async () => {
      const { id } = await registrar();
      await new RenombrarClienteUseCase(repo).execute({ id, nuevoNombre: 'Almacén Lila y Cía.' });
      await new EditarContactoClienteUseCase(repo).execute({ id, contacto: { direccion: 'Freire 500' } });
      await new ReactivarClienteUseCase(repo).execute({ id });
      const cliente = await repo.buscarPorId(UniqueEntityId.desde(id));
      expect(cliente!.nombre).toBe('Almacén Lila y Cía.');
      expect(cliente!.datosContacto.direccion).toBe('Freire 500');
    });

    it('lanza si el cliente no existe', async () => {
      await expect(
        new RenombrarClienteUseCase(repo).execute({ id: 'no-existe', nuevoNombre: 'X' }),
      ).rejects.toThrow(ClienteNoEncontradoException);
    });
  });

  describe('DesactivarCliente', () => {
    it('desactiva y publica cliente.desactivado', async () => {
      const { id } = await registrar();
      publisher.limpiar();
      await new DesactivarClienteUseCase(repo, publisher).execute({ id });
      expect(publisher.nombres).toEqual(['cliente.desactivado']);
    });

    it('RN-04: el Consumidor Final no puede desactivarse', async () => {
      const { id } = await new SembrarConsumidorFinalUseCase(repo, publisher).execute();
      await expect(
        new DesactivarClienteUseCase(repo, publisher).execute({ id }),
      ).rejects.toThrow(ConsumidorFinalIntocableException);
    });
  });

  describe('ResolverContraparte', () => {
    it('devuelve el cliente por RUT si existe', async () => {
      await registrar({ nombre: 'Comercial Sur', rut: '76.123.456-0' });
      const cp = await new ResolverContraparteUseCase(repo).execute({ rut: '76.123.456-0' });
      expect(cp).toMatchObject({ nombre: 'Comercial Sur', esConsumidorFinal: false });
    });

    it('cae al Consumidor Final cuando no hay RUT o no se encuentra', async () => {
      await new SembrarConsumidorFinalUseCase(repo, publisher).execute();
      const sinRut = await new ResolverContraparteUseCase(repo).execute();
      const noExiste = await new ResolverContraparteUseCase(repo).execute({ rut: '12.345.678-5' });
      expect(sinRut!.esConsumidorFinal).toBe(true);
      expect(noExiste!.esConsumidorFinal).toBe(true);
    });
  });

  describe('ListarClientes', () => {
    it('lista todos los clientes del tenant', async () => {
      await registrar({ nombre: 'Comercial Sur', rut: '76.123.456-0' });
      await registrar({ nombre: 'Almacén Norte' });

      const clientes = await new ListarClientesUseCase(repo).execute();

      expect(clientes).toHaveLength(2);
      expect(clientes.map((c) => c.nombre).sort()).toEqual(['Almacén Norte', 'Comercial Sur']);
    });

    it('con soloActivos filtra los clientes desactivados', async () => {
      const { id } = await registrar({ nombre: 'Comercial Sur' });
      await registrar({ nombre: 'Almacén Norte' });
      await new DesactivarClienteUseCase(repo, publisher).execute({ id });

      const clientes = await new ListarClientesUseCase(repo).execute({ soloActivos: true });

      expect(clientes).toHaveLength(1);
      expect(clientes[0].nombre).toBe('Almacén Norte');
    });
  });

  describe('ConsultarCliente', () => {
    it('devuelve el resumen del cliente por id', async () => {
      const { id } = await registrar({ nombre: 'Comercial Sur', rut: '76.123.456-0' });

      const cliente = await new ConsultarClienteUseCase(repo).execute(id);

      expect(cliente).toMatchObject({ id, nombre: 'Comercial Sur', rut: '76123456-0', activo: true });
    });

    it('lanza ClienteNoEncontradoException si el id no existe', async () => {
      await expect(new ConsultarClienteUseCase(repo).execute('no-existe')).rejects.toThrow(
        ClienteNoEncontradoException,
      );
    });
  });

  /**
   * EL TOPE DE FIADO PIDE LA CLAVE DE UN ADMINISTRADOR: es lo único que frena
   * una venta a crédito, y lo cambiaba el mismo cajero que iba a fiar.
   */
  describe('FijarTopeFiado', () => {
    const fijar = () => new FijarTopeFiadoUseCase(repo, { confirmar: (clave) => Promise.resolve(clave === 'la-del-jefe') });

    it('sin clave o con la mala, el tope no cambia', async () => {
      const { id } = await registrar();
      await expect(fijar().execute({ id, tope: 50000 })).rejects.toThrow(ClaveDeAdminIncorrectaException);
      await expect(fijar().execute({ id, tope: 50000, clave: 'otra' })).rejects.toThrow(ClaveDeAdminIncorrectaException);
      expect((await repo.buscarPorId(UniqueEntityId.desde(id)))?.topeFiado).toBeNull();
    });

    it('con la clave del jefe cambia, y devuelve el antes y el después para la bitácora', async () => {
      const { id } = await registrar();
      expect(await fijar().execute({ id, tope: 50000, clave: 'la-del-jefe' })).toEqual({
        nombre: 'Almacén Lila',
        topeAnterior: null,
        topeNuevo: 50000,
      });
    });

    it('un cliente inventado es "no encontrado" sin probar la clave', async () => {
      let preguntas = 0;
      const uc = new FijarTopeFiadoUseCase(repo, { confirmar: () => { preguntas += 1; return Promise.resolve(true); } });
      await expect(uc.execute({ id: '00000000-0000-4000-8000-0000000000aa', tope: 1, clave: 'x' })).rejects.toThrow(
        ClienteNoEncontradoException,
      );
      expect(preguntas).toBe(0);
    });
  });
});
