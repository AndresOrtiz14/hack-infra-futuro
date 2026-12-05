/**
 * CONECTAR LAS MÁQUINAS, DE PUNTA A PUNTA (M2 del PRD del cobro integrado).
 *
 * La API entera contra Postgres: conexiones por OAuth (con la máquina simulada y
 * con Mercado Pago detrás de un `fetch` de mentira), TUU por API key, la lista
 * de máquinas, la cuenta de caja de cada local, la prueba, los permisos y la
 * migración de las terminales viejas. Ninguna llamada sale a la red.
 */
import { createHmac } from 'node:crypto';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { cifrarTexto } from '@shared/infrastructure/crypto/cofre';
import { ConexionPosRepository } from '@modules/pagos/domain/repositories/conexion-pos.repository';
import {
  MAQUINA_SIMULADA_INTEGRADA,
  MAQUINA_SIMULADA_NORMAL,
} from '@modules/pagos/infrastructure/simulado/simulado-maquinas.adapter';
import { LasMaquinasCuelganDeUnaConexion1785610000000 } from '../src/shared/infrastructure/nest/migrations/1785610000000-LasMaquinasCuelganDeUnaConexion';
import { AppDePruebas, cerrarApp, crearAppDePruebas, limpiarTablas, tokenDeUsuarioCon } from './utils/app-de-pruebas';
import { SUCURSAL_ID_PRUEBA, TENANT_ID_PRUEBA } from './utils/variables-de-entorno';

const FRONT = 'http://localhost:5173';

