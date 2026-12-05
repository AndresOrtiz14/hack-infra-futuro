/**
 * LOS CORREOS LLEGAN (O1) Y EL ALTA DEJA CONSTANCIA DE LOS TÉRMINOS (O9) — E2E HTTP.
 *
 * Vive aparte porque sustituye el envío de correos: la suite necesita leer lo
 * que se mandó para seguir el enlace, igual que lo haría el dueño desde su
 * bandeja. Es el ÚNICO punto sustituido; el alta, el login, los enlaces, el
 * tope de pedidos y la base son los de verdad.
 */
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DataSource } from 'typeorm';
import jwt from 'jsonwebtoken';
import { CorreoASalir, CorreoPort } from '@shared/application/correo.port';
import { NoSePudoEnviarElCorreoException } from '@shared/shared.exceptions';
import { cerrarApp, crearAppDePruebas, limpiarTablas } from './utils/app-de-pruebas';
import { JWT_SECRET_TEST } from './utils/variables-de-entorno';

/** Lo que "salió" por correo, en orden. */
const enviados: CorreoASalir[] = [];
let correoCaido = false;
/** `false` es una instalación sin servicio de correo, como la de desarrollo. */
let correoConfigurado = true;
const correoQueAnota: CorreoPort = {
  enviar: (correo) => {
    if (correoCaido) {
      return Promise.reject(new NoSePudoEnviarElCorreoException('el servicio de correo respondió 503'));
    }
    enviados.push(correo);
    return Promise.resolve();
  },
  estaConfigurado: () => correoConfigurado,
};

interface RespuestaDeError {
  code?: string;
}

