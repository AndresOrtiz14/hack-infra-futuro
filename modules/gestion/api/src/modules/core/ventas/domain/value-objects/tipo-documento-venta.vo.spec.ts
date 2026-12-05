import { TipoDocumentoVenta } from './tipo-documento-venta.vo';
import { TipoDocumentoVentaInvalidoException } from '../../ventas.exceptions';

describe('TipoDocumentoVenta', () => {
  it('expone los tres tipos comerciales: boleta, factura y ticket', () => {
    expect(TipoDocumentoVenta.BOLETA.codigo).toBe('boleta');
    expect(TipoDocumentoVenta.BOLETA.esBoleta()).toBe(true);
    expect(TipoDocumentoVenta.BOLETA.esFactura()).toBe(false);
    expect(TipoDocumentoVenta.FACTURA.codigo).toBe('factura');
    expect(TipoDocumentoVenta.FACTURA.esFactura()).toBe(true);
    expect(TipoDocumentoVenta.TICKET.codigo).toBe('ticket');
    expect(TipoDocumentoVenta.TICKET.esTicket()).toBe(true);
  });

  it('rehidrata desde código', () => {
    expect(TipoDocumentoVenta.desdeCodigo('boleta').equals(TipoDocumentoVenta.BOLETA)).toBe(true);
    expect(TipoDocumentoVenta.desdeCodigo('factura').equals(TipoDocumentoVenta.FACTURA)).toBe(true);
    expect(TipoDocumentoVenta.desdeCodigo('ticket').equals(TipoDocumentoVenta.TICKET)).toBe(true);
  });

  it('rechaza códigos desconocidos', () => {
    expect(() => TipoDocumentoVenta.desdeCodigo('')).toThrow(TipoDocumentoVentaInvalidoException);
    expect(() => TipoDocumentoVenta.desdeCodigo('otro')).toThrow(TipoDocumentoVentaInvalidoException);
  });

  it('igualdad estructural de VOs', () => {
    expect(TipoDocumentoVenta.BOLETA.equals(TipoDocumentoVenta.desdeCodigo('boleta'))).toBe(true);
    expect(TipoDocumentoVenta.BOLETA.equals(TipoDocumentoVenta.FACTURA)).toBe(false);
  });
});
