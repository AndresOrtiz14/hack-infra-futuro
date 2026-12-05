/**
 * Las recargas y los clientes contra Postgres de verdad, lo que se agregó el
 * 19-10-2026 junto con el salón (que salió de HiGestio el mismo mes): la
 * recarga que se anula con clave y se rinde a la compañía, y el alta del
 * cliente que guarda sus datos de factura en el mismo paso.
 *
 * Las reglas están probadas sin base en sus specs; acá se prueba que lo nuevo
 * se GUARDA y se LEE bien.
 */
import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import request from 'supertest';
import { VigenciaDelPlanCache } from '@modules/tenancy/infrastructure/nest/vigencia-del-plan.cache';
import {
  AppDePruebas,
  ClienteDePruebas,
  cerrarApp,
  crearAppDePruebas,
  limpiarTablas,
  sembrarConfiguracionDePruebas,
  tokenDeUsuarioCon,
} from './utils/app-de-pruebas';
import { SUCURSAL_ID_PRUEBA, TENANT_ID_PRUEBA, USUARIO_ID_PRUEBA } from './utils/variables-de-entorno';
import { BcryptHashService } from '@modules/identidad/infrastructure/nest/bcrypt-hash.service';

/**
 * Lo que se lee de las respuestas. Supertest las da como `any`; acá se dice qué
 * se espera leer, para que el linter no marque cada acceso.
 */
interface Cuerpo {
  id: string;
  saldo: number;
  code?: string;
}

function uno(respuesta: { body: unknown }): Cuerpo {
  return respuesta.body as Cuerpo;
}

function lista(respuesta: { body: unknown }): Cuerpo[] {
  return respuesta.body as Cuerpo[];
}