describe('Los correos llegan y el alta acepta los términos — E2E HTTP', () => {
  let app: INestApplication;
  let db: DataSource;
  let altas = 0;

  beforeAll(async () => {
    const entorno = await crearAppDePruebas(undefined, (constructor) =>
      constructor.overrideProvider(CorreoPort).useValue(correoQueAnota),
    );
    app = entorno.app;
    db = app.get(DataSource);
  });

  beforeEach(async () => {
    await limpiarTablas(app);
    enviados.length = 0;
    correoCaido = false;
    correoConfigurado = true;
  });

  afterAll(async () => {
    await cerrarApp(app);
  });

  const sinSesion = () => request(app.getHttpServer() as Parameters<typeof request>[0]);

  /**
   * Da de alta un negocio como lo hace la pantalla de registro. Un subdominio
   * nuevo en cada alta: el tope de pedidos cuenta por usuario, y así ningún
   * test hereda los pedidos de otro.
   */
  async function registrar(extra: Record<string, unknown> = {}): Promise<{ tenantId: string; subdominio: string }> {
    altas += 1;
    const subdominio = `aromos-${altas}-${Date.now()}`;
    const respuesta = await sinSesion()
      .post('/tenants')
      .send({
        nombre: 'Minimarket Los Aromos',
        subdominio,
        rubro: 'almacen',
        email: 'rosa@losaromos.cl',
        admin: { password: 'unaClaveLarga1' },
        ...extra,
      });
    expect(respuesta.status).toBe(201);
    await esperarLosCorreosDelAlta(extra);
    return { tenantId: (respuesta.body as { id: string }).id, subdominio };
  }

  /**
   * LOS CORREOS DEL ALTA SALEN DESPUÉS DE LA RESPUESTA (29-11-2026, #149): el
   * alta ya no los espera, así que se les da hasta dos segundos. Salen cada uno
   * por su lado; para que el resto de la suite lea la bienvenida en el primer
   * lugar, se ordena: la bienvenida primero, el aviso a la plataforma después.
   */
  async function esperarLosCorreosDelAlta(extra: Record<string, unknown>): Promise<void> {
    if (correoCaido) return;
    const conBienvenida = !('email' in extra) || extra.email !== undefined;
    const esperados = conBienvenida ? 2 : 1;
    const hasta = Date.now() + 2_000;
    while (enviados.length < esperados && Date.now() < hasta) {
      await new Promise((listo) => setTimeout(listo, 20));
    }
    enviados.sort((a, b) => Number(a.para === 'contacto@higestio.com') - Number(b.para === 'contacto@higestio.com'));
  }

  async function entrarComoDueno(tenantId: string): Promise<string> {
    const login = await sinSesion()
      .post('/auth/login')
      .set('X-Tenant', tenantId)
      .send({ username: 'admin', password: 'unaClaveLarga1' });
    expect(login.status).toBe(200);
    return (login.body as { accessToken: string }).accessToken;
  }

  /** El token del enlace para confirmar, sacado del texto del correo como lo abriría el dueño. */
  function enlaceParaConfirmar(correo: CorreoASalir): string {
    const encontrado = /verificar-correo\?t=([A-Za-z0-9_-]+)/.exec(correo.texto);
    expect(encontrado).not.toBeNull();
    return (encontrado as RegExpExecArray)[1];
  }

  /** Un empleado que no es administrador, con correo y solo el permiso de vender. */
  async function sesionDeEmpleado(tenantId: string): Promise<string> {
    const [fila] = await db.query<Array<{ id: string }>>(
      `INSERT INTO identidad_usuarios (id, tenant_id, username, nombre, email, password_hash, es_admin, activo, modulos_permitidos)
       VALUES (gen_random_uuid(), $1, 'cajero', 'Cajero', 'cajero@losaromos.cl', 'no-se-usa', false, true, '["ventas"]'::jsonb)
       RETURNING id`,
      [tenantId],
    );
    return jwt.sign({ usuarioId: fila.id, tenantId, esAdmin: false, modulos: ['ventas'] }, JWT_SECRET_TEST, {
      expiresIn: '1h',
    });
  }

  const confirmar = (token: string) => sinSesion().post('/auth/verificar-correo').send({ token });
  const reenviar = (accessToken: string) =>
    sinSesion().post('/auth/reenviar-confirmacion').set('Authorization', `Bearer ${accessToken}`);
  const yo = (accessToken: string) => sinSesion().get('/auth/me').set('Authorization', `Bearer ${accessToken}`);

  it('O1-CA1: al registrarse con correo sale la bienvenida con el enlace, y el aviso a la plataforma', async () => {
    const { subdominio } = await registrar();

    expect(enviados.map((c) => c.para)).toEqual(['rosa@losaromos.cl', 'contacto@higestio.com']);
    const [bienvenida, aviso] = enviados;
    expect(bienvenida.texto).toContain(`Dirección: https://${subdominio}.higestio.com`);
    expect(bienvenida.texto).toContain('Usuario: admin');
    expect(bienvenida.texto).toContain(`https://${subdominio}.higestio.com/verificar-correo?t=`);
    expect(aviso.asunto).toBe(`Negocio nuevo: Minimarket Los Aromos (${subdominio})`);
    expect(aviso.texto).toContain('Rubro: almacen');
    expect(aviso.texto).toContain('Plan elegido: inicio');
    expect(aviso.texto).toContain('Correo del dueño: rosa@losaromos.cl');
    expect(aviso.texto).toContain('Entró con Google: no');
  });

  it('SI EL CORREO NO SALE, EL NEGOCIO SE CREA IGUAL y el dueño entra', async () => {
    correoCaido = true;

    const { tenantId } = await registrar();

    await entrarComoDueno(tenantId);
  });

  it('O1-RF3: la sesión dice el correo y si está confirmado, y cambia apenas lo confirma', async () => {
    const { tenantId } = await registrar();
    const sesion = await entrarComoDueno(tenantId);

    const antes = await yo(sesion);
    expect(antes.status).toBe(200);
    expect(antes.body).toMatchObject({ tenantId, esAdmin: true, correo: 'rosa@losaromos.cl', correoConfirmado: false });

    expect((await confirmar(enlaceParaConfirmar(enviados[0]))).status).toBe(200);

    // Con la MISMA sesión: el aviso de "confirma tu correo" no espera a que venza el token.
    const despues = await yo(sesion);
    expect(despues.body).toMatchObject({ correo: 'rosa@losaromos.cl', correoConfirmado: true });
  });

  it('O1-CA2: reenviar dos veces apaga el enlace anterior, y el último confirma', async () => {
    const { tenantId, subdominio } = await registrar();
    const sesion = await entrarComoDueno(tenantId);
    const deBienvenida = enlaceParaConfirmar(enviados[0]);
    enviados.length = 0;

    expect((await reenviar(sesion)).status).toBe(204);
    expect((await reenviar(sesion)).status).toBe(204);

    expect(enviados).toHaveLength(2);
    expect(enviados[1].para).toBe('rosa@losaromos.cl');
    expect(enviados[1].texto).toContain(`https://${subdominio}.higestio.com/verificar-correo?t=`);
    const primero = enlaceParaConfirmar(enviados[0]);
    const segundo = enlaceParaConfirmar(enviados[1]);

    // El viejo y el primero ya no sirven; se prueban ANTES de confirmar, porque
    // con el correo confirmado cualquier enlace responde que está confirmado.
    const conElDeBienvenida = await confirmar(deBienvenida);
    expect(conElDeBienvenida.status).toBe(409);
    expect((conElDeBienvenida.body as RespuestaDeError).code).toBe('ENLACE_YA_NO_SIRVE');
    expect((await confirmar(primero)).status).toBe(409);

    expect((await confirmar(segundo)).status).toBe(200);
    expect((await yo(sesion)).body).toMatchObject({ correoConfirmado: true });
  });

  it('O1-CA2: el cuarto pedido en diez minutos responde 429, y no sale un cuarto correo', async () => {
    const { tenantId } = await registrar();
    const sesion = await entrarComoDueno(tenantId);
    enviados.length = 0;

    expect((await reenviar(sesion)).status).toBe(204);
    expect((await reenviar(sesion)).status).toBe(204);
    expect((await reenviar(sesion)).status).toBe(204);
    expect((await reenviar(sesion)).status).toBe(429);

    expect(enviados).toHaveLength(3);
  });

  it('el tope es de cada usuario: el de otro negocio pide su enlace aunque el primero se haya pasado', async () => {
    const primero = await entrarComoDueno((await registrar()).tenantId);
    for (let pedido = 0; pedido < 4; pedido += 1) {
      await reenviar(primero);
    }

    const otro = await entrarComoDueno((await registrar()).tenantId);

    expect((await reenviar(otro)).status).toBe(204);
  });

  it('O1-CA3: con el correo ya confirmado responde 409 CORREO_YA_CONFIRMADO, sin mandar nada', async () => {
    const { tenantId } = await registrar();
    expect((await confirmar(enlaceParaConfirmar(enviados[0]))).status).toBe(200);
    const sesion = await entrarComoDueno(tenantId);
    enviados.length = 0;

    const respuesta = await reenviar(sesion);

    expect(respuesta.status).toBe(409);
    expect((respuesta.body as RespuestaDeError).code).toBe('CORREO_YA_CONFIRMADO');
    expect(enviados).toHaveLength(0);
  });

  it('el usuario sin correo recibe 422 USUARIO_SIN_CORREO', async () => {
    const { tenantId } = await registrar({ email: undefined });
    const sesion = await entrarComoDueno(tenantId);

    const respuesta = await reenviar(sesion);

    expect(respuesta.status).toBe(422);
    expect((respuesta.body as RespuestaDeError).code).toBe('USUARIO_SIN_CORREO');
    expect((await yo(sesion)).body).toMatchObject({ correo: null, correoConfirmado: false });
  });

  it('EN UNA INSTALACIÓN QUE NO MANDA CORREOS responde 409 CORREO_NO_CONFIGURADO, sin apagar el enlace que tenía', async () => {
    const { tenantId } = await registrar();
    const deBienvenida = enlaceParaConfirmar(enviados[0]);
    const sesion = await entrarComoDueno(tenantId);
    correoConfigurado = false;
    enviados.length = 0;

    const respuesta = await reenviar(sesion);

    expect(respuesta.status).toBe(409);
    expect((respuesta.body as RespuestaDeError).code).toBe('CORREO_NO_CONFIGURADO');
    expect(enviados).toHaveLength(0);
    expect((await confirmar(deBienvenida)).status).toBe(200);
  });

  it('un empleado que no es administrador pide su propio enlace: la ruta no se gatea por módulo', async () => {
    const { tenantId, subdominio } = await registrar();
    const sesion = await sesionDeEmpleado(tenantId);
    enviados.length = 0;

    expect((await reenviar(sesion)).status).toBe(204);

    expect(enviados.map((c) => c.para)).toEqual(['cajero@losaromos.cl']);
    expect(enviados[0].texto).toContain(`https://${subdominio}.higestio.com/verificar-correo?t=`);
  });

  it('sin sesión no se puede pedir: no hay de quién es el correo', async () => {
    expect((await sinSesion().post('/auth/reenviar-confirmacion')).status).toBe(401);
  });

  /**
   * OLVIDÉ MI CLAVE: el enlace va siempre a la dirección GUARDADA del negocio.
   *
   * Antes lo que venía en "empresa" era el host del enlace tal cual. Con
   * `empresa: "sitio-ajeno.com/?"` y el negocio de otro en `X-Tenant`, el
   * correo de verdad, con un token de verdad, le llegaba al dueño apuntando a
   * otro sitio: un clic y quien lo armó se quedaba con su cuenta.
   */
  describe('olvidé mi clave', () => {
    async function duenoConCorreoConfirmado(): Promise<{ tenantId: string; subdominio: string }> {
      const negocio = await registrar();
      expect((await confirmar(enlaceParaConfirmar(enviados[0]))).status).toBe(200);
      enviados.length = 0;
      return negocio;
    }
    const pedirEnlace = (tenantId: string, empresa: string) =>
      sinSesion()
        .post('/auth/olvide-mi-clave')
        .set('X-Tenant', tenantId)
        .send({ email: 'rosa@losaromos.cl', empresa });
    const tokenDeRecuperacion = (correo: CorreoASalir) => {
      const encontrado = /nueva-clave\?t=([A-Za-z0-9_-]+)/.exec(correo.texto);
      expect(encontrado).not.toBeNull();
      return (encontrado as RegExpExecArray)[1];
    };

    it('LO QUE SE ESCRIBA EN "EMPRESA" NO LLEGA AL ENLACE: va a la dirección guardada del negocio', async () => {
      const { tenantId, subdominio } = await duenoConCorreoConfirmado();

      const respuesta = await pedirEnlace(tenantId, 'sitio-ajeno.com/?');

      expect(respuesta.status).toBe(200);
      expect(enviados).toHaveLength(1);
      const todo = `${enviados[0].texto}\n${enviados[0].html}`;
      expect(todo).not.toContain('sitio-ajeno');
      expect(todo).not.toContain('sitioajeno');
      expect(enviados[0].texto).toContain(`https://${subdominio}.higestio.com/nueva-clave?t=`);
      // Y el nombre es el del negocio, no lo escrito.
      expect(enviados[0].texto).toContain('Minimarket Los Aromos');
    });

    it('con empresa pero sin X-Tenant (y el Host de la API) contesta lo de siempre, no un error', async () => {
      // Sin X-Tenant el negocio caía en el subdominio del Host (`api`), que no
      // es un negocio, y reventaba más abajo con un error de formato.
      await duenoConCorreoConfirmado();

      const respuesta = await sinSesion()
        .post('/auth/olvide-mi-clave')
        .set('Host', 'api.higestio.com')
        .send({ email: 'rosa@losaromos.cl', empresa: 'losaromos' });

      expect(respuesta.status).toBe(200);
      expect((respuesta.body as { mensaje: string }).mensaje).toMatch(/Si ese correo está registrado/);
    });

    it('REPONER LA CLAVE CON EL ENLACE CORTA LAS SESIONES ABIERTAS con la vieja', async () => {
      const { tenantId, subdominio } = await duenoConCorreoConfirmado();
      const login = await sinSesion()
        .post('/auth/login')
        .set('X-Tenant', tenantId)
        .send({ username: 'admin', password: 'unaClaveLarga1' });
      const vieja = login.body as { accessToken: string; refreshToken: string };
      // Las sesiones se comparan por segundo (el `iat` del token).
      await new Promise((listo) => setTimeout(listo, 1_100));

      expect((await pedirEnlace(tenantId, subdominio)).status).toBe(200);
      const nueva = await sinSesion()
        .post('/auth/nueva-clave')
        .send({ token: tokenDeRecuperacion(enviados[0]), password: 'mate-con-sopaipillas' });

      expect(nueva.status).toBe(200);
      expect((await yo(vieja.accessToken)).status).toBe(401);
      expect((await sinSesion().post('/auth/refresh').send({ refreshToken: vieja.refreshToken })).status).toBe(401);
    });

    it('PEDIR OTRO ENLACE NO ANULA EL ANTERIOR (#150): sirve el primero, y al usarlo se apaga el segundo', async () => {
      const { tenantId, subdominio } = await duenoConCorreoConfirmado();
      expect((await pedirEnlace(tenantId, subdominio)).status).toBe(200);
      expect((await pedirEnlace(tenantId, subdominio)).status).toBe(200);
      const [primero, segundo] = enviados.map(tokenDeRecuperacion);

      const conElPrimero = await sinSesion().post('/auth/nueva-clave').send({ token: primero, password: 'mate-con-sopaipillas' });
      expect(conElPrimero.status).toBe(200);
      const conElSegundo = await sinSesion().post('/auth/nueva-clave').send({ token: segundo, password: 'te-con-calzones-rotos' });
      expect(conElSegundo.status).toBe(409);
    });

    it('con el enlace, una clave de las que se adivinan es 400 y el enlace sigue sirviendo', async () => {
      const { tenantId, subdominio } = await duenoConCorreoConfirmado();
      expect((await pedirEnlace(tenantId, subdominio)).status).toBe(200);
      const token = tokenDeRecuperacion(enviados[0]);

      const debil = await sinSesion().post('/auth/nueva-clave').send({ token, password: 'contraseña1' });
      expect(debil.status).toBe(400);
      expect((debil.body as RespuestaDeError).code).toBe('CLAVE_INSEGURA');

      expect((await sinSesion().post('/auth/nueva-clave').send({ token, password: 'mate-con-sopaipillas' })).status).toBe(
        200,
      );
    });
  });

  /**
   * EL ADMIN QUE LE CAMBIA EL CORREO A OTRO NO SE QUEDA CON SU RECUPERACIÓN.
   *
   * Si el correo nuevo heredara la marca de "confirmado", un co-admin le ponía
   * su propio correo al dueño, pedía "olvidé mi clave" y el enlace le llegaba a
   * él, con la cuenta del dueño adentro.
   */
  it('cambiarle el correo a un usuario lo deja sin confirmar, y "olvidé mi clave" ya no le manda nada a la casilla nueva', async () => {
    const { tenantId } = await registrar();
    expect((await confirmar(enlaceParaConfirmar(enviados[0]))).status).toBe(200);
    const sesion = await entrarComoDueno(tenantId);
    const [dueno] = await db.query<Array<{ id: string }>>(
      `SELECT id FROM identidad_usuarios WHERE tenant_id = $1 AND username = 'admin'`,
      [tenantId],
    );

    const correccion = await sinSesion()
      .patch(`/usuarios/${dueno.id}`)
      .set('Authorization', `Bearer ${sesion}`)
      .send({ email: 'otro-admin@gmail.com' });
    expect(correccion.status).toBe(200);

    const [fila] = await db.query<Array<{ email: string; email_verificado_el: Date | null }>>(
      'SELECT email, email_verificado_el FROM identidad_usuarios WHERE id = $1',
      [dueno.id],
    );
    expect(fila.email).toBe('otro-admin@gmail.com');
    expect(fila.email_verificado_el).toBeNull();

    enviados.length = 0;
    await sinSesion()
      .post('/auth/olvide-mi-clave')
      .set('X-Tenant', tenantId)
      .send({ email: 'otro-admin@gmail.com', empresa: 'cualquiera' });
    expect(enviados).toHaveLength(0);
  });

  /**
   * #150 DE LA LISTA DEL 29-11: EL ENLACE VIEJO NO CONFIRMA UN CORREO NUEVO.
   *
   * Alguien se registra con su correo, se cambia el correo por el de otra
   * persona y abre el enlace de la bienvenida. Antes quedaba confirmado el
   * correo ajeno.
   */
  it('el enlace de la bienvenida no confirma el correo que se puso después', async () => {
    const { tenantId } = await registrar();
    const deBienvenida = enlaceParaConfirmar(enviados[0]);
    const sesion = await entrarComoDueno(tenantId);
    const [dueno] = await db.query<Array<{ id: string }>>(
      `SELECT id FROM identidad_usuarios WHERE tenant_id = $1 AND username = 'admin'`,
      [tenantId],
    );
    const correccion = await sinSesion()
      .patch(`/usuarios/${dueno.id}`)
      .set('Authorization', `Bearer ${sesion}`)
      .send({ email: 'otra-persona@gmail.com' });
    expect(correccion.status).toBe(200);

    const viejo = await confirmar(deBienvenida);

    expect(viejo.status).toBe(409);
    expect((viejo.body as RespuestaDeError).code).toBe('ENLACE_YA_NO_SIRVE');
    const [fila] = await db.query<Array<{ email: string; email_verificado_el: Date | null }>>(
      'SELECT email, email_verificado_el FROM identidad_usuarios WHERE id = $1',
      [dueno.id],
    );
    expect(fila).toEqual({ email: 'otra-persona@gmail.com', email_verificado_el: null });
  });

  describe('O9-RF3: los términos y condiciones', () => {
    it('el negocio guarda qué versión aceptó y cuándo', async () => {
      const { tenantId } = await registrar({ aceptaTerminos: true, versionTerminos: '2026-09-15' });

      const [fila] = await db.query<Array<{ terminos_version: string | null; terminos_aceptados_el: Date | null }>>(
        'SELECT terminos_version, terminos_aceptados_el FROM tenancy_tenants WHERE id = $1',
        [tenantId],
      );
      expect(fila.terminos_version).toBe('2026-09-15');
      expect(fila.terminos_aceptados_el).not.toBeNull();
    });

    it('aceptarlos sin decir qué versión responde 400 TERMINOS_NO_ACEPTADOS, y no crea el negocio', async () => {
      const respuesta = await sinSesion()
        .post('/tenants')
        .send({
          nombre: 'Minimarket Los Aromos',
          subdominio: 'aromos-sin-version',
          rubro: 'almacen',
          admin: { password: 'unaClaveLarga1' },
          aceptaTerminos: true,
        });

      expect(respuesta.status).toBe(400);
      expect((respuesta.body as RespuestaDeError).code).toBe('TERMINOS_NO_ACEPTADOS');
      const disponible = await sinSesion().get('/tenants/disponibilidad/aromos-sin-version');
      expect((disponible.body as { estado: string }).estado).toBe('libre');
    });
  });
});
