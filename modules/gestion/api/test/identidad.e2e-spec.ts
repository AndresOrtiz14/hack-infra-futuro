/**
 * Suite de integración HTTP del módulo `identidad` (soporte): usuarios del
 * tenant (alta, listado, activar/desactivar, promover/degradar admin,
 * módulos, cambio de contraseña, verificación de acceso), la bitácora de
 * auditoría (append-only) y el alta automática del admin inicial vía el
 * evento `tenant.creado` (`OnTenantCreadoHandler`, módulo `tenancy`). Ver
 * `src/modules/soporte/identidad/infrastructure/http/` para los controllers
 * y DTOs exactos que ejercitan estos tests.
 *
 * CONTRATO (actualizado 26-jul, al migrar la suite tras la entrada del login):
 * `RegistrarUsuarioDto` recibe `password` EN TEXTO PLANO con mínimo 8
 * caracteres y el hasheo ocurre del lado del servidor (`BcryptHashService`).
 * Antes el cliente mandaba el hash ya calculado (`passwordHash`) y el dominio
 * solo exigía que no estuviera vacío; por eso esta suite estaba en rojo.
 *
 * ACTUALIZADO 29-jul: `PATCH /usuarios/:id/password` también migró al texto
 * plano. Pedía el `passwordHash` precalculado, que es la razón por la que no se
 * podía llamar desde ninguna pantalla y nadie podía cambiar la clave inicial
 * del admin. Ahora los dos endpoints hashean del lado del servidor.
 *
 * En ninguno de los dos casos el hash se expone en las respuestas.
 */
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppDePruebas, ClienteDePruebas, cerrarApp, crearAppDePruebas, firmarTokenDePruebas, limpiarTablas, tokenDeAdminDe, tokenDeUsuarioCon } from './utils/app-de-pruebas';
import { TENANT_ID_PRUEBA, USUARIO_ID_PRUEBA } from './utils/variables-de-entorno';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { RegistrarAccionAuditoriaUseCase } from '@modules/identidad/application/auditoria/registrar-accion-auditoria.use-case';
import { TokenDeCorreo } from '@modules/identidad/domain/entities/token-de-correo.entity';
import { TokenDeCorreoRepository } from '@modules/identidad/domain/repositories/token-de-correo.repository';

