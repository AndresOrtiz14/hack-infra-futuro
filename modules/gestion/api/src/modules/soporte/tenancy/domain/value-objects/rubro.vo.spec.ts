import { Rubro } from './rubro.vo';
import { RubroInvalidoException } from '../../tenancy.exceptions';

describe('Rubro (VO)', () => {
  it('desdeCodigo acepta los cuatro rubros de hoy', () => {
    for (const codigo of ['almacen', 'botilleria', 'panaderia', 'distribuidora']) {
      expect(Rubro.desdeCodigo(codigo).codigo).toBe(codigo);
    }
  });

  it('los tres que se juntaron el 24-10-2026 se leen como el rubro junto', () => {
    // El registro de la vitrina de antes, o un enlace guardado, los sigue
    // mandando: responder que el rubro no existe dejaba al comerciante fuera.
    expect(Rubro.desdeCodigo('generico').codigo).toBe('almacen');
    expect(Rubro.desdeCodigo('verduleria').codigo).toBe('almacen');
    expect(Rubro.desdeCodigo('bodega').codigo).toBe('distribuidora');
  });

  it('rechaza un código desconocido', () => {
    expect(() => Rubro.desdeCodigo('ferreteria')).toThrow(RubroInvalidoException);
    expect(() => Rubro.desdeCodigo('')).toThrow(RubroInvalidoException);
  });

  it('igualdad estructural con las constantes', () => {
    expect(Rubro.desdeCodigo('verduleria').equals(Rubro.ALMACEN)).toBe(true);
    expect(Rubro.ALMACEN.equals(Rubro.PANADERIA)).toBe(false);
  });
});