describe('Pagos POS: conexiones y máquinas — E2E HTTP', () => {
  let app: INestApplication;
  let entorno: AppDePruebas;
  let dataSource: DataSource;
  const fetchOriginal = global.fetch;
  const entornoOriginal = { ...process.env };

  /** Supertest sin sesión: así llega el navegador que vuelve de Mercado Pago. */
  const sinSesion = () => request(app.getHttpServer() as Parameters<typeof request>[0]);

  beforeAll(async () => {
    entorno = await crearAppDePruebas();
    app = entorno.app;
    dataSource = app.get(DataSource);
  });

  beforeEach(async () => {
    await limpiarTablas(app);
    global.fetch = fetchOriginal;
    process.env = { ...entornoOriginal };
  });

  afterAll(async () => {
    global.fetch = fetchOriginal;
    process.env = { ...entornoOriginal };
    await cerrarApp(app);
  });

  /** Conecta la máquina simulada por el mismo viaje que Mercado Pago. */
  async function conectarSimulada(): Promise<string> {
    const ida = await entorno.http.post('/pagos-pos/conexiones/simulado/autorizar').set('Origin', FRONT);
    expect(ida.status).toBe(200);
    const url = new URL((ida.body as { url: string }).url);
    const vuelta = await sinSesion().get(`/pagos-pos/conexiones/simulado/vuelta${url.search}`);
    expect(vuelta.status).toBe(303);
    const conexiones = await entorno.http.get('/pagos-pos/conexiones');
    return (conexiones.body as Array<{ id: string }>)[0].id;
  }

  describe('OAuth, ida y vuelta', () => {
    it('la simulada: la vuelta llega SIN sesión, guarda la conexión cifrada y redirige 303 a la pestaña Máquinas', async () => {
      const ida = await entorno.http.post('/pagos-pos/conexiones/simulado/autorizar').set('Origin', FRONT);

      expect(ida.status).toBe(200);
      const url = new URL((ida.body as { url: string }).url);
      expect(url.pathname).toBe('/api/pagos-pos/conexiones/simulado/vuelta');

      const vuelta = await sinSesion().get(`/pagos-pos/conexiones/simulado/vuelta${url.search}`);

      expect(vuelta.status).toBe(303);
      expect(vuelta.headers.location).toBe(`${FRONT}/configuracion?pestana=maquinas&conexion=ok`);
      const listado = await entorno.http.get('/pagos-pos/conexiones');
      expect(listado.status).toBe(200);
      expect(listado.body).toEqual([
        {
          id: expect.any(String),
          proveedor: 'simulado',
          estado: 'conectada',
          cuenta: 'Cuenta simulada',
          motivo: null,
          conectadaPor: 'boton',
          creadaEl: expect.any(String),
        },
      ]);
      // El token nunca vuelve por la API ni queda en texto en la base.
      expect(JSON.stringify(listado.body)).not.toContain('SIM-');
      const [fila] = await dataSource.query<Array<{ credencial_cifrada: Buffer; tenant_id: string }>>(
        `SELECT credencial_cifrada, tenant_id FROM pagos_conexiones`,
      );
      expect(fila.tenant_id).toBe(TENANT_ID_PRUEBA);
      expect(fila.credencial_cifrada.toString('utf8')).not.toContain('SIM-');
    });

    it('Mercado Pago con HTTP falso: canjea el code con las credenciales de HiGestio y guarda la cuenta', async () => {
      process.env.MERCADOPAGO_CLIENT_ID = '4934588586838432';
      process.env.MERCADOPAGO_CLIENT_SECRET = 'secreto-de-higestio';
      const pedidos: Array<{ url: string; cuerpo: unknown }> = [];
      global.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
        const direccion = String(url);
        pedidos.push({ url: direccion, cuerpo: init?.body ? JSON.parse(init.body as string) : null });
        if (direccion.endsWith('/oauth/token')) {
          return new Response(
            JSON.stringify({ access_token: 'APP_USR-token', refresh_token: 'TG-refresh', expires_in: 15552000, user_id: 241983636 }),
            { status: 200 },
          );
        }
        return new Response(JSON.stringify({ id: 241983636, email: 'claudio@correo.cl' }), { status: 200 });
      }) as typeof fetch;

      const proveedores = await entorno.http.get('/pagos-pos/proveedores');
      expect(proveedores.body).toContainEqual({
        proveedor: 'mercadopago',
        forma: 'boton',
        formas: ['boton', 'credencial'],
        disponible: true,
      });

      const ida = await entorno.http.post('/pagos-pos/conexiones/mercadopago/autorizar').set('Origin', FRONT);
      expect(ida.status).toBe(200);
      const autorizacion = new URL((ida.body as { url: string }).url);
      expect(autorizacion.origin).toBe('https://auth.mercadopago.com');
      const estado = autorizacion.searchParams.get('state') ?? '';

      const vuelta = await sinSesion().get(
        `/pagos-pos/conexiones/mercadopago/vuelta?code=TG-code&state=${encodeURIComponent(estado)}`,
      );

      expect(vuelta.status).toBe(303);
      expect(vuelta.headers.location).toBe(`${FRONT}/configuracion?pestana=maquinas&conexion=ok`);
      expect(pedidos[0].cuerpo).toMatchObject({
        client_id: '4934588586838432',
        client_secret: 'secreto-de-higestio',
        grant_type: 'authorization_code',
        code: 'TG-code',
      });
      const listado = await entorno.http.get('/pagos-pos/conexiones');
      expect(listado.body).toMatchObject([{ proveedor: 'mercadopago', estado: 'conectada', cuenta: 'claudio@correo.cl' }]);
    });

    it('sin credenciales de Mercado Pago aparece "no disponible" y conectar dice lo mismo', async () => {
      delete process.env.MERCADOPAGO_CLIENT_ID;
      delete process.env.MERCADOPAGO_CLIENT_SECRET;

      const proveedores = await entorno.http.get('/pagos-pos/proveedores');
      // El botón no está, pero pegar la credencial de la cuenta sí: por eso `formas`.
      expect(proveedores.body).toContainEqual({
        proveedor: 'mercadopago',
        forma: 'boton',
        formas: ['boton', 'credencial'],
        disponible: false,
      });
      expect(proveedores.body).toContainEqual({
        proveedor: 'tuu',
        forma: 'api_key',
        formas: ['credencial'],
        disponible: true,
      });

      const ida = await entorno.http.post('/pagos-pos/conexiones/mercadopago/autorizar').set('Origin', FRONT);
      expect(ida.status).toBe(409);
      expect(ida.body).toMatchObject({ code: 'PROVEEDOR_NO_DISPONIBLE' });
    });

    it('NUNCA A UN ORIGEN DE AFUERA: ni se arma la ida, ni se sigue un state adulterado', async () => {
      const deAfuera = await entorno.http
        .post('/pagos-pos/conexiones/simulado/autorizar')
        .set('Origin', 'https://atacante.com');
      expect(deAfuera.status).toBe(409);
      expect(deAfuera.body).toMatchObject({ code: 'ORIGEN_NO_PERMITIDO' });

      const ida = await entorno.http.post('/pagos-pos/conexiones/simulado/autorizar').set('Origin', FRONT);
      const url = new URL((ida.body as { url: string }).url);
      const [cuerpo, firma] = (url.searchParams.get('state') ?? '').split('.');
      const contenido = JSON.parse(Buffer.from(cuerpo, 'base64url').toString('utf8')) as Record<string, unknown>;
      const adulterado = `${Buffer.from(JSON.stringify({ ...contenido, o: 'https://atacante.com' })).toString('base64url')}.${firma}`;

      const vuelta = await sinSesion().get(
        `/pagos-pos/conexiones/simulado/vuelta?code=codigo-simulado&state=${encodeURIComponent(adulterado)}`,
      );

      expect(vuelta.status).toBe(400);
      expect(vuelta.headers.location).toBeUndefined();
      expect(vuelta.body).toMatchObject({ code: 'AUTORIZACION_INVALIDA' });
      expect(await dataSource.query(`SELECT 1 FROM pagos_conexiones`)).toHaveLength(0);
    });

    it('solo un administrador conecta cuentas', async () => {
      const token = await tokenDeUsuarioCon(app, TENANT_ID_PRUEBA, { modulos: ['ventas', 'tesoreria'] });

      const respuesta = await sinSesion()
        .post('/pagos-pos/conexiones/simulado/autorizar')
        .set('Authorization', `Bearer ${token}`)
        .set('X-Sucursal', SUCURSAL_ID_PRUEBA)
        .set('Origin', FRONT);

      expect(respuesta.status).toBe(403);
    });
  });

  describe('TUU por API key', () => {
    it('guarda la API key cifrada, no la devuelve nunca, y no deja listar máquinas', async () => {
      const conexion = await entorno.http.post('/pagos-pos/conexiones/tuu').send({ apiKey: 'clave-del-comercio' });

      expect(conexion.status).toBe(201);
      const { id } = conexion.body as { id: string };
      const listado = await entorno.http.get('/pagos-pos/conexiones');
      expect(listado.body).toMatchObject([{ id, proveedor: 'tuu', estado: 'conectada', cuenta: null }]);
      expect(JSON.stringify(listado.body)).not.toContain('clave-del-comercio');

      const maquinas = await entorno.http.get(`/pagos-pos/conexiones/${id}/maquinas-disponibles`);
      expect(maquinas.status).toBe(409);
      expect(maquinas.body).toMatchObject({ code: 'NO_SE_PUEDE_LISTAR' });
    });

    it('con la API key mala, la prueba manda el cobro, TUU lo rechaza y lo dice en palabras (M2-CA2)', async () => {
      global.fetch = (async () =>
        new Response(JSON.stringify({ code: 'KEY-003', message: 'Invalid API Key' }), { status: 401 })) as typeof fetch;
      const { id: conexionId } = (await entorno.http.post('/pagos-pos/conexiones/tuu').send({ apiKey: 'clave-mala' })).body as {
        id: string;
      };
      const { id } = (
        await entorno.http
          .post('/pagos-pos/terminales')
          .send({ conexionId, serial: 'TJ44245N20440', nombre: 'Barra', sucursalId: SUCURSAL_ID_PRUEBA })
      ).body as { id: string };

      const prueba = await entorno.http.post(`/pagos-pos/terminales/${id}/prueba`);

      expect(prueba.status).toBe(200);
      expect(prueba.body).toMatchObject({ ok: false, intentoId: expect.any(String) });
      expect((prueba.body as { detalle: string }).detalle).toContain('TUU no reconoce la llave de la máquina');
      expect((prueba.body as { detalle: string }).detalle).not.toContain('Invalid');
    });
  });

  describe('Mercado Pago pegando la credencial de la cuenta', () => {
    const MAQUINA = 'NEWLAND_N950__N950NCB801293324';
    /** Un token inventado, con la forma del de Mercado Pago. Acá no hay nada real. */
    const TOKEN_DE_MENTIRA = 'APP_USR-de-la-cuenta-del-duenio';

    /**
     * Mercado Pago de mentira: contesta la lista de máquinas de la cuenta, que
     * es con lo que se comprueba el token. Devuelve los pedidos que recibió
     * para poder mirar con qué credencial se le preguntó.
     */
    function mercadoPagoQueContesta(status = 200): Array<{ url: string; autorizacion: string | undefined }> {
      const pedidos: Array<{ url: string; autorizacion: string | undefined }> = [];
      global.fetch = (entrada, init) => {
        const url = typeof entrada === 'string' ? entrada : entrada instanceof URL ? entrada.href : entrada.url;
        pedidos.push({ url, autorizacion: new Headers(init?.headers).get('Authorization') ?? undefined });
        if (status !== 200) {
          return Promise.resolve(new Response(JSON.stringify({ error: 'unauthorized' }), { status }));
        }
        return Promise.resolve(
          new Response(
            JSON.stringify({ data: { terminals: [{ id: MAQUINA, operating_mode: 'PDV' }] }, paging: { total: 1 } }),
            { status: 200 },
          ),
        );
      };
      return pedidos;
    }

    it('LA PUERTA SIN BOTÓN: aunque la aplicación de OAuth no esté configurada, el token de la cuenta conecta', async () => {
      delete process.env.MERCADOPAGO_CLIENT_ID;
      delete process.env.MERCADOPAGO_CLIENT_SECRET;
      const pedidos = mercadoPagoQueContesta();

      const conexion = await entorno.http
        .post('/pagos-pos/conexiones/mercadopago/credencial')
        .send({ credencial: `  ${TOKEN_DE_MENTIRA}  ` });

      expect(conexion.status).toBe(201);
      const { id } = conexion.body as { id: string };
      // Se comprobó contra Mercado Pago ANTES de guardar, con el token pegado.
      expect(pedidos).toHaveLength(1);
      expect(pedidos[0].url).toContain('/terminals/v1/list');
      expect(pedidos[0].autorizacion).toBe(`Bearer ${TOKEN_DE_MENTIRA}`);

      const listado = await entorno.http.get('/pagos-pos/conexiones');
      expect(listado.body).toMatchObject([
        { id, proveedor: 'mercadopago', estado: 'conectada', conectadaPor: 'credencial', motivo: null },
      ]);
      // La credencial no vuelve por la API ni queda en claro en la base.
      expect(JSON.stringify(listado.body)).not.toContain('APP_USR');
      const [fila] = await dataSource.query<
        Array<{ credencial_cifrada: Buffer; tipo_credencial: string; token_vence_el: Date | null }>
      >(`SELECT credencial_cifrada, tipo_credencial, token_vence_el FROM pagos_conexiones`);
      expect(fila.credencial_cifrada.toString('utf8')).not.toContain('APP_USR');
      // Sin fecha de vencimiento: esta conexión no entra nunca al barrido que renueva.
      expect(fila.token_vence_el).toBeNull();

      // Y el paso 2 sigue siendo el mismo: elegir la máquina de la lista.
      const maquinas = await entorno.http.get(`/pagos-pos/conexiones/${id}/maquinas-disponibles`);
      expect(maquinas.status).toBe(200);
      expect(maquinas.body).toMatchObject([{ serial: MAQUINA, modo: 'integrado', yaConectada: false }]);
    });

    it('si Mercado Pago no acepta el token, lo dice ahí mismo (422) y no guarda nada', async () => {
      mercadoPagoQueContesta(401);

      const conexion = await entorno.http
        .post('/pagos-pos/conexiones/mercadopago/credencial')
        .send({ credencial: 'APP_USR-mal-copiado' });

      expect(conexion.status).toBe(422);
      expect(conexion.body).toMatchObject({
        code: 'CREDENCIAL_RECHAZADA',
        message:
          'Mercado Pago no aceptó esa llave de la máquina: cópiala de nuevo desde las Credenciales de producción ' +
          'de tu cuenta de Mercado Pago (allá se llama Access Token).',
      });
      expect(await dataSource.query(`SELECT 1 FROM pagos_conexiones`)).toHaveLength(0);
    });

    it('pegar dos veces la misma credencial devuelve la conexión que ya estaba, sin volver a preguntar', async () => {
      const pedidos = mercadoPagoQueContesta();

      const primera = await entorno.http
        .post('/pagos-pos/conexiones/mercadopago/credencial')
        .send({ credencial: TOKEN_DE_MENTIRA });
      const segunda = await entorno.http
        .post('/pagos-pos/conexiones/mercadopago/credencial')
        .send({ credencial: TOKEN_DE_MENTIRA });

      expect((segunda.body as { id: string }).id).toBe((primera.body as { id: string }).id);
      expect(pedidos).toHaveLength(1);
      expect(await dataSource.query(`SELECT 1 FROM pagos_conexiones`)).toHaveLength(1);
    });

    it('REGENERÓ EL TOKEN EN MERCADO PAGO: pegar el nuevo repara la conexión y la máquina sigue colgando de ella', async () => {
      mercadoPagoQueContesta();
      const conexion = await entorno.http
        .post('/pagos-pos/conexiones/mercadopago/credencial')
        .send({ credencial: TOKEN_DE_MENTIRA });
      const { id } = conexion.body as { id: string };
      const maquina = await entorno.http
        .post('/pagos-pos/terminales')
        .send({ conexionId: id, serial: MAQUINA, nombre: 'Caja 1', sucursalId: SUCURSAL_ID_PRUEBA });
      expect(maquina.status).toBe(201);
      // Mercado Pago dejó de aceptar el token: así queda la conexión cuando lo revocan.
      await dataSource.query(`UPDATE pagos_conexiones SET estado = 'con_error', motivo = 'Mercado Pago rechazó la conexión.'`);

      const otraVez = await entorno.http
        .post('/pagos-pos/conexiones/mercadopago/credencial')
        .send({ credencial: 'APP_USR-el-token-nuevo' });

      expect(otraVez.status).toBe(201);
      // LA MISMA conexión, no una segunda: la máquina ya tiene nombre, local y cuenta de caja.
      expect((otraVez.body as { id: string }).id).toBe(id);
      const listado = await entorno.http.get('/pagos-pos/conexiones');
      expect(listado.body).toMatchObject([{ id, estado: 'conectada', motivo: null, conectadaPor: 'credencial' }]);
      const terminales = (await entorno.http.get('/pagos-pos/terminales')).body as Array<Record<string, unknown>>;
      expect(terminales).toHaveLength(1);
      expect(terminales[0]).toMatchObject({ conexionId: id, serial: MAQUINA, nombre: 'Caja 1' });
      // Y con el token nuevo se vuelve a cobrar: la lista de máquinas contesta.
      expect((await entorno.http.get(`/pagos-pos/conexiones/${id}/maquinas-disponibles`)).status).toBe(200);
      expect(JSON.stringify(listado.body)).not.toContain('APP_USR');
    });

    it('"CAMBIAR LA CREDENCIAL" con la conexión sana: reemplaza el token y no deja la máquina dos veces', async () => {
      const TOKEN_NUEVO = 'APP_USR-el-token-recien-regenerado';
      mercadoPagoQueContesta();
      const conexion = await entorno.http
        .post('/pagos-pos/conexiones/mercadopago/credencial')
        .send({ credencial: TOKEN_DE_MENTIRA });
      const { id } = conexion.body as { id: string };
      await entorno.http
        .post('/pagos-pos/terminales')
        .send({ conexionId: id, serial: MAQUINA, nombre: 'Caja 1', sucursalId: SUCURSAL_ID_PRUEBA });

      // El dueño regeneró el token en Mercado Pago y lo pega al tiro, desde
      // "Cambiar la credencial": acá la conexión todavía figura conectada,
      // porque el rechazo del viejo se sabe recién al usarlo.
      const pedidos = mercadoPagoQueContesta();
      const otraVez = await entorno.http
        .post('/pagos-pos/conexiones/mercadopago/credencial')
        .send({ credencial: TOKEN_NUEVO });

      expect(otraVez.status).toBe(201);
      expect((otraVez.body as { id: string }).id).toBe(id);
      // UNA sola cuenta de Mercado Pago en la pantalla, y UNA sola máquina.
      const listado = await entorno.http.get('/pagos-pos/conexiones');
      expect(listado.body).toHaveLength(1);
      expect(listado.body).toMatchObject([{ id, estado: 'conectada', conectadaPor: 'credencial' }]);
      const terminales = (await entorno.http.get('/pagos-pos/terminales')).body as Array<Record<string, unknown>>;
      expect(terminales).toHaveLength(1);
      expect(terminales[0]).toMatchObject({ conexionId: id, serial: MAQUINA, nombre: 'Caja 1' });
      // Y de acá en adelante se le habla a Mercado Pago con el token nuevo.
      pedidos.length = 0;
      await entorno.http.get(`/pagos-pos/conexiones/${id}/maquinas-disponibles`);
      expect(pedidos[0].autorizacion).toBe(`Bearer ${TOKEN_NUEVO}`);
    });

    it('la máquina simulada no se conecta pegando nada, y un proveedor que no existe tampoco: 400', async () => {
      const respuesta = await entorno.http
        .post('/pagos-pos/conexiones/simulado/credencial')
        .send({ credencial: 'SIM-lo-que-sea' });

      expect(respuesta.status).toBe(400);
      expect(respuesta.body).toMatchObject({ code: 'PROVEEDOR_NO_SE_CONECTA_ASI' });
      const otro = await entorno.http.post('/pagos-pos/conexiones/compraqui/credencial').send({ credencial: 'x' });
      expect(otro.status).toBe(400);
      expect(otro.body).toMatchObject({ code: 'PROVEEDOR_POS_DESCONOCIDO' });
      // Getnet y Transbank existen desde el 29-10-2026, pero se conectan de un toque, no pegando nada.
      const transbank = await entorno.http.post('/pagos-pos/conexiones/transbank/credencial').send({ credencial: 'x' });
      expect(transbank.body).toMatchObject({ code: 'PROVEEDOR_NO_SE_CONECTA_ASI' });
      expect(await dataSource.query(`SELECT 1 FROM pagos_conexiones`)).toHaveLength(0);
    });

    it('TUU también entra por la ruta nueva, y ahí no se le pregunta nada a nadie', async () => {
      global.fetch = () => {
        throw new Error('TUU no se comprueba: no tiene cómo validar sin cobrar');
      };

      const conexion = await entorno.http
        .post('/pagos-pos/conexiones/tuu/credencial')
        .send({ credencial: 'clave-del-comercio' });

      expect(conexion.status).toBe(201);
      const listado = await entorno.http.get('/pagos-pos/conexiones');
      expect(listado.body).toMatchObject([{ proveedor: 'tuu', estado: 'conectada', conectadaPor: 'credencial' }]);
      expect(JSON.stringify(listado.body)).not.toContain('clave-del-comercio');
    });

    it('solo un administrador pega credenciales', async () => {
      const token = await tokenDeUsuarioCon(app, TENANT_ID_PRUEBA, { modulos: ['ventas', 'tesoreria'] });

      const respuesta = await sinSesion()
        .post('/pagos-pos/conexiones/mercadopago/credencial')
        .set('Authorization', `Bearer ${token}`)
        .set('X-Sucursal', SUCURSAL_ID_PRUEBA)
        .send({ credencial: TOKEN_DE_MENTIRA });

      expect(respuesta.status).toBe(403);
    });
  });

  describe('las máquinas', () => {
    it('lista las de la cuenta, pasa una a modo integrado y la lista lo refleja', async () => {
      const conexionId = await conectarSimulada();

      const antes = await entorno.http.get(`/pagos-pos/conexiones/${conexionId}/maquinas-disponibles`);
      expect(antes.status).toBe(200);
      expect((antes.body as Array<{ serial: string; modo: string; yaConectada: boolean }>).map((m) => [m.serial, m.modo, m.yaConectada])).toEqual([
        [MAQUINA_SIMULADA_INTEGRADA, 'integrado', false],
        [MAQUINA_SIMULADA_NORMAL, 'normal', false],
      ]);

      const pasar = await entorno.http.post(
        `/pagos-pos/conexiones/${conexionId}/maquinas/${encodeURIComponent(MAQUINA_SIMULADA_NORMAL)}/modo-integrado`,
      );
      expect(pasar.status).toBe(200);
      expect(pasar.body).toEqual({ reiniciar: true });

      const despues = await entorno.http.get(`/pagos-pos/conexiones/${conexionId}/maquinas-disponibles`);
      expect((despues.body as Array<{ modo: string }>).map((m) => m.modo)).toEqual(['integrado', 'integrado']);
    });

    it('conectar una máquina crea la cuenta "por cobrar" DEL LOCAL una sola vez, y la prueba la confirma', async () => {
      const conexionId = await conectarSimulada();

      const primera = await entorno.http.post('/pagos-pos/terminales').send({
        conexionId,
        serial: MAQUINA_SIMULADA_INTEGRADA,
        nombre: 'Caja 1',
        sucursalId: SUCURSAL_ID_PRUEBA,
      });
      const segunda = await entorno.http.post('/pagos-pos/terminales').send({
        conexionId,
        serial: MAQUINA_SIMULADA_NORMAL,
        nombre: 'Caja 2',
        sucursalId: SUCURSAL_ID_PRUEBA,
      });

      expect(primera.status).toBe(201);
      expect(segunda.status).toBe(201);
      const terminales = (await entorno.http.get('/pagos-pos/terminales')).body as Array<Record<string, unknown>>;
      expect(terminales).toHaveLength(2);
      expect(terminales[0]).toEqual({
        id: (primera.body as { id: string }).id,
        nombre: 'Caja 1',
        proveedor: 'simulado',
        serial: MAQUINA_SIMULADA_INTEGRADA,
        conexionId,
        sucursalId: SUCURSAL_ID_PRUEBA,
        cuentaId: expect.any(String),
        activa: true,
      });
      expect(terminales[1].cuentaId).toBe(terminales[0].cuentaId);

      const cuentas = await dataSource.query<Array<{ id: string; nombre: string; tipo: string; sucursal_id: string }>>(
        `SELECT id, nombre, tipo, sucursal_id FROM tesoreria_cajas WHERE nombre = 'Máquina simulada por cobrar'`,
      );
      expect(cuentas).toEqual([
        { id: terminales[0].cuentaId, nombre: 'Máquina simulada por cobrar', tipo: 'billetera_digital', sucursal_id: SUCURSAL_ID_PRUEBA },
      ]);

      const repetida = await entorno.http.post('/pagos-pos/terminales').send({
        conexionId,
        serial: MAQUINA_SIMULADA_INTEGRADA,
        nombre: 'Otra',
        sucursalId: SUCURSAL_ID_PRUEBA,
      });
      expect(repetida.status).toBe(409);
      expect(repetida.body).toMatchObject({ code: 'MAQUINA_YA_CONECTADA' });

      const prueba = await entorno.http.post(`/pagos-pos/terminales/${(primera.body as { id: string }).id}/prueba`);
      expect(prueba.status).toBe(200);
      expect(prueba.body).toEqual({
        ok: true,
        detalle: 'La máquina está conectada y en modo integrado. Ya puedes cobrar con ella.',
      });
    });

    it('quien vende lista las máquinas; conectarlas, editarlas y probarlas es de administradores', async () => {
      const conexionId = await conectarSimulada();
      const { id } = (
        await entorno.http
          .post('/pagos-pos/terminales')
          .send({ conexionId, serial: MAQUINA_SIMULADA_INTEGRADA, nombre: 'Caja 1', sucursalId: SUCURSAL_ID_PRUEBA })
      ).body as { id: string };
      const token = await tokenDeUsuarioCon(app, TENANT_ID_PRUEBA, { modulos: ['ventas'] });
      const comoVendedor = (req: request.Test) =>
        req.set('Authorization', `Bearer ${token}`).set('X-Sucursal', SUCURSAL_ID_PRUEBA);

      expect((await comoVendedor(sinSesion().get('/pagos-pos/terminales'))).status).toBe(200);
      expect((await comoVendedor(sinSesion().get(`/pagos-pos/terminales?sucursalId=${SUCURSAL_ID_PRUEBA}`))).body).toHaveLength(1);
      expect((await comoVendedor(sinSesion().patch(`/pagos-pos/terminales/${id}`).send({ activa: false }))).status).toBe(403);
      expect((await comoVendedor(sinSesion().post(`/pagos-pos/terminales/${id}/prueba`))).status).toBe(403);
      expect((await comoVendedor(sinSesion().get('/pagos-pos/conexiones'))).status).toBe(403);
    });

    it('desconectar apaga sus máquinas; prenderlas otra vez pide reconectar', async () => {
      const conexionId = await conectarSimulada();
      const { id } = (
        await entorno.http
          .post('/pagos-pos/terminales')
          .send({ conexionId, serial: MAQUINA_SIMULADA_INTEGRADA, nombre: 'Caja 1', sucursalId: SUCURSAL_ID_PRUEBA })
      ).body as { id: string };

      const baja = await entorno.http.delete(`/pagos-pos/conexiones/${conexionId}`);

      expect(baja.status).toBe(200);
      expect(baja.body).toEqual({ maquinasApagadas: 1 });
      expect((await entorno.http.get('/pagos-pos/conexiones')).body).toEqual([]);
      const [terminal] = (await entorno.http.get('/pagos-pos/terminales')).body as Array<{ activa: boolean }>;
      expect(terminal.activa).toBe(false);
      const prender = await entorno.http.patch(`/pagos-pos/terminales/${id}`).send({ activa: true });
      expect(prender.status).toBe(409);
      expect(prender.body).toMatchObject({ code: 'CONEXION_NO_DISPONIBLE' });
    });
  });

  describe('los avisos de Mercado Pago', () => {
    const SECRETO = 'clave-de-los-webhooks-de-prueba';
    const ORDEN = 'ORD01JQ4S4KY8HWQ6NA5PXB65B3D3';

    /** Una Point conectada por OAuth y un cobro suyo esperando en la máquina, con su order id. */
    async function cobroEsperandoEnLaPoint(): Promise<string> {
      process.env.MERCADOPAGO_CLIENT_ID = '4934588586838432';
      process.env.MERCADOPAGO_CLIENT_SECRET = 'secreto-de-higestio';
      process.env.MERCADOPAGO_WEBHOOK_SECRET = SECRETO;
      global.fetch = (async (url: string | URL | Request) => {
        const direccion = String(url);
        if (direccion.endsWith('/oauth/token')) {
          return new Response(
            JSON.stringify({ access_token: 'APP_USR-token', refresh_token: 'TG-refresh', expires_in: 15552000, user_id: 241983636 }),
            { status: 200 },
          );
        }
        if (direccion.endsWith(`/v1/orders/${ORDEN}`)) {
          return new Response(
            JSON.stringify({
              id: ORDEN,
              status: 'processed',
              transactions: {
                payments: [
                  { id: 'PAY1', status: 'processed', authorization_code: '123456', payment_method: { id: 'debvisa', type: 'debit_card' } },
                ],
              },
            }),
            { status: 200 },
          );
        }
        return new Response(JSON.stringify({ email: 'claudio@correo.cl' }), { status: 200 });
      }) as typeof fetch;

      const ida = await entorno.http.post('/pagos-pos/conexiones/mercadopago/autorizar').set('Origin', FRONT);
      const estado = new URL((ida.body as { url: string }).url).searchParams.get('state') ?? '';
      await sinSesion().get(`/pagos-pos/conexiones/mercadopago/vuelta?code=TG-code&state=${encodeURIComponent(estado)}`);
      const [{ id: conexionId }] = (await entorno.http.get('/pagos-pos/conexiones')).body as Array<{ id: string }>;
      const { id: terminalId } = (
        await entorno.http
          .post('/pagos-pos/terminales')
          .send({ conexionId, serial: 'NEWLAND_N950__N950NCB801293324', nombre: 'Caja 1', sucursalId: SUCURSAL_ID_PRUEBA })
      ).body as { id: string };

      const intentoId = UniqueEntityId.crear().toString();
      await dataSource.query(
        `INSERT INTO pagos_intentos_pos
           (id, tenant_id, terminal_id, venta_id, monto_pesos, medio_pago, descripcion, estado, referencia_proveedor,
            creado, vence, sucursal_id, version)
         VALUES ($1, $2, $3, NULL, 100, NULL, 'Prueba', 'en_terminal', $4,
                 now() - interval '5 minutes', now() + interval '5 minutes', $5, 1)`,
        [intentoId, TENANT_ID_PRUEBA, terminalId, ORDEN, SUCURSAL_ID_PRUEBA],
      );
      return intentoId;
    }

    function firmar(requestId: string, ts: string, secreto = SECRETO): string {
      const manifiesto = `id:${ORDEN.toLowerCase()};request-id:${requestId};ts:${ts};`;
      return `ts=${ts},v1=${createHmac('sha256', secreto).update(manifiesto).digest('hex')}`;
    }

    it('con la firma mala responde 401 y no toca el cobro', async () => {
      const intentoId = await cobroEsperandoEnLaPoint();

      const aviso = await sinSesion()
        .post(`/pagos-pos/avisos/mercadopago?data.id=${ORDEN}&type=order`)
        .set('x-request-id', 'req-1')
        .set('x-signature', firmar('req-1', '1742505638683', 'otra-clave'))
        .send({ action: 'order.processed', type: 'order', data: { id: ORDEN } });

      expect(aviso.status).toBe(401);
      expect(aviso.body).toMatchObject({ code: 'FIRMA_DEL_AVISO_INVALIDA' });
      const [fila] = await dataSource.query<Array<{ estado: string }>>(`SELECT estado FROM pagos_intentos_pos WHERE id = $1`, [intentoId]);
      expect(fila.estado).toBe('en_terminal');
    });

    it('con la firma buena le pregunta a Mercado Pago con el token de la conexión y el cobro queda aprobado', async () => {
      const intentoId = await cobroEsperandoEnLaPoint();

      // Sin sesión y sin negocio: el aviso encuentra solo de quién es la orden.
      const aviso = await sinSesion()
        .post(`/pagos-pos/avisos/mercadopago?data.id=${ORDEN}&type=order`)
        .set('x-request-id', 'req-2')
        .set('x-signature', firmar('req-2', '1742505638683'))
        .send({ action: 'order.processed', type: 'order', user_id: 241983636, data: { id: ORDEN } });

      expect(aviso.status).toBe(200);
      expect(aviso.body).toEqual({ recibido: true, cobros: 1 });
      const cobro = await entorno.http.get(`/pagos-pos/cobros/${intentoId}`);
      expect(cobro.body).toMatchObject({ id: intentoId, estado: 'aprobado', autorizacion: '123456' });
    });
  });

  describe('la migración de las terminales viejas', () => {
    it('cada terminal vieja queda colgando de su conexión, con la MISMA API key y en la casa matriz', async () => {
      const terminalVieja = UniqueEntityId.crear().toString();
      const simuladaVieja = UniqueEntityId.crear().toString();
      // Así las dejaba el código de antes: la API key en la máquina, sin conexión ni local.
      await dataSource.query(
        `INSERT INTO pagos_terminales (id, tenant_id, nombre, proveedor, serial, api_key_cifrada, activa)
         VALUES ($1, $2, 'Caja vieja', 'tuu', 'TJ00000000001', $3, true),
                ($4, $2, 'Demo', 'simulado', 'SIM-1', NULL, true)`,
        [terminalVieja, TENANT_ID_PRUEBA, cifrarTexto('clave-vieja-del-comercio'), simuladaVieja],
      );
      await dataSource.query(`UPDATE pagos_terminales SET conexion_id = NULL, sucursal_id = NULL`);

      const queryRunner = dataSource.createQueryRunner();
      try {
        await new LasMaquinasCuelganDeUnaConexion1785610000000().up(queryRunner);
        // Repetirla no duplica nada.
        await new LasMaquinasCuelganDeUnaConexion1785610000000().up(queryRunner);
      } finally {
        await queryRunner.release();
      }

      const terminales = (await entorno.http.get('/pagos-pos/terminales')).body as Array<{
        id: string;
        conexionId: string;
        sucursalId: string;
        activa: boolean;
      }>;
      const vieja = terminales.find((t) => t.id === terminalVieja);
      expect(vieja).toMatchObject({ sucursalId: SUCURSAL_ID_PRUEBA, activa: true });
      const conexiones = (await entorno.http.get('/pagos-pos/conexiones')).body as Array<{ id: string; proveedor: string; estado: string }>;
      expect(conexiones).toHaveLength(2);
      expect(conexiones.find((c) => c.id === vieja?.conexionId)).toMatchObject({ proveedor: 'tuu', estado: 'conectada' });

      // La API key sigue siendo la misma, ahora leída desde la conexión.
      const repositorio = app.get(ConexionPosRepository);
      const conexion = await TenantContext.run(TENANT_ID_PRUEBA, () =>
        repositorio.buscarPorId(UniqueEntityId.desde(vieja!.conexionId)),
      );
      expect(conexion?.secreto).toBe('clave-vieja-del-comercio');
    });
  });
});
