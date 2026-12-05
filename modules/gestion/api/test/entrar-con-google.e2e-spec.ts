/**
 * ENTRAR CON GOOGLE SIN ESCRIBIR LA EMPRESA — E2E HTTP.
 *
 * Vive aparte de `identidad.e2e-spec.ts` porque necesita la puerta ENCENDIDA, y
 * aquella suite prueba justamente lo contrario: que apagada no deja pasar a
 * nadie. Dos apps con configuración opuesta no caben en el mismo archivo.
 *
 * Lo único que se sustituye es la verificación del token contra Google, que
 * exigiría un token firmado por Google de verdad. Todo lo demás es el camino
 * real: el endpoint, el throttle, el middleware de tenant, el contexto de
 * negocio y la base de datos.
 */
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DataSource } from 'typeorm';
import jwt from 'jsonwebtoken';
import { cerrarApp, crearAppDePruebas, limpiarTablas } from './utils/app-de-pruebas';
import { IdentidadDeGooglePort } from '@modules/identidad/application/ports/identidad-de-google.port';

const EL_SOL = '11111111-1111-4111-8111-111111111111';
const LA_LUNA = '22222222-2222-4222-8222-222222222222';
const CORREO = 'rosa@gmail.com';

/**
 * Google de mentira: devuelve la identidad que el test le ponga. Es el ÚNICO
 * punto sustituido, y a propósito: es donde haría falta la firma de Google.
 */
let loQueDiceGoogle: { email: string; emailVerificado: boolean } | null = null;
const googleDeMentira: IdentidadDeGooglePort = {
  verificar: async () => loQueDiceGoogle,
  estaConfigurado: () => true,
};

