import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { CodigoInvitacion } from './codigo-invitacion.entity';
import { CodigoInvitacionCanjeado } from '../events/codigo-invitacion-canjeado.event';
import { CodigoInvitacionInvalidoException, UsosMaximosInvalidosException, CodigoInvitacionInactivoException, CodigoInvitacionVencidoException, CodigoInvitacionAgotadoException } from '../../tenancy.exceptions';

const HOY = new Date('2026-07-10T12:00:00.000Z');
const MANANA = new Date('2026-07-11T12:00:00.000Z');

describe('CodigoInvitacion (agregado, registro con llave — Fase 3)', () => {
  describe('RN-16: creación', () => {
    it('normaliza el código a mayúsculas y nace activo con 0 usos', () => {
      const codigo = CodigoInvitacion.crear({
        codigo: '  biobio-2026 ',
        usosMaximos: 30,
        venceEl: MANANA,
      });
      expect(codigo.codigo).toBe('BIOBIO-2026');
      expect(codigo.activo).toBe(true);
      expect(codigo.usos).toBe(0);
      expect(codigo.usosRestantes).toBe(30);
      expect(codigo.venceEl).toEqual(MANANA);
      expect(codigo.domainEvents).toHaveLength(0);
    });

    it('sin venceEl no vence por fecha', () => {
      const codigo = CodigoInvitacion.crear({ codigo: 'DEMO-KEY', usosMaximos: 1 });
      expect(codigo.venceEl).toBeNull();
    });

    it('rechaza códigos malformados', () => {
      expect(() => CodigoInvitacion.crear({ codigo: '', usosMaximos: 1 })).toThrow(
        CodigoInvitacionInvalidoException,
      );
      expect(() => CodigoInvitacion.crear({ codigo: 'abc', usosMaximos: 1 })).toThrow(
        CodigoInvitacionInvalidoException, // menos de 4 caracteres
      );
      expect(() => CodigoInvitacion.crear({ codigo: 'con espacio', usosMaximos: 1 })).toThrow(
        CodigoInvitacionInvalidoException,
      );
    });

    it('rechaza usosMaximos no entero o menor a 1', () => {
      expect(() => CodigoInvitacion.crear({ codigo: 'BIOBIO', usosMaximos: 0 })).toThrow(
        UsosMaximosInvalidosException,
      );
      expect(() => CodigoInvitacion.crear({ codigo: 'BIOBIO', usosMaximos: 2.5 })).toThrow(
        UsosMaximosInvalidosException,
      );
      expect(() => CodigoInvitacion.crear({ codigo: 'BIOBIO', usosMaximos: -3 })).toThrow(
        UsosMaximosInvalidosException,
      );
    });
  });

  describe('RN-17: canjear', () => {
    it('consume un uso y registra codigo-invitacion.canjeado con usos restantes', () => {
      const codigo = CodigoInvitacion.crear({ codigo: 'BIOBIO-2026', usosMaximos: 2 });
      codigo.canjear(HOY);

      expect(codigo.usos).toBe(1);
      expect(codigo.usosRestantes).toBe(1);
      const eventos = codigo.pullDomainEvents();
      expect(eventos).toHaveLength(1);
      const evento = eventos[0] as CodigoInvitacionCanjeado;
      expect(evento.eventName).toBe('codigo-invitacion.canjeado');
      expect(evento.aggregateId).toBe(codigo.id.toString());
      expect(evento.codigo).toBe('BIOBIO-2026');
      expect(evento.usosRestantes).toBe(1);
    });

    it('el día exacto del vencimiento todavía vale; después no', () => {
      const codigo = CodigoInvitacion.crear({ codigo: 'BIOBIO', usosMaximos: 5, venceEl: HOY });
      codigo.canjear(new Date(HOY.getTime())); // mismo instante: válido
      expect(codigo.usos).toBe(1);
      expect(() => codigo.canjear(MANANA)).toThrow(CodigoInvitacionVencidoException);
    });

    it('rechaza el canje cuando se agotaron los usos', () => {
      const codigo = CodigoInvitacion.crear({ codigo: 'BIOBIO', usosMaximos: 1 });
      codigo.canjear(HOY);
      expect(() => codigo.canjear(HOY)).toThrow(CodigoInvitacionAgotadoException);
      expect(codigo.usos).toBe(1);
    });

    it('rechaza el canje de un código desactivado', () => {
      const codigo = CodigoInvitacion.crear({ codigo: 'BIOBIO', usosMaximos: 5 });
      codigo.desactivar();
      expect(() => codigo.canjear(HOY)).toThrow(CodigoInvitacionInactivoException);
    });

    it('desactivar es idempotente', () => {
      const codigo = CodigoInvitacion.crear({ codigo: 'BIOBIO', usosMaximos: 5 });
      codigo.desactivar();
      codigo.desactivar();
      expect(codigo.activo).toBe(false);
    });
  });

  describe('desdePersistencia', () => {
    it('rehidrata sin eventos ni validaciones', () => {
      const codigo = CodigoInvitacion.desdePersistencia(
        { codigo: 'BIOBIO-2026', usosMaximos: 30, usos: 12, venceEl: null, activo: false },
        UniqueEntityId.desde('codigo-1'),
      );
      expect(codigo.id.toString()).toBe('codigo-1');
      expect(codigo.usosRestantes).toBe(18);
      expect(codigo.activo).toBe(false);
      expect(codigo.domainEvents).toHaveLength(0);
    });
  });
});
