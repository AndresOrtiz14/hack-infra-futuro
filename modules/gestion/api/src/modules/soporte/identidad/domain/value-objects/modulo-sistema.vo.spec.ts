import { ModuloDesconocidoException } from '../../identidad.exceptions';
import { CLAVES_MODULO, ModuloSistema } from './modulo-sistema.vo';

describe('ModuloSistema (RN-08: catálogo cerrado de claves del nav)', () => {
  it('acepta cada clave del catálogo', () => {
    for (const clave of CLAVES_MODULO) {
      expect(ModuloSistema.desdeClave(clave).clave).toBe(clave);
    }
  });

  it('incluye el mapeo nuevo: ventas (ex facturas), notas y fiscal', () => {
    expect(CLAVES_MODULO).toContain('ventas');
    expect(CLAVES_MODULO).toContain('notas_credito');
    expect(CLAVES_MODULO).toContain('fiscal');
    expect(CLAVES_MODULO).not.toContain('facturas');
  });

  it('una clave del catálogo de antes del 24-10-2026 se lee como la de hoy, sin lanzar', () => {
    // Llegan del front de antes, de una réplica vieja o de la base antes de
    // migrar: lanzar dejaba a la persona sin poder entrar.
    expect(ModuloSistema.desdeClave('notas_debito').clave).toBe('notas_credito');
    expect(ModuloSistema.desdeClave('rutas').clave).toBe('pedidos');
    expect(ModuloSistema.desdeClave('dashboard_avanzado').clave).toBe('reportes');
    expect(ModuloSistema.desdeClave('merma').clave).toBe('inventario');
    expect(ModuloSistema.desdeClave('precio_dia').clave).toBe('inventario');
  });

  it('una lista guardada de antes se lee sin lanzar: lo que salió se descarta y lo junto va una vez', () => {
    const claves = ModuloSistema.desdeClaves([
      'ventas',
      'notas_credito',
      'notas_debito',
      'caja_completa',
      'restriccion_alcohol',
      'fraccionamiento',
      'venta_por_pack',
    ]).map((m) => m.clave);
    expect(claves).toEqual(['ventas', 'notas_credito']);
    // Una clave que nunca existió sigue siendo un error de quien la mandó.
    expect(() => ModuloSistema.desdeClaves(['inventaroi'])).toThrow(ModuloDesconocidoException);
  });

  it('rechaza claves fuera del catálogo (incluida la vieja "facturas")', () => {
    expect(() => ModuloSistema.desdeClave('facturas')).toThrow(ModuloDesconocidoException);
    expect(() => ModuloSistema.desdeClave('inexistente')).toThrow(ModuloDesconocidoException);
    expect(() => ModuloSistema.desdeClave('')).toThrow(ModuloDesconocidoException);
  });

  it('todos() devuelve el catálogo completo', () => {
    // Sin número fijo a propósito: las claves salen del catálogo único, y
    // agregar un módulo de rubro (la merma fue el primero) no puede obligar a
    // tocar un test que no habla de eso.
    const todos = ModuloSistema.todos();
    expect(todos.map((m) => m.clave)).toEqual([...CLAVES_MODULO]);
    expect(todos.length).toBeGreaterThanOrEqual(15);
  });

  it('igualdad estructural por clave', () => {
    expect(ModuloSistema.desdeClave('ventas').equals(ModuloSistema.desdeClave('ventas'))).toBe(
      true,
    );
    expect(ModuloSistema.desdeClave('ventas').equals(ModuloSistema.desdeClave('remitos'))).toBe(
      false,
    );
  });
});
