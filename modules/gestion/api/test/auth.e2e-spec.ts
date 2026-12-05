/**
 * Suite de integración HTTP del auth (JWT): login, rechazo sin token y —lo
 * central— que el tenant salga del TOKEN y no del header `X-Tenant` una vez
 * autenticado (`AuthContextMiddleware`, ver docs/DISENO-AUTH.md). Los
 * usuarios se crean directo vía `UsuarioRepository` (no por HTTP) porque
 * `POST /usuarios` ya exige un admin autenticado — sería circular para el
 * setup de esta suite.
 */
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import * as bcrypt from 'bcrypt';
import { AppDePruebas, cerrarApp, crearAppDePruebas, limpiarTablas } from './utils/app-de-pruebas';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { UsuarioRepository } from '@modules/identidad/domain/repositories/usuario.repository';
import { Usuario } from '@modules/identidad/domain/entities/usuario.entity';
import { NombreUsuario } from '@modules/identidad/domain/value-objects/nombre-usuario.vo';
import { PasswordHash } from '@modules/identidad/domain/value-objects/password-hash.vo';
import { ADMIN_INICIAL_PASSWORD_DEFECTO } from '@modules/identidad/infrastructure/events/on-tenant-creado.handler';

const TENANT_B = '00000000-0000-4000-8000-000000000002';

