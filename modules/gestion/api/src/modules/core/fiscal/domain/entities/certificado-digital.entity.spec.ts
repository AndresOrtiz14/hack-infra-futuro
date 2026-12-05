import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Rut } from '@shared/domain/value-objects/rut.vo';
import { CertificadoPorVencer } from '../events/certificado-por-vencer.event';
import { CertificadoVencido } from '../events/certificado-vencido.event';

import { CertificadoDigital } from './certificado-digital.entity';
import { CertificadoVencidoException } from '../../fiscal.exceptions';

const RUT = Rut.crear('76123456-0');
// Medianoche LOCAL (new Date(y, m, d)) para que la escalera de días no dependa
// del huso ni del horario de verano (mes 6 = julio): vence el 10-jul-2026 local.
const NOT_VALID_AFTER = new Date(2026, 6, 10);

const cert = () =>
  CertificadoDigital.crear({
    rutContribuyente: RUT,
    notValidAfter: NOT_VALID_AFTER,
    serie: 'cert-alias-1',
  });

describe('CertificadoDigital', () => {
  describe('creación', () => {
    it('guarda RUT, notValidAfter y serie, sin eventos', () => {
      const c = cert();
      expect(c.rutContribuyente.valor).toBe('76123456-0');
      expect(c.serie).toBe('cert-alias-1');
      expect(c.notValidAfter).toBe(NOT_VALID_AFTER);
      expect(c.domainEvents).toHaveLength(0);
    });
  });

  describe('vigencia (RN-12, reloj por parámetro)', () => {
    it('estaVigente antes del notValidAfter, no después', () => {
      const c = cert();
      expect(c.estaVigente(new Date(2026, 5, 1))).toBe(true);
      expect(c.estaVigente(NOT_VALID_AFTER)).toBe(false); // justo al vencer
      expect(c.estaVigente(new Date(2026, 7, 1))).toBe(false);
    });

    it('exigirVigencia no lanza si está vigente', () => {
      const c = cert();
      expect(() => c.exigirVigencia(new Date(2026, 5, 1))).not.toThrow();
    });

    it('exigirVigencia lanza CertificadoVencidoException si venció', () => {
      const c = cert();
      expect(() => c.exigirVigencia(new Date(2026, 7, 1))).toThrow(CertificadoVencidoException);
    });
  });

  describe('escalera de alertas: una vez por nivel (RN-13)', () => {
    it('nivelAlerta null lejos del vencimiento', () => {
      const c = cert();
      expect(c.nivelAlerta(new Date(2026, 3, 1))).toBeNull();
    });

    it('devuelve los peldaños 60/30/15/7', () => {
      const c = cert();
      expect(c.nivelAlerta(new Date(2026, 4, 20))).toBe(60);
      expect(c.nivelAlerta(new Date(2026, 5, 20))).toBe(30);
      expect(c.nivelAlerta(new Date(2026, 5, 30))).toBe(15);
      expect(c.nivelAlerta(new Date(2026, 6, 5))).toBe(7);
    });

    it('emite CertificadoPorVencer una vez por peldaño con el RUT', () => {
      const c = cert();
      c.evaluarAlertaVencimiento(new Date(2026, 5, 30)); // nivel 15
      const eventos = c.pullDomainEvents();
      expect(eventos).toHaveLength(1);
      const evento = eventos[0] as CertificadoPorVencer;
      expect(evento).toBeInstanceOf(CertificadoPorVencer);
      expect(evento.eventName).toBe('certificado.por_vencer');
      expect(evento.aggregateId).toBe(c.id.toString());
      expect(evento.rutContribuyente).toBe('76123456-0');
      expect(evento.nivel).toBe(15);
      expect(evento.occurredOn).toBeInstanceOf(Date);

      // mismo peldaño: no reemite
      c.evaluarAlertaVencimiento(new Date(2026, 6, 1));
      expect(c.pullDomainEvents()).toHaveLength(0);
    });

    it('al escalar de peldaño vuelve a emitir', () => {
      const c = cert();
      c.evaluarAlertaVencimiento(new Date(2026, 5, 20)); // 30
      expect(c.pullDomainEvents()).toHaveLength(1);
      c.evaluarAlertaVencimiento(new Date(2026, 6, 5)); // 7
      const eventos = c.pullDomainEvents();
      expect(eventos).toHaveLength(1);
      expect((eventos[0] as CertificadoPorVencer).nivel).toBe(7);
    });
  });

  /**
   * DESPUÉS DE LOS 7 DÍAS NO HABÍA NADA: el día que vencía y todos los que
   * siguieron, el SII rechazaba cada documento y nadie se enteraba.
   */
  describe('el último día y después', () => {
    it('el día que vence avisa que vence, todavía vigente', () => {
      const c = cert();
      c.evaluarAlertaVencimiento(new Date(2026, 6, 9, 12, 0)); // 12 horas antes
      const eventos = c.pullDomainEvents();
      expect(eventos).toHaveLength(1);
      expect(eventos[0]).toBeInstanceOf(CertificadoVencido);
      expect((eventos[0] as CertificadoVencido).yaVencio).toBe(false);
      expect((eventos[0] as CertificadoVencido).venceEl).toBe(NOT_VALID_AFTER.toISOString());
    });

    it('vencido, avisa en CADA revisión, no una vez', () => {
      const c = cert();
      for (const dia of [10, 11, 25]) {
        c.evaluarAlertaVencimiento(new Date(2026, 6, dia, 0, 5));
        const eventos = c.pullDomainEvents();
        expect(eventos).toHaveLength(1);
        expect(eventos[0]).toBeInstanceOf(CertificadoVencido);
        expect((eventos[0] as CertificadoVencido).yaVencio).toBe(true);
      }
    });

    it('se calla cuando no corresponde (otro certificado sirve, o el negocio no emite)', () => {
      const c = cert();
      c.evaluarAlertaVencimiento(new Date(2026, 6, 12), { avisarVencido: false });
      expect(c.pullDomainEvents()).toHaveLength(0);
    });
  });

  describe('rehidratación', () => {
    it('desdePersistencia restaura sin eventos', () => {
      const c = CertificadoDigital.desdePersistencia(
        { rutContribuyente: RUT, notValidAfter: NOT_VALID_AFTER, serie: 's' },
        UniqueEntityId.desde('cert-1'),
      );
      expect(c.id.toString()).toBe('cert-1');
      expect(c.domainEvents).toHaveLength(0);
    });

    /**
     * EL PELDAÑO AVISADO SOBREVIVE A LA BASE (hallazgo F2.7 del ciclo fiscal,
     * 01-12-2026). Vivía solo en memoria: cada revisión diaria leía el
     * certificado de nuevo, sin peldaño, y volvía a mandar el mismo aviso
     * todos los días durante unos 58 días.
     */
    it('rehidratado con el peldaño ya avisado, no lo repite', () => {
      const c = CertificadoDigital.desdePersistencia(
        { rutContribuyente: RUT, notValidAfter: NOT_VALID_AFTER, serie: 's', ultimoNivelNotificado: 60 },
        UniqueEntityId.desde('cert-1'),
      );

      c.evaluarAlertaVencimiento(new Date(2026, 5, 1)); // faltan 39 días: peldaño 60

      expect(c.domainEvents).toHaveLength(0);
      expect(c.ultimoNivelNotificado).toBe(60);
    });

    it('rehidratado con un peldaño anterior, avisa el siguiente', () => {
      const c = CertificadoDigital.desdePersistencia(
        { rutContribuyente: RUT, notValidAfter: NOT_VALID_AFTER, serie: 's', ultimoNivelNotificado: 60 },
        UniqueEntityId.desde('cert-1'),
      );

      c.evaluarAlertaVencimiento(new Date(2026, 5, 20)); // faltan 20 días: peldaño 30

      expect(c.domainEvents).toHaveLength(1);
      expect(c.ultimoNivelNotificado).toBe(30);
    });
  });
});
