import { JwtService } from '@nestjs/jwt';
import { Request, Response } from 'express';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { AuthContextMiddleware, TENANT_SIN_RESOLVER } from './auth-context.middleware';

const SECRETO = 'dev-secret';
/** Los negocios son uuid: lo que no tiene esa forma no es ningún negocio. */
const OTRA_EMPRESA = 'b1e2c3d4-0000-4000-8000-00000000000b';
const MI_EMPRESA = 'a1e2c3d4-0000-4000-8000-00000000000a';

/**
 * EL AISLAMIENTO ENTRE EMPRESAS, EN PRODUCCIÓN.
 *
 * Esto es un SaaS: en la misma base conviven los datos de todos los clientes, y
 * lo único que los separa es de dónde sale el tenant de cada petición.
 *
 * Mientras el sistema fue una demo de un solo negocio, el tenant se podía
 * elegir por header, por query, por cookie o por subdominio, y si no venía
 * ninguno caía en un negocio real por defecto. Eso, con varios clientes, es
 * alguien escribiendo el nombre de otra empresa en la URL.
 *
 * Estos tests fijan la regla nueva: EN PRODUCCIÓN EL TENANT SALE DEL TOKEN Y DE
 * NINGÚN OTRO LADO. Fuera de producción los atajos siguen, porque hacen andar
 * la demo local y el resto de la suite.
 */
