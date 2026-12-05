/**
 * O4 · LA CONSOLA DE LA PLATAFORMA, de punta a punta.
 *
 * El usuario de la plataforma es el usuario de las pruebas
 * (`USUARIO_ID_PRUEBA`, que vive en `TENANT_ID_PRUEBA`): se le da el permiso
 * fijando `PLATAFORMA_USUARIOS`, que se lee en cada petición. Los negocios que
 * administra se dan de alta por la API, cada uno con su admin.
 */
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { TENANT_ID_PRUEBA, USUARIO_ID_PRUEBA } from './utils/variables-de-entorno';
import {
  AppDePruebas,
  ClienteDePruebas,
  cerrarApp,
  crearAppDePruebas,
  limpiarTablas,
  tokenDeAdminDe,
} from './utils/app-de-pruebas';
import { VigenciaDelPlanCache } from '@modules/tenancy/infrastructure/nest/vigencia-del-plan.cache';

const MS_POR_DIA = 24 * 60 * 60 * 1000;

/** El cuerpo de la respuesta con la forma que se espera (supertest lo da como `any`). */
const cuerpo = <T,>(respuesta: { body: unknown }): T => respuesta.body as T;
const unTexto: unknown = expect.any(String);
const unNumero: unknown = expect.any(Number);

