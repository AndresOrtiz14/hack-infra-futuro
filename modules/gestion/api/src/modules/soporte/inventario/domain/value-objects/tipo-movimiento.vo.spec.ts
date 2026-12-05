import { TipoMovimiento } from './tipo-movimiento.vo';
import { TipoMovimientoInvalidoException } from '../../inventario.exceptions';

describe('TipoMovimiento (RN-11: lista cerrada de tipos)', () => {
  it('expone los tres tipos con su código', () => {
    expect(TipoMovimiento.ENTRADA.codigo).toBe('entrada');
    expect(TipoMovimiento.SALIDA.codigo).toBe('salida');
    expect(TipoMovimiento.AJUSTE.codigo).toBe('ajuste');
  });

  it('desdeCodigo devuelve las instancias compartidas', () => {
    expect(TipoMovimiento.desdeCodigo('entrada')).toBe(TipoMovimiento.ENTRADA);
    expect(TipoMovimiento.desdeCodigo('salida')).toBe(TipoMovimiento.SALIDA);
    expect(TipoMovimiento.desdeCodigo('ajuste')).toBe(TipoMovimiento.AJUSTE);
  });

  it('RN-11: rechaza códigos fuera de la lista', () => {
    expect(() => TipoMovimiento.desdeCodigo('merma')).toThrow(TipoMovimientoInvalidoException);
    expect(() => TipoMovimiento.desdeCodigo('')).toThrow(TipoMovimientoInvalidoException);
    expect(() => TipoMovimiento.desdeCodigo('ENTRADA')).toThrow(TipoMovimientoInvalidoException);
  });

  it('igualdad estructural entre VOs', () => {
    expect(TipoMovimiento.ENTRADA.equals(TipoMovimiento.desdeCodigo('entrada'))).toBe(true);
    expect(TipoMovimiento.ENTRADA.equals(TipoMovimiento.SALIDA)).toBe(false);
    expect(TipoMovimiento.ENTRADA.equals(null)).toBe(false);
  });

  it('predicados esEntrada/esSalida/esAjuste', () => {
    expect(TipoMovimiento.ENTRADA.esEntrada()).toBe(true);
    expect(TipoMovimiento.ENTRADA.esSalida()).toBe(false);
    expect(TipoMovimiento.SALIDA.esSalida()).toBe(true);
    expect(TipoMovimiento.AJUSTE.esAjuste()).toBe(true);
  });
});
