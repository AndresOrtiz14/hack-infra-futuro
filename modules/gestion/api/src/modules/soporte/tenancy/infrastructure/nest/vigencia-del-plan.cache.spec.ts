import { DataSource } from 'typeorm';
import { VIGENCIA_CACHE_MS, VigenciaDelPlanCache } from './vigencia-del-plan.cache';

describe('VigenciaDelPlanCache', () => {
  function cache(respuestas: Array<Array<Record<string, unknown>> | Error>) {
    const query = jest.fn();
    for (const respuesta of respuestas) {
      if (respuesta instanceof Error) query.mockRejectedValueOnce(respuesta);
      else query.mockResolvedValueOnce(respuesta);
    }
    const vigencia = new VigenciaDelPlanCache({ query } as unknown as DataSource);
    let ahora = 1_000_000;
    vigencia.reloj = () => ahora;
    return { vigencia, query, pasar: (ms: number) => (ahora += ms) };
  }

  it('recuerda el estado medio minuto: una escritura tras otra no consulta la base cada vez', async () => {
    const { vigencia, query } = cache([[{ estado: 'activo' }]]);

    expect(await vigencia.estadoDe('t-1')).toBe('activo');
    expect(await vigencia.estadoDe('t-1')).toBe('activo');

    expect(query).toHaveBeenCalledTimes(1);
  });

  it('O2-RN3 · al vencer el recuerdo vuelve a preguntar: el que pagó vende en menos de un minuto', async () => {
    const { vigencia, pasar } = cache([[{ estado: 'solo_lectura' }], [{ estado: 'activo' }]]);

    expect(await vigencia.estadoDe('t-1')).toBe('solo_lectura');
    pasar(VIGENCIA_CACHE_MS + 1);

    expect(await vigencia.estadoDe('t-1')).toBe('activo');
    expect(VIGENCIA_CACHE_MS).toBeLessThanOrEqual(60_000);
  });

  it('olvidar hace que se note al tiro en esta réplica', async () => {
    const { vigencia } = cache([[{ estado: 'solo_lectura' }], [{ estado: 'activo' }]]);
    await vigencia.estadoDe('t-1');

    vigencia.olvidar('t-1');

    expect(await vigencia.estadoDe('t-1')).toBe('activo');
  });

  it('un negocio que no está en la tabla es null', async () => {
    const { vigencia } = cache([[]]);
    expect(await vigencia.estadoDe('t-1')).toBeNull();
  });

  it('si la base no contesta devuelve null y no lo recuerda', async () => {
    const { vigencia, query } = cache([new Error('base caída'), [{ estado: 'suspendido' }]]);
    jest.spyOn(console, 'error').mockImplementation(() => undefined);

    expect(await vigencia.estadoDe('t-1')).toBeNull();
    expect(await vigencia.estadoDe('t-1')).toBe('suspendido');
    expect(query).toHaveBeenCalledTimes(2);
  });

  describe('el plan y los módulos, para el guard de módulos', () => {
    it('salen de la MISMA consulta que el estado: el guard de módulos no suma otra', async () => {
      const { vigencia, query } = cache([
        [{ estado: 'activo', plan: 'inicio', modulos_activos: ['ventas', 'reportes'], modulos: {} }],
      ]);

      expect(await vigencia.estadoDe('t-1')).toBe('activo');
      expect(await vigencia.alcanceDe('t-1')).toEqual({ plan: 'inicio', modulosActivos: ['ventas', 'reportes'] });
      expect(await vigencia.alcanceDe('t-1')).toEqual({ plan: 'inicio', modulosActivos: ['ventas', 'reportes'] });

      expect(query).toHaveBeenCalledTimes(1);
    });

    it('olvidar (al cambiar los módulos o el plan) hace que se note al tiro', async () => {
      const { vigencia } = cache([
        [{ estado: 'activo', plan: 'inicio', modulos_activos: ['ventas', 'auditoria'], modulos: {} }],
        [{ estado: 'activo', plan: 'inicio', modulos_activos: ['ventas'], modulos: {} }],
      ]);
      await vigencia.alcanceDe('t-1');

      vigencia.olvidar('t-1');

      expect((await vigencia.alcanceDe('t-1'))?.modulosActivos).toEqual(['ventas']);
    });

    it('una configuración anterior a la lista se lee de sus flags viejos, como en el repositorio', async () => {
      const { vigencia } = cache([
        [{ estado: 'activo', plan: 'inicio', modulos_activos: null, modulos: { stockActivo: true } }],
      ]);

      const alcance = await vigencia.alcanceDe('t-1');

      expect(alcance?.modulosActivos).toContain('inventario');
      expect(alcance?.modulosActivos).not.toContain('fiscal');
    });

    it('un negocio sin configuración tiene plan pero no se sabe qué encendió', async () => {
      const { vigencia } = cache([[{ estado: 'trial', plan: 'inicio', modulos_activos: null, modulos: null }]]);
      expect(await vigencia.alcanceDe('t-1')).toEqual({ plan: 'inicio', modulosActivos: null });
    });

    it('el negocio que no está en la tabla, o la base que no contesta, es null', async () => {
      const { vigencia } = cache([[], new Error('base caída')]);
      jest.spyOn(console, 'error').mockImplementation(() => undefined);

      expect(await vigencia.alcanceDe('t-1')).toBeNull();
      vigencia.olvidar('t-1');
      expect(await vigencia.alcanceDe('t-1')).toBeNull();
    });
  });
});
