import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';
import { FiscalNoEstaListoException } from '@modules/tenancy/tenancy.exceptions';
import { ArgumentsHost } from '@nestjs/common';
import { QueryFailedError } from 'typeorm';
import { ErrorDeNegocio } from '@shared/error-de-negocio';
import {
  CorreoYaConfirmadoException,
  DemasiadosIntentosConLaClaveException,
  DemasiadosIntentosDeEntradaException,
  UsuarioSinCorreoException,
} from '@modules/identidad/identidad.exceptions';
import { ClaveInseguraException } from '@shared/shared.exceptions';
import { FoliosAsignadosSinCargarException } from '@modules/fiscal/fiscal.exceptions';
import { TerminosNoAceptadosException } from '@modules/tenancy/tenancy.exceptions';
import { CHOQUE_POR_INDICE, ErrorDeNegocioFilter } from './error-de-negocio.filter';

/** Una respuesta HTTP de mentira que se queda con lo que el filtro le mandó. */
function respuesta() {
  const capturado: { status?: number; cuerpo?: Record<string, unknown> & { code?: string; message?: string } } = {};
  const res = {
    status(codigo: number) {
      capturado.status = codigo;
      return this;
    },
    json(cuerpo: Record<string, unknown> & { code?: string; message?: string }) {
      capturado.cuerpo = cuerpo;
      return this;
    },
  };
  const host = { switchToHttp: () => ({ getResponse: () => res }) } as unknown as ArgumentsHost;
  return { host, capturado };
}

/** El error tal como llega del driver de Postgres cuando choca un índice único. */
function choqueDeIndice(constraint: string): QueryFailedError {
  const delDriver = Object.assign(
    new Error(`duplicate key value violates unique constraint "${constraint}"`),
    { code: '23505', constraint },
  );
  return new QueryFailedError('INSERT INTO tesoreria_cierres_caja ...', [], delDriver);
}

