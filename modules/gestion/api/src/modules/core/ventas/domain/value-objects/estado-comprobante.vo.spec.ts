
import { EstadoComprobante } from './estado-comprobante.vo';
import { EstadoComprobanteInvalidoException } from '../../ventas.exceptions';


describe('EstadoComprobante', () => {
  it('expone los cinco estados del ciclo de vida', () => {
    expect(EstadoComprobante.BORRADOR.esBorrador()).toBe(true);
    expect(EstadoComprobante.EMITIDA.esEmitida()).toBe(true);
    expect(EstadoComprobante.CONGELADA.esCongelada()).toBe(true);
    expect(EstadoComprobante.RECHAZADA.esRechazada()).toBe(true);
    expect(EstadoComprobante.ANULADA.esAnulada()).toBe(true);
    
    expect(EstadoComprobante.BORRADOR.esEmitida()).toBe(false);
    expect(EstadoComprobante.EMITIDA.esAnulada()).toBe(false);
  });

  it('rehidrata desde código', () => {
    expect(EstadoComprobante.desdeCodigo('borrador').equals(EstadoComprobante.BORRADOR)).toBe(true);
    expect(EstadoComprobante.desdeCodigo('emitida').equals(EstadoComprobante.EMITIDA)).toBe(true);
    expect(EstadoComprobante.desdeCodigo('congelada').equals(EstadoComprobante.CONGELADA)).toBe(true);
    expect(EstadoComprobante.desdeCodigo('rechazada').equals(EstadoComprobante.RECHAZADA)).toBe(true);
    expect(EstadoComprobante.desdeCodigo('anulada').equals(EstadoComprobante.ANULADA)).toBe(true);
  });

  it('rechaza códigos desconocidos', () => {
    expect(() => EstadoComprobante.desdeCodigo('pendiente')).toThrow(EstadoComprobanteInvalidoException);
    expect(() => EstadoComprobante.desdeCodigo('')).toThrow(EstadoComprobanteInvalidoException);
  });

  it('igualdad estructural de VOs', () => {
    expect(EstadoComprobante.BORRADOR.equals(EstadoComprobante.desdeCodigo('borrador'))).toBe(true);
    expect(EstadoComprobante.BORRADOR.equals(EstadoComprobante.EMITIDA)).toBe(false);
  });
});
