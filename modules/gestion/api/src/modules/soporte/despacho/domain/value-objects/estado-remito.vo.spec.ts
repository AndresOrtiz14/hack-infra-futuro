import { EstadoRemito } from './estado-remito.vo';
import { EstadoRemitoInvalidoException } from '../../despacho.exceptions';

describe('EstadoRemito', () => {
  describe('desdeCodigo', () => {
    it('devuelve la instancia canónica de cada estado del ciclo', () => {
      expect(EstadoRemito.desdeCodigo('borrador')).toBe(EstadoRemito.BORRADOR);
      expect(EstadoRemito.desdeCodigo('emitido')).toBe(EstadoRemito.EMITIDO);
      expect(EstadoRemito.desdeCodigo('facturado')).toBe(EstadoRemito.FACTURADO);
      expect(EstadoRemito.desdeCodigo('anulado')).toBe(EstadoRemito.ANULADO);
    });

    it('rechaza un código desconocido con EstadoRemitoInvalidoException', () => {
      expect(() => EstadoRemito.desdeCodigo('recibido')).toThrow(EstadoRemitoInvalidoException);
      expect(() => EstadoRemito.desdeCodigo('')).toThrow(EstadoRemitoInvalidoException);
    });

    it("no acepta 'volvio' ni 'recibido': el circuito de recepción argentino no se porta", () => {
      // Decisión documentada en spec.md: el ciclo acá es simple.
      expect(() => EstadoRemito.desdeCodigo('volvio')).toThrow(EstadoRemitoInvalidoException);
    });
  });

  describe('helpers de estado', () => {
    it('cada estado responde solo por sí mismo', () => {
      expect(EstadoRemito.BORRADOR.esBorrador()).toBe(true);
      expect(EstadoRemito.BORRADOR.esEmitido()).toBe(false);
      expect(EstadoRemito.EMITIDO.esEmitido()).toBe(true);
      expect(EstadoRemito.EMITIDO.esFacturado()).toBe(false);
      expect(EstadoRemito.FACTURADO.esFacturado()).toBe(true);
      expect(EstadoRemito.FACTURADO.esAnulado()).toBe(false);
      expect(EstadoRemito.ANULADO.esAnulado()).toBe(true);
      expect(EstadoRemito.ANULADO.esBorrador()).toBe(false);
    });

    it('expone su código', () => {
      expect(EstadoRemito.EMITIDO.codigo).toBe('emitido');
    });
  });

  describe('igualdad (ValueObject)', () => {
    it('dos referencias al mismo estado son iguales estructuralmente', () => {
      expect(EstadoRemito.desdeCodigo('facturado').equals(EstadoRemito.FACTURADO)).toBe(true);
    });

    it('estados distintos no son iguales', () => {
      expect(EstadoRemito.BORRADOR.equals(EstadoRemito.EMITIDO)).toBe(false);
      expect(EstadoRemito.BORRADOR.equals(null)).toBe(false);
    });
  });
});
