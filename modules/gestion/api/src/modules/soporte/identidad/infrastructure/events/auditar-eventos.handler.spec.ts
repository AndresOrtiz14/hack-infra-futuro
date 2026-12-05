import { DomainEvent } from '@shared/domain/domain-event';
import { DomainEventBus } from '@shared/infrastructure/nest/domain-event-bus';
import { SucursalContext } from '@shared/infrastructure/sucursal-context';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { UsuarioContext } from '@shared/infrastructure/usuario-context';
import { RegistrarAccionAuditoriaUseCase } from '../../application/auditoria/registrar-accion-auditoria.use-case';
import { InMemoryRegistroAuditoriaRepository } from '../persistence/in-memory/in-memory-registro-auditoria.repository';
import { InMemoryUsuarioRepository } from '../persistence/in-memory/in-memory-usuario.repository';
import { AuditarEventosHandler, claveUnicaDelEvento } from './auditar-eventos.handler';

const TENANT = '00000000-0000-4000-8000-000000000001';
const CAJERA = '11111111-1111-1111-1111-111111111111';
const LOCAL = '22222222-2222-2222-2222-222222222222';

/** Un `comprobante.anulado` como lo arma ventas: con la fecha viva. */
function anulacion(): DomainEvent & Record<string, unknown> {
  return {
    eventName: 'comprobante.anulado',
    aggregateId: 'venta-1',
    occurredOn: new Date('2026-10-18T14:32:00.123Z'),
    clienteId: 'cliente-1',
    folio: 123,
  };
}

/** El mismo evento como sale del buzón: JSON, con la fecha en texto y quién lo hizo. */
function comoDelBuzon(evento: DomainEvent & Record<string, unknown>, actorId?: string): DomainEvent {
  return JSON.parse(JSON.stringify(actorId ? { ...evento, actorId } : evento)) as DomainEvent;
}

describe('AuditarEventosHandler', () => {
  let repo: InMemoryRegistroAuditoriaRepository;
  let bus: DomainEventBus;
  let handler: AuditarEventosHandler;

  beforeEach(() => {
    repo = new InMemoryRegistroAuditoriaRepository();
    bus = new DomainEventBus();
    handler = new AuditarEventosHandler(bus, new RegistrarAccionAuditoriaUseCase(repo, new InMemoryUsuarioRepository()));
    handler.onModuleInit();
  });

  const enElNegocio = <T>(fn: () => Promise<T>) => TenantContext.run(TENANT, fn);
  const anotados = () => enElNegocio(() => repo.listar({ limite: 100 }));

  it('camino rápido: anota la anulación con la persona y el local de la sesión', async () => {
    await enElNegocio(() =>
      UsuarioContext.run(CAJERA, () => SucursalContext.runEn(LOCAL, () => bus.publish([anulacion()]))),
    );
    const [fila, ...resto] = await anotados();
    expect(resto).toEqual([]);
    expect(fila.que).toBe('venta.anulada');
    expect(fila.entidad).toBe('venta');
    expect(fila.objetoId).toBe('venta-1');
    expect(fila.usuarioId?.toString()).toBe(CAJERA);
    expect(fila.sucursalId).toBe(LOCAL);
    expect(fila.detalle).toBe('Anuló la venta N° 123');
    expect(fila.origen).toBe('evento');
    expect(fila.occurredOn.toISOString()).toBe('2026-10-18T14:32:00.123Z');
  });

  it('el mismo evento por los dos caminos (fecha viva y fecha en texto) deja UNA sola fila', async () => {
    await enElNegocio(() => UsuarioContext.run(CAJERA, () => bus.publish([anulacion()])));
    await enElNegocio(() => UsuarioContext.run(null, () => bus.publishStrict(comoDelBuzon(anulacion(), CAJERA))));
    expect(await anotados()).toHaveLength(1);
  });

  it('por el buzón, sin persona en el contexto, la toma del actorId del payload', async () => {
    await enElNegocio(() => UsuarioContext.run(null, () => bus.publishStrict(comoDelBuzon(anulacion(), CAJERA))));
    const [fila] = await anotados();
    expect(fila.usuarioId?.toString()).toBe(CAJERA);
  });

  it('la clave no depende de por dónde llegó la fecha', () => {
    const vivo = anulacion();
    expect(claveUnicaDelEvento(vivo)).toBe(claveUnicaDelEvento(comoDelBuzon(vivo) as never));
    expect(claveUnicaDelEvento(vivo)).toBe('comprobante.anulado:venta-1:2026-10-18T14:32:00.123Z');
  });

  it('un borrador sin número se anota como descartado, no como venta anulada', async () => {
    await enElNegocio(() => bus.publish([{ ...anulacion(), folio: 0 } as DomainEvent]));
    const [fila] = await anotados();
    expect(fila.que).toBe('venta.descartada');
    expect(fila.detalle).toBe('Descartó el borrador');
  });

  it('el rechazo del SII figura a nombre del SII y va a la ficha del documento de origen', async () => {
    await enElNegocio(() =>
      UsuarioContext.run(CAJERA, () =>
        bus.publish([
          {
            eventName: 'dte.rechazado',
            aggregateId: 'dte-9',
            occurredOn: new Date(),
            documentoOrigenId: 'nota-1',
            tipoDte: 61,
            folio: 77,
            glosa: 'Monto no cuadra',
          } as DomainEvent,
        ]),
      ),
    );
    const [fila] = await anotados();
    expect(fila.usuarioId).toBeNull();
    expect(fila.usuarioNombre).toBe('SII');
    expect(fila.entidad).toBe('nota-credito');
    expect(fila.objetoId).toBe('nota-1');
    expect(fila.detalle).toBe('El SII no aceptó el documento N° 77: Monto no cuadra');
  });

  it('el precio con su antes y después, llegue el Money vivo o como { pesos }', async () => {
    await enElNegocio(() =>
      bus.publishStrict({
        eventName: 'producto.precio-actualizado',
        aggregateId: 'prod-1',
        occurredOn: '2026-10-18T10:00:00.000Z',
        precioAnterior: { pesos: 1000 },
        precioNuevo: { pesos: 1290 },
      } as unknown as DomainEvent),
    );
    const [fila] = await anotados();
    expect(fila.datos).toEqual({ antes: 1000, despues: 1290 });
    expect(fila.detalle).toBe('Cambió el precio de $1.000 a $1.290');
  });

  it('el costo que recalculó una compra no se anota; el que cambió una persona sí', async () => {
    const costo = (origen: string) =>
      ({
        eventName: 'producto.costo-actualizado',
        aggregateId: `prod-${origen}`,
        occurredOn: new Date(),
        costoAnterior: null,
        costoNuevo: { pesos: 500 },
        origen,
      }) as unknown as DomainEvent;
    await enElNegocio(() => bus.publish([costo('compra'), costo('manual')]));
    const filas = await anotados();
    expect(filas.map((f) => f.objetoId)).toEqual(['prod-manual']);
  });

  it('si escribir falla, no lanza: el buzón no reintenta el evento entero por la bitácora', async () => {
    const roto = new AuditarEventosHandler(bus, {
      execute: jest.fn().mockRejectedValue(new Error('la base no contesta')),
    } as unknown as RegistrarAccionAuditoriaUseCase);
    const log = jest.spyOn(roto['logger'], 'error').mockImplementation(() => undefined);
    await expect(enElNegocio(() => roto.anotar(anulacion()))).resolves.toBeUndefined();
    expect(log).toHaveBeenCalledWith(expect.stringContaining('comprobante.anulado'));
  });
});
