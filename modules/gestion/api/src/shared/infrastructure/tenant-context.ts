import { AsyncLocalStorage } from 'node:async_hooks';

/**
 * Contexto de tenant por request, vía AsyncLocalStorage. La capa HTTP abre un
 * scope con `run(tenantId, ...)` (un middleware lo toma del subdominio/header)
 * y todo lo que corre dentro —casos de uso, repositorios— ve ese tenant sin
 * tener que pasarlo por parámetro.
 *
 * EL AISLAMIENTO ES DE APLICACIÓN, NO DE BASE. Cada repositorio filtra por
 * `currentTenantId()`; no hay row-level security ni un schema por empresa.
 *
 * Se eligió así porque el filtro vive en un solo lugar por repositorio y se lee
 * en el código, mientras que una política de RLS vive en la base y no aparece
 * en ninguna revisión de PR. El costo es que la regla se sostiene por
 * disciplina: TODO repositorio nuevo filtra por tenant, sin excepción.
 *
 * Fuera de todo scope (tests de dominio, arranque) cae al centinela
 * `SIN_TENANT`, que no es un negocio: lo que corra bajo él ve vacío, y escribir
 * bajo él falla en vez de dejar la fila sin dueño (ver `TenantSubscriber`).
 */
const almacen = new AsyncLocalStorage<{ tenantId: string }>();

/**
 * EL VALOR QUE SIGNIFICA "ESTA PETICIÓN NO ES DE NINGÚN NEGOCIO".
 *
 * Es uno solo a propósito. Había dos: `'__default__'` acá, para cuando no hay
 * scope abierto, y `'__sin_tenant__'` en `auth-context.middleware.ts`, para
 * cuando hay scope pero el tenant no se pudo resolver. Dos nombres para la
 * misma respuesta —no sabemos de quién es esto— y, peor, dos modos de fallo
 * distintos aguas abajo: uno hacía que `TenantSubscriber` insertara la fila
 * SIN dueño, y el otro que la insertara con la cadena centinela adentro.
 *
 * ES UN UUID, y el nulo de los uuid. Antes era la cadena `'__sin_tenant__'`,
 * que servía mientras `tenant_id` fuera texto en casi todas las tablas. En las
 * que ya eran `uuid` esa cadena no daba "no encontrado" sino un error de
 * FORMATO: un modo de fallo distinto según en qué tabla cayera, que es
 * exactamente lo que un centinela no debe hacer.
 *
 * No se eligió `null` en su lugar, aunque semánticamente sea "no hay dueño".
 * `null` cambia la comparación: `tenant_id = $1` no matchea nada (bien), pero
 * un `findBy({ tenantId: null })` genera `IS NULL` y SÍ matchearía las filas
 * centinela. Sería aflojar el aislamiento por elegancia. Con el uuid nulo la
 * semántica queda idéntica a la de siempre: un valor que se compara con `=` y
 * no es de nadie.
 *
 * Ningún negocio puede tener este id: los tenants nacen con `uuid_generate_v4`,
 * que nunca produce todo ceros. Así que no matchea ninguna fila y todo lo que
 * corra bajo él ve vacío, que es el modo correcto de fallar: sin datos, no con
 * los de otro.
 */
export const SIN_TENANT = '00000000-0000-0000-0000-000000000000';

export const TenantContext = {
  /** Corre `fn` con el tenant dado activo. */
  run<T>(tenantId: string, fn: () => T): T {
    return almacen.run({ tenantId }, fn);
  },

  /** Tenant activo, o el centinela si no hay scope abierto. */
  currentTenantId(): string {
    return almacen.getStore()?.tenantId ?? SIN_TENANT;
  },
};
