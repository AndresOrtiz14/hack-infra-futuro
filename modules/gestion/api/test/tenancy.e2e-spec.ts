/**
 * Suite de integración HTTP del módulo `tenancy` (soporte): ciclo de vida del
 * tenant (registro/onboarding, plan, rubro, suspensión),
 * configuración (terminología/colores/módulos, que alimenta el tema de la
 * UI) y códigos de invitación. Ver
 * `src/modules/soporte/tenancy/infrastructure/http/` para los controllers y
 * DTOs exactos que ejercitan estos tests.
 *
 * `POST /tenants` y sus sub-rutas (`/plan`, `/rubro`, `/suspension`) operan
 * por `:id` de ruta, NO por `X-Tenant`: son
 * administración de la plataforma sobre CUALQUIER tenant, no del tenant
 * activo. `GET/PATCH /configuracion`, en cambio, SÍ resuelve por
 * `TenantContext.currentTenantId()` (el header `X-Tenant`) — así que para
 * probar la configuración de un tenant recién registrado hay que mandar las
 * requests con `X-Tenant` = el id devuelto por `POST /tenants`, no con el
 * tenant de prueba por defecto (`entorno.http` ya trae ese fijo).
 */
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { TENANT_ID_PRUEBA, USUARIO_ID_PRUEBA } from './utils/variables-de-entorno';
import { AppDePruebas, ClienteDePruebas, cerrarApp, crearAppDePruebas, firmarTokenDePruebas, limpiarTablas, tokenDeAdminDe } from './utils/app-de-pruebas';

