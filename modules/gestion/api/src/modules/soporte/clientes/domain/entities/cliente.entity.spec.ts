import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Email } from '@shared/domain/value-objects/email.vo';
import { Rut } from '@shared/domain/value-objects/rut.vo';
import { Cliente, NOMBRE_CONSUMIDOR_FINAL } from './cliente.entity';
import { DatosContacto } from '../value-objects/datos-contacto.vo';
import { ClienteCreadoEvent } from '../events/cliente-creado.event';
import { ClienteDesactivadoEvent } from '../events/cliente-desactivado.event';
import {
  NombreClienteVacioException,
  ConsumidorFinalConRutException,
  ConsumidorFinalIntocableException,
} from '../../clientes.exceptions';

describe('Cliente', () => {
  describe('crear', () => {
    it('crea un cliente válido con defaults: activo, sin RUT, contacto vacío, sin notas', () => {
      const cliente = Cliente.crear({ nombre: 'Verdulería Don Pepe' });
      expect(cliente.nombre).toBe('Verdulería Don Pepe');
      expect(cliente.rut).toBeNull();
      expect(cliente.datosContacto.estaVacio).toBe(true);
      expect(cliente.esConsumidorFinal).toBe(false);
      expect(cliente.activo).toBe(true);
      expect(cliente.notas).toBe('');
    });

    it("registra el evento 'cliente.creado' con payload mínimo", () => {
      const cliente = Cliente.crear({ nombre: 'Verdulería Don Pepe' });
      const eventos = cliente.pullDomainEvents();
      expect(eventos).toHaveLength(1);
      const evento = eventos[0] as ClienteCreadoEvent;
      expect(evento.eventName).toBe('cliente.creado');
      expect(evento.aggregateId).toBe(cliente.id.toString());
      expect(evento.nombre).toBe('Verdulería Don Pepe');
      expect(evento.rut).toBeNull();
      expect(evento.esConsumidorFinal).toBe(false);
      expect(evento.occurredOn).toBeInstanceOf(Date);
    });

    it('RN-02: acepta un RUT opcional (VO Rut ya validado) y lo lleva en el evento', () => {
      const cliente = Cliente.crear({
        nombre: 'Comercial Biobío SpA',
        rut: Rut.crear('76.123.456-0'),
        datosContacto: DatosContacto.crear({ email: Email.crear('ventas@biobio.cl') }),
        notas: '  paga a 30 días  ',
      });
      expect(cliente.rut?.valor).toBe('76123456-0');
      expect(cliente.notas).toBe('paga a 30 días');
      const evento = cliente.pullDomainEvents()[0] as ClienteCreadoEvent;
      expect(evento.rut).toBe('76123456-0');
    });

    it('RN-01: rechaza nombre vacío', () => {
      expect(() => Cliente.crear({ nombre: '' })).toThrow(NombreClienteVacioException);
    });

    it('RN-01: rechaza nombre con puros espacios y recorta los bordes del válido', () => {
      expect(() => Cliente.crear({ nombre: '   ' })).toThrow(NombreClienteVacioException);
      expect(Cliente.crear({ nombre: '  Almacén Lila  ' }).nombre).toBe('Almacén Lila');
    });
  });

  describe('crearConsumidorFinal (contraparte de mostrador)', () => {
    it('RN-03: nace sin RUT, marcado como consumidor final y activo', () => {
      const cf = Cliente.crearConsumidorFinal();
      expect(cf.nombre).toBe(NOMBRE_CONSUMIDOR_FINAL);
      expect(cf.rut).toBeNull();
      expect(cf.esConsumidorFinal).toBe(true);
      expect(cf.activo).toBe(true);
    });

    it("registra 'cliente.creado' con esConsumidorFinal = true", () => {
      const cf = Cliente.crearConsumidorFinal();
      const evento = cf.pullDomainEvents()[0] as ClienteCreadoEvent;
      expect(evento.eventName).toBe('cliente.creado');
      expect(evento.esConsumidorFinal).toBe(true);
      expect(evento.rut).toBeNull();
    });
  });

  describe('renombrar', () => {
    it('cambia el nombre recortando espacios', () => {
      const cliente = Cliente.crear({ nombre: 'Almacén Lila' });
      cliente.renombrar('  Almacén Lila y Cía.  ');
      expect(cliente.nombre).toBe('Almacén Lila y Cía.');
    });

    it('RN-01: rechaza renombrar a vacío y conserva el nombre anterior', () => {
      const cliente = Cliente.crear({ nombre: 'Almacén Lila' });
      expect(() => cliente.renombrar('   ')).toThrow(NombreClienteVacioException);
      expect(cliente.nombre).toBe('Almacén Lila');
    });
  });

  describe('actualizarContacto', () => {
    it('reemplaza el VO completo de datos de contacto', () => {
      const cliente = Cliente.crear({ nombre: 'Almacén Lila' });
      const nuevo = DatosContacto.crear({ direccion: 'Freire 500', telefono: '412345678' });
      cliente.actualizarContacto(nuevo);
      expect(cliente.datosContacto.equals(nuevo)).toBe(true);
      expect(cliente.datosContacto.direccion).toBe('Freire 500');
    });
  });

  describe('asignarRut', () => {
    it('asigna y quita el RUT de un cliente normal', () => {
      const cliente = Cliente.crear({ nombre: 'Comercial Biobío SpA' });
      cliente.asignarRut(Rut.crear('12.345.678-5'));
      expect(cliente.rut?.valor).toBe('12345678-5');
      cliente.asignarRut(null);
      expect(cliente.rut).toBeNull();
    });

    it('RN-03: el Consumidor Final no puede recibir RUT', () => {
      const cf = Cliente.crearConsumidorFinal();
      expect(() => cf.asignarRut(Rut.crear('12.345.678-5'))).toThrow(ConsumidorFinalConRutException);
      expect(cf.rut).toBeNull();
    });

    it('RN-03: asignar null al Consumidor Final no lanza (sigue sin RUT)', () => {
      const cf = Cliente.crearConsumidorFinal();
      expect(() => cf.asignarRut(null)).not.toThrow();
      expect(cf.rut).toBeNull();
    });
  });

  describe('actualizarNotas', () => {
    it('actualiza las notas recortando espacios', () => {
      const cliente = Cliente.crear({ nombre: 'Almacén Lila' });
      cliente.actualizarNotas('  entrega solo martes  ');
      expect(cliente.notas).toBe('entrega solo martes');
    });
  });

  describe('desactivar / activar', () => {
    it("RN-05: desactiva un cliente normal y registra 'cliente.desactivado'", () => {
      const cliente = Cliente.crear({ nombre: 'Almacén Lila' });
      cliente.pullDomainEvents(); // drena el de creación
      cliente.desactivar();
      expect(cliente.activo).toBe(false);
      const eventos = cliente.pullDomainEvents();
      expect(eventos).toHaveLength(1);
      const evento = eventos[0] as ClienteDesactivadoEvent;
      expect(evento.eventName).toBe('cliente.desactivado');
      expect(evento.aggregateId).toBe(cliente.id.toString());
      expect(evento.nombre).toBe('Almacén Lila');
    });

    it('RN-05: desactivar dos veces es idempotente (un solo evento)', () => {
      const cliente = Cliente.crear({ nombre: 'Almacén Lila' });
      cliente.pullDomainEvents();
      cliente.desactivar();
      cliente.desactivar();
      expect(cliente.activo).toBe(false);
      expect(cliente.pullDomainEvents()).toHaveLength(1);
    });

    it('RN-05: activar vuelve a dejarlo disponible', () => {
      const cliente = Cliente.crear({ nombre: 'Almacén Lila' });
      cliente.desactivar();
      cliente.activar();
      expect(cliente.activo).toBe(true);
    });

    it('RN-04: el Consumidor Final no puede desactivarse y sigue activo', () => {
      const cf = Cliente.crearConsumidorFinal();
      expect(() => cf.desactivar()).toThrow(ConsumidorFinalIntocableException);
      expect(cf.activo).toBe(true);
    });
  });

  describe('desdePersistencia', () => {
    it('rehidrata el estado guardado SIN registrar eventos ni validar transiciones', () => {
      const id = UniqueEntityId.desde('11111111-1111-4111-8111-111111111111');
      const cliente = Cliente.desdePersistencia(
        {
          nombre: 'Comercial Biobío SpA',
          rut: Rut.crear('76.123.456-0'),
          datosContacto: DatosContacto.crear({ telefono: '412345678' }),
          esConsumidorFinal: false,
          activo: false,
          notas: 'moroso',
          razonSocial: 'Comercial Biobío SpA',
          giro: 'Abarrotes',
          direccion: 'Av 1',
          comuna: 'Conce',
          ciudad: 'Conce',
          topeFiado: null,
        },
        id,
      );
      expect(cliente.id.equals(id)).toBe(true);
      expect(cliente.activo).toBe(false);
      expect(cliente.notas).toBe('moroso');
      expect(cliente.pullDomainEvents()).toHaveLength(0);
    });

    it('dos instancias con el mismo id son la misma entidad (equals por identidad)', () => {
      const id = UniqueEntityId.desde('11111111-1111-4111-8111-111111111111');
      const props = {
        nombre: 'Fake',
        rut: Rut.crear('1-9'),
        datosContacto: DatosContacto.vacio(),
        esConsumidorFinal: false,
        activo: false,
        notas: '',
        razonSocial: '',
        giro: '',
        direccion: '',
        comuna: '',
        ciudad: '',
        topeFiado: null,
      };
      const a = Cliente.desdePersistencia({ ...props }, id);
      const b = Cliente.desdePersistencia({ ...props, nombre: 'B' }, id);
      expect(a.equals(b)).toBe(true);
      expect(a.equals(Cliente.crear({ nombre: 'A' }))).toBe(false);
    });
  });
});
