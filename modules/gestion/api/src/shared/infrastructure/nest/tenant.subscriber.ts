import { EventSubscriber, EntitySubscriberInterface, InsertEvent } from 'typeorm';
import { TenantContext, SIN_TENANT } from '../tenant-context';

/** La fila que se quiso insertar no tiene de quién ser. */
export class FilaSinTenantException extends Error {
  readonly code = 'FILA_SIN_TENANT';

  constructor(tabla: string) {
    super(
      `Se intentó insertar en "${tabla}" sin ningún negocio activo. Una fila sin dueño es ` +
        'invisible para el negocio al que pertenece y visible para nadie. Si esto viene de un ' +
        'cron o de un script, envolvelo en TenantContext.run(tenantId, ...).',
    );
    this.name = 'FilaSinTenantException';
  }
}

@EventSubscriber()
export class TenantSubscriber implements EntitySubscriberInterface {
  /**
   * Estampa el `tenant_id` de la fila que se está insertando, si la entidad
   * tiene esa columna y el repositorio no lo puso él mismo.
   *
   * LANZA CUANDO NO HAY TENANT, y ese es el cambio. Antes se saltaba el
   * estampado en silencio: una escritura hecha fuera de todo scope —un cron mal
   * envuelto, un script de `scripts/`, un seed— insertaba la fila sin dueño y
   * nadie se enteraba. Y una petición con scope abierto pero sin tenant
   * resoluble la insertaba con la cadena centinela adentro, que es basura con
   * forma de dato.
   *
   * Una fila sin dueño es peor que una excepción: no aparece en ninguna
   * consulta del negocio al que debería pertenecer, así que el problema se
   * descubre cuando alguien reclama que le falta algo, no cuando se escribió.
   */
  beforeInsert(event: InsertEvent<any>) {
    if (!event.entity) return;

    const columna = event.metadata.columns.find(
      (c) => c.propertyName === 'tenantId' || c.databaseName === 'tenant_id',
    );
    if (!columna) return;

    // El repositorio ya lo puso: manda él. Es el caso del alta de un negocio,
    // que escribe el tenant recién creado y no el del contexto.
    if (event.entity[columna.propertyName]) return;

    const actual = TenantContext.currentTenantId();
    if (actual === SIN_TENANT) {
      throw new FilaSinTenantException(event.metadata.tableName);
    }

    event.entity[columna.propertyName] = actual;
  }
}