describe('Recargas y clientes (19-10) — E2E HTTP', () => {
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
    // El tester es admin: se le pone una clave real para lo que la pide.
    const hash = await app.get(BcryptHashService).hashear('clave-e2e');
    await app
      .get(DataSource)
      .query(`UPDATE identidad_usuarios SET password_hash = $1 WHERE id = $2`, [
        hash,
        USUARIO_ID_PRUEBA,
      ]);
  });

  afterAll(async () => {
    await cerrarApp(app);
  });

  async function caja(): Promise<string> {
    const r = await http.post('/cuentas').send({ nombre: 'Caja', tipo: 'caja', saldoInicial: 0 });
    expect(r.status).toBe(201);
    return uno(r).id;
  }

  /** Una persona que no es administradora, con esos permisos. */
  async function como(modulos: string[]) {
    const token = await tokenDeUsuarioCon(app, entorno.tenantId, { esAdmin: false, modulos });
    const servidor = app.getHttpServer() as Parameters<typeof request>[0];
    const con = (r: request.Test) =>
      r.set('X-Tenant', entorno.tenantId).set('X-Sucursal', SUCURSAL_ID_PRUEBA).set('Authorization', `Bearer ${token}`);
    return {
      get: (url: string) => con(request(servidor).get(url)),
      post: (url: string, body: Record<string, unknown>) => con(request(servidor).post(url)).send(body),
    };
  }

  /**
   * ANOTAR RECARGAS ES DE VENDER (#36 de la lista del 29-11). El perfil de la
   * cajera trae Vender y no Recargas, y dárselo le entregaba también crear
   * servicios y pagarle a la compañía.
   */
  describe('la cajera anota recargas con el permiso de Vender', () => {
    it('ve los servicios y anota la recarga, pero no crea servicios ni le paga a la compañía', async () => {
      const cuentaId = await caja();
      const servicio = uno(await http.post('/servicios-terceros').send({ nombre: 'Recarga Entel', tipoComision: 'porcentaje', valor: 5 }));
      const cajera = await como(['ventas', 'tesoreria', 'clientes']);

      expect(lista(await cajera.get('/servicios-terceros')).map((s) => s.id)).toEqual([servicio.id]);
      const anotada = await cajera.post(`/servicios-terceros/${servicio.id}/operaciones`, { recibido: 5000, cuentaId, medioPago: 'efectivo' });
      expect(anotada.status).toBe(201);

      expect((await cajera.post('/servicios-terceros', { nombre: 'Bip!', tipoComision: 'fijo', valor: 100 })).status).toBe(403);
      expect((await cajera.post(`/servicios-terceros/${servicio.id}/pagos`, { monto: 1000, cuentaId })).status).toBe(403);
      expect((await cajera.get('/servicios-terceros/saldos')).status).toBe(403);
    });

    it('la comisión que manda la cajera no cuenta: se usa la del servicio; quien tiene Recargas sí la pone (hallazgo 2.3 del 01-12)', async () => {
      const cuentaId = await caja();
      const servicio = uno(await http.post('/servicios-terceros').send({ nombre: 'Recarga Entel', tipoComision: 'porcentaje', valor: 5 }));
      const cajera = await como(['ventas', 'tesoreria', 'clientes']);

      const deLaCajera = await cajera.post(`/servicios-terceros/${servicio.id}/operaciones`, {
        recibido: 10000,
        comision: 10000,
        cuentaId,
        medioPago: 'efectivo',
      });
      expect(deLaCajera.status).toBe(201);
      expect(deLaCajera.body).toMatchObject({ comision: 500, aRendir: 9500 });

      const deRecargas = await como(['servicios_terceros', 'tesoreria']);
      const conPermiso = await deRecargas.post(`/servicios-terceros/${servicio.id}/operaciones`, {
        recibido: 10000,
        comision: 300,
        cuentaId,
        medioPago: 'efectivo',
      });
      expect(conPermiso.status).toBe(201);
      expect(conPermiso.body).toMatchObject({ comision: 300, aRendir: 9700 });
    });

    it('con Recargas apagado en el negocio, la cajera no anota nada', async () => {
      const cuentaId = await caja();
      const servicio = uno(await http.post('/servicios-terceros').send({ nombre: 'Recarga Entel', tipoComision: 'porcentaje', valor: 5 }));
      const ds = app.get(DataSource);
      await sembrarConfiguracionDePruebas(ds);
      await ds.query(
        `INSERT INTO tenancy_tenants (id, nombre, subdominio, rubro, plan, estado)
         VALUES ($1, 'Almacén de pruebas', 'recargas-pruebas', 'generico', 'pyme', 'activo')
         ON CONFLICT (id) DO UPDATE SET plan = 'pyme'`,
        [TENANT_ID_PRUEBA],
      );
      await ds.query(`UPDATE tenancy_configuraciones SET jsonb_modulos_activos = $2::jsonb WHERE tenant_id = $1`, [
        TENANT_ID_PRUEBA,
        JSON.stringify(['dashboard', 'ventas', 'clientes', 'inventario', 'tesoreria', 'config']),
      ]);
      app.get(VigenciaDelPlanCache).olvidarTodo();
      const cajera = await como(['ventas', 'tesoreria']);

      const servicios = await cajera.get('/servicios-terceros');
      const anotar = await cajera.post(`/servicios-terceros/${servicio.id}/operaciones`, { recibido: 5000, cuentaId, medioPago: 'efectivo' });

      expect((servicios.body as { code: string }).code).toBe('MODULO_APAGADO');
      expect((anotar.body as { code: string }).code).toBe('MODULO_APAGADO');
    });
  });

  describe('recargas y cuentas', () => {
    it('Caja #12: reenviar con la misma clave una recarga anulada no la revive', async () => {
      const cuentaId = await caja();
      const servicio = await http
        .post('/servicios-terceros')
        .send({ nombre: 'Recarga Entel', tipoComision: 'porcentaje', valor: 5 });
      const recarga = { recibido: 10000, cuentaId, medioPago: 'efectivo', claveIdempotencia: 'recarga-1' };
      const anotada = await http.post(`/servicios-terceros/${uno(servicio).id}/operaciones`).send(recarga);
      expect(anotada.status).toBe(201);
      const anulada = await http
        .post(`/servicios-terceros/operaciones/${uno(anotada).id}/anulacion`)
        .send({ motivo: 'no se hizo', clave: 'clave-e2e' });
      expect(anulada.status).toBe(201);

      const reenviada = await http.post(`/servicios-terceros/${uno(servicio).id}/operaciones`).send(recarga);

      expect(reenviada.status).toBe(409);
      expect(uno(await http.get(`/cuentas/${cuentaId}`)).saldo).toBe(0);
      expect(lista(await http.get('/servicios-terceros/saldos'))).toEqual([]);
    });

    it('P9: "le pagué" por más de lo que se debe pide la clave de un administrador y queda en la bitácora', async () => {
      const cuentaId = await caja();
      const servicio = await http
        .post('/servicios-terceros')
        .send({ nombre: 'Recarga Entel', tipoComision: 'porcentaje', valor: 5 });
      await http
        .post(`/servicios-terceros/${uno(servicio).id}/operaciones`)
        .send({ recibido: 10000, cuentaId, medioPago: 'efectivo' });
      // Se le deben $9.500 a Entel.
      const deMas = { monto: 60000, cuentaId, medioPago: 'efectivo' };

      const sinClave = await http.post(`/servicios-terceros/${uno(servicio).id}/pagos`).send(deMas);
      expect(sinClave.status).toBe(409);
      expect(uno(sinClave).code).toBe('PAGO_A_COMPANIA_PIDE_CLAVE');
      const claveMala = await http.post(`/servicios-terceros/${uno(servicio).id}/pagos`).send({ ...deMas, clave: 'otra' });
      expect(uno(claveMala).code).toBe('CLAVE_INCORRECTA');
      expect(uno(await http.get(`/cuentas/${cuentaId}`)).saldo).toBe(10000);

      const conClave = await http
        .post(`/servicios-terceros/${uno(servicio).id}/pagos`)
        .send({ ...deMas, clave: 'clave-e2e', motivo: 'Le pagué por adelantado' });
      expect(conClave.status).toBe(201);
      const bitacora = await app
        .get(DataSource)
        .query<Array<{ detalle: string }>>(`SELECT detalle FROM identidad_auditoria WHERE que = 'servicios.pago-a-compania'`);
      expect(bitacora.map((fila) => fila.detalle)).toEqual([
        'Le pagó $60.000 a Recarga Entel, más de lo que se le debía (clave de administrador: Le pagué por adelantado)',
      ]);
    });

    it('se anula con clave (la plata sale), se ve lo que se debe y "le pagué" lo baja', async () => {
      const cuentaId = await caja();
      const servicio = await http
        .post('/servicios-terceros')
        .send({ nombre: 'Recarga Entel', tipoComision: 'porcentaje', valor: 5 });
      const buena = await http
        .post(`/servicios-terceros/${uno(servicio).id}/operaciones`)
        .send({ recibido: 10000, cuentaId, medioPago: 'efectivo' });
      const mala = await http
        .post(`/servicios-terceros/${uno(servicio).id}/operaciones`)
        .send({ recibido: 100000, cuentaId, medioPago: 'efectivo' });
      expect(buena.status).toBe(201);

      const claveMala = await http
        .post(`/servicios-terceros/operaciones/${uno(mala).id}/anulacion`)
        .send({ motivo: 'era de 10.000', clave: 'otra' });
      expect(claveMala.status).toBe(409);
      const anulada = await http
        .post(`/servicios-terceros/operaciones/${uno(mala).id}/anulacion`)
        .send({ motivo: 'era de 10.000', clave: 'clave-e2e' });
      expect(anulada.status).toBe(201);
      expect(uno(await http.get(`/cuentas/${cuentaId}`)).saldo).toBe(10000);

      const saldos = await http.get('/servicios-terceros/saldos');
      expect(saldos.body).toEqual([
        {
          servicioId: uno(servicio).id,
          nombre: 'Recarga Entel',
          aRendir: 9500,
          rendido: 0,
          saldo: 9500,
        },
      ]);

      const pago = { monto: 9500, cuentaId, claveIdempotencia: 'pago-1' };
      expect(
        (await http.post(`/servicios-terceros/${uno(servicio).id}/pagos`).send(pago)).status,
      ).toBe(201);
      expect(
        (await http.post(`/servicios-terceros/${uno(servicio).id}/pagos`).send(pago)).status,
      ).toBe(201);
      expect(lista(await http.get('/servicios-terceros/saldos'))[0]).toMatchObject({
        rendido: 9500,
        saldo: 0,
      });
      expect(uno(await http.get(`/cuentas/${cuentaId}`)).saldo).toBe(500);

      expect(
        (
          await http
            .patch(`/servicios-terceros/${uno(servicio).id}`)
            .send({ tipoComision: 'fijo', valor: 200 })
        ).status,
      ).toBe(200);
      const servicios = await http.get('/servicios-terceros');
      expect(lista(servicios)[0]).toMatchObject({ tipoComision: 'fijo', valor: 200, activo: true });
    });
  });

  describe('clientes', () => {
    it('el alta guarda los datos de factura en el mismo paso', async () => {
      const r = await http.post('/clientes').send({
        nombre: 'Los Andes',
        rut: '76.123.456-0',
        razonSocial: 'Comercial Los Andes SpA',
        giro: 'Oficina',
        direccion: 'Av. Providencia 1234',
        comuna: 'Providencia',
      });
      expect(r.status).toBe(201);
      const fiscales = await http.get(`/clientes/${uno(r).id}/datos-fiscales`);
      expect(fiscales.body).toMatchObject({
        razonSocial: 'Comercial Los Andes SpA',
        giro: 'Oficina',
        comuna: 'Providencia',
      });
    });
  });
});
