import { PromocionController } from './promocion.controller';

/**
 * LAS VIGENTES PARA EL MOSTRADOR, SOLO SI EL NEGOCIO USA PROMOCIONES (24-10-2026).
 * La ruta entra también con Ventas, así que el candado no la frena: lo mira ella.
 */
describe('GET /promociones/vigentes', () => {
  const vigentes = [{ id: 'p1', nombre: 'Llevando 3, $1.000', vigente: true }];
  const controller = (alcance: { plan: string; modulosActivos: string[] | null } | null) =>
    new PromocionController(
      {} as never,
      { vigentes: () => Promise.resolve(vigentes) } as never,
      {} as never,
      {} as never,
      { alcanceDe: () => Promise.resolve(alcance) },
    );

  it('con Promociones apagado no devuelve ninguna', async () => {
    await expect(controller({ plan: 'inicio', modulosActivos: ['ventas'] }).vigentes()).resolves.toEqual([]);
  });

  it('un plan que no se conoce no alcanza: no devuelve ninguna', async () => {
    await expect(controller({ plan: 'raro', modulosActivos: ['ventas', 'promociones'] }).vigentes()).resolves.toEqual([]);
  });

  it('en el plan y encendido, las devuelve', async () => {
    await expect(controller({ plan: 'inicio', modulosActivos: ['ventas', 'promociones'] }).vigentes()).resolves.toEqual(vigentes);
  });
});
