import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { UsuarioContext } from '@shared/infrastructure/usuario-context';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { DomainEventBus } from '@shared/infrastructure/nest/domain-event-bus';
import { UsuarioRepository } from '@modules/identidad/domain/repositories/usuario.repository';
import { CrearNotificacionUseCase } from '../../application/crear-notificacion.use-case';
import { OnVentaBajoLaListaHandler, textoDelAviso } from './on-venta-bajo-la-lista.handler';

/**
 * QUIEN LA SUBIÓ NO ES SIEMPRE QUIEN LA COBRÓ (hallazgo R3.3 del ciclo fiscal,
 * 02-12-2026). La caja vende sin internet y sube después con la sesión que
 * esté abierta, que puede ser la del cajero del turno siguiente. El aviso
 * decía "mira en la bitácora quién la cobró", y la bitácora anota a quien la
 * subió.
 */
describe('El aviso de la boleta de la caja bajo la lista', () => {
  const TENANT = UniqueEntityId.crear().toString();
  const PEDRO = UniqueEntityId.crear().toString();
  const evento = {
    eventName: 'venta.caja-bajo-la-lista',
    aggregateId: 'venta-1',
    // Las 11:00 en Chile (verano, UTC-3).
    occurredOn: new Date('2026-12-02T14:00:00.000Z'),
    folio: 7,
    dispositivoId: 'caja-1',
    tope: 20,
    renglones: [{ descripcion: 'Queso mantecoso', cantidad: 1, porcentaje: 30, precioDeLista: 10000 }],
  };

  it('dice a qué hora la vendió la caja y quién la subió, sin decir que la cobró', () => {
    const { mensaje } = textoDelAviso(evento, 'Pedro de la caja');

    expect(mensaje).toContain('La caja la vendió sin internet el 02-12-2026 a las 11:00');
    expect(mensaje).toContain('fue subida por Pedro de la caja, que no siempre es quien la cobró');
    expect(mensaje).not.toMatch(/quién la cobró y pregúntale/);
  });

  it('sin saber quién la subió, no nombra a nadie', () => {
    expect(textoDelAviso(evento, null).mensaje).toContain('a las 11:00 y se subió después, que no siempre');
  });

  it('con una autorización que no alcanzaba, no dice que nadie lo autorizó', () => {
    const { mensaje } = textoDelAviso({ ...evento, conAutorizacion: true }, null);
    expect(mensaje).toContain('la autorización que traía no alcanzaba');
    expect(mensaje).not.toContain('nadie lo autorizó');
  });

  it('el nombre sale de la sesión que subió la venta', async () => {
    const crear = { execute: jest.fn().mockResolvedValue(undefined) };
    const usuarios = {
      buscarPorId: (id: UniqueEntityId) =>
        Promise.resolve(id.toString() === PEDRO ? { nombre: 'Pedro de la caja', username: { valor: 'pedro' } } : null),
    };
    const handler = new OnVentaBajoLaListaHandler(
      {} as DomainEventBus,
      crear as unknown as CrearNotificacionUseCase,
      usuarios as unknown as UsuarioRepository,
    );

    await TenantContext.run(TENANT, () => UsuarioContext.run(PEDRO, () => handler.manejar(evento)));

    const [[enviado]] = crear.execute.mock.calls as Array<[{ mensaje: string }]>;
    expect(enviado.mensaje).toContain('fue subida por Pedro de la caja');
  });
});