describe('AuthContextMiddleware — aislamiento entre empresas', () => {
  const jwt = new JwtService({ secret: SECRETO });
  const middleware = new AuthContextMiddleware(jwt);
  const entornoOriginal = process.env.NODE_ENV;

  afterEach(() => {
    process.env.NODE_ENV = entornoOriginal;
  });

  /** Corre el middleware con la petición dada y devuelve el tenant que quedó activo. */
  const tenantResultante = (req: Partial<Request>): string => {
    let visto = '';
    void middleware.use({ headers: {}, query: {}, ...req } as Request, {} as Response, () => {
      visto = TenantContext.currentTenantId();
    });
    return visto;
  };

  const conToken = (tenantId: string) => ({
    headers: { authorization: `Bearer ${jwt.sign({ tenantId, usuarioId: 'u-1', esAdmin: true })}` },
  });

  describe('en producción', () => {
    beforeEach(() => {
      process.env.NODE_ENV = 'production';
    });

    it('el tenant sale del token', () => {
      expect(tenantResultante(conToken(MI_EMPRESA))).toBe(MI_EMPRESA);
    });

    /**
     * SIN TOKEN, LA EMPRESA TIENE QUE PODER DECIRSE. Y esto reemplaza a un test
     * que afirmaba lo contrario.
     *
     * Iniciar sesión no tiene token todavía, y el usuario "admin" existe en
     * todos los negocios: sin saber cuál, no hay a quién buscar. Cuando esto
     * devolvía el centinela, el login quedó ROTO EN PRODUCCIÓN por completo, y
     * la suite estaba verde porque los tests corren fuera de producción.
     *
     * No es un agujero: decir "soy tal empresa" no da acceso a nada. Con token,
     * el token manda (el test de más abajo lo fija). Sin token, lo único que se
     * puede hacer es intentar entrar, y eso sigue pidiendo la contraseña.
     */
    it('SIN TOKEN, EL HEADER DICE A QUÉ EMPRESA SE QUIERE ENTRAR', () => {
      expect(tenantResultante({ headers: { 'x-tenant': OTRA_EMPRESA } })).toBe(OTRA_EMPRESA);
    });

    it('LA QUERY NO, que es una comodidad de la demo', () => {
      expect(tenantResultante({ query: { tenant: OTRA_EMPRESA } })).toBe(TENANT_SIN_RESOLVER);
    });

    it('LA COOKIE TAMPOCO: la puede poner un sitio de al lado', () => {
      expect(tenantResultante({ headers: { cookie: `tenant=${OTRA_EMPRESA}` } })).toBe(
        TENANT_SIN_RESOLVER,
      );
    });

    it('el subdominio del Host (`api`) no es un negocio: queda el centinela, no un error de formato en la base', () => {
      expect(tenantResultante({ headers: { host: 'api.higestio.com' } })).toBe(TENANT_SIN_RESOLVER);
    });

    /**
     * EL MISMO NEGOCIO SE ESCRIBE DE UNA SOLA FORMA.
     *
     * Postgres acepta el uuid en mayúsculas, entre llaves o sin guiones. Cada
     * forma era un contador nuevo para el tope de intentos por cuenta, y la
     * sesión quedaba firmada con el id escrito como vino.
     */
    it.each([
      OTRA_EMPRESA.toUpperCase(),
      `{${OTRA_EMPRESA}}`,
      OTRA_EMPRESA.replace(/-/g, ''),
    ])('el header "%s" queda escrito en su forma canónica', (escrito) => {
      expect(tenantResultante({ headers: { 'x-tenant': escrito } })).toBe(OTRA_EMPRESA);
    });

    it('un header que no es un uuid no es ningún negocio', () => {
      expect(tenantResultante({ headers: { 'x-tenant': 'la-empresa-del-vecino' } })).toBe(TENANT_SIN_RESOLVER);
    });

    it('y el tenant del token también sale canónico', () => {
      expect(tenantResultante(conToken(MI_EMPRESA.toUpperCase()))).toBe(MI_EMPRESA);
    });

    it('y el header NO le gana al token', () => {
      // El caso que de verdad importa: entrar con la propia cuenta y pedir los
      // datos de otra empresa.
      const req = {
        ...conToken(MI_EMPRESA),
        headers: { ...conToken(MI_EMPRESA).headers, 'x-tenant': OTRA_EMPRESA },
      };
      expect(tenantResultante(req)).toBe(MI_EMPRESA);
    });

    /**
     * EL TOKEN MANDA, SE ESCRIBA COMO SE ESCRIBA LA CABECERA (12-11-2026).
     *
     * Acá solo se reconocía `Bearer ` escrito exacto. La estrategia que valida
     * la sesión aceptaba también estas formas, así que con cualquiera de ellas
     * la sesión valía y el negocio de la petición era el del `X-Tenant`: la
     * cuenta propia operando sobre los datos de otra empresa.
     */
    it.each([
      ['bearer', ' ', 'el esquema en minúscula'],
      ['BEARER', ' ', 'el esquema en mayúscula'],
      ['Bearer', '  ', 'dos espacios'],
      ['Bearer', '\t', 'un tabulador'],
    ])('y tampoco le gana si la cabecera viene como "%s%s<token>" (%s)', (esquema, separador) => {
      const token = jwt.sign({ tenantId: MI_EMPRESA, usuarioId: 'u-1', esAdmin: true });
      const req = { headers: { authorization: `${esquema}${separador}${token}`, 'x-tenant': OTRA_EMPRESA } };
      expect(tenantResultante(req)).toBe(MI_EMPRESA);
    });

    it('sin nada, el centinela NO es un negocio real', () => {
      // Antes acá caía en "eltrago", que es una empresa de verdad. El centinela
      // no matchea ninguna fila, y ahora lo garantiza de otra forma: es el uuid
      // NULO. Los negocios nacen con uuid_generate_v4, que nunca da todo ceros.
      const sinResolver = tenantResultante({});
      expect(sinResolver).toBe(TENANT_SIN_RESOLVER);
      expect(sinResolver).toBe('00000000-0000-0000-0000-000000000000');
    });

    it('el centinela tiene forma de uuid, para fallar igual en toda tabla', () => {
      // La razón de que sea un uuid y no la cadena `__sin_tenant__` de antes:
      // contra una tabla con `tenant_id uuid`, esa cadena no daba "no
      // encontrado" sino un ERROR DE FORMATO. El mismo valor fallaba distinto
      // según en qué tabla cayera, que es justo lo que un centinela no puede
      // hacer.
      expect(TENANT_SIN_RESOLVER).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
      );
    });
  });

  describe('fuera de producción', () => {
    beforeEach(() => {
      process.env.NODE_ENV = 'test';
    });

    it('los atajos siguen andando para la demo local', () => {
      expect(tenantResultante({ headers: { 'x-tenant': OTRA_EMPRESA } })).toBe(OTRA_EMPRESA);
      expect(tenantResultante({ query: { tenant: OTRA_EMPRESA } })).toBe(OTRA_EMPRESA);
    });
  });
});