describe('Auth (JWT) — E2E HTTP', () => {
  let app: INestApplication;
  let entorno: AppDePruebas;

  beforeAll(async () => {
    entorno = await crearAppDePruebas();
    app = entorno.app;
  });

  beforeEach(async () => {
    await limpiarTablas(app);
  });

  afterAll(async () => {
    await cerrarApp(app);
  });

  /** Crea un usuario directo vía el repo, en el tenant dado, con password real hasheada. */
  async function crearUsuario(
    tenantId: string,
    username: string,
    passwordPlano: string,
    esAdmin = true,
  ): Promise<void> {
    const repo = app.get<UsuarioRepository>(UsuarioRepository);
    const hash = await bcrypt.hash(passwordPlano, 4);
    await TenantContext.run(tenantId, async () => {
      const usuario = Usuario.crear({
        username: NombreUsuario.crear(username),
        passwordHash: PasswordHash.crear(hash),
        nombre: `Usuario ${username}`,
        esAdmin,
      });
      await repo.guardar(usuario);
    });
  }

  describe('POST /auth/login', () => {
    it('con credenciales válidas devuelve accessToken y refreshToken', async () => {
      await crearUsuario(entorno.tenantId, 'admin', 'clave-correcta');

      const respuesta = await request(app.getHttpServer())
        .post('/auth/login')
        .set('X-Tenant', entorno.tenantId)
        .send({ username: 'admin', password: 'clave-correcta' });

      expect(respuesta.status).toBe(200);
      expect(respuesta.body).toEqual({
        accessToken: expect.any(String),
        refreshToken: expect.any(String),
      });
    });

    it('con password incorrecta responde 401 sin revelar si el usuario existe', async () => {
      await crearUsuario(entorno.tenantId, 'admin', 'clave-correcta');

      const respuesta = await request(app.getHttpServer())
        .post('/auth/login')
        .set('X-Tenant', entorno.tenantId)
        .send({ username: 'admin', password: 'clave-incorrecta' });

      expect(respuesta.status).toBe(401);
    });

    it('con un usuario inexistente responde el mismo 401', async () => {
      const respuesta = await request(app.getHttpServer())
        .post('/auth/login')
        .set('X-Tenant', entorno.tenantId)
        .send({ username: 'no-existe', password: 'lo-que-sea' });

      expect(respuesta.status).toBe(401);
    });
  });

  describe('JwtGuard global', () => {
    it('rechaza una ruta protegida sin Authorization', async () => {
      const respuesta = await request(app.getHttpServer())
        .get('/usuarios')
        .set('X-Tenant', entorno.tenantId);

      expect(respuesta.status).toBe(401);
    });

    it('rechaza un token con firma inválida', async () => {
      const respuesta = await request(app.getHttpServer())
        .get('/usuarios')
        .set('X-Tenant', entorno.tenantId)
        .set('Authorization', 'Bearer token-inventado');

      expect(respuesta.status).toBe(401);
    });
  });

  describe('bootstrap de un tenant nuevo', () => {
    it('registra el tenant (público) y el admin inicial puede loguearse de una', async () => {
      const registro = await request(app.getHttpServer()).post('/tenants').send({
        nombre: 'Tenant de prueba',
        subdominio: `prueba-${Date.now()}`,
        rubro: 'generico',
      });
      expect(registro.status).toBe(201);
      const tenantId = registro.body.id;

      const login = await request(app.getHttpServer())
        .post('/auth/login')
        .set('X-Tenant', tenantId)
        .send({ username: 'admin', password: ADMIN_INICIAL_PASSWORD_DEFECTO });

      expect(login.status).toBe(200);
      expect(login.body.accessToken).toEqual(expect.any(String));
    });
  });

  describe('el tenant sale del token, no del header (cierra el cross-tenant)', () => {
    it('con un JWT de A y X-Tenant: B, opera A (el header no manda)', async () => {
      await crearUsuario(entorno.tenantId, 'admin', 'clave-correcta');
      await crearUsuario(TENANT_B, 'espia', 'otra-clave');

      const login = await request(app.getHttpServer())
        .post('/auth/login')
        .set('X-Tenant', entorno.tenantId)
        .send({ username: 'admin', password: 'clave-correcta' });
      expect(login.status).toBe(200);
      const { accessToken } = login.body;

      const listado = await request(app.getHttpServer())
        .get('/usuarios')
        .set('Authorization', `Bearer ${accessToken}`)
        .set('X-Tenant', TENANT_B); // el atacante intenta pisar el tenant por header

      expect(listado.status).toBe(200);
      const usernames = listado.body.map((u: { username: string }) => u.username);
      expect(usernames).toContain('admin');
      expect(usernames).not.toContain('espia');
    });

    it('GET /auth/me refleja el tenant del token, ignorando X-Tenant', async () => {
      await crearUsuario(entorno.tenantId, 'admin', 'clave-correcta');

      const login = await request(app.getHttpServer())
        .post('/auth/login')
        .set('X-Tenant', entorno.tenantId)
        .send({ username: 'admin', password: 'clave-correcta' });
      const { accessToken } = login.body;

      const me = await request(app.getHttpServer())
        .get('/auth/me')
        .set('Authorization', `Bearer ${accessToken}`)
        .set('X-Tenant', TENANT_B);

      expect(me.status).toBe(200);
      expect(me.body.tenantId).toBe(entorno.tenantId);
    });

    /**
     * LA MISMA REGLA, SE ESCRIBA COMO SE ESCRIBA LA CABECERA (12-11-2026).
     *
     * El test de arriba pasaba y el agujero estaba igual: con `bearer` en
     * minúscula, dos espacios o un tabulador, el middleware no veía el token,
     * tomaba el negocio del `X-Tenant`, y la sesión se daba por buena. El
     * administrador de A listaba (y podía cambiar) los usuarios de B.
     */
    it.each([
      ['bearer en minúscula', (token: string) => `bearer ${token}`],
      ['BEARER en mayúscula', (token: string) => `BEARER ${token}`],
      ['dos espacios', (token: string) => `Bearer  ${token}`],
      ['un tabulador', (token: string) => `Bearer\t${token}`],
    ])('con %s y X-Tenant: B, sigue operando A', async (_nombre, cabecera) => {
      const listado = await listarUsuariosDeBConLaSesionDeA(cabecera);

      expect(listado.status).toBe(200);
      const usernames = (listado.body as Array<{ username: string }>).map((u) => u.username);
      expect(usernames).toContain('admin');
      expect(usernames).not.toContain('espia');
    });

    it('con texto después del token y X-Tenant: B responde 401, no los usuarios de B', async () => {
      const listado = await listarUsuariosDeBConLaSesionDeA((token) => `Bearer ${token} y-algo-más`);

      expect(listado.status).toBe(401);
    });

    /** El admin de A entra de verdad y pide los usuarios diciendo `X-Tenant: B`, con la cabecera escrita como diga `cabecera`. */
    async function listarUsuariosDeBConLaSesionDeA(cabecera: (token: string) => string) {
      await crearUsuario(entorno.tenantId, 'admin', 'clave-correcta');
      await crearUsuario(TENANT_B, 'espia', 'otra-clave');

      const login = await request(servidor())
        .post('/auth/login')
        .set('X-Tenant', entorno.tenantId)
        .send({ username: 'admin', password: 'clave-correcta' });
      expect(login.status).toBe(200);

      return request(servidor())
        .get('/usuarios')
        .set('Authorization', cabecera((login.body as Sesion).accessToken))
        .set('X-Tenant', TENANT_B);
    }
  });

  /** El servidor HTTP tipado para supertest, y el cuerpo de las respuestas que se leen. */
  const servidor = () => app.getHttpServer() as Parameters<typeof request>[0];
  interface Cuerpo {
    code?: string;
    message?: string;
    reintentarEnSegundos?: number;
    accessToken?: string;
    refreshToken?: string;
  }
  interface Sesion {
    accessToken: string;
    refreshToken: string;
  }

  /**
   * EL TOPE POR CUENTA (`CandadoDeEntrada`), que bloquea a la cuenta desde una
   * IP (29-11-2026: ya no a la cuenta entera).
   *
   * El de 10 por minuto por IP no frena a quien prueba despacio, y el usuario
   * `admin` existe en todos los negocios. Se usa una cuenta propia de este
   * describe: el bloqueo vive en la memoria de la app y duraría el resto de la
   * suite.
   */
  describe('tope de intentos por cuenta', () => {
    const entrar = (username: string, password: string) =>
      request(servidor()).post('/auth/login').set('X-Tenant', entorno.tenantId).send({ username, password });

    it('cinco claves malas de la misma cuenta: la sexta es 429 aunque traiga la buena', async () => {
      await crearUsuario(entorno.tenantId, 'cajera', 'clave-de-la-cajera');

      for (let i = 0; i < 5; i++) {
        expect((await entrar('cajera', `adivinanza-${i}`)).status).toBe(401);
      }
      const bloqueada = await entrar('cajera', 'clave-de-la-cajera');
      const cuerpo = bloqueada.body as Cuerpo;

      expect(bloqueada.status).toBe(429);
      expect(cuerpo.code).toBe('DEMASIADOS_INTENTOS');
      // El primer bloqueo es corto: la cajera con las mayúsculas puestas espera un minuto.
      expect(cuerpo.message).toBe('Demasiados intentos fallidos. Espera 1 minuto o usa Olvidé mi clave.');
      expect(cuerpo.reintentarEnSegundos).toBeGreaterThan(0);
      expect(cuerpo.accessToken).toBeUndefined();
    });

    it('EL MISMO NEGOCIO ESCRITO DE OTRA FORMA EN X-Tenant es la misma cuenta: no hay contadores nuevos', async () => {
      // Postgres acepta el uuid en mayúsculas, entre llaves o sin guiones. Con
      // el valor crudo en la llave, cada forma era un contador nuevo.
      await crearUsuario(entorno.tenantId, 'cajera3', 'clave-de-la-cajera3');
      const formas = [
        entorno.tenantId.toUpperCase(),
        `{${entorno.tenantId}}`,
        entorno.tenantId.replace(/-/g, ''),
        entorno.tenantId,
        entorno.tenantId.toUpperCase(),
      ];
      for (const forma of formas) {
        const r = await request(servidor())
          .post('/auth/login')
          .set('X-Tenant', forma)
          .send({ username: 'cajera3', password: 'adivinanza' });
        expect(r.status).toBe(401);
      }

      const bloqueada = await request(servidor())
        .post('/auth/login')
        .set('X-Tenant', `{${entorno.tenantId.toUpperCase()}}`)
        .send({ username: 'cajera3', password: 'clave-de-la-cajera3' });
      expect(bloqueada.status).toBe(429);
    });

    it('la sesión queda firmada con el negocio en su forma canónica, aunque haya llegado escrito de otra', async () => {
      await crearUsuario(entorno.tenantId, 'cajera4', 'clave-de-la-cajera4');
      const r = await request(servidor())
        .post('/auth/login')
        .set('X-Tenant', entorno.tenantId.toUpperCase())
        .send({ username: 'cajera4', password: 'clave-de-la-cajera4' });

      expect(r.status).toBe(200);
      const yo = await request(servidor())
        .get('/auth/me')
        .set('Authorization', `Bearer ${(r.body as Sesion).accessToken}`);
      expect((yo.body as { tenantId: string }).tenantId).toBe(entorno.tenantId);
    });

    it('CUANDO EL DUEÑO LE PONE OTRA CLAVE, la cajera bloqueada entra al tiro con la nueva', async () => {
      await crearUsuario(entorno.tenantId, 'jefa', 'clave-de-la-jefa-1');
      await crearUsuario(entorno.tenantId, 'cajera5', 'clave-de-la-cajera5', false);
      for (let i = 0; i < 5; i++) await entrar('cajera5', `CLAVE-DE-LA-CAJERA5-${i}`);
      expect((await entrar('cajera5', 'clave-de-la-cajera5')).status).toBe(429);

      const jefa = (await entrar('jefa', 'clave-de-la-jefa-1')).body as Sesion;
      const lista = await request(servidor()).get('/usuarios').set('Authorization', `Bearer ${jefa.accessToken}`);
      const id = (lista.body as Array<{ id: string; username: string }>).find((u) => u.username === 'cajera5')?.id;
      const cambio = await request(servidor())
        .patch(`/usuarios/${id}/password`)
        .set('Authorization', `Bearer ${jefa.accessToken}`)
        .send({ password: 'mate-con-sopaipillas' });
      expect(cambio.status).toBe(200);

      expect((await entrar('cajera5', 'mate-con-sopaipillas')).status).toBe(200);
    });

    it('una clave de más de 128 caracteres es 400 antes de mirar nada', async () => {
      const r = await entrar('cajera', 'k'.repeat(129));
      expect(r.status).toBe(400);
      expect(JSON.stringify(r.body)).toContain('La clave puede tener hasta 128 caracteres');
    });

    it('el bloqueo es de esa cuenta: otra cuenta del mismo negocio, desde la misma IP, entra', async () => {
      await crearUsuario(entorno.tenantId, 'cajero2', 'clave-del-cajero2');
      await crearUsuario(entorno.tenantId, 'bodeguero', 'clave-del-bodeguero');
      for (let i = 0; i < 5; i++) {
        await entrar('cajero2', `adivinanza-${i}`);
      }

      expect((await entrar('bodeguero', 'clave-del-bodeguero')).status).toBe(200);
    });
  });

  /**
   * CAMBIAR LA CLAVE CORTA LAS SESIONES ABIERTAS.
   *
   * Antes no cortaba nada: el teléfono que se quedó con la sesión del cajero
   * que ya se fue, o quien vio la clave por encima del hombro, seguía adentro
   * renovando cada semana. La sesión se compara por segundos (el `iat` del
   * token), así que se espera un segundo entre entrar y cambiarla.
   */
  describe('cambiar la clave corta las sesiones', () => {
    const unSegundo = () => new Promise((listo) => setTimeout(listo, 1_100));
    const entrar = async (username: string, password: string): Promise<Sesion> => {
      const r = await request(servidor())
        .post('/auth/login')
        .set('X-Tenant', entorno.tenantId)
        .send({ username, password });
      expect(r.status).toBe(200);
      return r.body as Sesion;
    };
    const yo = (accessToken: string) => request(servidor()).get('/auth/me').set('Authorization', `Bearer ${accessToken}`);
    const renovar = (refreshToken: string) => request(servidor()).post('/auth/refresh').send({ refreshToken });

    it('la propia: las sesiones de antes mueren, y la respuesta trae una nueva que sí sirve', async () => {
      await crearUsuario(entorno.tenantId, 'duena', 'clave-de-antes-1');
      const enOtroTelefono = await entrar('duena', 'clave-de-antes-1');
      await unSegundo();

      const cambio = await request(servidor())
        .patch('/usuarios/mi-password')
        .set('Authorization', `Bearer ${enOtroTelefono.accessToken}`)
        .send({ passwordActual: 'clave-de-antes-1', passwordNueva: 'mate-con-sopaipillas' });
      const nueva = cambio.body as Sesion;

      expect(cambio.status).toBe(200);
      expect(Object.keys(nueva).sort()).toEqual(['accessToken', 'refreshToken']);
      // La sesión vieja, en cualquier dispositivo: ni entra ni se renueva.
      expect((await yo(enOtroTelefono.accessToken)).status).toBe(401);
      expect((await renovar(enOtroTelefono.refreshToken)).status).toBe(401);
      // La nueva sí, y se puede seguir renovando.
      expect((await yo(nueva.accessToken)).status).toBe(200);
      expect((await renovar(nueva.refreshToken)).status).toBe(200);
    });

    it('una clave nueva de las que se adivinan es 400 CLAVE_INSEGURA, y no corta nada', async () => {
      await crearUsuario(entorno.tenantId, 'duena2', 'clave-de-antes-2');
      const sesion = await entrar('duena2', 'clave-de-antes-2');

      const cambio = await request(servidor())
        .patch('/usuarios/mi-password')
        .set('Authorization', `Bearer ${sesion.accessToken}`)
        .send({ passwordActual: 'clave-de-antes-2', passwordNueva: 'password123' });

      expect(cambio.status).toBe(400);
      expect((cambio.body as Cuerpo).code).toBe('CLAVE_INSEGURA');
      expect((await yo(sesion.accessToken)).status).toBe(200);
    });

    it('EL ADMIN QUE SE PONE LA CLAVE A SÍ MISMO por la ruta de usuarios recibe una sesión nueva y no queda afuera', async () => {
      await crearUsuario(entorno.tenantId, 'jefe2', 'clave-del-jefe-2');
      const jefe = await entrar('jefe2', 'clave-del-jefe-2');
      await unSegundo();
      const lista = await request(servidor()).get('/usuarios').set('Authorization', `Bearer ${jefe.accessToken}`);
      const id = (lista.body as Array<{ id: string; username: string }>).find((u) => u.username === 'jefe2')?.id ?? '';

      // Sin la actual, la propia no se cambia (#143 de la lista del 29-11),
      // tampoco con el id escrito en mayúsculas.
      const sinLaActual = await request(servidor())
        .patch(`/usuarios/${id.toUpperCase()}/password`)
        .set('Authorization', `Bearer ${jefe.accessToken}`)
        .send({ password: 'mate-con-sopaipillas' });
      expect(sinLaActual.status).toBe(409);
      expect((sinLaActual.body as Cuerpo).code).toBe('CLAVE_ACTUAL_REQUERIDA');
      expect((await yo(jefe.accessToken)).status).toBe(200);

      const cambio = await request(servidor())
        .patch(`/usuarios/${id.toUpperCase()}/password`)
        .set('Authorization', `Bearer ${jefe.accessToken}`)
        .send({ password: 'mate-con-sopaipillas', passwordActual: 'clave-del-jefe-2' });

      expect(cambio.status).toBe(200);
      const nueva = cambio.body as Sesion;
      expect(Object.keys(nueva).sort()).toEqual(['accessToken', 'refreshToken']);
      expect((await yo(jefe.accessToken)).status).toBe(401);
      expect((await yo(nueva.accessToken)).status).toBe(200);
    });

    it('el admin le pone otra al cajero: la sesión abierta del cajero muere', async () => {
      await crearUsuario(entorno.tenantId, 'jefe', 'clave-del-jefe-1');
      await crearUsuario(entorno.tenantId, 'cajerito', 'clave-del-cajerito', false);
      const jefe = await entrar('jefe', 'clave-del-jefe-1');
      const cajerito = await entrar('cajerito', 'clave-del-cajerito');
      await unSegundo();

      const lista = await request(servidor()).get('/usuarios').set('Authorization', `Bearer ${jefe.accessToken}`);
      const id = (lista.body as Array<{ id: string; username: string }>).find((u) => u.username === 'cajerito')?.id;
      const cambio = await request(servidor())
        .patch(`/usuarios/${id}/password`)
        .set('Authorization', `Bearer ${jefe.accessToken}`)
        .send({ password: 'mate-con-sopaipillas' });

      expect(cambio.status).toBe(200);
      expect((await yo(cajerito.accessToken)).status).toBe(401);
      expect((await renovar(cajerito.refreshToken)).status).toBe(401);
      // El jefe no se cambió la suya: sigue adentro.
      expect((await yo(jefe.accessToken)).status).toBe(200);
    });
  });
});
