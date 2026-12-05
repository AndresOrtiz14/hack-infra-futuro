import { DomainEvent } from '@shared/domain/domain-event';
import { Sucursal } from '@modules/tenancy/domain/entities/sucursal.entity';
import { OnTenantCreadoSembrarCuentasHandler } from './on-tenant-creado.handler';

const TENANT = '22222222-2222-4222-8222-222222222222';

const evento = {
  eventName: 'tenant.creado',
  aggregateId: TENANT,
  occurredOn: new Date(),
} as unknown as DomainEvent;

/**
 * EL HALLAZGO QUE FIJA ESTE SPEC (revisión adversaria del 25-08): el alta de un
 * negocio NO es una transacción. La fila del tenant y su `tenant.creado`
 * commitean juntos; la configuración y la casa matriz, después. Si el proceso
 * muere en ese hueco queda una fila `tenant.creado` pendiente de un negocio sin
 * ningún local — algo imposible antes del buzón, porque el evento no se
 * escribía en ninguna parte.
 *
 * Este handler la recibía, no encontraba casa matriz, escribía un `warn` y
 * RETORNABA BIEN. Retorno normal = el poller estampa `published_at`: el evento
 * durable que existe para que el negocio no nazca a medias se consumía en una
 * línea de log. Sin reintento, sin fracaso, sin campana.
 *
 * Ahora lanza, y el contrato P6 hace el resto.
 */
describe('OnTenantCreadoSembrarCuentasHandler · sin local, el evento no se da por entregado', () => {
  const busInerte = { subscribe: () => {} } as never;

  function handlerCon(locales: Sucursal[], sembrar = jest.fn(async () => ({ creado: true, cajaId: 'c1' }))) {
    const sucursales = { listar: async () => locales } as never;
    return {
      handler: new OnTenantCreadoSembrarCuentasHandler(busInerte, { execute: sembrar } as never, sucursales),
      sembrar,
    };
  }

  /** El `manejar` privado es lo que el bus invoca; se llama igual desde acá. */
  const manejar = (h: OnTenantCreadoSembrarCuentasHandler) =>
    (h as unknown as { manejar: (e: DomainEvent) => Promise<void> }).manejar(evento);

  it('con casa matriz siembra las cuentas del negocio en ELLA', async () => {
    const casaMatriz = Sucursal.crear({ nombre: 'Casa matriz', esCasaMatriz: true });
    const { handler, sembrar } = handlerCon([casaMatriz]);

    await manejar(handler);

    expect(sembrar).toHaveBeenCalledWith({ esCasaMatriz: true });
  });

  it('SIN NINGÚN LOCAL lanza, para que el buzón reintente y termine avisando', async () => {
    const { handler, sembrar } = handlerCon([]);

    // Antes esto resolvía sin error y el poller marcaba el evento como
    // publicado: el alta trunca quedaba sembrada a medias y en silencio.
    await expect(manejar(handler)).rejects.toThrow(/no tiene ningún local/);
    expect(sembrar).not.toHaveBeenCalled();
  });

  it('si no hay casa matriz pero sí un local, se siembra ahí en vez de fallar', async () => {
    // Un negocio migrado a mano puede no tener la marca de casa matriz. Tiene
    // un cajón igual, y eso alcanza para sembrarle sus cuentas.
    const unico = Sucursal.crear({ nombre: 'Local único', esCasaMatriz: false });
    const { handler, sembrar } = handlerCon([unico]);

    await manejar(handler);

    expect(sembrar).toHaveBeenCalledTimes(1);
  });
});
