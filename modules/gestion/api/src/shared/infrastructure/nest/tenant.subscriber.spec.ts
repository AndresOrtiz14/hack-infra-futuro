import { InsertEvent } from 'typeorm';
import { FilaSinTenantException, TenantSubscriber } from './tenant.subscriber';
import { TenantContext } from '../tenant-context';

/** Lo que el ORM pasa como entidad: un objeto con propiedades sueltas. */
type Fila = Record<string, unknown>;

/**
 * El estampado del `tenant_id`. Lo que se prueba es la DECISIÓN, no el
 * cableado de TypeORM: el `InsertEvent` se arma a mano con lo que el ORM
 * habría pasado.
 */
describe('TenantSubscriber · una fila sin dueño no se inserta', () => {
  const subscriber = new TenantSubscriber();

  const evento = (entidad: Fila, tabla = 'ventas_comprobantes'): InsertEvent<Fila> =>
    ({
      entity: entidad,
      metadata: {
        tableName: tabla,
        columns: [{ propertyName: 'tenantId', databaseName: 'tenant_id' }],
      },
    }) as unknown as InsertEvent<Fila>;

  it('LANZA si no hay negocio activo, en vez de insertar la fila sin dueño', () => {
    // El caso real: un cron mal envuelto, un script de `scripts/`, un seed.
    // Antes se saltaba el estampado en silencio y la fila quedaba invisible
    // para el negocio al que pertenecía y visible para nadie.
    const fila = {};

    expect(() => subscriber.beforeInsert(evento(fila))).toThrow(FilaSinTenantException);
  });

  it('el mensaje nombra la tabla, para no tener que adivinar de dónde salió', () => {
    expect(() => subscriber.beforeInsert(evento({}, 'tesoreria_cobros'))).toThrow(/tesoreria_cobros/);
  });

  it('con un negocio activo, estampa', () => {
    const fila: Fila = {};

    TenantContext.run('empresa-1', () => subscriber.beforeInsert(evento(fila)));

    expect(fila.tenantId).toBe('empresa-1');
  });

  it('si el repositorio ya puso el tenant, ese manda y no hace falta scope', () => {
    // Es el caso del alta de un negocio: la fila lleva el tenant recién creado,
    // no el del contexto, y el alta corre sin scope abierto.
    const fila: Fila = { tenantId: 'negocio-recien-creado' };

    expect(() => subscriber.beforeInsert(evento(fila))).not.toThrow();
    expect(fila.tenantId).toBe('negocio-recien-creado');
  });

  it('la entidad sin columna de tenant pasa derecho: no todo es del negocio', () => {
    const fila: Fila = {};
    const sinColumna = {
      entity: fila,
      metadata: { tableName: 'migrations', columns: [{ propertyName: 'id', databaseName: 'id' }] },
    } as unknown as InsertEvent<Fila>;

    expect(() => subscriber.beforeInsert(sinColumna)).not.toThrow();
  });
});