describe('O4 · consola de la plataforma — E2E', () => {
  let app: INestApplication;
  let http: ClienteDePruebas;
  let entorno: AppDePruebas;
  let ds: DataSource;
  const plataformaAntes = process.env.PLATAFORMA_USUARIOS;

  beforeAll(async () => {
    entorno = await crearAppDePruebas();
    app = entorno.app;
    http = entorno.http;
    ds = app.get(DataSource);
  });

  beforeEach(async () => {
    await limpiarTablas(app);
    app.get(VigenciaDelPlanCache).olvidarTodo();
    process.env.PLATAFORMA_USUARIOS = USUARIO_ID_PRUEBA;
    // La consola exige que el de la lista sea el dueño de su negocio (#161).
    await ds.query(`UPDATE identidad_usuarios SET es_dueno = true WHERE id = $1`, [USUARIO_ID_PRUEBA]);
  });

  afterAll(async () => {
    if (plataformaAntes === undefined) delete process.env.PLATAFORMA_USUARIOS;
    else process.env.PLATAFORMA_USUARIOS = plataformaAntes;
    await cerrarApp(app);
  });

  /** Da de alta un negocio por la API y devuelve su id. */
  async function registrarNegocio(correo?: string): Promise<string> {
    const alta = await http.post('/tenants').send({
      nombre: 'Almacén de la Esquina',
      subdominio: `esquina${Math.random().toString(36).slice(2, 8)}`,
      rubro: 'almacen',
      ...(correo ? { email: correo } : {}),
    });
    expect(alta.status).toBe(201);
    return cuerpo<{ id: string }>(alta).id;
  }

  /** Un cliente HTTP con la sesión del admin de ESE negocio. */
  async function comoAdminDe(tenantId: string) {
    const token = await tokenDeAdminDe(app, tenantId);
    const agente = request(app.getHttpServer() as Parameters<typeof request>[0]);
    const conSesion = (req: request.Test) => req.set('X-Tenant', tenantId).set('Authorization', `Bearer ${token}`);
    return {
      get: (url: string) => conSesion(agente.get(url)),
      post: (url: string) => conSesion(agente.post(url)),
      patch: (url: string) => conSesion(agente.patch(url)),
    };
  }

  async function dejarVencido(tenantId: string) {
    await ds.query(
      `UPDATE tenancy_tenants SET estado = 'solo_lectura', trial_hasta = $2 WHERE id = $1`,
      [tenantId, new Date(Date.now() - 10 * MS_POR_DIA)],
    );
    app.get(VigenciaDelPlanCache).olvidarTodo();
  }

  async function estadoDe(tenantId: string) {
    const [fila] = await ds.query<Array<{ estado: string; plan: string; trial_hasta: Date | null; pagado_hasta: Date | null }>>(
      `SELECT estado, plan, trial_hasta, pagado_hasta FROM tenancy_tenants WHERE id = $1`,
      [tenantId],
    );
    return fila;
  }

  /**
   * UN SOLO PLAN, CON ADICIONALES (08-11-2026): el plan trae 1 local y 2
   * personas, y cada sucursal adicional suma 1 local y 2 personas.
   */
  describe('los adicionales del negocio', () => {
    const CLAVE = 'pz7vk2qa-mesón';

    it('sin adicionales no abre otro local ni crea una tercera persona; con una sucursal adicional, sí, hasta 4 personas', async () => {
      const id = await registrarNegocio();
      const comoAdmin = await comoAdminDe(id);
      const locales = cuerpo<Array<{ id: string }>>(await comoAdmin.get('/sucursales'));
      const persona = (username: string) =>
        comoAdmin.post('/usuarios').send({ username, password: CLAVE, sucursalId: locales[0].id });

      // El admin ya ocupa una de las dos personas que trae el plan.
      expect((await persona('segunda')).status).toBe(201);
      const tercera = await persona('tercera');
      expect(tercera.status).toBe(409);
      expect(cuerpo<{ code: string }>(tercera).code).toBe('LIMITE_DE_PLAN_ALCANZADO');
      expect(cuerpo<{ message: string }>(tercera).message).toContain('personas adicionales');

      const otroLocal = await comoAdmin.post('/sucursales').send({ nombre: 'Norte' });
      expect(otroLocal.status).toBe(409);
      expect(cuerpo<{ code: string }>(otroLocal).code).toBe('LIMITE_DE_PLAN_ALCANZADO');
      expect(cuerpo<{ message: string }>(otroLocal).message).toContain('sucursal adicional');

      const adicionales = await http.patch(`/plataforma/negocios/${id}/adicionales`).send({ sucursales: 1, usuarios: 0, packs: 0 });
      expect(adicionales.status).toBe(200);
      expect(adicionales.body).toEqual({ sucursales: 1, usuarios: 0, packs: 0 });

      expect((await comoAdmin.post('/sucursales').send({ nombre: 'Norte' })).status).toBe(201);
      expect((await persona('tercera')).status).toBe(201);
      expect((await persona('cuarta')).status).toBe(201);
      expect((await persona('quinta')).status).toBe(409);

      const consumo = cuerpo<{ usuarios: { usado: number; tope: number }; locales: { usado: number; tope: number } }>(
        await comoAdmin.get('/tenants/consumo'),
      );
      expect(consumo.usuarios).toEqual({ usado: 4, tope: 4 });
      expect(consumo.locales).toEqual({ usado: 2, tope: 2 });
    });

    it('solo la plataforma los define, y una cantidad que no sirve se rechaza sin tocar nada', async () => {
      const id = await registrarNegocio();
      const comoAdmin = await comoAdminDe(id);

      expect((await comoAdmin.patch(`/plataforma/negocios/${id}/adicionales`).send({ sucursales: 1, usuarios: 0, packs: 0 })).status).toBe(403);
      expect((await http.patch(`/plataforma/negocios/${id}/adicionales`).send({ sucursales: -1, usuarios: 0, packs: 0 })).status).toBe(400);
      expect((await http.patch(`/plataforma/negocios/${id}/adicionales`).send({ sucursales: 1.5, usuarios: 0, packs: 0 })).status).toBe(400);

      const [fila] = await ds.query<Array<{ sucursales_adicionales: number }>>(
        `SELECT sucursales_adicionales FROM tenancy_tenants WHERE id = $1`,
        [id],
      );
      expect(fila.sucursales_adicionales).toBe(0);
    });

    // #157 de la lista del 29-11: el que no tiene suscripción (el minimarket)
    // no puede comprarlos desde Mi plan; la consola se los enciende a mano.
    it('encenderlos a mano queda en la bitácora del negocio, y la lista de la consola los muestra', async () => {
      const id = await registrarNegocio();

      expect(
        (await http.patch(`/plataforma/negocios/${id}/adicionales`).send({ sucursales: 1, usuarios: 2, packs: 0 })).status,
      ).toBe(200);

      const bitacora = await ds.query<Array<{ detalle: string; usuario_nombre: string }>>(
        `SELECT detalle, usuario_nombre FROM identidad_auditoria WHERE tenant_id = $1 AND que = 'plataforma.adicionales'`,
        [id],
      );
      expect(bitacora).toHaveLength(1);
      expect(bitacora[0].detalle).toBe(
        'Dejó el plan con 1 sucursal, 2 personas y 0 packs adicionales, sin cobrar, desde la consola de HiGestio',
      );
      expect(bitacora[0].usuario_nombre).toMatch(/\(HiGestio\)$/);
      const negocios = cuerpo<Array<{ id: string; adicionales: unknown }>>(await http.get('/plataforma/negocios'));
      expect(negocios.find((n) => n.id === id)?.adicionales).toEqual({ sucursales: 1, usuarios: 2, packs: 0 });
    });
  });

  describe('quién entra (O4-RF1, O4-RF2)', () => {
    it('GET /plataforma/yo: 200 a la plataforma', async () => {
      const respuesta = await http.get('/plataforma/yo');
      expect(respuesta.status).toBe(200);
      expect(respuesta.body).toEqual({ usuarioId: USUARIO_ID_PRUEBA, plataforma: true });
    });

    it('O4-CA1 · el admin de un negocio no entra: yo y negocios responden 403', async () => {
      const comoAdmin = await comoAdminDe(await registrarNegocio());

      expect((await comoAdmin.get('/plataforma/yo')).status).toBe(403);
      expect((await comoAdmin.get('/plataforma/negocios')).status).toBe(403);
    });

    it('sin PLATAFORMA_USUARIOS no entra nadie', async () => {
      delete process.env.PLATAFORMA_USUARIOS;
      expect((await http.get('/plataforma/negocios')).status).toBe(403);
    });

    // #161 de la lista del 29-11: la consola colgaba de un usuario común, que
    // otro administrador de su negocio podía tomar cambiándole la clave.
    it('el de la lista que no es el dueño de su negocio no entra', async () => {
      await ds.query(`UPDATE identidad_usuarios SET es_dueno = false WHERE id = $1`, [USUARIO_ID_PRUEBA]);

      expect((await http.get('/plataforma/yo')).status).toBe(403);
      expect((await http.get('/plataforma/negocios')).status).toBe(403);
      expect((await http.get('/plataforma/certificaciones')).status).toBe(403);
    });
  });

  /**
   * Probar la pasarela antes de que un cliente lo haga por nosotros. En las
   * pruebas la pasarela es la simulada, así que nada sale a la red: lo que se
   * fija acá es que el chequeo exista, que solo lo pueda hacer la plataforma y
   * que la respuesta NO traiga nada parecido a una llave.
   */
  describe('GET /plataforma/pasarela', () => {
    it('dice con qué se está cobrando y no devuelve ninguna llave', async () => {
      const respuesta = await http.get('/plataforma/pasarela');

      expect(respuesta.status).toBe(200);
      expect(respuesta.body).toEqual({
        pasarela: 'simulada',
        llavesFirman: null,
        ambiente: null,
        detalle: unTexto,
      });
      expect(JSON.stringify(respuesta.body)).not.toMatch(/apiKey|secret|FLOW_/i);
    });

    it('el admin de un negocio no puede probarla: 403', async () => {
      const comoAdmin = await comoAdminDe(await registrarNegocio());

      expect((await comoAdmin.get('/plataforma/pasarela')).status).toBe(403);
    });
  });

  describe('GET /plataforma/negocios (O4-RF3)', () => {
    it('lista los negocios cruzando negocios, con su ficha', async () => {
      const id = await registrarNegocio('dueno@esquina.cl');

      const respuesta = await http.get('/plataforma/negocios');

      expect(respuesta.status).toBe(200);
      const fila = (respuesta.body as Array<{ id: string }>).find((n) => n.id === id);
      expect(fila).toEqual({
        id,
        nombre: 'Almacén de la Esquina',
        subdominio: expect.stringMatching(/^esquina/) as unknown,
        rubro: 'almacen',
        plan: 'inicio',
        estado: 'trial',
        creadoEl: unTexto,
        pruebaHasta: unTexto,
        pagadoHasta: null,
        productos: 0,
        ventas: 0,
        ultimaVenta: null,
        correoDueno: 'dueno@esquina.cl',
        correoConfirmado: false,
        suscripcion: null,
        aviso: null,
        diasRestantes: 30,
        ultimoCobro: null,
        graciaHasta: unTexto,
        adicionales: { sucursales: 0, usuarios: 0, packs: 0 },
      });
    });

    /** Quién no está pagando y desde cuándo: el último cobro que salió, con lo que dejó pagado. */
    it('trae el último cobro que salió, con hasta cuándo lo dejó pagado', async () => {
      const id = await registrarNegocio();
      const pago = await http.post(`/plataforma/negocios/${id}/pagos`).send({
        plan: 'inicio',
        meses: 1,
        monto: 39_990,
        medio: 'transferencia',
      });
      expect(pago.status).toBe(201);
      const periodoHasta = cuerpo<{ periodoHasta: string }>(pago).periodoHasta;

      const respuesta = await http.get('/plataforma/negocios');

      const fila = (respuesta.body as Array<{ id: string; ultimoCobro: unknown }>).find((n) => n.id === id);
      expect(fila?.ultimoCobro).toEqual({
        fecha: unTexto,
        monto: 39_990,
        plan: 'inicio',
        cubreHasta: periodoHasta,
      });
    });
  });

  describe('POST /plataforma/negocios/:id/pagos (O4-RF4)', () => {
    it('O4-CA2 · dos meses a un negocio vencido: queda activo y vende al tiro', async () => {
      const id = await registrarNegocio();
      await dejarVencido(id);
      const comoAdmin = await comoAdminDe(id);
      expect((await comoAdmin.post('/clientes').send({ nombre: 'Cliente' })).status).toBe(402);

      const pago = await http.post(`/plataforma/negocios/${id}/pagos`).send({
        plan: 'inicio',
        meses: 2,
        monto: 119980,
        medio: 'transferencia',
        nota: 'Transferencia del 14-09',
      });

      expect(pago.status).toBe(201);
      expect(pago.body).toMatchObject({ resultado: 'registrado', estado: 'activo', plan: 'inicio' });
      const negocio = await estadoDe(id);
      expect(negocio.estado).toBe('activo');
      const dias = ((negocio.pagado_hasta as Date).getTime() - Date.now()) / MS_POR_DIA;
      expect(dias).toBeGreaterThan(58);
      expect(dias).toBeLessThan(63);
      const [registro] = await ds.query<unknown[]>(
        `SELECT proveedor, monto, registrado_por, nota FROM tenancy_pagos_del_plan WHERE tenant_id = $1`,
        [id],
      );
      expect(registro).toEqual({
        proveedor: 'transferencia',
        monto: 119980,
        registrado_por: USUARIO_ID_PRUEBA,
        nota: 'Transferencia del 14-09',
      });
      expect((await comoAdmin.post('/clientes').send({ nombre: 'Cliente' })).status).toBe(201);
    });

    it('con la misma referencia, el doble clic anota un solo pago', async () => {
      const id = await registrarNegocio();
      const mismoIntento = { plan: 'inicio', meses: 1, monto: 34000, medio: 'efectivo', referencia: 'intento-9f1c2b7e' };

      const primero = await http.post(`/plataforma/negocios/${id}/pagos`).send(mismoIntento);
      const segundo = await http.post(`/plataforma/negocios/${id}/pagos`).send(mismoIntento);

      expect(cuerpo<{ resultado: string }>(primero).resultado).toBe('registrado');
      expect(cuerpo<{ resultado: string }>(segundo).resultado).toBe('ya_estaba');
      const pagos = await ds.query<unknown[]>(`SELECT 1 FROM tenancy_pagos_del_plan WHERE tenant_id = $1`, [id]);
      expect(pagos).toHaveLength(1);
    });

    it('rechaza un medio que no existe o un monto con decimales', async () => {
      const id = await registrarNegocio();

      const medio = await http
        .post(`/plataforma/negocios/${id}/pagos`)
        .send({ plan: 'inicio', meses: 1, monto: 39990, medio: 'bitcoin' });
      const monto = await http
        .post(`/plataforma/negocios/${id}/pagos`)
        .send({ plan: 'inicio', meses: 1, monto: 39990.5, medio: 'transferencia' });

      expect(medio.status).toBe(400);
      expect(monto.status).toBe(400);
    });

    it('funciona aunque el negocio donde vive el usuario de la plataforma esté vencido', async () => {
      await ds.query(
        `INSERT INTO tenancy_tenants (id, nombre, subdominio, rubro, plan, estado, trial_hasta)
         VALUES ($1, 'Negocio de Danilo', 'sanandres-pruebas', 'botilleria', 'inicio', 'solo_lectura', $2)`,
        [TENANT_ID_PRUEBA, new Date(Date.now() - 30 * MS_POR_DIA)],
      );
      const id = await registrarNegocio();
      app.get(VigenciaDelPlanCache).olvidarTodo();

      const pago = await http
        .post(`/plataforma/negocios/${id}/pagos`)
        .send({ plan: 'inicio', meses: 1, monto: 39990, medio: 'transferencia' });

      expect(pago.status).toBe(201);
    });
  });

  describe('extender la prueba, suspender y cambiar el plan (O4-RF5 a RF7)', () => {
    it('PATCH prueba: el vencido por la prueba vuelve a probar y a vender', async () => {
      const id = await registrarNegocio();
      await dejarVencido(id);

      const respuesta = await http.patch(`/plataforma/negocios/${id}/prueba`).send({ dias: 7 });

      expect(respuesta.status).toBe(200);
      expect(cuerpo<{ estado: string }>(respuesta).estado).toBe('trial');
      const comoAdmin = await comoAdminDe(id);
      expect((await comoAdmin.post('/clientes').send({ nombre: 'Cliente' })).status).toBe(201);
    });

    it('PATCH prueba: a un activo responde 409 con el motivo', async () => {
      const id = await registrarNegocio();
      await http.post(`/plataforma/negocios/${id}/pagos`).send({ plan: 'inicio', meses: 1, monto: 34000, medio: 'otro' });

      const respuesta = await http.patch(`/plataforma/negocios/${id}/prueba`).send({ dias: 7 });

      expect(respuesta.status).toBe(409);
      expect(cuerpo<{ code: string }>(respuesta).code).toBe('PRUEBA_NO_SE_EXTIENDE');
    });

    it('POST y DELETE suspension: suspendido no escribe; reactivado vuelve a lo que era', async () => {
      const id = await registrarNegocio();
      const comoAdmin = await comoAdminDe(id);

      expect((await http.post(`/plataforma/negocios/${id}/suspension`)).status).toBe(201);
      const bloqueado = await comoAdmin.post('/clientes').send({ nombre: 'Cliente' });
      expect(bloqueado.status).toBe(402);
      expect(cuerpo<{ code: string }>(bloqueado).code).toBe('NEGOCIO_SUSPENDIDO');

      const reactivado = await http.delete(`/plataforma/negocios/${id}/suspension`);
      expect(reactivado.status).toBe(200);
      expect(reactivado.body).toEqual({ estado: 'trial' });
      expect((await comoAdmin.post('/clientes').send({ nombre: 'Cliente' })).status).toBe(201);
    });

    it('PATCH plan: cambia el plan y nada más', async () => {
      const id = await registrarNegocio();

      const respuesta = await http.patch(`/plataforma/negocios/${id}/plan`).send({ plan: 'inicio' });

      expect(respuesta.status).toBe(200);
      expect(respuesta.body).toEqual({ plan: 'inicio', estado: 'trial' });
      expect((await estadoDe(id)).plan).toBe('inicio');
    });

    it('UN NEGOCIO EN PRO: la consola no lo deja en Pro ni le cobra Pro, pero sí le cobra el plan único', async () => {
      // Pro se retiró el 15-09-2026. El que quedó ahí sigue operando, y se
      // puede pasar a un plan que se vende; a Pro no vuelve nadie.
      const id = await registrarNegocio();
      await ds.query(`UPDATE tenancy_tenants SET plan = 'pro', estado = 'activo', trial_hasta = NULL WHERE id = $1`, [id]);

      const aPro = await http.patch(`/plataforma/negocios/${id}/plan`).send({ plan: 'pro' });
      const pagoDePro = await http
        .post(`/plataforma/negocios/${id}/pagos`)
        .send({ plan: 'pro', meses: 1, monto: 154990, medio: 'transferencia' });

      expect(aPro.status).toBe(400);
      expect(pagoDePro.status).toBe(400);
      expect(cuerpo<{ message: string }>(pagoDePro).message).toBe('Ese plan ya no se ofrece: elige el plan HiGestio');
      const nadaAnotado = await ds.query<unknown[]>(`SELECT 1 FROM tenancy_pagos_del_plan WHERE tenant_id = $1`, [id]);
      expect(nadaAnotado).toHaveLength(0);

      const pagoDelUnico = await http
        .post(`/plataforma/negocios/${id}/pagos`)
        .send({ plan: 'inicio', meses: 1, monto: 39990, medio: 'transferencia' });

      expect(pagoDelUnico.status).toBe(201);
      expect(await estadoDe(id)).toMatchObject({ estado: 'activo', plan: 'inicio' });
    });
  });

  describe('se cierran los agujeros (O4-RF8, issue #45)', () => {
    it('O4-CA3 · el admin de un negocio no se activa el plan a sí mismo: 403', async () => {
      const id = await registrarNegocio();
      const comoAdmin = await comoAdminDe(id);

      const respuesta = await comoAdmin.patch(`/tenants/${id}/plan`).send({ plan: 'inicio' });

      expect(respuesta.status).toBe(403);
      expect((await estadoDe(id)).estado).toBe('trial');
    });

    it('ni se suspende a sí mismo', async () => {
      const id = await registrarNegocio();
      const comoAdmin = await comoAdminDe(id);

      expect((await comoAdmin.post(`/tenants/${id}/suspension`)).status).toBe(403);
    });

    it('POST /tenants/vencer-trials: 403 a un usuario cualquiera, 201 a la plataforma con lo que hizo', async () => {
      const comoAdmin = await comoAdminDe(await registrarNegocio());

      expect((await comoAdmin.post('/tenants/vencer-trials')).status).toBe(403);
      const barrido = await http.post('/tenants/vencer-trials');
      expect(barrido.status).toBe(201);
      expect(barrido.body).toEqual({ vencidos: unNumero, avisados: unNumero });
    });

    it('la plataforma sí puede usar PATCH /tenants/:id/plan sobre otro negocio', async () => {
      const id = await registrarNegocio();

      expect((await http.patch(`/tenants/${id}/plan`).send({ plan: 'inicio' })).status).toBe(200);
      expect(await estadoDe(id)).toMatchObject({ estado: 'activo', plan: 'inicio' });
    });
  });

  /**
   * #147 DE LA LISTA DEL 29-11: sin el correo confirmado, "olvidé mi clave" no
   * le llega al dueño, y el caso se resolvía por SSH.
   */
  describe('POST /plataforma/negocios/:id/clave-del-dueno', () => {
    it('le pone al dueño una clave al azar que sirve para entrar, y queda en la bitácora del negocio', async () => {
      const id = await registrarNegocio();

      const respuesta = await http.post(`/plataforma/negocios/${id}/clave-del-dueno`);

      expect(respuesta.status).toBe(201);
      const { usuario, clave } = cuerpo<{ usuario: string; clave: string }>(respuesta);
      expect(clave).toMatch(/^[a-z0-9]{4}-[a-z0-9]{4}-[a-z0-9]{4}$/);
      const entrar = await request(app.getHttpServer() as Parameters<typeof request>[0])
        .post('/auth/login')
        .set('X-Tenant', id)
        .send({ username: usuario, password: clave });
      expect(entrar.status).toBe(200);
      const bitacora = await ds.query<Array<{ que: string; usuario_nombre: string; datos: { plataformaUsuarioId: string } }>>(
        `SELECT que, usuario_nombre, datos FROM identidad_auditoria WHERE tenant_id = $1 AND que = 'plataforma.clave-del-dueno'`,
        [id],
      );
      expect(bitacora).toHaveLength(1);
      expect(bitacora[0].usuario_nombre).toMatch(/\(HiGestio\)$/);
      expect(bitacora[0].datos.plataformaUsuarioId).toBe(USUARIO_ID_PRUEBA);
    });

    it('el admin de un negocio no le repone la clave al dueño de otro: 403', async () => {
      const otro = await registrarNegocio();
      const comoAdmin = await comoAdminDe(await registrarNegocio());

      expect((await comoAdmin.post(`/plataforma/negocios/${otro}/clave-del-dueno`)).status).toBe(403);
    });
  });
});
