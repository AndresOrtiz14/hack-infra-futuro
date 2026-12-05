import { MotivoMovimiento } from './motivo-movimiento.vo';
import { MotivoMovimientoInvalidoException } from '../../inventario.exceptions';

describe('MotivoMovimiento (RN-11: lista cerrada de motivos)', () => {
  it('expone los ocho motivos y desdeCodigo devuelve las instancias compartidas', () => {
    const codigos = [
      'venta',
      'anulacion_venta',
      'compra',
      'ajuste_manual',
      'reposicion',
      'remito',
      'anulacion_remito',
      'inicial',
    ];
    for (const codigo of codigos) {
      const motivo = MotivoMovimiento.desdeCodigo(codigo);
      expect(motivo.codigo).toBe(codigo);
    }
    expect(MotivoMovimiento.desdeCodigo('venta')).toBe(MotivoMovimiento.VENTA);
    expect(MotivoMovimiento.desdeCodigo('inicial')).toBe(MotivoMovimiento.INICIAL);
  });

  it('RN-11: rechaza códigos fuera de la lista', () => {
    expect(() => MotivoMovimiento.desdeCodigo('regalo')).toThrow(
      MotivoMovimientoInvalidoException,
    );
    expect(() => MotivoMovimiento.desdeCodigo('')).toThrow(MotivoMovimientoInvalidoException);
    expect(() => MotivoMovimiento.desdeCodigo('VENTA')).toThrow(MotivoMovimientoInvalidoException);
  });

  it('igualdad estructural entre VOs', () => {
    expect(MotivoMovimiento.VENTA.equals(MotivoMovimiento.desdeCodigo('venta'))).toBe(true);
    expect(MotivoMovimiento.VENTA.equals(MotivoMovimiento.COMPRA)).toBe(false);
    expect(MotivoMovimiento.VENTA.equals(null)).toBe(false);
  });
});
