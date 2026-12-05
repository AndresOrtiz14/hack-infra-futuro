import { AccionAuditoriaDesconocidaException } from '../../identidad.exceptions';
import { AccionAuditoria, CLAVES_ACCION_AUDITORIA } from './accion-auditoria.vo';

describe('AccionAuditoria (RN-14: catálogo cerrado de acciones)', () => {
  it('acepta cada acción del catálogo', () => {
    for (const clave of CLAVES_ACCION_AUDITORIA) {
      expect(AccionAuditoria.desdeClave(clave).clave).toBe(clave);
    }
  });

  it('incluye las acciones nuevas (anular, logout) y fiscal en vez de afip', () => {
    expect(CLAVES_ACCION_AUDITORIA).toContain('anular');
    expect(CLAVES_ACCION_AUDITORIA).toContain('logout');
    expect(CLAVES_ACCION_AUDITORIA).toContain('fiscal');
    expect(CLAVES_ACCION_AUDITORIA).not.toContain('afip');
  });

  it('rechaza acciones desconocidas', () => {
    expect(() => AccionAuditoria.desdeClave('afip')).toThrow(AccionAuditoriaDesconocidaException);
    expect(() => AccionAuditoria.desdeClave('')).toThrow(AccionAuditoriaDesconocidaException);
  });

  it('igualdad estructural por clave', () => {
    expect(AccionAuditoria.desdeClave('crear').equals(AccionAuditoria.desdeClave('crear'))).toBe(
      true,
    );
    expect(AccionAuditoria.desdeClave('crear').equals(AccionAuditoria.desdeClave('editar'))).toBe(
      false,
    );
  });
});
