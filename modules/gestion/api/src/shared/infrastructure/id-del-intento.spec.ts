import { TenantContext } from './tenant-context';
import { idDelIntento } from './id-del-intento';

describe('idDelIntento', () => {
  const tenantA = '11111111-1111-4111-8111-111111111111';
  const tenantB = '22222222-2222-4222-8222-222222222222';

  it('la misma clave en el mismo negocio da siempre el mismo id', () => {
    const uno = TenantContext.run(tenantA, () => idDelIntento('gasto', 'k1'));
    const otro = TenantContext.run(tenantA, () => idDelIntento('gasto', ' k1 '));
    expect(uno).toBeDefined();
    expect(otro).toBe(uno);
  });

  it('la misma clave en otro negocio o en otra pantalla es otro id', () => {
    const base = TenantContext.run(tenantA, () => idDelIntento('gasto', 'k1'));
    expect(TenantContext.run(tenantB, () => idDelIntento('gasto', 'k1'))).not.toBe(base);
    expect(TenantContext.run(tenantA, () => idDelIntento('servicio', 'k1'))).not.toBe(base);
  });

  it('sin clave no hay id: el caso de uso sortea uno como siempre', () => {
    expect(TenantContext.run(tenantA, () => idDelIntento('gasto', undefined))).toBeUndefined();
    expect(TenantContext.run(tenantA, () => idDelIntento('gasto', '  '))).toBeUndefined();
  });
});