describe('ErrorDeNegocioFilter', () => {
  it('LOS TOPES DE INTENTOS SON 429, NUNCA 401: el front cierra la sesión ante un 401', () => {
    // El cajero que se equivocó cinco veces con la clave del jefe no puede
    // perder su turno por eso: espera y listo.
    for (const excepcion of [
      new DemasiadosIntentosDeEntradaException(15 * 60),
      new DemasiadosIntentosConLaClaveException(15 * 60),
    ]) {
      const { host, capturado } = respuesta();
      new ErrorDeNegocioFilter().catch(excepcion, host);
      expect(capturado.status).toBe(429);
      // Cuánto falta, para que la pantalla lo pueda mostrar.
      expect(capturado.cuerpo?.reintentarEnSegundos).toBe(900);
      expect(capturado.cuerpo?.message).toMatch(/Espera 15 minutos/);
    }
  });

  it('una clave nueva insegura es 400: es el dato del pedido el que no sirve', () => {
    const { host, capturado } = respuesta();
    new ErrorDeNegocioFilter().catch(new ClaveInseguraException('Esa contraseña es de las más usadas.'), host);
    expect(capturado.status).toBe(400);
    expect(capturado.cuerpo?.code).toBe('CLAVE_INSEGURA');
  });

  /**
   * Un error que nadie esperaba se registra, pero sin datos: antes se escribía
   * el error entero, y el de una consulta trae sus parámetros y la fila que
   * Postgres repite en su `detail`.
   */
  it('un error de consulta no controlado va al log SIN sus parámetros ni la fila', () => {
    const escrito: string[] = [];
    const espia = jest.spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
      escrito.push(args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a))).join(' '));
    });
    const HASH = '$2b$10$hashDeLaClaveDeAlguien';
    const delDriver = Object.assign(new Error('null value in column "nombre" violates not-null constraint'), {
      code: '23502',
      table: 'identidad_usuarios',
      column: 'nombre',
      detail: `Failing row contains (don.claudio@ejemplo.cl, ${HASH}).`,
    });
    const { host, capturado } = respuesta();

    new ErrorDeNegocioFilter().catch(
      new QueryFailedError('INSERT INTO identidad_usuarios ...', ['don.claudio@ejemplo.cl', HASH], delDriver),
      host,
    );
    espia.mockRestore();

    expect(capturado.status).toBe(500);
    const log = escrito.join('\n');
    expect(log).toContain('23502');
    expect(log).toContain('tabla=identidad_usuarios');
    expect(log).not.toContain(HASH);
    expect(log).not.toContain('don.claudio@ejemplo.cl');
  });


  it('pedir confirmar el correo sin tener correo es 422, y el alta sin términos es 400 (O1 y O9)', () => {
    // Por el nombre del código los dos caerían en 409, "choca con el estado del
    // negocio", y ninguno de los dos es eso: a uno le falta el correo y al otro
    // le falta la casilla marcada.
    const sinCorreo = respuesta();
    new ErrorDeNegocioFilter().catch(new UsuarioSinCorreoException(), sinCorreo.host);
    expect(sinCorreo.capturado.status).toBe(422);
    expect(sinCorreo.capturado.cuerpo?.code).toBe('USUARIO_SIN_CORREO');

    const sinTerminos = respuesta();
    new ErrorDeNegocioFilter().catch(new TerminosNoAceptadosException(), sinTerminos.host);
    expect(sinTerminos.capturado.status).toBe(400);
    expect(sinTerminos.capturado.cuerpo?.code).toBe('TERMINOS_NO_ACEPTADOS');

    // Y el correo ya confirmado sigue siendo el 409 de siempre.
    const yaConfirmado = respuesta();
    new ErrorDeNegocioFilter().catch(new CorreoYaConfirmadoException(), yaConfirmado.host);
    expect(yaConfirmado.capturado.status).toBe(409);
  });

  // Cargar algo repetido respondía "El sistema tuvo un problema": el mismo RUT
  // de proveedor, la misma factura dos veces. El caso de uso pregunta antes,
  // pero cuando dos personas cargan lo mismo a la vez el que decide es el
  // índice, y eso también tiene que llegar en palabras.
  it.each([
    ['UQ_b8c76910f26711bfc904978ff8e', 'RUT_PROVEEDOR_DUPLICADO', /proveedor con ese RUT/],
    ['UQ_compras_facturas_folio_vigente', 'FACTURA_COMPRA_REPETIDA', /ya está cargada/],
    ['UQ_cd3955a99564611349ce50cf704', 'NOMBRE_CATEGORIA_GASTO_DUPLICADO', /categoría de gasto con ese nombre/],
    ['IDX_d342bc2f1c9012f5a380b61138', 'RUT_CLIENTE_DUPLICADO', /cliente con ese RUT/],
    ['IDX_5413c14ebe42cad083da77c5fd', 'CODIGO_PRODUCTO_DUPLICADO', /producto con ese código/],
    ['UQ_identidad_usuarios_tenant_username', 'USERNAME_DUPLICADO', /otra persona con ese usuario de entrada/],
  ])('el choque de %s se cuenta como %s, con qué hacer', (indice, code, mensaje) => {
    const { host, capturado } = respuesta();

    new ErrorDeNegocioFilter().catch(choqueDeIndice(indice), host);

    expect(capturado.status).toBe(409);
    expect(capturado.cuerpo?.code).toBe(code);
    expect(capturado.cuerpo?.message).toMatch(mensaje);
    expect(capturado.cuerpo?.message).toMatch(/Búscal|Usa esa/);
  });

  it('cada índice que el filtro sabe contar lo crea alguna migración', () => {
    // Los nombres los calculó TypeORM o los puso una migración. Uno mal copiado
    // deja la entrada como letra muerta, y el choque vuelve a ser un 500.
    const carpeta = join(__dirname, 'migrations');
    const migraciones = readdirSync(carpeta)
      .filter((archivo) => archivo.endsWith('.ts'))
      .map((archivo) => readFileSync(join(carpeta, archivo), 'utf8'))
      .join('\n');

    const sinMigracion = Object.keys(CHOQUE_POR_INDICE).filter(
      (indice) => !new RegExp(`(CONSTRAINT|INDEX( IF NOT EXISTS)?) "${indice}"`).test(migraciones),
    );

    expect(sinMigracion).toEqual([]);
  });

  it('un choque que no sabemos contar sigue siendo error del servidor', () => {
    // Esconderlo como 409 sería decirle al comerciante "corrige lo que
    // mandaste" sin saber qué tendría que corregir.
    const silencio = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    const { host, capturado } = respuesta();

    new ErrorDeNegocioFilter().catch(choqueDeIndice('UQ_alguna_otra_cosa'), host);

    expect(capturado.status).toBe(500);
    expect(capturado.cuerpo?.code).toBe('ERROR_INTERNO');
    silencio.mockRestore();
  });

  it('una regla que trae datos para la pantalla los devuelve, sin pisar el código ni el mensaje', () => {
    // "Ya hay un cobro en curso" sirve de poco sin decir CUÁL: con el id, la
    // pantalla retoma ese cobro en vez de mandar otro a la máquina.
    class CobroEnCurso extends ErrorDeNegocio {
      readonly code = 'YA_HAY_UN_COBRO_EN_CURSO';
      readonly datosParaLaPantalla = { intentoId: 'cobro-1', code: 'OTRO', statusCode: 200 };
      constructor() {
        super('Esta venta ya tiene un cobro andando en la máquina.');
      }
    }
    const { host, capturado } = respuesta();

    new ErrorDeNegocioFilter().catch(new CobroEnCurso(), host);

    expect(capturado.status).toBe(409);
    expect(capturado.cuerpo).toEqual({
      intentoId: 'cobro-1',
      statusCode: 409,
      code: 'YA_HAY_UN_COBRO_EN_CURSO',
      message: 'Esta venta ya tiene un cobro andando en la máquina.',
    });
  });

  it.each(['NEGOCIO_SIN_PLAN_VIGENTE', 'NEGOCIO_SUSPENDIDO'])(
    'un negocio sin plan vigente que quiere escribir recibe 402 con su código (%s)',
    (codigo) => {
      // El front distingue el 402 para llevarlo a la pestaña del plan en vez
      // de mostrar un error genérico (O2-RF11). Un 409 lo confundiría con un
      // choque de datos.
      class SinPlan extends ErrorDeNegocio {
        readonly code = codigo;
      }
      const { host, capturado } = respuesta();

      new ErrorDeNegocioFilter().catch(new SinPlan('Tu negocio quedó en modo consulta'), host);

      expect(capturado.status).toBe(402);
      expect(capturado.cuerpo?.code).toBe(codigo);
    },
  );

  it('elegir un plan que ya no se vende es un 400, no un conflicto', () => {
    class PlanRetirado extends ErrorDeNegocio {
      readonly code = 'PLAN_NO_SE_OFRECE';
    }
    const { host, capturado } = respuesta();

    new ErrorDeNegocioFilter().catch(new PlanRetirado('Ese plan ya no se ofrece: elige el plan HiGestio'), host);

    expect(capturado.status).toBe(400);
    expect(capturado.cuerpo?.code).toBe('PLAN_NO_SE_OFRECE');
  });

  it('la pasarela de pago caída es 502 y su detalle queda en el log, no en la respuesta', () => {
    // No es un conflicto con lo que mandó el comerciante: Flow no contestó. Con
    // 409 no se registraba en el log, que es justo donde hay que ir a mirarlo.
    const log = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    class PasarelaCaida extends ErrorDeNegocio {
      readonly code = 'PASARELA_NO_RESPONDE';
      readonly detalleTecnico = 'Flow subscription/get: sin respuesta';
    }
    const { host, capturado } = respuesta();

    new ErrorDeNegocioFilter().catch(new PasarelaCaida('No pudimos conectar con la pasarela de pago.'), host);

    expect(capturado.status).toBe(502);
    expect(capturado.cuerpo?.code).toBe('PASARELA_NO_RESPONDE');
    expect(JSON.stringify(capturado.cuerpo)).not.toContain('subscription/get');
    expect(log).toHaveBeenCalledWith('[PASARELA_NO_RESPONDE]', 'Flow subscription/get: sin respuesta');
    log.mockRestore();
  });

  it('un rango que el SII asignó y no quedó cargado responde 409 con qué hacer, y su causa queda en el log', () => {
    const log = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    const { host, capturado } = respuesta();

    new ErrorDeNegocioFilter().catch(
      new FoliosAsignadosSinCargarException({ desde: 121, hasta: 240 }, 'no pudimos guardar el archivo de folios', 'falta FISCAL_LLAVE_MAESTRA'),
      host,
    );

    expect(capturado.status).toBe(409);
    expect(capturado.cuerpo?.message).toContain('del 121 al 240');
    expect(JSON.stringify(capturado.cuerpo)).not.toContain('FISCAL_LLAVE_MAESTRA');
    expect(log).toHaveBeenCalledWith('[FOLIOS_ASIGNADOS_SIN_CARGAR]', 'falta FISCAL_LLAVE_MAESTRA');
    log.mockRestore();
  });

  it('encender la emisión sin estar listo responde 422 con lo que falta', () => {
    // La pantalla necesita la lista para llevar a cada cosa: un 409 pelado
    // obligaría a adivinar si falta el certificado, los folios o las dos.
    const { host, capturado } = respuesta();

    new ErrorDeNegocioFilter().catch(new FiscalNoEstaListoException(['certificado', 'folios']), host);

    expect(capturado.status).toBe(422);
    expect(capturado.cuerpo).toEqual({
      statusCode: 422,
      code: 'FISCAL_NO_ESTA_LISTO',
      message: 'Para encender la emisión al SII te falta: el certificado digital vigente, folios vigentes.',
      faltantes: ['certificado', 'folios'],
    });
  });
});