describe('Identidad (usuarios, auditoría y admin inicial por tenant.creado) — E2E HTTP', () => {
  let app: INestApplication;
  let http: ClienteDePruebas;
  let entorno: AppDePruebas;

  beforeAll(async () => {
    entorno = await crearAppDePruebas();
    app = entorno.app;
    http = entorno.http;
  });

  beforeEach(async () => {
    await limpiarTablas(app);
  });

  afterAll(async () => {
    await cerrarApp(app);
  });

  /** Registra un usuario vía la API y devuelve su id: precondición del resto de los tests. */
  async function registrarUsuario(overrides: Partial<Record<string, unknown>> = {}): Promise<string> {
    const respuesta = await http.post('/usuarios').send({
      username: 'tomas',
      password: 'clave-de-prueba',
      ...overrides,
    });
    expect(respuesta.status).toBe(201);
    return respuesta.body.id;
  }

  /**
   * GET /usuarios/:id/acceso devuelve un booleano CRUDO (no un objeto), y Nest lo manda con
   * `Content-Type: text/html` (no `application/json`) — supertest, que solo parsea el body como
   * JSON cuando el content-type lo declara, expone `.body` como `{}` para esta respuesta (mismo
   * fenómeno que el body vacío de `GET /clientes/contraparte` en salud.e2e-spec.ts, pero acá con
   * contenido real en `.text`). Este helper parsea `.text` a boolean.
   */
  async function accesoDe(usuarioId: string, modulo: string): Promise<boolean> {
    const respuesta = await http.get(`/usuarios/${usuarioId}/acceso`).query({ modulo });
    expect(respuesta.status).toBe(200);
    expect(respuesta.body).toEqual({});
    return JSON.parse(respuesta.text);
  }

  describe('POST /usuarios', () => {
    // POST /usuarios — registra un usuario con módulos otorgados y devuelve su id.
    it('registra un usuario y devuelve el id', async () => {
      const respuesta = await http.post('/usuarios').send({
        username: 'tomas',
        password: 'clave-de-prueba',
        nombre: 'Tomás Paris',
        email: 'tomas@empresa.cl',
        modulos: ['ventas', 'dashboard'],
      });

      expect(respuesta.status).toBe(201);
      expect(respuesta.body).toEqual({ id: expect.any(String) });
    });

    // POST /usuarios — el ValidationPipe exige `password` con MinLength(8). Ahora que la
    // contraseña llega en texto plano sí hay una regla de fortaleza que ejercitar, así que se
    // prueba el borde (7 caracteres) además del vacío y del campo ausente.
    it('rechaza una contraseña de menos de 8 caracteres con 400', async () => {
      const vacia = await http.post('/usuarios').send({ username: 'tomas', password: '' });
      const corta = await http.post('/usuarios').send({ username: 'tomas', password: '1234567' });
      const ausente = await http.post('/usuarios').send({ username: 'tomas' });

      expect(vacia.status).toBe(400);
      expect(corta.status).toBe(400);
      expect(ausente.status).toBe(400);
    });

    // POST /usuarios — 8 caracteres justos sí pasan: fija el borde por el otro lado para que
    // nadie endurezca el mínimo sin darse cuenta de que rompe usuarios existentes.
    it('acepta una contraseña de exactamente 8 caracteres', async () => {
      const respuesta = await http.post('/usuarios').send({ username: 'tomas', password: 'pz7vk2qa' });

      expect(respuesta.status).toBe(201);
    });

    // POST /usuarios — las claves que se adivinan en dos intentos no entran, aunque tengan 8:
    // "12345678" es la primera que prueba cualquiera. Ni la que lleva el usuario adentro.
    it('rechaza con 400 CLAVE_INSEGURA las más usadas y la que lleva el nombre de usuario', async () => {
      for (const password of ['12345678', 'chile2026', 'tomas.tomas']) {
        const respuesta = await http.post('/usuarios').send({ username: 'tomas', password });

        expect(respuesta.status).toBe(400);
        expect((respuesta.body as { code?: string }).code).toBe('CLAVE_INSEGURA');
      }
    });

    // POST /usuarios — un username ya registrado en el tenant es rechazado (UsernameDuplicadoException).
    it('rechaza un username duplicado', async () => {
      await registrarUsuario({ username: 'tomas' });

      const respuesta = await http.post('/usuarios').send({ username: 'tomas', password: 'otra-clave' });

      expect(respuesta.status).toBeGreaterThanOrEqual(400);
      expect(respuesta.status).toBeLessThan(500);
      expect(respuesta.body.code).toBe('USERNAME_DUPLICADO');
    });

    // #154 DE LA LISTA DEL 29-11: el doble clic en "Crear". Los dos pedidos
    // preguntan antes de guardar, los dos ven el nombre libre, y quedaban dos
    // "maria" en el negocio. Ahora decide el índice único, y el que pierde
    // recibe el mismo USERNAME_DUPLICADO que si hubiera llegado después.
    it('DOS ALTAS A LA VEZ CON EL MISMO NOMBRE dejan una sola persona; la otra es 409 USERNAME_DUPLICADO', async () => {
      const [a, b] = await Promise.all([
        http.post('/usuarios').send({ username: 'maria', password: 'pino-tetera-41' }),
        http.post('/usuarios').send({ username: 'maria', password: 'cometa-luna-52' }),
      ]);

      expect([a.status, b.status].sort()).toEqual([201, 409]);
      expect([(a.body as { code?: string }).code, (b.body as { code?: string }).code]).toContain('USERNAME_DUPLICADO');
      const filas: Array<{ n: string }> = await app
        .get(DataSource)
        .query(`SELECT count(*) AS n FROM identidad_usuarios WHERE tenant_id = $1 AND username = 'maria'`, [
          entorno.tenantId,
        ]);
      expect(Number(filas[0].n)).toBe(1);
    });

    // POST /usuarios — un username de 2 caracteres no cumple el patrón de dominio (3 a 30 chars,
    // minúsculas/dígitos/._-), NombreUsuarioInvalidoException.
    it('rechaza un username demasiado corto', async () => {
      const respuesta = await http.post('/usuarios').send({ username: 'ab', password: 'clave-de-prueba' });

      expect(respuesta.status).toBeGreaterThanOrEqual(400);
      expect(respuesta.status).toBeLessThan(500);
      expect(respuesta.body.code).toBe('NOMBRE_USUARIO_INVALIDO');
    });
  });

  describe('GET /usuarios', () => {
    // GET /usuarios — lista los usuarios del tenant sin exponer el passwordHash.
    it('lista los usuarios registrados sin el passwordHash', async () => {
      const id = await registrarUsuario({ username: 'tomas', nombre: 'Tomás Paris', modulos: ['ventas'] });

      const respuesta = await http.get('/usuarios');

      expect(respuesta.status).toBe(200);
      // Además del recién creado está el usuario con el que opera la suite: el
      // tenant nunca está vacío de usuarios, porque alguien tiene que estar
      // logueado para pedir el listado.
      expect(respuesta.body).toContainEqual(
        {
          id,
          username: 'tomas',
          nombre: 'Tomás Paris',
          email: null,
          esAdmin: false,
          activo: true,
          modulosPermitidos: ['ventas'],
          // `null` = trabaja en todos los locales, que es lo que era cada
          // usuario cuando había uno solo.
          sucursalId: null,
          // Nació con la comisión del vendedor: la lista la trae para todos, y en
          // el que no tiene comisión pactada viaja en `null`.
          comisionPorcentaje: null,
          // No es quien creó el negocio (19-10-2026).
          esDueno: false,
          // Trabaja en un solo local: no tiene otros (24-10-2026).
          otrosLocales: [],
        },
      );
      // Ni el hash ni la contraseña en texto plano pueden viajar en la respuesta. El toEqual de
      // arriba ya lo cubre por exhaustividad, pero se deja explícito: es la aserción que importa
      // si alguien agrega un campo al listado sin pensar.
      expect(respuesta.body[0].passwordHash).toBeUndefined();
      expect(respuesta.body[0].password).toBeUndefined();
    });

    // GET /usuarios — tenant sin usuarios registrados responde 200 con un array vacío.
    // Sin usuarios propios, el listado trae solo a quien está operando: no hay
    // forma de pedirlo sin estar logueado, así que "vacío" no es un estado real.
    it('sin usuarios propios, el listado trae solo a quien opera', async () => {
      const respuesta = await http.get('/usuarios');

      expect(respuesta.status).toBe(200);
      expect(respuesta.body).toHaveLength(1);
      expect(respuesta.body[0].username).toBe('tester');
    });
  });

  describe('GET /usuarios/:id/acceso', () => {
    // GET /usuarios/:id/acceso?modulo=... — un admin accede a CUALQUIER módulo, aunque no esté
    // en su lista de módulos otorgados.
    it('un admin accede a cualquier módulo', async () => {
      const id = await registrarUsuario({ username: 'admin1', esAdmin: true });

      expect(await accesoDe(id, 'fiscal')).toBe(true);
    });

    // GET /usuarios/:id/acceso?modulo=... — un usuario no-admin solo accede a sus módulos otorgados.
    it('un usuario no-admin solo accede a los módulos otorgados', async () => {
      const id = await registrarUsuario({ username: 'vendedor1', modulos: ['ventas'] });

      expect(await accesoDe(id, 'ventas')).toBe(true);
      expect(await accesoDe(id, 'fiscal')).toBe(false);
    });

    // GET /usuarios/:id/acceso — un usuario inexistente no accede a nada (el caso de uso
    // devuelve `false`, no un 404: "no encontrado" y "sin acceso" se tratan igual acá).
    it('un usuario inexistente no tiene acceso', async () => {
      expect(await accesoDe('00000000-0000-4000-8000-000000000099', 'ventas')).toBe(false);
    });
  });

  describe('activar/desactivar usuario', () => {
    // PATCH /usuarios/:id/desactivar + PATCH /usuarios/:id/activar — ciclo completo para un
    // usuario no-admin (sin la restricción de "último admin").
    it('desactiva y reactiva un usuario no-admin', async () => {
      const id = await registrarUsuario({ username: 'vendedor1' });

      const desactivado = await http.patch(`/usuarios/${id}/desactivar`);
      expect(desactivado.status).toBe(200);
      expect(await accesoDe(id, 'ventas')).toBe(false);

      const activado = await http.patch(`/usuarios/${id}/activar`);
      expect(activado.status).toBe(200);
    });

    // PATCH /usuarios/:id/desactivar — el dominio impide dejar al tenant sin admins: desactivar
    // al ÚNICO admin activo se rechaza (UltimoAdminException).
    it('rechaza desactivar al único admin activo del tenant', async () => {
      // El usuario que opera la suite YA es admin, así que primero hay que
      // dejar uno solo: se crea otro, se desactiva ese, y recién ahí el que
      // queda es el último.
      const otro = await registrarUsuario({ username: 'admin1', esAdmin: true });
      expect((await http.patch(`/usuarios/${otro}/desactivar`)).status).toBe(200);

      const usuarios = await http.get('/usuarios');
      const ultimo = usuarios.body.find(
        (u: { esAdmin: boolean; activo: boolean }) => u.esAdmin && u.activo,
      );
      const respuesta = await http.patch(`/usuarios/${ultimo.id}/desactivar`);

      expect(respuesta.status).toBeGreaterThanOrEqual(400);
      expect(respuesta.status).toBeLessThan(500);
      expect(respuesta.body.code).toBe('ULTIMO_ADMIN_ACTIVO');
    });

    // PATCH /usuarios/:id/desactivar — con un SEGUNDO admin activo, desactivar al primero ya no
    // deja al tenant sin administración: se permite.
    it('permite desactivar a un admin si queda otro admin activo', async () => {
      const id1 = await registrarUsuario({ username: 'admin1', esAdmin: true });
      await registrarUsuario({ username: 'admin2', esAdmin: true });

      const respuesta = await http.patch(`/usuarios/${id1}/desactivar`);

      expect(respuesta.status).toBe(200);
    });
  });

  describe('promover/degradar admin', () => {
    // PATCH /usuarios/:id/promover — un usuario común pasa a administrador.
    it('promueve a un usuario a administrador', async () => {
      const id = await registrarUsuario({ username: 'vendedor1' });

      const promovido = await http.patch(`/usuarios/${id}/promover`);
      expect(promovido.status).toBe(200);

      // Ahora accede a cualquier módulo, aunque no se le hayan otorgado.
      expect(await accesoDe(id, 'fiscal')).toBe(true);
    });

    // PATCH /usuarios/:id/promover — promover a alguien que YA es admin se rechaza (UsuarioYaEsAdminException).
    it('rechaza promover a un usuario que ya es admin', async () => {
      const id = await registrarUsuario({ username: 'admin1', esAdmin: true });

      const respuesta = await http.patch(`/usuarios/${id}/promover`);

      expect(respuesta.status).toBeGreaterThanOrEqual(400);
      expect(respuesta.status).toBeLessThan(500);
      expect(respuesta.body.code).toBe('USUARIO_YA_ES_ADMIN');
    });

    // PATCH /usuarios/:id/degradar — con dos admins activos, degradar a uno de los dos se permite.
    it('degrada a un admin cuando queda otro admin activo', async () => {
      const id1 = await registrarUsuario({ username: 'admin1', esAdmin: true });
      await registrarUsuario({ username: 'admin2', esAdmin: true });

      const respuesta = await http.patch(`/usuarios/${id1}/degradar`);

      expect(respuesta.status).toBe(200);
    });

    // PATCH /usuarios/:id/degradar — degradar al ÚNICO admin activo se rechaza (mismo guard que
    // desactivar, UltimoAdminException): dejaría al tenant sin administración.
    it('rechaza degradar al único admin activo del tenant', async () => {
      // Mismo motivo que arriba: el operador de la suite ya es admin.
      const otro = await registrarUsuario({ username: 'admin1', esAdmin: true });
      expect((await http.patch(`/usuarios/${otro}/degradar`)).status).toBe(200);

      const usuarios = await http.get('/usuarios');
      const ultimo = usuarios.body.find(
        (u: { esAdmin: boolean; activo: boolean }) => u.esAdmin && u.activo,
      );
      const respuesta = await http.patch(`/usuarios/${ultimo.id}/degradar`);

      expect(respuesta.status).toBeGreaterThanOrEqual(400);
      expect(respuesta.status).toBeLessThan(500);
      expect(respuesta.body.code).toBe('ULTIMO_ADMIN_ACTIVO');
    });
  });

  describe('módulos otorgados', () => {
    // PATCH /usuarios/:id/otorgar-modulos + PATCH /usuarios/:id/revocar-modulos — ciclo completo.
    it('otorga y luego revoca un módulo', async () => {
      const id = await registrarUsuario({ username: 'vendedor1' });

      const otorgado = await http.patch(`/usuarios/${id}/otorgar-modulos`).send({ modulos: ['inventario'] });
      expect(otorgado.status).toBe(200);
      expect(await accesoDe(id, 'inventario')).toBe(true);

      const revocado = await http.patch(`/usuarios/${id}/revocar-modulos`).send({ modulos: ['inventario'] });
      expect(revocado.status).toBe(200);
      expect(await accesoDe(id, 'inventario')).toBe(false);
    });

    // PATCH /usuarios/:id/otorgar-modulos — una clave de módulo fuera del catálogo cerrado
    // (CLAVES_MODULO) se rechaza (ModuloDesconocidoException).
    it('rechaza otorgar un módulo desconocido', async () => {
      const id = await registrarUsuario({ username: 'vendedor1' });

      const respuesta = await http.patch(`/usuarios/${id}/otorgar-modulos`).send({ modulos: ['modulo_inventado'] });

      expect(respuesta.status).toBeGreaterThanOrEqual(400);
      expect(respuesta.status).toBeLessThan(500);
      expect(respuesta.body.code).toBe('MODULO_DESCONOCIDO');
    });
  });

  describe('PATCH /usuarios/:id/password', () => {
    // PATCH /usuarios/:id/password — recibe la contraseña EN TEXTO PLANO y la hashea el servidor,
    // igual que el alta. Antes pedía el hash precalculado, así que el cambio no se podía llamar
    // desde ninguna pantalla y no había forma de verificarlo (el hash nunca se expone). Ahora sí:
    // la prueba de que cambió es que se puede entrar con la nueva y no con la vieja.
    const login = (username: string, password: string) =>
      request(app.getHttpServer())
        .post('/auth/login')
        .set('X-Tenant', entorno.tenantId)
        .send({ username, password });

    it('cambia la contraseña: entra con la nueva y ya no con la vieja', async () => {
      const id = await registrarUsuario({ username: 'tomas', password: 'clave-de-prueba' });
      expect((await login('tomas', 'clave-de-prueba')).status).toBe(200);

      const respuesta = await http.patch(`/usuarios/${id}/password`).send({ password: 'clave-nueva-2026' });
      expect(respuesta.status).toBe(200);

      expect((await login('tomas', 'clave-nueva-2026')).status).toBe(200);
      expect((await login('tomas', 'clave-de-prueba')).status).toBe(401);
    });

    // Mismo mínimo que el alta: una contraseña de menos de 8 caracteres no entra.
    it('rechaza una contraseña demasiado corta', async () => {
      const id = await registrarUsuario();

      const respuesta = await http.patch(`/usuarios/${id}/password`).send({ password: 'corta' });

      expect(respuesta.status).toBe(400);
    });
  });

  describe('PATCH /usuarios/:id — corregir un usuario', () => {
    it('corrige el nombre sin tocar el usuario de entrada ni el correo', async () => {
      const id = await registrarUsuario({ username: 'maria', nombre: 'Maria Perez', email: 'maria@negocio.cl' });

      const respuesta = await http.patch(`/usuarios/${id}`).send({ nombre: 'María Pérez' });

      expect(respuesta.status).toBe(200);
      const lista = await http.get('/usuarios');
      expect(lista.body.find((u: { id: string }) => u.id === id)).toMatchObject({
        nombre: 'María Pérez',
        username: 'maria',
        email: 'maria@negocio.cl',
      });
    });

    it('cambia el usuario de entrada y con ese entra', async () => {
      await registrarUsuario({ username: 'maria', password: 'clave-de-prueba' });
      const id = (await http.get('/usuarios')).body.find(
        (u: { username: string }) => u.username === 'maria',
      ).id;

      await http.patch(`/usuarios/${id}`).send({ username: 'mperez' });

      const entra = await request(app.getHttpServer())
        .post('/auth/login')
        .set('X-Tenant', entorno.tenantId)
        .send({ username: 'mperez', password: 'clave-de-prueba' });
      expect(entra.status).toBe(200);
    });

    it('no deja tomar el usuario de entrada de otra persona', async () => {
      await registrarUsuario({ username: 'jose' });
      const id = await registrarUsuario({ username: 'maria' });

      const respuesta = await http.patch(`/usuarios/${id}`).send({ username: 'jose' });

      expect(respuesta.status).toBe(409);
    });

    it('404 si el usuario no existe', async () => {
      const respuesta = await http
        .patch('/usuarios/00000000-0000-4000-8000-000000000099')
        .send({ nombre: 'X' });

      expect(respuesta.status).toBe(404);
    });
  });

  describe('PATCH /usuarios/mi-password — la propia contraseña', () => {
    const login = (username: string, password: string) =>
      request(app.getHttpServer())
        .post('/auth/login')
        .set('X-Tenant', entorno.tenantId)
        .send({ username, password });

    /** Un cajero de verdad: sin permisos de admin y con su propia clave. */
    async function cajeroConSesion(): Promise<string> {
      await registrarUsuario({
        username: 'cajero',
        password: 'clave-de-prueba',
        esAdmin: false,
        modulos: ['ventas'],
      });
      const entrada = await login('cajero', 'clave-de-prueba');
      expect(entrada.status).toBe(200);
      return entrada.body.accessToken;
    }

    // Lo que motivó todo: el controller entero estaba detrás de AdminGuard, así
    // que un cajero no podía cambiarse la clave sin pedírselo al dueño.
    it('un cajero SIN permisos de admin se cambia su contraseña', async () => {
      const token = await cajeroConSesion();

      const respuesta = await request(app.getHttpServer())
        .patch('/usuarios/mi-password')
        .set('Authorization', `Bearer ${token}`)
        .set('X-Tenant', entorno.tenantId)
        .send({ passwordActual: 'clave-de-prueba', passwordNueva: 'clave-nueva-2026' });

      expect(respuesta.status).toBe(200);
      expect((await login('cajero', 'clave-nueva-2026')).status).toBe(200);
      expect((await login('cajero', 'clave-de-prueba')).status).toBe(401);
    });

    it('sin la contraseña actual correcta NO la cambia', async () => {
      const token = await cajeroConSesion();

      const respuesta = await request(app.getHttpServer())
        .patch('/usuarios/mi-password')
        .set('Authorization', `Bearer ${token}`)
        .set('X-Tenant', entorno.tenantId)
        .send({ passwordActual: 'la-que-adivine', passwordNueva: 'clave-nueva-2026' });

      // 409 y no 401: con 401 el cliente HTTP cierra la sesión, así que un
      // error de tipeo en la clave actual expulsaba al usuario del sistema.
      expect(respuesta.status).toBe(409);
      expect((await login('cajero', 'clave-de-prueba')).status).toBe(200);
    });

    // La excepción del guard es SOLO para la ruta propia: el resto sigue cerrado.
    it('el mismo cajero sigue sin poder administrar a los demás', async () => {
      const token = await cajeroConSesion();
      const otro = await registrarUsuario({ username: 'otro' });

      const comoCajero = (metodo: 'get' | 'patch' | 'post', url: string) =>
        request(app.getHttpServer())
          [metodo](url)
          .set('Authorization', `Bearer ${token}`)
          .set('X-Tenant', entorno.tenantId);

      expect((await comoCajero('get', '/usuarios')).status).toBe(403);
      expect((await comoCajero('patch', `/usuarios/${otro}/password`).send({ password: 'otra-clave-2026' })).status).toBe(403);
      expect((await comoCajero('patch', `/usuarios/${otro}`).send({ nombre: 'Hackeado' })).status).toBe(403);
      expect((await comoCajero('patch', `/usuarios/${otro}/promover`)).status).toBe(403);
    });

    it('rechaza una contraseña nueva demasiado corta', async () => {
      const token = await cajeroConSesion();

      const respuesta = await request(app.getHttpServer())
        .patch('/usuarios/mi-password')
        .set('Authorization', `Bearer ${token}`)
        .set('X-Tenant', entorno.tenantId)
        .send({ passwordActual: 'clave-de-prueba', passwordNueva: 'corta' });

      expect(respuesta.status).toBe(400);
    });
  });

  describe('auditoría (append-only, y de afuera solo se lee)', () => {
    // La bitácora la escribe EL SERVIDOR, con el caso de uso. Registrada así,
    // queda consultable por el par (entidad, objetoId).
    it('una acción registrada por el servidor queda consultable en el historial del objeto', async () => {
      const usuarioId = await registrarUsuario();

      const registrado = await TenantContext.run(TENANT_ID_PRUEBA, () =>
        app.get(RegistrarAccionAuditoriaUseCase).execute({
          accion: 'anular',
          entidad: 'venta',
          usuarioId,
          objetoId: 'venta-123',
          detalle: 'Anuló la boleta por error de digitación',
        }),
      );
      expect(registrado).toEqual({ id: expect.any(String) });

      const respuesta = await http.get('/auditoria/venta/venta-123');

      expect(respuesta.status).toBe(200);
      expect(respuesta.body).toEqual([
        expect.objectContaining({ accion: 'anular', usuarioId, detalle: 'Anuló la boleta por error de digitación' }),
      ]);
    });

    // GET /auditoria/:entidad/:objetoId — un objeto sin acciones registradas responde 200 con un
    // array vacío, no 404 (es una bitácora, no un recurso con existencia propia).
    it('responde 200 con un array vacío si el objeto no tiene acciones registradas', async () => {
      const respuesta = await http.get('/auditoria/venta/venta-inexistente');

      expect(respuesta.status).toBe(200);
      expect(respuesta.body).toEqual([]);
    });

    // POST /auditoria — YA NO EXISTE, y es el punto. Hasta el 16-09-2026
    // cualquier usuario con sesión podía escribir en la bitácora quién hizo
    // qué, cuándo y sobre qué objeto, todo dicho por él. Una bitácora que el
    // auditado puede escribir no prueba nada, y ninguna pantalla lo llamaba.
    // (Que el catálogo de acciones sea cerrado lo siguen cuidando los tests del
    // caso de uso: `auditoria.use-cases.spec.ts`.)
    it('no se puede escribir la bitácora desde afuera', async () => {
      const respuesta = await http.post('/auditoria').send({
        accion: 'anular',
        entidad: 'venta',
        objetoId: 'venta-123',
        detalle: 'Esto lo hizo el otro cajero',
      });

      expect(respuesta.status).toBe(404);
      // Y no quedó nada escrito.
      expect((await http.get('/auditoria/venta/venta-123')).body).toEqual([]);
    });
  });

  describe('admin inicial por evento tenant.creado', () => {
    // POST /tenants (módulo `tenancy`) dispara `tenant.creado`; `OnTenantCreadoHandler`
    // (identidad) crea el usuario 'admin' inicial del tenant en el camino rápido del bus, awaited
    // antes de que POST /tenants responda. GET /usuarios (con el X-Tenant del tenant recién creado)
    // confirma directo que ya existe, con `esAdmin: true`, sin el rodeo de un 409 USERNAME_DUPLICADO.
    it('el admin inicial del tenant ya existe apenas se registra el tenant', async () => {
      const tenant = await http.post('/tenants').send({
        nombre: 'El Trago',
        subdominio: `eltrago${Math.random().toString(36).slice(2, 8)}`,
        rubro: 'botilleria',
      });
      expect(tenant.status).toBe(201);
      const tenantId = tenant.body.id;

      const respuesta = await request(app.getHttpServer())
        .get('/usuarios')
        .set('X-Tenant', tenantId)
        .set('Authorization', `Bearer ${await tokenDeAdminDe(app, tenantId)}`);

      expect(respuesta.status).toBe(200);
      expect(respuesta.body).toEqual([
        expect.objectContaining({ username: 'admin', esAdmin: true, activo: true }),
      ]);
    });
  });

  describe('permisos por módulo sobre HTTP (ModuloGuard)', () => {
    /**
     * Que el menú del front esconda una sección no es un permiso. Lo que se
     * prueba acá es que el token del cajero, usado a mano contra la API,
     * tampoco entre: `@RequiereModulo` en los controllers + `ModuloGuard`
     * global (`app.module.ts`, detrás del `JwtGuard`).
     */
    // Usuario REAL con esos módulos: desde que la validación lee los permisos de
    // la base, un token con permisos inventados no prueba nada.
    const comoUsuario = (modulos: string[]) => async (url: string) => {
      const token = await tokenDeUsuarioCon(app, entorno.tenantId, { esAdmin: false, modulos });
      return request(app.getHttpServer())
        .get(url)
        .set('X-Tenant', entorno.tenantId)
        .set('Authorization', `Bearer ${token}`);
    };

    it('rechaza con 403 el módulo que no le otorgaron', async () => {
      const respuesta = await comoUsuario(['ventas'])('/gastos');

      expect(respuesta.status).toBe(403);
      // El mensaje nombra el módulo con el NOMBRE DEL CATÁLOGO ("Gastos y
      // compras"), que es el que el admin ve en Usuarios al otorgarlo: el
      // cliente tiene que poder cruzar lo que lee con lo que hay en pantalla.
      expect(respuesta.body.message).toContain('Gastos y compras');
    });

    it('deja pasar el módulo otorgado', async () => {
      expect((await comoUsuario(['gastos'])('/gastos')).status).toBe(200);
    });

    it('el admin entra sin tener ningún módulo otorgado', async () => {
      expect((await http.get('/gastos')).status).toBe(200);
    });

    it('alcanza con uno de los módulos cuando el endpoint sirve a varias pantallas', async () => {
      // El POS lista productos y cuentas sin tener `inventario` ni `tesoreria`.
      expect((await comoUsuario(['ventas'])('/productos')).status).toBe(200);
      expect((await comoUsuario(['ventas'])('/cuentas')).status).toBe(200);
      // Pero tocar el stock sigue siendo de inventario.
      expect((await comoUsuario(['ventas'])('/inventario/stock')).status).toBe(403);
    });

    it('el cajero COBRA pero no ve el arqueo', async () => {
      // Era un hueco anotado del recorrido: si cobrar exigiera `tesoreria`, el
      // cajero entraría también al cierre de caja y vería la plata del día.
      // Cobrar sirve a dos pantallas y alcanza con `ventas`; el arqueo es del
      // dueño y sigue pidiendo `tesoreria`.
      expect((await comoUsuario(['ventas'])('/cuentas')).status).toBe(200);
      expect((await comoUsuario(['ventas'])('/cierre-caja/abierta')).status).toBe(403);
      // Con `tesoreria` el guard lo deja pasar: lo que responda después ya es
      // asunto del local activo, no del permiso.
      expect((await comoUsuario(['tesoreria'])('/cierre-caja/abierta')).status).not.toBe(403);
    });

    it('el usuario sin ningún módulo no entra a nada', async () => {
      expect((await comoUsuario([])('/ventas')).status).toBe(403);
      expect((await comoUsuario([])('/clientes')).status).toBe(403);
    });
  });

  /**
   * El plan trae 2 personas; más se suman como adicionales (08-11-2026).
   */
  describe('tope de personas del plan', () => {
    async function tenantConPlan(plan: string, usuariosAdicionales = 0): Promise<void> {
      await app.get(DataSource).query(
        `INSERT INTO tenancy_tenants (id, nombre, subdominio, rubro, plan, estado, usuarios_adicionales)
         VALUES ($1, 'Almacén de pruebas', 'pruebas-tope-usuarios', 'botilleria', $2, 'activo', $3)
         ON CONFLICT (id) DO UPDATE SET plan = $2, usuarios_adicionales = $3`,
        [TENANT_ID_PRUEBA, plan, usuariosAdicionales],
      );
    }

    it('corta al llegar al tope, y dice dónde sumar personas', async () => {
      // El plan Inicio incluye 2 personas y el usuario de pruebas ya ocupa una.
      await tenantConPlan('inicio');
      await registrarUsuario({ username: 'segunda.persona' });

      const tercera = await http
        .post('/usuarios')
        .send({ username: 'tercera.persona', password: 'clave-de-prueba' });

      expect(tercera.status).toBe(409);
      expect(tercera.body.code).toBe('LIMITE_DE_PLAN_ALCANZADO');
      expect(tercera.body.message).toContain('personas adicionales en Mi plan');
    });

    it('una persona adicional deja pasar donde el plan cortaba', async () => {
      await tenantConPlan('inicio', 1);
      await registrarUsuario({ username: 'segunda.persona' });

      const tercera = await http
        .post('/usuarios')
        .send({ username: 'tercera.persona', password: 'clave-de-prueba' });

      expect(tercera.status).toBe(201);
    });

    it('desactivar a alguien libera su puesto', async () => {
      // Es lo que hace un negocio cuando reemplaza a una persona, y lo que el
      // mensaje del error le dice que puede hacer.
      await tenantConPlan('inicio');
      const segunda = await registrarUsuario({ username: 'segunda.persona' });

      await http.patch(`/usuarios/${segunda}/desactivar`);
      const tercera = await http
        .post('/usuarios')
        .send({ username: 'tercera.persona', password: 'clave-de-prueba' });

      expect(tercera.status).toBe(201);
    });
  });


  /**
   * RECUPERAR LA CLAVE POR CORREO, de punta a punta.
   *
   * EL BUG QUE FIJA ESTE BLOQUE: quien abre el enlace del correo NO tiene
   * sesión ni cabecera de negocio, así que el servidor no sabe en qué tenant
   * está. El token se busca entre todos y el repositorio devuelve a cuál
   * pertenece, pero los casos de uso NUNCA abrían ese contexto: el resto del
   * trabajo corría contra el negocio de la sesión (que no existe) y todo el
   * flujo moría con un "El identificador no tiene un formato válido".
   *
   * O sea que la recuperación de contraseña estaba rota de punta a punta, y no
   * se notaba porque no había ninguna pantalla que la usara.
   */
  describe('recuperar la clave por correo', () => {
    /** Emite un token real y devuelve el texto que viajaría en el enlace. */
    async function tokenEnElCorreo(
      uso: 'recuperar_clave' | 'verificar_correo',
      correo: string | null = null,
    ): Promise<string> {
      const repo = app.get<TokenDeCorreoRepository>(TokenDeCorreoRepository);
      return TenantContext.run(TENANT_ID_PRUEBA, async () => {
        const { token, enClaro } = TokenDeCorreo.emitir({
          usuarioId: USUARIO_ID_PRUEBA,
          uso,
          ahora: new Date(),
          correo,
        });
        await repo.guardar(token);
        return enClaro;
      });
    }

    const sinSesion = () => request(app.getHttpServer());

    it('PONE LA CLAVE NUEVA SIN NINGUNA CABECERA DE NEGOCIO: el token dice de quién es', async () => {
      const enlace = await tokenEnElCorreo('recuperar_clave');

      // Sin `Authorization` y sin `X-Tenant`, como llega alguien desde su correo.
      const respuesta = await sinSesion()
        .post('/auth/nueva-clave')
        .send({ token: enlace, password: 'claveNuevaDePrueba' });

      expect(respuesta.status).toBe(200);

      // Y la clave nueva sirve de verdad para entrar: es la única prueba de
      // que se guardó donde corresponde y no en el negocio equivocado.
      const login = await sinSesion()
        .post('/auth/login')
        .set('X-Tenant', TENANT_ID_PRUEBA)
        .send({ username: 'tester', password: 'claveNuevaDePrueba' });
      expect(login.status).toBe(200);
      expect(login.body.accessToken).toBeTruthy();
    });

    it('el mismo enlace no sirve dos veces', async () => {
      const enlace = await tokenEnElCorreo('recuperar_clave');
      await sinSesion().post('/auth/nueva-clave').send({ token: enlace, password: 'otraClaveLarga1' });

      const segunda = await sinSesion()
        .post('/auth/nueva-clave')
        .send({ token: enlace, password: 'otraClaveLarga2' });

      expect(segunda.status).toBe(409);
    });

    it('una clave corta se rechaza', async () => {
      const enlace = await tokenEnElCorreo('recuperar_clave');
      const respuesta = await sinSesion()
        .post('/auth/nueva-clave')
        .send({ token: enlace, password: 'corta' });
      expect(respuesta.status).toBe(400);
    });

    it('CONFIRMA EL CORREO sin cabecera de negocio, y confirmarlo dos veces sigue siendo éxito', async () => {
      // El enlace confirma el correo para el que se mandó (#150): el usuario de
      // pruebas nace sin correo, así que se le pone uno.
      await app
        .get(DataSource)
        .query(`UPDATE identidad_usuarios SET email = 'tester@negocio.cl' WHERE id = $1`, [USUARIO_ID_PRUEBA]);
      const enlace = await tokenEnElCorreo('verificar_correo', 'tester@negocio.cl');

      const primera = await sinSesion().post('/auth/verificar-correo').send({ token: enlace });
      expect(primera.status).toBe(200);

      // Los clientes de correo abren los enlaces solos para revisarlos: la
      // segunda vez tiene que seguir siendo un éxito, no un error.
      const segunda = await sinSesion().post('/auth/verificar-correo').send({ token: enlace });
      expect(segunda.status).toBe(200);
    });

    it('un token inventado no dice nada útil', async () => {
      const respuesta = await sinSesion()
        .post('/auth/nueva-clave')
        .send({ token: 'esto-no-existe', password: 'claveLargaSuficiente' });
      expect(respuesta.status).toBe(409);
    });

    it('pedir el enlace contesta lo MISMO exista o no el correo', async () => {
      // Este sí necesita saber el negocio (busca entre SUS usuarios), y el
      // front se lo manda resolviendo el subdominio, igual que en el login.
      const conCorreoInventado = await sinSesion()
        .post('/auth/olvide-mi-clave')
        .set('X-Tenant', TENANT_ID_PRUEBA)
        .send({ empresa: 'la-empresa', email: 'nadie@ejemplo.cl' });

      expect(conCorreoInventado.status).toBe(200);
      expect(conCorreoInventado.body.mensaje).toMatch(/Si ese correo está registrado/);
    });
  });


  /**
   * ENTRAR CON GOOGLE.
   *
   * La suite corre SIN `GOOGLE_CLIENT_ID`, que es exactamente el estado de una
   * instalación que todavía no lo configuró. Eso fija lo más importante: que
   * sin configurar, la puerta no existe y el endpoint no deja pasar a nadie.
   *
   * Lo que Google contesta ante un token real se prueba en el unitario del caso
   * de uso, con el puerto doblado: acá no se puede fabricar un token firmado
   * por Google, y fingirlo con un doble en el e2e probaría el doble, no el
   * sistema.
   */
  describe('entrar con Google', () => {
    const sinSesion = () => request(app.getHttpServer());

    it('SIN CONFIGURAR, el sistema no ofrece la puerta', async () => {
      const respuesta = await sinSesion().get('/auth/metodos');

      expect(respuesta.status).toBe(200);
      expect(respuesta.body.google).toBe(false);
    });

    it('y el endpoint no deja entrar a nadie', async () => {
      const respuesta = await sinSesion()
        .post('/auth/google')
        .set('X-Tenant', TENANT_ID_PRUEBA)
        .send({ idToken: 'cualquier-cosa' });

      expect(respuesta.status).toBe(401);
    });

    it('un token vacío se rechaza por contrato, antes de llegar a Google', async () => {
      const respuesta = await sinSesion()
        .post('/auth/google')
        .set('X-Tenant', TENANT_ID_PRUEBA)
        .send({});

      expect(respuesta.status).toBe(400);
    });
  });

});
