import type { OpenAPIObject, ResponseObject, SchemaObject } from '@nestjs/swagger';
/**
 * Las decisiones de seguridad del arranque que se pierden fácil al tocar
 * `main.ts`: quién puede llamar a la API, si la documentación queda pública, y
 * con qué modo fiscal se emite.
 *
 * Se prueban las funciones y no el bootstrap entero porque levantar Nest para
 * esto sería lento y frágil; lo que importa es la REGLA, no el cableado.
 */
describe('main · CORS, Swagger y modo fiscal según el entorno', () => {
  const envOriginal = { ...process.env };

  afterEach(() => {
    process.env = { ...envOriginal };
    jest.resetModules();
  });

  /**
   * Reimporta el módulo con el entorno actual: las funciones leen `process.env`
   * al correr. Va con `require` y no con `import()`: bajo `module: node16` el
   * `import()` dinámico se conserva como import de verdad (exige extensión y se
   * salta el `jest.resetModules` que es justamente el punto de este helper).
   */
  async function cargar() {
    jest.resetModules();
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('./main-config') as typeof import('./main-config');
  }

  describe('orígenes permitidos', () => {
    it('en producción, sin variable, NO permite ninguno', async () => {
      // Es lo contrario del `cors: true` que había: con eso, cualquier página
      // de internet podía pegarle a la API con la sesión del comerciante
      // abierta.
      process.env.NODE_ENV = 'production';
      delete process.env.CORS_ORIGINS;
      const { origenesPermitidos } = await cargar();

      expect(origenesPermitidos()).toBe(false);
    });

    it('en desarrollo, sin variable, permite todos', async () => {
      // Hace falta para levantar el front en otro puerto.
      process.env.NODE_ENV = 'development';
      delete process.env.CORS_ORIGINS;
      const { origenesPermitidos } = await cargar();

      expect(origenesPermitidos()).toBe(true);
    });

    it('la variable manda, en cualquier entorno', async () => {
      process.env.NODE_ENV = 'production';
      process.env.CORS_ORIGINS = 'https://app.higestio.cl, https://demo.higestio.cl';
      const { origenesPermitidos } = await cargar();

      expect(origenesPermitidos()).toEqual(['https://app.higestio.cl', 'https://demo.higestio.cl']);
    });

    it('EL COMODÍN DEL SUBDOMINIO deja entrar a cada negocio por el suyo', async () => {
      // Cada cliente entra por `sunegocio.higestio.com`. Sin esto habría que
      // agregar una entrada por negocio, y el que se olvide no puede trabajar.
      process.env.NODE_ENV = 'production';
      process.env.CORS_ORIGINS = 'https://higestio.com, https://*.higestio.com';
      const { origenesPermitidos } = await cargar();

      const permitidos = origenesPermitidos() as (string | RegExp)[];
      const acepta = (origen: string) =>
        permitidos.some((p) => (typeof p === 'string' ? p === origen : p.test(origen)));

      expect(acepta('https://higestio.com')).toBe(true);
      expect(acepta('https://sunegocio.higestio.com')).toBe(true);
      expect(acepta('https://otro-negocio.higestio.com')).toBe(true);
    });

    it('y el comodín NO se estira más allá de un nivel', async () => {
      // La forma clásica de colarse: un dominio ajeno que TERMINA pareciéndose
      // al nuestro, o uno que mete puntos de más para pasar por debajo.
      process.env.NODE_ENV = 'production';
      process.env.CORS_ORIGINS = 'https://*.higestio.com';
      const { origenesPermitidos } = await cargar();

      const patron = (origenesPermitidos() as RegExp[])[0];

      expect(patron.test('https://sunegocio.higestio.com')).toBe(true);
      expect(patron.test('https://higestio.com.atacante.cl')).toBe(false);
      expect(patron.test('https://a.b.higestio.com')).toBe(false);
      expect(patron.test('http://sunegocio.higestio.com')).toBe(false);
    });

    it('una variable vacía o con basura no deja la lista en blanco', async () => {
      // `''.split(',')` da `['']`, y un origen vacío permitiría cualquier cosa.
      process.env.NODE_ENV = 'production';
      process.env.CORS_ORIGINS = ' , ,';
      const { origenesPermitidos } = await cargar();

      expect(origenesPermitidos()).toBe(false);
    });
  });

  describe('documentación pública', () => {
    it('en producción no se publica', async () => {
      process.env.NODE_ENV = 'production';
      delete process.env.SWAGGER_PUBLICO;
      const { publicarSwagger } = await cargar();

      expect(publicarSwagger()).toBe(false);
    });

    it('se puede forzar para una demo', async () => {
      process.env.NODE_ENV = 'production';
      process.env.SWAGGER_PUBLICO = 'true';
      const { publicarSwagger } = await cargar();

      expect(publicarSwagger()).toBe(true);
    });

    it('fuera de producción se publica', async () => {
      process.env.NODE_ENV = 'development';
      const { publicarSwagger } = await cargar();

      expect(publicarSwagger()).toBe(true);
    });
  });

  describe('modo fiscal', () => {
    it('UN VALOR CON TYPO NO ARRANCA, en vez de caer al simulador', async () => {
      // El bug: `fiscal.module.ts` compara `simpleapi` y `propio`, y todo lo
      // demás cae al `return` final, que es el mock. Con un typo el negocio
      // vendía, el sistema respondía 200, el ticket salía, y no llegaba nada
      // al SII.
      process.env.NODE_ENV = 'production';
      process.env.FISCAL_MODO = 'simpleapy';
      const { modoFiscal } = await cargar();

      expect(() => modoFiscal()).toThrow(/simpleapy/);
    });

    it('en producción, sin la variable, tampoco', async () => {
      // Ahí "no dijiste nada" no puede significar "emitir de mentira".
      process.env.NODE_ENV = 'production';
      delete process.env.FISCAL_MODO;
      const { modoFiscal } = await cargar();

      expect(() => modoFiscal()).toThrow(/Falta FISCAL_MODO/);
    });

    it('en producción, simulado pide declararlo dos veces', async () => {
      // Vender sin emitir es una decisión con consecuencias legales; no debería
      // poder quedar puesto de una demo.
      process.env.NODE_ENV = 'production';
      process.env.FISCAL_MODO = 'simulado';
      delete process.env.FISCAL_SIMULADO_EN_PRODUCCION;
      const { modoFiscal } = await cargar();

      expect(() => modoFiscal()).toThrow(/FISCAL_SIMULADO_EN_PRODUCCION/);
    });

    it('y con esa segunda declaración, arranca', async () => {
      process.env.NODE_ENV = 'production';
      process.env.FISCAL_MODO = 'simulado';
      process.env.FISCAL_SIMULADO_EN_PRODUCCION = 'true';
      const { modoFiscal } = await cargar();

      expect(modoFiscal()).toBe('simulado');
    });

    it('los dos modos que emiten de verdad pasan derecho', async () => {
      process.env.NODE_ENV = 'production';

      process.env.FISCAL_MODO = 'simpleapi';
      expect((await cargar()).modoFiscal()).toBe('simpleapi');

      process.env.FISCAL_MODO = 'propio';
      expect((await cargar()).modoFiscal()).toBe('propio');
    });

    it('fuera de producción, sin la variable, vale simulado', async () => {
      // Es lo que documenta `.env.example` y lo que hace andar los tests sin
      // configurar nada.
      process.env.NODE_ENV = 'development';
      delete process.env.FISCAL_MODO;
      const { modoFiscal } = await cargar();

      expect(modoFiscal()).toBe('simulado');
    });

    it('pero el typo no arranca en ningún entorno', async () => {
      process.env.NODE_ENV = 'development';
      process.env.FISCAL_MODO = 'simulad';
      const { modoFiscal } = await cargar();

      expect(() => modoFiscal()).toThrow(/simulad/);
    });

    it('UN ESPACIO DE MÁS NO DEJA EMITIENDO DE MENTIRA: el valor queda escrito limpio', async () => {
      // El bug: la validación le sacaba los espacios y decía `propio`, pero
      // `fiscal.module.ts` compara `process.env.FISCAL_MODO` tal cual. Veía
      // `propio ` con su espacio, no calzaba con ningún modo real y armaba el
      // simulador. El sistema arrancaba conforme y vendía sin emitir.
      process.env.NODE_ENV = 'production';
      process.env.FISCAL_MODO = ' propio ';
      const { fijarModoFiscal } = await cargar();

      expect(fijarModoFiscal()).toBe('propio');
      // Lo que lee el resto del sistema.
      expect(process.env.FISCAL_MODO).toBe('propio');
    });

    it('fuera de producción, sin la variable, deja escrito simulado', async () => {
      process.env.NODE_ENV = 'development';
      delete process.env.FISCAL_MODO;
      const { fijarModoFiscal } = await cargar();

      expect(fijarModoFiscal()).toBe('simulado');
      expect(process.env.FISCAL_MODO).toBe('simulado');
    });

    it('y un valor inválido sigue sin arrancar, sin tocar la variable', async () => {
      process.env.NODE_ENV = 'production';
      process.env.FISCAL_MODO = 'propio2';
      const { fijarModoFiscal } = await cargar();

      expect(() => fijarModoFiscal()).toThrow(/propio2/);
      expect(process.env.FISCAL_MODO).toBe('propio2');
    });
  });
  describe('headers transversales', () => {
    it('documenta los dos headers que el middleware lee, y como opcionales', async () => {
      const { HEADERS_TRANSVERSALES } = await cargar();

      const porNombre = Object.fromEntries(HEADERS_TRANSVERSALES.map((h) => [h.name, h]));

      expect(Object.keys(porNombre).sort()).toEqual(['X-Sucursal', 'X-Tenant']);
      // Opcionales los dos: marcarlos obligatorios haría que Swagger no deje
      // probar el login, que es justo el que se llama sin ninguno.
      for (const header of HEADERS_TRANSVERSALES) {
        expect(header.in).toBe('header');
        expect(header.required).toBe(false);
      }
    });

    it('la descripción avisa que el token le gana a cada header', async () => {
      // Es LA regla que cierra el cruce entre empresas y el salto entre locales.
      // Si un día alguien recorta estas descripciones, quien integre contra la
      // API va a creer que mandando el header cambia de negocio.
      const { HEADERS_TRANSVERSALES } = await cargar();
      const porNombre = Object.fromEntries(HEADERS_TRANSVERSALES.map((h) => [h.name, h]));

      expect(porNombre['X-Tenant'].description).toContain('se ignora');
      expect(porNombre['X-Sucursal'].description).toContain('IGNORA');
    });
  });
  describe('errores comunes en el documento', () => {
    /** Un documento mínimo con las formas que importan: con y sin respuestas propias. */
    function documentoDePrueba(): OpenAPIObject {
      return {
        openapi: '3.0.0',
        info: { title: 'Gestio API', version: '1.0.0' },
        paths: {
          '/api/ventas': {
            post: {
              responses: {
                '201': { description: 'La venta quedó abierta' },
                // Pisa a propósito uno de los seis del relleno: es el único caso
                // donde el orden del spread se nota.
                '404': { description: 'Ese cliente no existe en la cartera' },
              },
            },
            get: { responses: {} },
            // No es una operación: el recorrido tiene que saltearla.
            parameters: [{ name: 'X-Tenant', in: 'header' }],
          },
        },
      };
    }

    it('le agrega a cada operación los errores que nadie declara', async () => {
      const { documentarErroresComunes } = await cargar();

      const documento = documentarErroresComunes(documentoDePrueba());

      for (const verbo of ['post', 'get'] as const) {
        const respuestas = documento.paths['/api/ventas'][verbo]?.responses ?? {};
        expect(Object.keys(respuestas)).toEqual(expect.arrayContaining(['400', '401', '403', '404', '409', '500']));
      }
    });

    it('NO pisa lo que la operación ya declaraba', async () => {
      // El relleno es un piso, no un techo: el día que alguien escriba su propio
      // `@ApiResponse`, gana el suyo. Se mira el 404 y no el 201 porque el 201 no
      // choca con nada — sobreviviría aunque el relleno pisara todo, y el test no
      // estaría probando nada.
      const { documentarErroresComunes } = await cargar();

      const documento = documentarErroresComunes(documentoDePrueba());

      expect(documento.paths['/api/ventas'].post?.responses['404']).toEqual({
        description: 'Ese cliente no existe en la cartera',
      });
      expect(documento.paths['/api/ventas'].post?.responses['201']).toEqual({
        description: 'La venta quedó abierta',
      });
    });

    it('declara la forma del error una sola vez, como componente', async () => {
      // Escrita entera en cada respuesta serían 6 copias por operación: el
      // documento se infla sin decir nada nuevo.
      const { documentarErroresComunes, ESQUEMA_ERROR } = await cargar();

      const documento = documentarErroresComunes(documentoDePrueba());

      expect(documento.components?.schemas?.[ESQUEMA_ERROR]).toBeDefined();
      const respuesta400 = documento.paths['/api/ventas'].get?.responses['400'] as ResponseObject;
      expect(respuesta400.content?.['application/json'].schema).toEqual({
        $ref: `#/components/schemas/${ESQUEMA_ERROR}`,
      });
    });

    it('el código del error viaja, porque es contrato con el front', async () => {
      const { documentarErroresComunes, ESQUEMA_ERROR } = await cargar();

      const documento = documentarErroresComunes(documentoDePrueba());
      const esquema = documento.components?.schemas?.[ESQUEMA_ERROR] as SchemaObject;

      // `code` es el que el front mira para decidir qué mostrar; `message` es el
      // texto para la persona. Los dos tienen que estar descritos.
      expect(Object.keys(esquema.properties ?? {})).toEqual(
        expect.arrayContaining(['statusCode', 'code', 'message', 'error']),
      );
      expect(esquema.required).toEqual(['statusCode', 'message']);
    });

    it('no se cae con un documento que todavía no tiene componentes', async () => {
      const { documentarErroresComunes } = await cargar();
      const vacio = { openapi: '3.0.0', info: { title: 'x', version: '1' }, paths: {} } as OpenAPIObject;

      expect(() => documentarErroresComunes(vacio)).not.toThrow();
    });
  });
});