describe('Entrar con Google sin decir la empresa — E2E HTTP', () => {
  let app: INestApplication;
  let db: DataSource;

  beforeAll(async () => {
    const entorno = await crearAppDePruebas(EL_SOL, (constructor) =>
      constructor.overrideProvider(IdentidadDeGooglePort).useValue(googleDeMentira),
    );
    app = entorno.app;
    db = app.get(DataSource);
  });

  beforeEach(async () => {
    await limpiarTablas(app);
    loQueDiceGoogle = { email: CORREO, emailVerificado: true };
  });

  afterAll(async () => {
    await cerrarApp(app);
  });

  const sinSesion = () => request(app.getHttpServer());
  const entrar = () => sinSesion().post('/auth/google').send({ idToken: 'lo-que-dio-google' });

  async function negocio(id: string, nombre: string, subdominio: string): Promise<void> {
    await db.query(
      `INSERT INTO tenancy_tenants (id, nombre, subdominio, rubro, plan, estado)
       VALUES ($1, $2, $3, 'botilleria', 'pyme', 'activo')
       ON CONFLICT (id) DO NOTHING`,
      [id, nombre, subdominio],
    );
  }

  /**
   * Un usuario de Rosa en ese negocio. Con el correo CONFIRMADO salvo que se
   * diga lo contrario: Google solo abre la puerta a quien confirmó su correo en
   * HiGestio (con el enlace, o porque se registró con Google).
   */
  async function trabajaEn(
    tenantId: string,
    opciones: { correo?: string | null; activo?: boolean; confirmado?: boolean } = {},
  ): Promise<void> {
    await db.query(
      `INSERT INTO identidad_usuarios
         (id, tenant_id, username, email, nombre, password_hash, es_admin, activo, modulos_permitidos, email_verificado_el)
       VALUES (gen_random_uuid(), $1, $2, $3, 'Rosa', '$2b$10$hashdementira', true, $4, '[]'::jsonb, $5)`,
      [
        tenantId,
        `rosa-${tenantId.slice(0, 8)}`,
        opciones.correo === undefined ? CORREO : opciones.correo,
        opciones.activo ?? true,
        opciones.confirmado === false ? null : new Date('2026-09-01T12:00:00Z'),
      ],
    );
  }

  /** El negocio para el que quedó firmada la sesión, que es lo delicado de todo esto. */
  function negocioDeLaSesion(accessToken: string): string {
    return (jwt.decode(accessToken) as { tenantId: string }).tenantId;
  }

  it('trabajando en UN SOLO negocio, entra derecho y sin escribir nada', async () => {
    await negocio(EL_SOL, 'Botillería El Sol', 'elsol');
    await trabajaEn(EL_SOL);

    const respuesta = await entrar();

    expect(respuesta.status).toBe(200);
    expect(respuesta.body.accessToken).toBeTruthy();
    // Que la sesión quede firmada para SU negocio es lo que hay que asegurar:
    // el tenant equivocado deja a alguien mirando las ventas de otro.
    expect(negocioDeLaSesion(respuesta.body.accessToken)).toBe(EL_SOL);
    // Y viaja el nombre, que es lo que el navegador pone en la barra lateral.
    expect(respuesta.body.negocio).toEqual({ subdominio: 'elsol', nombre: 'Botillería El Sol' });
  });

  it('trabajando en VARIOS, pregunta y no entra a ninguno', async () => {
    await negocio(EL_SOL, 'Botillería El Sol', 'elsol');
    await negocio(LA_LUNA, 'Almacén La Luna', 'laluna');
    await trabajaEn(EL_SOL);
    await trabajaEn(LA_LUNA);

    const respuesta = await entrar();

    expect(respuesta.status).toBe(200);
    // Ni una sesión a medias: elegir por la persona es meterla donde no quería.
    expect(respuesta.body.accessToken).toBeUndefined();
    expect(respuesta.body.negocios).toHaveLength(2);
    expect(respuesta.body.negocios.map((n: { subdominio: string }) => n.subdominio).sort()).toEqual(
      ['elsol', 'laluna'],
    );
  });

  it('y al elegir uno de la lista, entra a ese', async () => {
    await negocio(EL_SOL, 'Botillería El Sol', 'elsol');
    await negocio(LA_LUNA, 'Almacén La Luna', 'laluna');
    await trabajaEn(EL_SOL);
    await trabajaEn(LA_LUNA);

    const respuesta = await sinSesion()
      .post('/auth/google')
      .set('X-Tenant', LA_LUNA)
      .send({ idToken: 'lo-que-dio-google' });

    expect(respuesta.status).toBe(200);
    expect(negocioDeLaSesion(respuesta.body.accessToken)).toBe(LA_LUNA);
  });

  it('el negocio donde está desactivada no cuenta: entra derecho al otro', async () => {
    await negocio(EL_SOL, 'Botillería El Sol', 'elsol');
    await negocio(LA_LUNA, 'Almacén La Luna', 'laluna');
    await trabajaEn(EL_SOL, { activo: false });
    await trabajaEn(LA_LUNA);

    const respuesta = await entrar();

    expect(respuesta.status).toBe(200);
    expect(negocioDeLaSesion(respuesta.body.accessToken)).toBe(LA_LUNA);
  });

  it('NO CREA CUENTAS: un correo que no trabaja en ninguno no entra', async () => {
    await negocio(EL_SOL, 'Botillería El Sol', 'elsol');
    await trabajaEn(EL_SOL, { correo: 'otra@gmail.com' });

    const respuesta = await entrar();

    expect(respuesta.status).toBe(401);
    expect(respuesta.body.accessToken).toBeUndefined();
  });

  it('el correo que Google no verificó no entra, aunque el usuario exista', async () => {
    await negocio(EL_SOL, 'Botillería El Sol', 'elsol');
    await trabajaEn(EL_SOL);
    loQueDiceGoogle = { email: CORREO, emailVerificado: false };

    expect((await entrar()).status).toBe(401);
  });

  it('un token que Google rechaza no entra', async () => {
    await negocio(EL_SOL, 'Botillería El Sol', 'elsol');
    await trabajaEn(EL_SOL);
    loQueDiceGoogle = null;

    expect((await entrar()).status).toBe(401);
  });

  /**
   * Google prueba que la casilla es de quien entra, no que el usuario lo sea:
   * si el correo se escribió mal al crearlo (o un admin se lo cambió por el
   * suyo), el dueño de esa casilla entraba como él y de paso quedaba con la
   * recuperación de la clave confirmada a su nombre.
   */
  it('CON EL CORREO SIN CONFIRMAR EN HIGESTIO NO ENTRA, y se le dice qué hacer', async () => {
    await negocio(EL_SOL, 'Botillería El Sol', 'elsol');
    await trabajaEn(EL_SOL, { confirmado: false });

    const respuesta = await entrar();

    const cuerpo = respuesta.body as { code?: string; accessToken?: string };
    expect(respuesta.status).toBe(409);
    expect(cuerpo.code).toBe('CORREO_SIN_CONFIRMAR');
    expect(cuerpo.accessToken).toBeUndefined();
    const [fila] = await db.query<Array<{ email_verificado_el: Date | null }>>(
      'SELECT email_verificado_el FROM identidad_usuarios WHERE email = $1',
      [CORREO],
    );
    // Y no se lo confirma de paso, que era justamente el agujero.
    expect(fila.email_verificado_el).toBeNull();
  });

  /**
   * CREAR EL NEGOCIO CON GOOGLE.
   *
   * No choca con "Google no crea usuarios": esa regla protege que nadie se meta
   * a un negocio AJENO, y acá el negocio no existe todavía. Lo crea quien se
   * registra, que es su dueño.
   */
  describe('crear el negocio con la cuenta de Google', () => {
    const alta = (extra: Record<string, unknown> = {}) =>
      sinSesion()
        .post('/tenants')
        .send({
          nombre: 'Minimarket Los Aromos',
          subdominio: 'losaromos',
          rubro: 'almacen',
          admin: { password: 'unaClaveLarga1' },
          ...extra,
        });

    it('el correo sale de Google y nace confirmado, y después puede entrar con Google', async () => {
      const creado = await alta({
        email: 'lo-que-sea@tipeado.cl',
        googleIdToken: 'lo-que-dio-google',
      });
      expect(creado.status).toBe(201);

      const [usuario] = await db.query<Array<{ email: string; email_verificado_el: Date | null }>>(
        'SELECT email, email_verificado_el FROM identidad_usuarios WHERE tenant_id = $1',
        [creado.body.id],
      );
      // Manda Google, no lo tipeado: eso ultimo no prueba nada y es la llave
      // para recuperar el acceso.
      expect(usuario.email).toBe(CORREO);
      expect(usuario.email_verificado_el).not.toBeNull();

      // Y el recorrido completo: recién registrado, entra con Google sin
      // escribir la empresa. Es la razón de ser de todo esto.
      const entrada = await entrar();
      expect(entrada.status).toBe(200);
      expect(entrada.body.negocio.subdominio).toBe('losaromos');
    });

    it('UN TOKEN QUE NO VALE NO CREA EL NEGOCIO, ni deja el subdominio tomado', async () => {
      loQueDiceGoogle = null;

      const rechazada = await alta({ googleIdToken: 'vencido-o-de-otra-app' });
      expect(rechazada.status).toBe(409);
      expect(rechazada.body.code).toBe('CUENTA_DE_GOOGLE_INVALIDA');

      // Lo que importa de verdad: la dirección quedó libre. Si el alta fallara
      // a medias, ese nombre quedaría tomado por un negocio que no existe.
      const disponible = await sinSesion().get('/tenants/disponibilidad/losaromos');
      expect(disponible.body.estado).toBe('libre');
    });

    it('el correo que Google no confirmó tampoco sirve para registrarse', async () => {
      loQueDiceGoogle = { email: CORREO, emailVerificado: false };

      const rechazada = await alta({ googleIdToken: 'lo-que-dio-google' });

      expect(rechazada.status).toBe(409);
    });

    it('sin Google, el registro de siempre sigue funcionando igual', async () => {
      const creado = await alta({ email: 'rosa@losaromos.cl' });

      expect(creado.status).toBe(201);
      const [usuario] = await db.query<Array<{ email: string; email_verificado_el: Date | null }>>(
        'SELECT email, email_verificado_el FROM identidad_usuarios WHERE tenant_id = $1',
        [creado.body.id],
      );
      expect(usuario.email).toBe('rosa@losaromos.cl');
      // Sin confirmar: ese correo todavía no lo probó nadie.
      expect(usuario.email_verificado_el).toBeNull();
    });
  });
});
