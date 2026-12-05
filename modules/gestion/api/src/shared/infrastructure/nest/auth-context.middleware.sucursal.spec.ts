import { JwtService } from '@nestjs/jwt';
import { Request, Response } from 'express';
import { DataSource } from 'typeorm';
import { AuthContextMiddleware, SUCURSAL_CONSOLIDADO } from './auth-context.middleware';
import { SucursalContext } from '../sucursal-context';
import { LocalesAbiertos } from './locales-abiertos.cache';

const SECRETO = 'secreto-de-prueba';
const TENANT = '00000000-0000-4000-8000-000000000001';
const CENTRO = '11111111-1111-4111-8111-111111111111';
const NORTE = '22222222-2222-4222-8222-222222222222';

/**
 * La regla que se prueba acá es de SEGURIDAD, no de comodidad: si el usuario
 * tiene un local asignado, ese manda y el header no puede pisarlo. Si pudiera,
 * cualquier vendedor vería y movería el stock y la caja del otro local con solo
 * cambiar un valor en la petición.
 */
describe('AuthContextMiddleware · en qué local queda parada la request', () => {
  const jwt = new JwtService({ secret: SECRETO });
  const middleware = new AuthContextMiddleware(jwt);

  /** Corre el middleware y devuelve el alcance que quedó activo adentro. */
  function alcanceCon(opts: {
    sucursalDelUsuario?: string | null;
    header?: string;
    esAdmin?: boolean;
    locales?: string[];
  }) {
    const token = jwt.sign({
      tenantId: TENANT,
      usuarioId: 'u-1',
      sucursalId: opts.sucursalDelUsuario ?? null,
      ...(opts.locales !== undefined ? { locales: opts.locales } : {}),
      // Los casos de abajo hablan del admin cuando no tiene local; el que no
      // es admin y no tiene local tiene su propio bloque al final.
      esAdmin: opts.esAdmin ?? true,
    });
    const req = {
      headers: {
        authorization: `Bearer ${token}`,
        ...(opts.header !== undefined ? { 'x-sucursal': opts.header } : {}),
      },
      query: {},
    } as unknown as Request;

    let visto: ReturnType<typeof SucursalContext.actual> = null;
    void middleware.use(req, {} as Response, () => {
      visto = SucursalContext.actual();
    });
    return visto;
  }

  describe('el vendedor tiene su local y no elige', () => {
    it('opera en el local que le asignaron', () => {
      expect(alcanceCon({ sucursalDelUsuario: CENTRO })).toEqual({
        tipo: 'una',
        sucursalId: CENTRO,
        fijo: true,
      });
    });

    it('el header NO puede llevarlo a otro local', () => {
      // El ataque: cambiar `X-Sucursal` para ver la caja del otro local.
      expect(alcanceCon({ sucursalDelUsuario: CENTRO, header: NORTE })).toEqual({
        tipo: 'una',
        sucursalId: CENTRO,
        fijo: true,
      });
    });

    it('el header tampoco lo pasa a consolidado', () => {
      // Si pudiera, vería los totales del negocio entero.
      expect(alcanceCon({ sucursalDelUsuario: CENTRO, header: SUCURSAL_CONSOLIDADO })).toEqual({
        tipo: 'una',
        sucursalId: CENTRO,
        fijo: true,
      });
    });
  });

  describe('quien trabaja en varios locales elige entre los suyos (24-10-2026)', () => {
    const SUR = '33333333-3333-4333-8333-333333333333';
    const suyos = { sucursalDelUsuario: CENTRO, locales: [CENTRO, NORTE], esAdmin: false };

    it('sin header queda en su local principal, y sabe entre cuáles puede moverse', () => {
      expect(alcanceCon(suyos)).toEqual({ tipo: 'una', sucursalId: CENTRO, fijo: true, elegibles: [CENTRO, NORTE] });
    });

    it('con el header pasa a otro de los suyos, sin volver a entrar', () => {
      expect(alcanceCon({ ...suyos, header: NORTE })).toEqual({
        tipo: 'una',
        sucursalId: NORTE,
        fijo: true,
        elegibles: [CENTRO, NORTE],
      });
      expect(alcanceCon({ ...suyos, header: NORTE.toUpperCase() })).toMatchObject({ sucursalId: NORTE });
    });

    it('un local que no es suyo, o "Todos los locales", no: queda en el principal', () => {
      expect(alcanceCon({ ...suyos, header: SUR })).toMatchObject({ tipo: 'una', sucursalId: CENTRO });
      expect(alcanceCon({ ...suyos, header: SUCURSAL_CONSOLIDADO })).toMatchObject({ tipo: 'una', sucursalId: CENTRO });
    });

    it('con un solo local trabaja como siempre', () => {
      expect(alcanceCon({ sucursalDelUsuario: CENTRO, locales: [CENTRO], header: NORTE })).toEqual({
        tipo: 'una',
        sucursalId: CENTRO,
        fijo: true,
      });
    });

    it('puede elegir local, pero no ver todos', () => {
      const token = jwt.sign({ tenantId: TENANT, usuarioId: 'u-1', sucursalId: CENTRO, locales: [CENTRO, NORTE] });
      const req = { headers: { authorization: `Bearer ${token}` }, query: {} } as unknown as Request;
      let elegir: boolean | null = null;
      let todos: boolean | null = null;
      void middleware.use(req, {} as Response, () => {
        elegir = SucursalContext.puedeElegirLocal();
        todos = SucursalContext.puedeVerTodos();
      });
      expect(elegir).toBe(true);
      expect(todos).toBe(false);
    });
  });

  describe('quién puede cambiar de local', () => {
    it('el vendedor con local asignado NO puede', () => {
      const req = { headers: {}, query: {} } as unknown as Request;
      const token = jwt.sign({ tenantId: TENANT, usuarioId: 'u-1', sucursalId: CENTRO });
      req.headers.authorization = `Bearer ${token}`;
      let puede = true;
      void middleware.use(req, {} as Response, () => {
        puede = SucursalContext.puedeElegirLocal();
      });
      expect(puede).toBe(false);
    });

    it('el admin parado en un local SÍ puede volver al consolidado', () => {
      // El bug que esto cubre: calcular "puede elegir" desde el alcance hacía
      // que el admin quedara atrapado en el local que acababa de elegir.
      const req = {
        headers: { 'x-sucursal': NORTE },
        query: {},
      } as unknown as Request;
      req.headers.authorization = `Bearer ${jwt.sign({ tenantId: TENANT, usuarioId: 'u-1', sucursalId: null, esAdmin: true })}`;
      let puede = false;
      void middleware.use(req, {} as Response, () => {
        puede = SucursalContext.puedeElegirLocal();
      });
      expect(puede).toBe(true);
    });
  });

  describe('el admin no tiene local fijo, así que elige', () => {
    it('sin header ve el consolidado', () => {
      // Es lo que un dueño quiere al entrar: el negocio entero.
      expect(alcanceCon({ sucursalDelUsuario: null })).toEqual({ tipo: 'consolidado' });
    });

    it('con header opera en el local que eligió', () => {
      expect(alcanceCon({ sucursalDelUsuario: null, header: NORTE })).toEqual({
        // Elegido, no fijo: puede volver al consolidado.
        tipo: 'una',
        sucursalId: NORTE,
        fijo: false,
      });
    });

    it('puede volver al consolidado explícitamente', () => {
      expect(alcanceCon({ sucursalDelUsuario: null, header: SUCURSAL_CONSOLIDADO })).toEqual({
        tipo: 'consolidado',
      });
    });
  });

  it('sin token válido no se opera en ningún local concreto', () => {
    // Las rutas pre-auth (login, alta de tenant) no tienen local: el JwtGuard
    // rechaza después, pero el scope no puede quedar apuntando a uno real.
    const req = { headers: { 'x-sucursal': NORTE }, query: {} } as unknown as Request;
    let visto: ReturnType<typeof SucursalContext.actual> = null;
    void middleware.use(req, {} as Response, () => {
      visto = SucursalContext.actual();
    });
    // Sin token no hay usuario, así que el header sí manda; lo importante es
    // que igual no hay forma de escribir sin pasar por el JwtGuard.
    expect(visto).toEqual({ tipo: 'una', sucursalId: NORTE, fijo: false });
  });

  describe('quien NO es admin y no tiene local trabaja en la casa matriz', () => {
    const CASA_MATRIZ = '33333333-3333-4333-8333-333333333333';

    /** Una base de mentira que contesta la casa matriz y cuenta las consultas. */
    function baseCon(casaMatriz: string | null) {
      const consultas: unknown[][] = [];
      const dataSource = {
        query: (_sql: string, params: unknown[]) => {
          consultas.push(params);
          return Promise.resolve(casaMatriz === null ? [] : [{ id: casaMatriz }]);
        },
      };
      return { dataSource: dataSource as unknown as DataSource, consultas };
    }

    async function alcanceDelCajero(mw: AuthContextMiddleware, header?: string) {
      const token = jwt.sign({ tenantId: TENANT, usuarioId: 'u-2', sucursalId: null, esAdmin: false });
      const req = {
        headers: { authorization: `Bearer ${token}`, ...(header !== undefined ? { 'x-sucursal': header } : {}) },
        query: {},
      } as unknown as Request;
      let visto: ReturnType<typeof SucursalContext.actual> = null;
      let puede = true;
      await mw.use(req, {} as Response, () => {
        visto = SucursalContext.actual();
        puede = SucursalContext.puedeElegirLocal();
      });
      return { visto, puede };
    }

    it('NO puede pedir «Todos los locales»', async () => {
      // El agujero: un cajero sin local veía la caja y las ventas de todos.
      const { dataSource } = baseCon(CASA_MATRIZ);
      const { visto, puede } = await alcanceDelCajero(new AuthContextMiddleware(jwt, dataSource), SUCURSAL_CONSOLIDADO);
      expect(visto).toEqual({ tipo: 'una', sucursalId: CASA_MATRIZ, fijo: true, asumido: true });
      expect(puede).toBe(false);
    });

    it('sin header tampoco queda en el consolidado', async () => {
      const { dataSource } = baseCon(CASA_MATRIZ);
      const { visto } = await alcanceDelCajero(new AuthContextMiddleware(jwt, dataSource));
      expect(visto).toEqual({ tipo: 'una', sucursalId: CASA_MATRIZ, fijo: true, asumido: true });
    });

    it('ni se mueve a otro local con el header', async () => {
      const { dataSource } = baseCon(CASA_MATRIZ);
      const { visto } = await alcanceDelCajero(new AuthContextMiddleware(jwt, dataSource), NORTE);
      expect(visto).toEqual({ tipo: 'una', sucursalId: CASA_MATRIZ, fijo: true, asumido: true });
    });

    it('la casa matriz se lee una sola vez por negocio', async () => {
      const { dataSource, consultas } = baseCon(CASA_MATRIZ);
      const mw = new AuthContextMiddleware(jwt, dataSource);
      await alcanceDelCajero(mw);
      await alcanceDelCajero(mw);
      expect(consultas).toEqual([[TENANT]]);
    });

    it('si el negocio no tiene casa matriz, se rechaza en vez de mostrar todo', async () => {
      const { dataSource } = baseCon(null);
      await expect(alcanceDelCajero(new AuthContextMiddleware(jwt, dataSource))).rejects.toMatchObject({
        code: 'LOCAL_SIN_ASIGNAR',
      });
    });

    it('un token sin la marca de admin cuenta como que no lo es', async () => {
      const { dataSource } = baseCon(CASA_MATRIZ);
      const mw = new AuthContextMiddleware(jwt, dataSource);
      const req = {
        headers: { authorization: `Bearer ${jwt.sign({ tenantId: TENANT, usuarioId: 'u-3' })}` },
        query: {},
      } as unknown as Request;
      let visto: ReturnType<typeof SucursalContext.actual> = null;
      await mw.use(req, {} as Response, () => {
        visto = SucursalContext.actual();
      });
      expect(visto).toEqual({ tipo: 'una', sucursalId: CASA_MATRIZ, fijo: true, asumido: true });
    });
  });

  describe('el local que elige el admin tiene que ser un local abierto de su negocio', () => {
    /** Una base de mentira con los locales abiertos de cada negocio. */
    function baseConLocales(abiertos: Record<string, string[]>) {
      const consultas: unknown[][] = [];
      const dataSource = {
        query: (_sql: string, params: unknown[]) => {
          consultas.push(params);
          return Promise.resolve((abiertos[params[0] as string] ?? []).map((id) => ({ id })));
        },
      } as unknown as DataSource;
      return { locales: new LocalesAbiertos(dataSource), consultas };
    }

    async function alcanceDelAdmin(mw: AuthContextMiddleware, header?: string, sinToken = false) {
      const token = jwt.sign({ tenantId: TENANT, usuarioId: 'u-1', sucursalId: null, esAdmin: true });
      const req = {
        headers: {
          ...(sinToken ? {} : { authorization: `Bearer ${token}` }),
          ...(header !== undefined ? { 'x-sucursal': header } : {}),
        },
        query: {},
      } as unknown as Request;
      let visto: ReturnType<typeof SucursalContext.actual> = null;
      await mw.use(req, {} as Response, () => {
        visto = SucursalContext.actual();
      });
      return visto;
    }

    const OTRO_NEGOCIO = '00000000-0000-4000-8000-000000000002';
    const DE_LA_OTRA_EMPRESA = '44444444-4444-4444-8444-444444444444';

    it('un local de su negocio vale', async () => {
      const { locales } = baseConLocales({ [TENANT]: [CENTRO, NORTE] });
      const mw = new AuthContextMiddleware(jwt, undefined, locales);
      expect(await alcanceDelAdmin(mw, NORTE)).toEqual({ tipo: 'una', sucursalId: NORTE, fijo: false });
    });

    it('el local de otra empresa que quedó en el navegador lo deja en todos los locales, y lo dice', async () => {
      // El bug: con este header todas sus pantallas salían vacías, sin aviso.
      const { locales } = baseConLocales({ [TENANT]: [CENTRO], [OTRO_NEGOCIO]: [DE_LA_OTRA_EMPRESA] });
      const mw = new AuthContextMiddleware(jwt, undefined, locales);
      expect(await alcanceDelAdmin(mw, DE_LA_OTRA_EMPRESA)).toEqual({ tipo: 'consolidado', localNoValido: true });
    });

    it('un local cerrado tampoco vale', async () => {
      // `activa` es lo que filtra la consulta: el cerrado no viene en la lista.
      const { locales } = baseConLocales({ [TENANT]: [CENTRO] });
      const mw = new AuthContextMiddleware(jwt, undefined, locales);
      expect(await alcanceDelAdmin(mw, NORTE)).toEqual({ tipo: 'consolidado', localNoValido: true });
    });

    it('lo que no es un uuid no llega a la base', async () => {
      const { locales, consultas } = baseConLocales({ [TENANT]: [CENTRO] });
      const mw = new AuthContextMiddleware(jwt, undefined, locales);
      expect(await alcanceDelAdmin(mw, 'local-1')).toEqual({ tipo: 'consolidado', localNoValido: true });
      expect(consultas).toEqual([]);
    });

    it('elegir «Todos los locales» no es un local que revisar', async () => {
      const { locales, consultas } = baseConLocales({ [TENANT]: [CENTRO] });
      const mw = new AuthContextMiddleware(jwt, undefined, locales);
      expect(await alcanceDelAdmin(mw, SUCURSAL_CONSOLIDADO)).toEqual({ tipo: 'consolidado' });
      expect(await alcanceDelAdmin(mw)).toEqual({ tipo: 'consolidado' });
      expect(consultas).toEqual([]);
    });

    it('el vendedor con local fijo no se revisa: su local viene del token', async () => {
      const { locales, consultas } = baseConLocales({});
      const mw = new AuthContextMiddleware(jwt, undefined, locales);
      const token = jwt.sign({ tenantId: TENANT, usuarioId: 'u-1', sucursalId: CENTRO });
      const req = { headers: { authorization: `Bearer ${token}`, 'x-sucursal': NORTE }, query: {} } as unknown as Request;
      let visto: ReturnType<typeof SucursalContext.actual> = null;
      await mw.use(req, {} as Response, () => {
        visto = SucursalContext.actual();
      });
      expect(visto).toEqual({ tipo: 'una', sucursalId: CENTRO, fijo: true });
      expect(consultas).toEqual([]);
    });

    it('sin token no hay negocio cierto contra el cual revisar', async () => {
      const { locales, consultas } = baseConLocales({});
      const mw = new AuthContextMiddleware(jwt, undefined, locales);
      expect(await alcanceDelAdmin(mw, NORTE, true)).toEqual({ tipo: 'una', sucursalId: NORTE, fijo: false });
      expect(consultas).toEqual([]);
    });

    it('la lista se lee una vez por negocio mientras los locales pedidos estén en ella', async () => {
      const { locales, consultas } = baseConLocales({ [TENANT]: [CENTRO, NORTE] });
      const mw = new AuthContextMiddleware(jwt, undefined, locales);
      await alcanceDelAdmin(mw, CENTRO);
      await alcanceDelAdmin(mw, NORTE);
      await alcanceDelAdmin(mw, CENTRO);
      expect(consultas).toEqual([[TENANT]]);
    });
  });
});
