import { EstadoTenant } from './estado-tenant.vo';
import { EstadoTenantInvalidoException } from '../../tenancy.exceptions';

describe('EstadoTenant (VO)', () => {
  it('desdeCodigo acepta trial, activo, suspendido y solo_lectura', () => {
    expect(EstadoTenant.desdeCodigo('trial').esTrial()).toBe(true);
    expect(EstadoTenant.desdeCodigo('activo').esActivo()).toBe(true);
    expect(EstadoTenant.desdeCodigo('suspendido').esSuspendido()).toBe(true);
    expect(EstadoTenant.desdeCodigo('solo_lectura').esSoloLectura()).toBe(true);
  });

  it('rechaza un estado desconocido', () => {
    expect(() => EstadoTenant.desdeCodigo('borrado')).toThrow(EstadoTenantInvalidoException);
  });

  it('igualdad estructural con las constantes', () => {
    expect(EstadoTenant.desdeCodigo('trial').equals(EstadoTenant.TRIAL)).toBe(true);
    expect(EstadoTenant.TRIAL.equals(EstadoTenant.ACTIVO)).toBe(false);
  });
});
