import { TenantContext } from '@shared/infrastructure/tenant-context';
import { CATEGORIAS_POR_DEFECTO, OnTenantCreadoSembrarCategoriasHandler } from './on-tenant-creado-sembrar-categorias.handler';

describe('OnTenantCreadoSembrarCategoriasHandler', () => {
  function repoEnMemoria() {
    const nombres = new Set<string>();
    return {
      nombres,
      repo: {
        existeNombre: async (n: string) => nombres.has(n),
        guardar: async (c: { nombre: string }) => {
          nombres.add(c.nombre);
        },
      },
    };
  }

  it('siembra las categorías de siempre en el tenant recién creado, una sola vez', async () => {
    const { repo, nombres } = repoEnMemoria();
    const bus = { subscribe: jest.fn() };
    const handler = new OnTenantCreadoSembrarCategoriasHandler(bus as never, repo as never);
    const evento = { eventName: 'tenant.creado', aggregateId: 'tenant-1', occurredOn: new Date() };
    await handler.manejar(evento as never);
    expect([...nombres].sort()).toEqual([...CATEGORIAS_POR_DEFECTO].map((n) => n.trim()).sort());
    // Segunda vez (redelivery): no duplica.
    await handler.manejar(evento as never);
    expect(nombres.size).toBe(CATEGORIAS_POR_DEFECTO.length);
    expect(TenantContext.currentTenantId()).not.toBe('tenant-1');
  });
});