describe('Tenancy (tenants, configuración e invitaciones) — E2E HTTP', () => {
  let app: INestApplication;
  let http: ClienteDePruebas;
  let entorno: AppDePruebas;

  beforeAll(async () => {
    entorno = await crearAppDePruebas();
    app = entorno.app;
    http = entorno.http;
  });

  /**
   * ES LA SUITE MÁS PESADA DE TODAS, y por eso su limpieza necesita más aire.
   *
   * Cada test da de alta uno o dos NEGOCIOS COMPLETOS: tenant, configuración,
   * casa matriz y usuario admin. Son más de cincuenta tests, así que el
   * `TRUNCATE` de cada uno pide el lock exclusivo de todas las tablas mientras
   * el poller del outbox sigue trabajando sobre las mismas.
   *
   * Corriendo la suite sola termina en 45 segundos; dentro de la corrida
   * completa se pasaba de los 60 del hook y daba rojo sin que hubiera nada
   * roto. El timeout es del HOOK, no de los tests: si un test se cuelga, sigue
   * fallando igual.
   */
  jest.setTimeout(180_000);

  beforeEach(async () => {
    await limpiarTablas(app);
  });

  afterAll(async () => {
    await cerrarApp(app);
  });

  /**
   * Corre una petición con el usuario de las pruebas como plataforma
   * (`PLATAFORMA_USUARIOS`, que se lee en cada petición) y lo deja como estaba.
   */
  async function comoPlataforma(peticion: () => request.Test) {
    const antes = process.env.PLATAFORMA_USUARIOS;
    process.env.PLATAFORMA_USUARIOS = USUARIO_ID_PRUEBA;
    // La consola exige que el de la lista sea el dueño de su negocio (#161).
    await app.get(DataSource).query(`UPDATE identidad_usuarios SET es_dueno = true WHERE id = $1`, [USUARIO_ID_PRUEBA]);
    try {
      return await peticion();
    } finally {
      if (antes === undefined) delete process.env.PLATAFORMA_USUARIOS;
      else process.env.PLATAFORMA_USUARIOS = antes;
    }
  }

  /** Registra un tenant vía la API y devuelve su id: precondición del resto de los tests. */
  async function registrarTenant(overrides: Partial<Record<string, unknown>> = {}): Promise<string> {
    const respuesta = await http.post('/tenants').send({
      nombre: 'El Trago',
      subdominio: `eltrago${Math.random().toString(36).slice(2, 8)}`,
      rubro: 'botilleria',
      ...overrides,
    });
    expect(respuesta.status).toBe(201);
    return respuesta.body.id;
  }

  /** Cliente HTTP con `X-Tenant` fijado al tenant recién creado (para `/configuracion`, que
   * resuelve por el tenant activo, no por :id de ruta). */
  async function httpComoTenant(tenantId: string) {
    const agente = request(app.getHttpServer());
    // El guard global exige JWT: se firma uno para ESTE tenant, no sirve el
    // del cliente por defecto.
    const token = await tokenDeAdminDe(app, tenantId);
    const cabeceras = (req: request.Test) =>
      req.set('X-Tenant', tenantId).set('Authorization', `Bearer ${token}`);
    return {
      get: (url: string) => cabeceras(agente.get(url)),
      patch: (url: string) => cabeceras(agente.patch(url)),
      post: (url: string) => cabeceras(agente.post(url)),
      put: (url: string) => cabeceras(agente.put(url)),
    };
  }

  describe('POST /tenants', () => {
    // POST /tenants — registra un tenant (nace en trial) y provisiona su configuración por rubro.
    it('registra un tenant y devuelve id y hostname', async () => {
      const respuesta = await http.post('/tenants').send({
        nombre: 'El Trago',
        subdominio: 'eltragotest1',
        rubro: 'botilleria',
      });

      expect(respuesta.status).toBe(201);
      expect(respuesta.body).toEqual({ id: expect.any(String), hostname: 'eltragotest1.higestio.com' });
    });

    // POST /tenants — un subdominio ya usado por otro tenant es rechazado (SubdominioNoDisponibleException, RN-04).
    it('rechaza un subdominio ya registrado', async () => {
      await http.post('/tenants').send({ nombre: 'El Trago', subdominio: 'eltragoduplicado', rubro: 'botilleria' });

      const respuesta = await http.post('/tenants').send({ nombre: 'Otro Trago', subdominio: 'eltragoduplicado', rubro: 'botilleria' });

      expect(respuesta.status).toBeGreaterThanOrEqual(400);
      expect(respuesta.status).toBeLessThan(500);
    });

    // POST /tenants — un subdominio reservado ('admin', 'api', etc.) es rechazado (SubdominioReservadoException).
    it('rechaza un subdominio reservado', async () => {
      const respuesta = await http.post('/tenants').send({ nombre: 'Admin SpA', subdominio: 'admin', rubro: 'generico' });

      expect(respuesta.status).toBeGreaterThanOrEqual(400);
      expect(respuesta.status).toBeLessThan(500);
    });

    /**
     * El alta por pantalla trae la contraseña del dueño y su correo: es un
     * cliente que se registra solo, sin que nadie le dicte nada. Lo que se
     * verifica acá es que con esa contraseña se pueda entrar de verdad, que es
     * lo único que le importa a quien se acaba de registrar.
     */
    it('con clave y correo propios, el dueño entra de inmediato', async () => {
      const alta = await http.post('/tenants').send({
        nombre: 'Los Aromos',
        subdominio: 'losaromosalta',
        rubro: 'almacen',
        email: 'rosa@losaromos.cl',
        admin: { password: 'unaClaveLarga1' },
      });
      expect(alta.status).toBe(201);

      const sesion = await request(app.getHttpServer())
        .post('/auth/login')
        .set('X-Tenant', alta.body.id)
        .send({ username: 'admin', password: 'unaClaveLarga1' });

      expect(sesion.status).toBe(200);
      expect(sesion.body.accessToken).toEqual(expect.any(String));
    });

    // Una clave corta se rechaza antes de crear nada: si no, el negocio queda
    // creado con una contraseña que no protege nada.
    it('rechaza una contraseña demasiado corta', async () => {
      const respuesta = await http.post('/tenants').send({
        nombre: 'Los Aromos',
        subdominio: 'losaromoscorta',
        rubro: 'almacen',
        admin: { password: 'corta' },
      });

      expect(respuesta.status).toBe(400);
    });

    /**
     * Un rubro que no existe se rechaza.
     *
     * El ejemplo era `panaderia`, y ahí estaba el problema: el dominio lo
     * acepta y tiene su preset armado hace rato, pero el DTO del alta no lo
     * listaba. O sea que este test estaba fijando un hueco como si fuera la
     * regla: una panadería que se daba de alta recibía un 400.
     */
    it('rechaza un rubro desconocido con 400', async () => {
      const respuesta = await http.post('/tenants').send({ nombre: 'El Trago', subdominio: 'eltragotest2', rubro: 'ferreteria' });

      expect(respuesta.status).toBe(400);
    });

    it('una panadería se puede dar de alta, con su preset', async () => {
      const respuesta = await http
        .post('/tenants')
        .send({ nombre: 'Pan del Barrio', subdominio: 'pandelbarrio', rubro: 'panaderia' });

      expect(respuesta.status).toBe(201);
    });

    /**
     * PRO YA NO SE OFRECE (15-09-2026): desde el 08-11-2026 se vende un solo plan.
     * Los negocios que ya están en Pro no se tocan; "el plan sin tope", más
     * abajo, sigue probando uno.
     */
    it('rechaza el plan Pro con 400 y un mensaje que dice qué elegir, sin crear el negocio', async () => {
      const respuesta = await http
        .post('/tenants')
        .send({ nombre: 'El Trago', subdominio: 'eltragopro', rubro: 'botilleria', plan: 'pro' });

      expect(respuesta.status).toBe(400);
      expect(respuesta.body).toMatchObject({
        code: 'DATOS_INVALIDOS',
        message: 'Ese plan ya no se ofrece: elige el plan HiGestio',
      });
      const disponible = await http.get('/tenants/disponibilidad/eltragopro');
      expect((disponible.body as { estado: string }).estado).toBe('libre');
    });

    it('con Pyme, que todavía llega de un front de antes, o sin plan, nace en el plan único', async () => {
      const conPyme = await http
        .post('/tenants')
        .send({ nombre: 'El Trago', subdominio: 'eltragopyme', rubro: 'botilleria', plan: 'pyme' });
      const sinPlan = await http
        .post('/tenants')
        .send({ nombre: 'El Trago', subdominio: 'eltragosinplan', rubro: 'botilleria' });

      expect(conPyme.status).toBe(201);
      expect(sinPlan.status).toBe(201);
      const planes = await app
        .get(DataSource)
        .query<Array<{ subdominio: string; plan: string }>>(
          `SELECT subdominio, plan FROM tenancy_tenants WHERE subdominio IN ('eltragopyme', 'eltragosinplan') ORDER BY subdominio`,
        );
      expect(planes).toEqual([
        { subdominio: 'eltragopyme', plan: 'inicio' },
        { subdominio: 'eltragosinplan', plan: 'inicio' },
      ]);
    });
  });

  /**
   * El registro lo pregunta mientras el comerciante escribe. Antes lo deducía
   * de "¿existe un negocio con este subdominio?", y por eso las direcciones que
   * no son de nadie pero tampoco se pueden usar le figuraban como libres: el
   * formulario decía que sí y el alta fallaba al apretar el botón.
   */
  describe('GET /tenants/disponibilidad/:subdominio', () => {
    it('distingue libre, tomado, reservado y mal escrito', async () => {
      await http.post('/tenants').send({ nombre: 'Ocupado', subdominio: 'yaocupado', rubro: 'generico' });

      const libre = await http.get('/tenants/disponibilidad/nadielousa');
      const tomado = await http.get('/tenants/disponibilidad/yaocupado');
      const reservado = await http.get('/tenants/disponibilidad/www');
      const invalido = await http.get('/tenants/disponibilidad/ab');

      expect(libre.body.estado).toBe('libre');
      expect(tomado.body.estado).toBe('tomado');
      expect(reservado.body.estado).toBe('reservado');
      expect(invalido.body.estado).toBe('invalido');
    });

    // No hace falta estar autenticado: se pregunta antes de tener cuenta.
    it('se puede preguntar sin sesión', async () => {
      const respuesta = await request(app.getHttpServer()).get('/tenants/disponibilidad/nadielousa');

      expect(respuesta.status).toBe(200);
    });
  });

  /**
   * CAMBIAR DE PLAN MIENTRAS SE PRUEBA.
   *
   * El plan decide qué módulos vienen encendidos. Sin esto, el que se registró
   * en Inicio y quiere ver cómo funciona el fiado tenía que escribirnos y
   * esperar, perdiendo días de una prueba que dura catorce.
   */
  describe('PATCH /tenants/plan-de-prueba', () => {
    it('Pyme, que todavía llega de un front de antes, deja el plan único y no mueve los módulos', async () => {
      const tenantId = await registrarTenant({ rubro: 'almacen' });
      const comoTenant = await httpComoTenant(tenantId);
      const antes = (await comoTenant.get('/configuracion')).body.modulosActivos as string[];

      const respuesta = await comoTenant.patch('/tenants/plan-de-prueba').send({ plan: 'pyme' });

      expect(respuesta.status).toBe(200);
      expect((await comoTenant.get('/tenants/consumo')).body.plan).toBe('inicio');
      expect((await comoTenant.get('/configuracion')).body.modulosActivos).toEqual(antes);
    });

    it('no saca de la prueba: los días que quedaban siguen ahí', async () => {
      const tenantId = await registrarTenant();
      const comoTenant = await httpComoTenant(tenantId);
      const antes = (await comoTenant.get('/tenants/consumo')).body;

      await comoTenant.patch('/tenants/plan-de-prueba').send({ plan: 'inicio' });

      const despues = (await comoTenant.get('/tenants/consumo')).body;
      expect(despues.enPrueba).toBe(true);
      expect(despues.pruebaHasta).toBe(antes.pruebaHasta);
    });

    it('PRO YA NO SE OFRECE: se rechaza con 400 y el plan queda como estaba', async () => {
      // Desde el 08-11-2026 hay un solo plan.
      const tenantId = await registrarTenant();
      const comoTenant = await httpComoTenant(tenantId);

      const respuesta = await comoTenant.patch('/tenants/plan-de-prueba').send({ plan: 'pro' });

      expect(respuesta.status).toBe(400);
      expect(respuesta.body).toMatchObject({
        code: 'DATOS_INVALIDOS',
        message: 'Ese plan ya no se ofrece: elige el plan HiGestio',
      });
      const consumo = (await comoTenant.get('/tenants/consumo')).body as { plan: string };
      expect(consumo.plan).toBe('inicio');
    });

    it('un plan que no existe se rechaza con 400', async () => {
      const tenantId = await registrarTenant();
      const comoTenant = await httpComoTenant(tenantId);

      const respuesta = await comoTenant.patch('/tenants/plan-de-prueba').send({ plan: 'infinito' });

      expect(respuesta.status).toBe(400);
    });

    it('NO LE CAMBIA EL PLAN A OTRA EMPRESA', async () => {
      // El tenant sale del contexto y no de la ruta, justamente para esto.
      const propio = await registrarTenant();
      const ajeno = await registrarTenant();
      const comoPropio = await httpComoTenant(propio);
      // El ajeno quedó en Pro: si el cambio lo alcanzara, se notaría.
      await app.get(DataSource).query(`UPDATE tenancy_tenants SET plan = 'pro' WHERE id = $1`, [ajeno]);

      await comoPropio.patch('/tenants/plan-de-prueba').send({ plan: 'inicio' });

      const comoAjeno = await httpComoTenant(ajeno);
      expect((await comoAjeno.get('/tenants/consumo')).body.plan).toBe('pro');
    });
  });

  describe('GET /tenants/:id', () => {
    // GET /tenants/:id — consulta un tenant recién registrado: nace en trial, plan 'inicio'.
    it('consulta un tenant registrado', async () => {
      const id = await registrarTenant({ nombre: 'El Trago', rubro: 'botilleria' });

      const respuesta = await (await httpComoTenant(id)).get(`/tenants/${id}`);

      expect(respuesta.status).toBe(200);
      expect(respuesta.body).toMatchObject({ id, nombre: 'El Trago', rubro: 'botilleria', plan: 'inicio', estado: 'trial' });
    });

    /**
     * Un id que no es el propio se rechaza IGUAL exista o no.
     *
     * Antes esto devolvía 404 para el inexistente y 200 para el de otra
     * empresa, y esa diferencia es en sí misma una filtración: probando ids se
     * podía averiguar cuáles corresponden a clientes de verdad. Ahora los dos
     * casos contestan lo mismo.
     */
    it('un id que no es el suyo se rechaza, exista o no', async () => {
      const propio = await registrarTenant();
      const comoPropio = await httpComoTenant(propio);

      const ajeno = await registrarTenant();
      const inexistente = await comoPropio.get('/tenants/00000000-0000-4000-8000-000000000099');
      const deOtro = await comoPropio.get(`/tenants/${ajeno}`);

      expect(inexistente.status).toBe(403);
      expect(deOtro.status).toBe(403);
    });
  });

  describe('PATCH /tenants/:id/plan', () => {
    // PATCH /tenants/:id/plan — activa un plan sin pago. Desde O4 es de la
    // plataforma: el usuario de las pruebas se hace plataforma para esto.
    it('la plataforma activa un plan y saca al tenant del trial', async () => {
      const id = await registrarTenant();

      const respuesta = await comoPlataforma(() => http.patch(`/tenants/${id}/plan`).send({ plan: 'inicio' }));
      expect(respuesta.status).toBe(200);

      const tenant = await (await httpComoTenant(id)).get(`/tenants/${id}`);
      expect(tenant.body).toMatchObject({ plan: 'inicio' });
    });
  });

  /**
   * SIN DOMINIO PROPIO (16-09-2026): cada negocio entra por su subdominio.
   *
   * `POST /tenants/:id/dominios` le dejaba al admin de cualquier negocio
   * apuntarle un hostname cualquiera a sus datos. Se sacó; lo que no cambia es
   * la dirección con que nace cada negocio y cómo se entra por ella.
   */
  describe('sin dominio propio', () => {
    it('POST /tenants/:id/dominios ya no existe: 404, también sobre la propia empresa', async () => {
      const id = await registrarTenant();

      const respuesta = await (await httpComoTenant(id)).post(`/tenants/${id}/dominios`).send({ hostname: 'eltrago.cl' });

      expect(respuesta.status).toBe(404);
    });

    it('registrarse y entrar por el subdominio sigue igual', async () => {
      const servidor = app.getHttpServer() as Parameters<typeof request>[0];
      const subdominio = `losaromos${Math.random().toString(36).slice(2, 8)}`;

      const alta = await http.post('/tenants').send({
        nombre: 'Los Aromos',
        subdominio,
        rubro: 'almacen',
        admin: { password: 'unaClaveLarga1' },
      });
      expect(alta.status).toBe(201);
      expect((alta.body as { hostname: string }).hostname).toBe(`${subdominio}.higestio.com`);

      const resuelto = await request(servidor).get(`/tenants/por-subdominio/${subdominio}`);
      expect(resuelto.status).toBe(200);
      const negocio = resuelto.body as { id: string; subdominio: string };
      expect(negocio).toMatchObject({ id: (alta.body as { id: string }).id, subdominio });

      const sesion = await request(servidor)
        .post('/auth/login')
        .set('X-Tenant', negocio.id)
        .send({ username: 'admin', password: 'unaClaveLarga1' });
      expect(sesion.status).toBe(200);
    });
  });

  describe('PATCH /tenants/:id/rubro', () => {
    // PATCH /tenants/:id/rubro — cambia el rubro y reaplica el preset de configuración.
    it('cambia el rubro del tenant', async () => {
      const id = await registrarTenant({ rubro: 'botilleria' });

      // Desde el propio tenant y como admin: cambiar el rubro reescribe colores
      // y terminología, así que ya no se puede hacer sobre una empresa ajena.
      const respuesta = await (await httpComoTenant(id))
        .patch(`/tenants/${id}/rubro`)
        .send({ rubro: 'panaderia' });
      expect(respuesta.status).toBe(200);

      const tenant = await (await httpComoTenant(id)).get(`/tenants/${id}`);
      expect(tenant.body).toMatchObject({ rubro: 'panaderia' });
    });

    it('ya no acepta el rubro restaurant: es un sistema aparte', async () => {
      const id = await registrarTenant({ rubro: 'botilleria' });

      const respuesta = await (await httpComoTenant(id))
        .patch(`/tenants/${id}/rubro`)
        .send({ rubro: 'restaurant' });

      expect(respuesta.status).toBe(400);
    });

    it('no deja cambiarle el rubro a la empresa de otro', async () => {
      // Antes cualquiera con sesión iniciada podía dejarle la app de otro color
      // y con las palabras cambiadas a cualquier tenant, sabiendo solo su id.
      const ajeno = await registrarTenant({ rubro: 'botilleria' });

      const respuesta = await http.patch(`/tenants/${ajeno}/rubro`).send({ rubro: 'panaderia' });

      expect(respuesta.status).toBe(403);
    });
  });

  /**
   * EL ID DE OTRA EMPRESA NO ALCANZA PARA TOCARLA.
   *
   * Estas rutas reciben el negocio por la dirección. El id no es un secreto:
   * viaja en el alta y lo ve cualquiera que se registre. Sin este chequeo,
   * cualquiera con sesión iniciada podía contratarle un plan a otro, mirarle
   * los datos, suspenderlo, o apuntarle un dominio propio a su información.
   */
  describe('con el id de otra empresa', () => {
    it('no le contrata un plan, no la suspende y no la mira', async () => {
      const propio = await registrarTenant();
      const ajeno = await registrarTenant();
      const comoPropio = await httpComoTenant(propio);

      const plan = await comoPropio.patch(`/tenants/${ajeno}/plan`).send({ plan: 'inicio' });
      const suspension = await comoPropio.post(`/tenants/${ajeno}/suspension`).send({});
      const consulta = await comoPropio.get(`/tenants/${ajeno}`);

      expect(plan.status).toBe(403);
      expect(suspension.status).toBe(403);
      expect(consulta.status).toBe(403);
      // Y el negocio ajeno quedó como estaba.
      const comoAjeno = await httpComoTenant(ajeno);
      expect((await comoAjeno.get('/tenants/consumo')).body.plan).toBe('inicio');
      expect((await comoAjeno.get('/tenants/consumo')).body.enPrueba).toBe(true);
    });

    it('NI SOBRE LA PROPIA: activarse el plan sin pagar es de la plataforma (O4-CA3)', async () => {
      // Antes el admin del propio negocio se "contrataba" un plan y quedaba
      // activo sin pagar nada. Para dejarlo pagando, la consola registra el pago.
      const propio = await registrarTenant();
      const comoPropio = await httpComoTenant(propio);

      const respuesta = await comoPropio.patch(`/tenants/${propio}/plan`).send({ plan: 'inicio' });

      expect(respuesta.status).toBe(403);
      const consumo = await comoPropio.get('/tenants/consumo');
      expect(consumo.body.plan).toBe('inicio');
      expect(consumo.body.enPrueba).toBe(true);
    });
  });

  describe('POST /tenants/:id/suspension', () => {
    // POST /tenants/:id/suspension — suspende el tenant. Es de la plataforma
    // (O2-RN4): el admin del negocio recibe 403.
    it('la plataforma suspende un tenant', async () => {
      const id = await registrarTenant();

      const respuesta = await comoPlataforma(() => http.post(`/tenants/${id}/suspension`));
      expect(respuesta.status).toBe(201);

      const tenant = await (await httpComoTenant(id)).get(`/tenants/${id}`);
      expect(tenant.body).toMatchObject({ estado: 'suspendido' });
    });

    it('el admin del propio negocio no se puede suspender', async () => {
      const id = await registrarTenant();

      expect((await (await httpComoTenant(id)).post(`/tenants/${id}/suspension`)).status).toBe(403);
    });
  });

  describe('configuración del tenant activo', () => {
    // GET /configuracion — un tenant recién registrado ya tiene configuración provisionada por
    // rubro (RegistrarTenantUseCase guarda `ConfiguracionTenant.crear` junto con el tenant).
    it('un tenant recién registrado ya tiene configuración con el rubro elegido', async () => {
      const tenantId = await registrarTenant({ rubro: 'botilleria' });

      const respuesta = await (await httpComoTenant(tenantId))
        .get('/configuracion');

      expect(respuesta.status).toBe(200);
      expect(respuesta.body).toMatchObject({ tenantId, rubro: 'botilleria' });
    });

    // PATCH /configuracion/colores — colores hex válidos se aceptan y GET los refleja.
    it('actualiza los colores del tema con hex válidos', async () => {
      const tenantId = await registrarTenant();

      const respuesta = await (await httpComoTenant(tenantId))
        .patch('/configuracion/colores')
        .send({ primario: '#8B1E3F', secundario: '#F2C14E' });
      expect(respuesta.status).toBe(200);

      const configuracion = await (await httpComoTenant(tenantId))
        .get('/configuracion');
      expect(configuracion.body).toMatchObject({ colorPrimario: '#8B1E3F', colorSecundario: '#F2C14E' });
    });

    // PATCH /configuracion/colores — un color que no matchea '#RRGGBB' es rechazado por el
    // ValidationPipe (@Matches, RN-12).
    it('rechaza un color hex inválido con 400', async () => {
      const tenantId = await registrarTenant();

      const respuesta = await (await httpComoTenant(tenantId))
        .patch('/configuracion/colores')
        .send({ primario: 'rojo', secundario: '#F2C14E' });

      expect(respuesta.status).toBe(400);
    });

    // PATCH /configuracion/terminologia — cambio parcial: solo el término enviado cambia.
    it('actualiza parcialmente la terminología', async () => {
      const tenantId = await registrarTenant();

      const respuesta = await (await httpComoTenant(tenantId))
        .patch('/configuracion/terminologia').send({ terminoProducto: 'Trago' });
      expect(respuesta.status).toBe(200);

      const configuracion = await (await httpComoTenant(tenantId))
        .get('/configuracion');
      expect(configuracion.body.terminologia).toMatchObject({ terminoProducto: 'Trago' });
    });

    /**
     * GET /configuracion/modulos — LOS SIETE GRUPOS DEL DÍA (24-10-2026).
     *
     * La pantalla ya no se ordena por rubro: cada módulo sale una vez, en su
     * grupo, y lo que salió del catálogo ya no está.
     */
    it('el listado de módulos viene por los siete grupos, sin lo que salió', async () => {
      const tenantId = await registrarTenant({ rubro: 'botilleria' });
      const comoTenant = await httpComoTenant(tenantId);
      await comoTenant.patch('/tenants/plan-de-prueba').send({ plan: 'inicio' });

      const respuesta = await comoTenant.get('/configuracion/modulos');

      expect(respuesta.status).toBe(200);
      const grupos = respuesta.body as { nombre: string; modulos: { clave: string }[] }[];
      expect(grupos.map((g) => g.nombre)).toEqual([
        'Vender',
        'Cobrar y clientes',
        'SII y papeles',
        'Comprar y gastos',
        'Stock y producción',
        'Reparto',
        'Mirar el negocio',
      ]);
      const ofrecidos = grupos.flatMap((g) => g.modulos.map((m) => m.clave));
      for (const clave of ['venta_por_pack', 'restriccion_alcohol', 'caja_completa', 'merma', 'notas_debito', 'rutas']) {
        expect(ofrecidos).not.toContain(clave);
      }
      expect(ofrecidos).toEqual(expect.arrayContaining(['ventas', 'inventario', 'tesoreria', 'auditoria', 'envases_retornables']));
    });

    /**
     * PUT /configuracion/modulos — EL FRONT DE ANTES MANDA CLAVES VIEJAS.
     *
     * Un navegador que quedó abierto con la pantalla de antes manda `rutas`,
     * `merma` o `caja_completa`. No puede caerse ni perder lo que marcó.
     */
    it('guardar los módulos con claves de antes las guarda con las de hoy', async () => {
      const tenantId = await registrarTenant({ rubro: 'botilleria' });
      const comoTenant = await httpComoTenant(tenantId);
      await comoTenant.patch('/tenants/plan-de-prueba').send({ plan: 'inicio' });

      const respuesta = await comoTenant
        .put('/configuracion/modulos')
        .send({ claves: ['ventas', 'clientes', 'inventario', 'rutas', 'notas_debito', 'merma', 'caja_completa'] });

      expect(respuesta.status).toBe(200);
      const configuracion = await comoTenant.get('/configuracion');
      const activos = configuracion.body.modulosActivos as string[];
      expect(activos).toEqual(expect.arrayContaining(['pedidos', 'notas_credito', 'inventario', 'auditoria']));
      for (const vieja of ['rutas', 'notas_debito', 'merma', 'caja_completa']) {
        expect(activos).not.toContain(vieja);
      }
    });

    /**
     * PATCH /configuracion/caja — LA CAJA SIMPLE O CON BANCO Y TARJETAS.
     * Era el módulo "Caja completa"; ahora es un ajuste, y queda en la bitácora.
     */
    it('la caja con banco es un ajuste que se guarda y se lee', async () => {
      const tenantId = await registrarTenant();
      const comoTenant = await httpComoTenant(tenantId);
      expect((await comoTenant.get('/configuracion')).body.cajaConBanco).toBe(false);

      const respuesta = await comoTenant.patch('/configuracion/caja').send({ conBanco: true });

      expect(respuesta.status).toBe(200);
      expect((await comoTenant.get('/configuracion')).body.cajaConBanco).toBe(true);
      expect((await comoTenant.patch('/configuracion/caja').send({ conBanco: 'si' })).status).toBe(400);
    });

    // PATCH /configuracion/modulos — activa/desactiva flags de módulos (parcial).
    it('actualiza parcialmente los módulos activos', async () => {
      const tenantId = await registrarTenant();

      const respuesta = await (await httpComoTenant(tenantId))
        .patch('/configuracion/modulos').send({ usaRemitos: true });
      expect(respuesta.status).toBe(200);

      const configuracion = await (await httpComoTenant(tenantId))
        .get('/configuracion');
      expect(configuracion.body.modulos).toMatchObject({ usaRemitos: true });
    });

    // GET /configuracion — un tenant sin configuración provisionada responde
    // 404. La condición se PROVOCA borrando la fila: el helper ahora siembra
    // una para el tenant de pruebas (la necesitan los endpoints que configuran
    // el negocio), así que apoyarse en su ausencia sería apoyarse en un detalle
    // del andamiaje.
    it('responde 404 si el tenant activo no tiene configuración', async () => {
      await app
        .get(DataSource)
        .query(`DELETE FROM tenancy_configuraciones WHERE tenant_id = $1`, [TENANT_ID_PRUEBA]);

      const respuesta = await http.get('/configuracion');

      expect(respuesta.status).toBe(404);
    });
  });

  describe('cerrar un local', () => {
    // Cerrar un local con el turno de caja abierto dejaba esa plata sin contar
    // y al equipo vendiendo ahí sin que el dueño lo viera.
    it('no se puede con la caja abierta, y sí una vez cerrado el turno', async () => {
      const tenantId = await registrarTenant({ plan: 'inicio' });
      await app.get(DataSource).query(`UPDATE tenancy_tenants SET sucursales_adicionales = 3 WHERE id = $1`, [tenantId]);
      const comoTenant = await httpComoTenant(tenantId);
      const abierto = await comoTenant.post('/sucursales').send({ nombre: 'Sucursal Norte' });
      expect([abierto.status, abierto.body]).toEqual([201, expect.anything()]);
      const sucursalId = (abierto.body as { id: string }).id;
      const cuentaId = '00000000-0000-4000-8000-0000000000c1';
      const cierreId = '00000000-0000-4000-8000-0000000000c2';
      const db = app.get(DataSource);
      await db.query(
        `INSERT INTO tesoreria_cajas (id, tenant_id, nombre, tipo, saldo_actual, activa, sucursal_id)
         VALUES ($1, $2, 'Caja del mesón', 'caja', 20000, true, $3)`,
        [cuentaId, tenantId, sucursalId],
      );
      await db.query(
        `INSERT INTO tesoreria_cierres_caja (id, tenant_id, cuenta_id, fecha, estado, sucursal_id, saldo_al_abrir)
         VALUES ($1, $2, $3, now(), 'abierto', $4, 20000)`,
        [cierreId, tenantId, cuentaId, sucursalId],
      );

      const conCajaAbierta = await comoTenant.patch(`/sucursales/${sucursalId}/cerrar`);
      expect(conCajaAbierta.status).toBe(409);
      expect((conCajaAbierta.body as { code: string; message: string }).code).toBe('SUCURSAL_CON_CAJA_ABIERTA');
      expect((conCajaAbierta.body as { message: string }).message).toContain('Caja del mesón');
      // Y el local sigue abierto.
      const locales = (await comoTenant.get('/sucursales')).body as Array<{ id: string; activa: boolean }>;
      expect(locales.find((l) => l.id === sucursalId)!.activa).toBe(true);

      await db.query(`UPDATE tesoreria_cierres_caja SET estado = 'cerrado', cerrado_en = now() WHERE id = $1`, [cierreId]);
      // Con el turno cerrado, la caja igual guarda sus $20.000: se pregunta (24-10-2026) y se cierra confirmando.
      const conPlata = await comoTenant.patch(`/sucursales/${sucursalId}/cerrar`);
      expect((conPlata.body as { code: string }).code).toBe('SUCURSAL_CON_PLATA_EN_CAJA');
      expect((await comoTenant.patch(`/sucursales/${sucursalId}/cerrar`).send({ aunConPlata: true })).status).toBe(200);
      const despues = (await comoTenant.get('/sucursales')).body as Array<{ id: string; activa: boolean }>;
      expect(despues.find((l) => l.id === sucursalId)!.activa).toBe(false);
    });

    // LOS TURNOS LEGADOS NO TIENEN EL LOCAL ESTAMPADO (`sucursal_id` NULL): los
    // 28 de producción son de esos, y su local es el de SU CAJA. Mirando solo
    // `c.sucursal_id`, uno de esos turnos quedaba invisible y el local se
    // cerraba igual con la plata adentro.
    it('tampoco con un turno legado, que no tiene el local estampado y se resuelve por su caja', async () => {
      const tenantId = await registrarTenant({ plan: 'inicio' });
      await app.get(DataSource).query(`UPDATE tenancy_tenants SET sucursales_adicionales = 3 WHERE id = $1`, [tenantId]);
      const comoTenant = await httpComoTenant(tenantId);
      const abierto = await comoTenant.post('/sucursales').send({ nombre: 'Sucursal Sur' });
      const sucursalId = (abierto.body as { id: string }).id;
      const cuentaId = '00000000-0000-4000-8000-0000000000d1';
      const cierreId = '00000000-0000-4000-8000-0000000000d2';
      const db = app.get(DataSource);
      await db.query(
        `INSERT INTO tesoreria_cajas (id, tenant_id, nombre, tipo, saldo_actual, activa, sucursal_id)
         VALUES ($1, $2, 'Caja de la sucursal', 'caja', 20000, true, $3)`,
        [cuentaId, tenantId, sucursalId],
      );
      await db.query(
        `INSERT INTO tesoreria_cierres_caja (id, tenant_id, cuenta_id, fecha, estado, sucursal_id, saldo_al_abrir)
         VALUES ($1, $2, $3, now(), 'abierto', NULL, 20000)`,
        [cierreId, tenantId, cuentaId],
      );

      const conCajaAbierta = await comoTenant.patch(`/sucursales/${sucursalId}/cerrar`);
      expect([conCajaAbierta.status, (conCajaAbierta.body as { code: string }).code]).toEqual([
        409,
        'SUCURSAL_CON_CAJA_ABIERTA',
      ]);
      expect((conCajaAbierta.body as { message: string }).message).toContain('Caja de la sucursal');
      const locales = (await comoTenant.get('/sucursales')).body as Array<{ id: string; activa: boolean }>;
      expect(locales.find((l) => l.id === sucursalId)!.activa).toBe(true);
    });
  });

  describe('códigos de invitación', () => {
    // POST /invitaciones + POST /invitaciones/canje — crea un código con usos y lo canjea;
    // devuelve los usos restantes.
    it('crea un código de invitación y lo canjea', async () => {
      const creado = await http.post('/invitaciones').send({ codigo: 'PROMO2026', usosMaximos: 2 });
      expect(creado.status).toBe(201);

      const canjeado = await http.post('/invitaciones/canje').send({ codigo: 'PROMO2026' });

      expect(canjeado.status).toBe(201);
      expect(canjeado.body).toEqual({ usosRestantes: 1 });
    });

    // POST /invitaciones/canje — agota los usos disponibles y el siguiente canje se rechaza
    // (CodigoInvitacionAgotadoException).
    it('rechaza canjear un código sin usos disponibles', async () => {
      await http.post('/invitaciones').send({ codigo: 'UNSOLOUSO', usosMaximos: 1 });
      await http.post('/invitaciones/canje').send({ codigo: 'UNSOLOUSO' });

      const respuesta = await http.post('/invitaciones/canje').send({ codigo: 'UNSOLOUSO' });

      expect(respuesta.status).toBeGreaterThanOrEqual(400);
      expect(respuesta.status).toBeLessThan(500);
    });

    // POST /invitaciones/canje — un código con `venceEl` en el pasado se rechaza
    // (CodigoInvitacionVencidoException).
    it('rechaza canjear un código vencido', async () => {
      await http.post('/invitaciones').send({ codigo: 'VENCIDO2020', usosMaximos: 5, venceEl: '2020-01-01T00:00:00.000Z' });

      const respuesta = await http.post('/invitaciones/canje').send({ codigo: 'VENCIDO2020' });

      expect(respuesta.status).toBeGreaterThanOrEqual(400);
      expect(respuesta.status).toBeLessThan(500);
    });

    // POST /invitaciones/canje — un código que nunca se creó responde 404 (CodigoInvitacionNoEncontradoException).
    it('responde 404 al canjear un código inexistente', async () => {
      const respuesta = await http.post('/invitaciones/canje').send({ codigo: 'NOEXISTE' });

      expect(respuesta.status).toBe(404);
    });

    // PATCH /invitaciones/desactivacion — desactiva un código; el siguiente canje se rechaza
    // (CodigoInvitacionInactivoException).
    it('desactiva un código y el siguiente canje se rechaza', async () => {
      await http.post('/invitaciones').send({ codigo: 'DESACTIVAME', usosMaximos: 5 });

      const desactivado = await http.patch('/invitaciones/desactivacion').send({ codigo: 'DESACTIVAME' });
      expect(desactivado.status).toBe(200);

      const respuesta = await http.post('/invitaciones/canje').send({ codigo: 'DESACTIVAME' });

      expect(respuesta.status).toBeGreaterThanOrEqual(400);
      expect(respuesta.status).toBeLessThan(500);
    });

    /**
     * CADA NEGOCIO MANEJA LOS SUYOS. El código se buscaba solo por su texto,
     * en toda la base: con Configuración en cualquier negocio se desactivaban
     * o se gastaban los códigos de otro adivinando una palabra.
     */
    describe('son de cada negocio', () => {
      const OTRO_NEGOCIO = '00000000-0000-4000-8000-0000000000c2';

      it('otro negocio no desactiva ni gasta un código ajeno: para él no existe', async () => {
        await http.post('/invitaciones').send({ codigo: 'DELNEGOCIOA', usosMaximos: 5 });
        const otro = await httpComoTenant(OTRO_NEGOCIO);

        expect((await otro.patch('/invitaciones/desactivacion').send({ codigo: 'DELNEGOCIOA' })).status).toBe(404);
        expect((await otro.post('/invitaciones/canje').send({ codigo: 'DELNEGOCIOA' })).status).toBe(404);

        // El del dueño sigue entero: activo y sin usos gastados.
        const canje = await http.post('/invitaciones/canje').send({ codigo: 'DELNEGOCIOA' });
        expect(canje.body).toEqual({ usosRestantes: 4 });
      });

      it('dos negocios tienen cada uno su código con el mismo texto, sin enterarse del otro', async () => {
        await http.post('/invitaciones').send({ codigo: 'BIENVENIDA', usosMaximos: 1 });
        const otro = await httpComoTenant(OTRO_NEGOCIO);

        expect((await otro.post('/invitaciones').send({ codigo: 'BIENVENIDA', usosMaximos: 3 })).status).toBe(201);
        expect((await otro.post('/invitaciones/canje').send({ codigo: 'BIENVENIDA' })).body).toEqual({ usosRestantes: 2 });
        expect((await http.post('/invitaciones/canje').send({ codigo: 'BIENVENIDA' })).body).toEqual({ usosRestantes: 0 });
      });

      it('repetir el texto dentro del mismo negocio es un 409 que se entiende, no un error interno', async () => {
        await http.post('/invitaciones').send({ codigo: 'REPETIDO', usosMaximos: 1 });

        const respuesta = await http.post('/invitaciones').send({ codigo: 'REPETIDO', usosMaximos: 1 });

        expect(respuesta.status).toBe(409);
        expect(respuesta.body).toMatchObject({ code: 'CODIGO_INVITACION_DUPLICADO' });
      });
    });
  });

  /**
   * El medidor de consumo. Sirve para lo contrario de un tope: que el cliente
   * lo vea venir en vez de chocar de golpe un lunes a las 9 de la mañana.
   */
  describe('GET /tenants/consumo', () => {
    async function tenantConPlan(plan: string, sucursalesAdicionales = 0): Promise<void> {
      await app.get(DataSource).query(
        `INSERT INTO tenancy_tenants (id, nombre, subdominio, rubro, plan, estado, sucursales_adicionales)
         VALUES ($1, 'Almacén de pruebas', 'pruebas-consumo', 'botilleria', $2, 'activo', $3)
         ON CONFLICT (id) DO UPDATE SET plan = $2, sucursales_adicionales = $3`,
        [TENANT_ID_PRUEBA, plan, sucursalesAdicionales],
      );
    }

    it('dice el plan, cuánto se puede y cuánto se lleva usado', async () => {
      await tenantConPlan('inicio');

      const respuesta = await http.get('/tenants/consumo');

      expect(respuesta.status).toBe(200);
      expect(respuesta.body.plan).toBe('inicio');
      // El usuario de pruebas y la casa matriz, que la suite siembra siempre.
      expect(respuesta.body.usuarios).toEqual({ usado: 1, tope: 2 });
      expect(respuesta.body.locales).toEqual({ usado: 1, tope: 1 });
      expect(respuesta.body.planQueSigue).toBeNull();
    });

    it('cuenta lo que se va agregando', async () => {
      await tenantConPlan('inicio', 1);
      await http.post('/usuarios').send({ username: 'segunda.persona', password: 'clave-de-prueba' });
      await http.post('/sucursales').send({ nombre: 'Sucursal Norte' });

      const respuesta = await http.get('/tenants/consumo');

      expect(respuesta.body.usuarios.usado).toBe(2);
      expect(respuesta.body.locales.usado).toBe(2);
      // Un solo plan: no hay otro al que invitar.
      expect((respuesta.body as { planQueSigue: string | null }).planQueSigue).toBeNull();
    });

    it('el tope sube con los adicionales, sin importar qué local vende (08-11-2026)', async () => {
      await tenantConPlan('inicio', 1);
      await http.post('/sucursales').send({ nombre: 'Sucursal Norte' });

      const respuesta = await http.get('/tenants/consumo');

      expect(respuesta.body).toMatchObject({
        usuarios: { tope: 4 },
        locales: { usado: 2, tope: 2 },
        localesQueVenden: 0,
        adicionales: { sucursales: 1, usuarios: 0, packs: 0 },
        montoMensualDeAdicionales: 19990,
      });
    });

    it('el plan sin tope lo informa como null, no como cero', async () => {
      // Es el bug clásico: `Infinity` no sobrevive a JSON y el plan más caro
      // termina mostrando "0 de 0". Pro ya no se vende, pero el negocio que
      // quedó en Pro sigue viendo su consumo.
      await tenantConPlan('pro');

      const respuesta = await http.get('/tenants/consumo');

      expect(respuesta.body.usuarios.tope).toBeNull();
      expect(respuesta.body.locales.tope).toBeNull();
      expect(respuesta.body.planQueSigue).toBeNull();
    });
  });


  // ---------------------------------------------------------------------
  // La identidad del negocio: con qué RUT factura, cómo se llama y su correo.
  // ---------------------------------------------------------------------
  describe('identidad del negocio', () => {
    it('guarda el RUT, la razón social, el giro y el correo', async () => {
      const tenantId = await registrarTenant();
      const comoTenant = await httpComoTenant(tenantId);

      const guardado = await comoTenant.patch('/configuracion/negocio').send({
        rut: '76.123.456-0',
        tipoContribuyente: 'empresa',
        razonSocial: 'Comercial Los Andes SpA',
        giro: 'Venta al por menor de bebidas',
        email: 'Contacto@LosAndes.CL',
      });

      expect(guardado.status).toBe(200);
      const config = await comoTenant.get('/configuracion');
      expect(config.body).toMatchObject({
        tipoContribuyente: 'empresa',
        razonSocial: 'Comercial Los Andes SpA',
        giroNegocio: 'Venta al por menor de bebidas',
      });
    });

    it('EL RUT SE GUARDA NORMALIZADO, como lo espera el SII', async () => {
      // Se escribe con puntos porque así se lee; se guarda sin ellos porque así
      // viaja en el documento. Sin esto, el mismo RUT queda escrito de tres
      // formas distintas según quién lo cargó.
      const tenantId = await registrarTenant();
      const comoTenant = await httpComoTenant(tenantId);

      await comoTenant.patch('/configuracion/negocio').send({ rut: '76.123.456-0' });

      const config = await comoTenant.get('/configuracion');
      expect(config.body.rutNegocio).toBe('76123456-0');
    });

    /**
     * EL RUT QUE SE DA AL DAR DE ALTA NO SE VUELVE A PEDIR.
     *
     * Antes quedaba solo en la ficha comercial: el comerciante entraba a
     * Configuración y el campo estaba vacío, así que escribía de nuevo un dato
     * que acababa de dar. Y peor, podía escribirlo distinto.
     */
    it('el RUT del alta ya viene cargado en la ficha del negocio', async () => {
      const tenantId = await registrarTenant({ rut: '76.123.456-0' });
      const comoTenant = await httpComoTenant(tenantId);

      const config = await comoTenant.get('/configuracion');

      expect(config.body.rutNegocio).toBe('76123456-0');
      expect(config.body.tipoContribuyente).toBe('empresa');
    });

    it('y si el RUT es de una persona, la ficha nace como persona', async () => {
      // Sin esto, quien factura con su RUT propio arrancaba con "Empresa"
      // marcado y con el aviso de que el número no cuadra, el primer día.
      const tenantId = await registrarTenant({ rut: '12.345.678-5' });
      const comoTenant = await httpComoTenant(tenantId);

      const config = await comoTenant.get('/configuracion');

      expect(config.body.rutNegocio).toBe('12345678-5');
      expect(config.body.tipoContribuyente).toBe('persona');
    });

    /**
     * COMPROBAR EL RUT CONTRA EL SII, sin haber emitido nada todavía.
     *
     * El SII publica abierto el padrón de contribuyentes autorizados a emitir
     * documentos electrónicos. Es lo único que, en el momento del alta, puede
     * decir si ese número es de alguien de verdad.
     *
     * Acá se reemplaza `fetch` para no salir a la red: la suite no puede
     * depender de que el SII esté arriba. El parseo de la respuesta REAL del
     * SII se prueba aparte, contra respuestas guardadas
     * (`padron-dte-sii.adapter.spec.ts`).
     */
    describe('POST /configuracion/negocio/verificar-rut', () => {
      const fetchReal = global.fetch;
      const responderConLaPagina = (html: string) => {
        global.fetch = (async () =>
          new Response(new TextEncoder().encode(html), { status: 200 })) as typeof fetch;
      };
      afterEach(() => {
        global.fetch = fetchReal;
      });

      const FICHA_DEL_SII =
        '<table><tr><td>Rut</td><td>76123456-0</td></tr>' +
        '<tr><td>Raz&oacute;n Social/Nombres</td><td>COMERCIAL LOS ANDES SPA</td></tr></table>';

      it('si el RUT figura en el SII, queda sellado con la razón social', async () => {
        const tenantId = await registrarTenant();
        const comoTenant = await httpComoTenant(tenantId);
        await comoTenant.patch('/configuracion/negocio').send({ rut: '76.123.456-0' });
        responderConLaPagina(FICHA_DEL_SII);

        const respuesta = await comoTenant.post('/configuracion/negocio/verificar-rut').send({});

        expect(respuesta.status).toBe(201);
        expect(respuesta.body).toMatchObject({
          resultado: 'figura',
          razonSocialSii: 'COMERCIAL LOS ANDES SPA',
        });
        const config = await comoTenant.get('/configuracion');
        expect(config.body.rutVerificadoPor).toBe('padron_dte');
        expect(config.body.rutVerificadoEl).not.toBeNull();
      });

      it('UN RUT BIEN ESCRITO QUE NO ES DE NADIE no queda sellado', async () => {
        // 12.345.678-5 pasa el dígito verificador y no es de nadie: es
        // exactamente lo que la cuenta del módulo 11 no puede atrapar.
        const tenantId = await registrarTenant();
        const comoTenant = await httpComoTenant(tenantId);
        await comoTenant.patch('/configuracion/negocio').send({ rut: '12.345.678-5' });
        responderConLaPagina(
          '<html>El rut que ha ingresado, no corresponde a una empresa autorizada a emitir Facturas Electr&oacute;nicas.</html>',
        );

        const respuesta = await comoTenant.post('/configuracion/negocio/verificar-rut').send({});

        expect(respuesta.body).toMatchObject({ resultado: 'no_figura' });
        expect((await comoTenant.get('/configuracion')).body.rutVerificadoEl).toBeNull();
      });

      /**
       * EL RECORRIDO DEL QUE RECIÉN PARTE, que es el más común de todos:
       * carga su RUT, el SII todavía no lo tiene porque no pidió la
       * autorización de facturación electrónica, y semanas después aparece.
       *
       * Lo que se prueba acá es que el sistema NO lo deja colgado: anota que
       * ya preguntó, y cuando el SII lo reconoce el sello queda solo.
       */
      it('el que hoy no figura queda anotado, y cuando el SII lo reconoce se sella', async () => {
        const tenantId = await registrarTenant();
        const comoTenant = await httpComoTenant(tenantId);
        await comoTenant.patch('/configuracion/negocio').send({ rut: '76.123.456-0' });

        // Día uno: el SII todavía no lo tiene.
        responderConLaPagina(
          '<html>El rut que ha ingresado, no corresponde a una empresa autorizada a emitir Facturas Electr&oacute;nicas.</html>',
        );
        await comoTenant.post('/configuracion/negocio/verificar-rut').send({});

        const esperando = await comoTenant.get('/configuracion');
        expect(esperando.body.rutVerificadoEl).toBeNull();
        // Queda anotado que preguntamos: es lo que permite reconsultarlo solo.
        expect(esperando.body.rutConsultadoEl).not.toBeNull();

        // Semanas después: el SII ya lo tiene. Esta consulta la hace el cron
        // semanal, no el comerciante.
        responderConLaPagina(FICHA_DEL_SII);
        await comoTenant.post('/configuracion/negocio/verificar-rut').send({});

        const confirmado = await comoTenant.get('/configuracion');
        expect(confirmado.body.rutVerificadoPor).toBe('padron_dte');
        expect(confirmado.body.razonSocialSii).toBe('COMERCIAL LOS ANDES SPA');
      });

      it('LE AVISAMOS el día que el SII lo reconoce', async () => {
        // El comerciante está atendiendo, no mirando la pantalla de
        // configuración: sin el aviso no se entera de que ya puede emitir.
        const tenantId = await registrarTenant();
        const comoTenant = await httpComoTenant(tenantId);
        await comoTenant.patch('/configuracion/negocio').send({ rut: '76.123.456-0' });
        responderConLaPagina(FICHA_DEL_SII);

        await comoTenant.post('/configuracion/negocio/verificar-rut').send({});

        // El listado es por usuario; las del tenant entran para cualquiera.
        const avisos = await comoTenant.get(
          `/notificaciones?usuarioId=00000000-0000-4000-8000-0000000000aa`,
        );
        expect(avisos.body).toEqual(
          expect.arrayContaining([
            expect.objectContaining({ titulo: 'El SII confirmó el RUT de tu negocio' }),
          ]),
        );
      });

      it('si el SII no responde NO se inventa un veredicto', async () => {
        // "No pudimos preguntar" no es "no existe". Confundirlos manda al
        // comerciante a corregir un RUT que estaba bien.
        const tenantId = await registrarTenant();
        const comoTenant = await httpComoTenant(tenantId);
        await comoTenant.patch('/configuracion/negocio').send({ rut: '76.123.456-0' });
        global.fetch = (async () => {
          throw new Error('sin red');
        }) as typeof fetch;

        const respuesta = await comoTenant.post('/configuracion/negocio/verificar-rut').send({});

        expect(respuesta.body).toMatchObject({ resultado: 'sin_respuesta' });
        expect((await comoTenant.get('/configuracion')).body.rutVerificadoEl).toBeNull();
      });
    });

    it('el correo se guarda en minúscula: es el mismo buzón', async () => {
      const tenantId = await registrarTenant();
      const comoTenant = await httpComoTenant(tenantId);

      await comoTenant.patch('/configuracion/negocio').send({ email: 'Contacto@LosAndes.CL' });

      const config = await comoTenant.get('/configuracion');
      expect(config.body.emailNegocio).toBe('contacto@losandes.cl');
    });

    it('RECHAZA un RUT con el dígito verificador cambiado', async () => {
      // Es el caso que importa: tiene forma de RUT y es falso. Sin validarlo, el
      // SII rechaza el sobre entero semanas después, con un error que no dice
      // qué campo estaba mal.
      const tenantId = await registrarTenant();
      const comoTenant = await httpComoTenant(tenantId);

      const respuesta = await comoTenant.patch('/configuracion/negocio').send({
        rut: '76.123.456-9',
      });

      expect(respuesta.status).toBe(409);
      const config = await comoTenant.get('/configuracion');
      expect(config.body.rutNegocio).toBeNull();
    });

    it('rechaza un correo que no es un correo', async () => {
      const tenantId = await registrarTenant();
      const comoTenant = await httpComoTenant(tenantId);

      const respuesta = await comoTenant.patch('/configuracion/negocio').send({
        email: 'no-es-un-correo',
      });

      expect(respuesta.status).toBe(400);
    });

    it('LA FICHA COMERCIAL QUEDA CON EL MISMO RUT', async () => {
      // El RUT vive en dos lados: acá lo corrige el comerciante, y en la ficha
      // comercial quedó lo que se escribió al dar de alta la cuenta. Si no se
      // sincronizan, el contrato queda a nombre de un RUT y los documentos a
      // nombre de otro.
      const tenantId = await registrarTenant();
      const comoTenant = await httpComoTenant(tenantId);

      await comoTenant.patch('/configuracion/negocio').send({ rut: '76.123.456-0' });

      const filas = await app
        .get(DataSource)
        .query('SELECT rut FROM tenancy_tenants WHERE id = $1', [tenantId]);
      expect(filas[0].rut).toBe('76123456-0');
    });

    it('lo que no se manda no se toca', async () => {
      const tenantId = await registrarTenant();
      const comoTenant = await httpComoTenant(tenantId);
      await comoTenant.patch('/configuracion/negocio').send({
        rut: '76.123.456-0',
        razonSocial: 'Comercial Los Andes SpA',
      });

      await comoTenant.patch('/configuracion/negocio').send({ telefono: '+56 9 1234 5678' });

      const config = await comoTenant.get('/configuracion');
      expect(config.body.rutNegocio).toBe('76123456-0');
      expect(config.body.razonSocial).toBe('Comercial Los Andes SpA');
      expect(config.body.telefonoNegocio).toBe('+56 9 1234 5678');
    });

    it('un negocio recién creado no tiene nada de esto cargado', async () => {
      const tenantId = await registrarTenant();
      const comoTenant = await httpComoTenant(tenantId);

      const config = await comoTenant.get('/configuracion');

      expect(config.body.rutNegocio).toBeNull();
      expect(config.body.razonSocial).toBeNull();
      expect(config.body.emailNegocio).toBeNull();
    });
  });

});
