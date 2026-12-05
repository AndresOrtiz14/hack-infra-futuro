import { Subdominio, SUBDOMINIOS_RESERVADOS } from './subdominio.vo';
import { SubdominioInvalidoException, SubdominioReservadoException } from '../../tenancy.exceptions';

describe('Subdominio (VO)', () => {
  describe('RN-02: formato (3-40, minúsculas/dígitos/guiones internos) y normalización', () => {
    it('acepta un subdominio válido y lo normaliza a minúsculas', () => {
      expect(Subdominio.crear('  Verduleria-Norte  ').valor).toBe('verduleria-norte');
      expect(Subdominio.crear('abc').valor).toBe('abc');
      expect(Subdominio.crear('pyme2026').valor).toBe('pyme2026');
    });

    it('acepta exactamente 3 y exactamente 40 caracteres (bordes)', () => {
      expect(Subdominio.crear('ab1').valor).toBe('ab1');
      const cuarenta = 'a'.repeat(40);
      expect(Subdominio.crear(cuarenta).valor).toBe(cuarenta);
    });

    it('rechaza menos de 3 o más de 40 caracteres', () => {
      expect(() => Subdominio.crear('ab')).toThrow(SubdominioInvalidoException);
      expect(() => Subdominio.crear('a'.repeat(41))).toThrow(SubdominioInvalidoException);
    });

    it('rechaza guiones al principio o al final (solo internos)', () => {
      expect(() => Subdominio.crear('-abc')).toThrow(SubdominioInvalidoException);
      expect(() => Subdominio.crear('abc-')).toThrow(SubdominioInvalidoException);
    });

    it('rechaza caracteres fuera de [a-z0-9-] y vacíos', () => {
      expect(() => Subdominio.crear('con espacio')).toThrow(SubdominioInvalidoException);
      expect(() => Subdominio.crear('acento-ñoño')).toThrow(SubdominioInvalidoException);
      expect(() => Subdominio.crear('con.punto')).toThrow(SubdominioInvalidoException);
      expect(() => Subdominio.crear('')).toThrow(SubdominioInvalidoException);
    });
  });

  describe('RN-03: subdominios reservados', () => {
    it('rechaza cada subdominio de la lista de reservados', () => {
      for (const reservado of SUBDOMINIOS_RESERVADOS) {
        expect(() => Subdominio.crear(reservado)).toThrow(SubdominioReservadoException);
      }
    });

    it.each(['login', 'pagos', 'seguridad', 'sii', 'flow', 'facturas', 'servidor'])(
      'no entrega %s: sirve para hacerse pasar por la plataforma, el SII o la pasarela',
      (nombre) => {
        expect(() => Subdominio.crear(nombre)).toThrow(SubdominioReservadoException);
      },
    );

    it('rechaza reservados también en mayúsculas (normaliza antes de chequear)', () => {
      expect(() => Subdominio.crear('WWW')).toThrow(SubdominioReservadoException);
      expect(() => Subdominio.crear('Sucy')).toThrow(SubdominioReservadoException);
    });

    it('rechaza restaurant: lo ocupa el sistema de restaurant', () => {
      expect(() => Subdominio.crear('restaurant')).toThrow(SubdominioReservadoException);
    });
  });

  it('igualdad estructural de VO', () => {
    expect(Subdominio.crear('Demo-2').equals(Subdominio.crear('demo-2'))).toBe(true);
    expect(Subdominio.crear('demo-2').equals(Subdominio.crear('demo-3'))).toBe(false);
  });
});
