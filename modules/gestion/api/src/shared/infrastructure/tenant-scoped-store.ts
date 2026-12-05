import { TenantContext } from './tenant-context';

/**
 * Mapa in-memory particionado por tenant: cada empresa tiene su propio
 * `Map<clave, T>` y `current()` devuelve el del tenant activo (TenantContext).
 * Base de todos los repositorios in-memory de la demo, para que los datos de
 * una botillería no se mezclen con los de un almacén.
 */
export class TenantScopedStore<T> {
  private readonly porTenant = new Map<string, Map<string, T>>();

  /** El mapa del tenant activo (lo crea vacío la primera vez). */
  current(): Map<string, T> {
    const tenantId = TenantContext.currentTenantId();
    let mapa = this.porTenant.get(tenantId);
    if (mapa === undefined) {
      mapa = new Map<string, T>();
      this.porTenant.set(tenantId, mapa);
    }
    return mapa;
  }

  /**
   * TODO lo guardado, de TODOS los negocios, con el negocio al lado.
   *
   * Es la puerta de atrás del aislamiento y el nombre lo dice a propósito: quien
   * la usa está saliendo del reparto por empresa y tiene que poder explicar por
   * qué. Hoy la usa una sola cosa: averiguar en qué negocios trabaja un correo
   * que Google ya verificó como propio de quien lo presenta.
   */
  todosLosNegocios(): { tenantId: string; valor: T }[] {
    const salida: { tenantId: string; valor: T }[] = [];
    for (const [tenantId, mapa] of this.porTenant) {
      for (const valor of mapa.values()) {
        salida.push({ tenantId, valor });
      }
    }
    return salida;
  }
}
