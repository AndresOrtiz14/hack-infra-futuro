/**
 * VENDER SIN BOLETA PIDE LA CLAVE DE UN ADMINISTRADOR SI EL NEGOCIO EMITE CON
 * EL SII (28-11-2026, F7).
 *
 * "Interno" se elegía con un toque en Vender y el servidor lo aceptaba de
 * cualquiera. En un negocio que emite con HiGestio eso es una venta sin
 * boleta. Se recorre por HTTP contra Postgres real: sin autorización no se
 * abre, con la del administrador sí y una sola vez, queda en la bitácora, y el
 * negocio que no emite sigue como siempre.
 */
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DataSource } from 'typeorm';
import {
  AppDePruebas,
  CLAVE_DE_ADMIN_E2E,
  ClienteDePruebas,
  cerrarApp,
  conClaveDeAdminE2E,
  crearAppDePruebas,
  limpiarTablas,
  sembrarConfiguracionDePruebas,
  tokenDeUsuarioCon,
} from './utils/app-de-pruebas';
import { SUCURSAL_ID_PRUEBA, TENANT_ID_PRUEBA, USUARIO_ID_PRUEBA } from './utils/variables-de-entorno';
import { VigenciaDelPlanCache } from '@modules/tenancy/infrastructure/nest/vigencia-del-plan.cache';

describe('Vender sin boleta — E2E HTTP', () => {
  let app: INestApplication;
  /** Un cajero: el administrador conectado ya no escribe su propia clave (H11 del 03-12-2026). */
  let http: ClienteDePruebas;
  /** La sesión del administrador (el usuario de pruebas de siempre). */
  let admin: ClienteDePruebas;
  let entorno: AppDePruebas;

  beforeAll(async () => {
    entorno = await crearAppDePruebas();
    app = entorno.app;
    admin = entorno.http;
  });

  beforeEach(async () => {
    await limpiarTablas(app);
    // El negocio de pruebas emite con el SII (módulo `fiscal`).
    await sembrarConfiguracionDePruebas(app.get(DataSource));
    await conClaveDeAdminE2E(app);
    await app.get(DataSource).query(`UPDATE identidad_usuarios SET nombre = 'Ana Jefa' WHERE id = $1`, [USUARIO_ID_PRUEBA]);
    const token = await tokenDeUsuarioCon(app, TENANT_ID_PRUEBA, { modulos: ['ventas', 'encargos', 'clientes'] });
    const agente = request(app.getHttpServer() as Parameters<typeof request>[0]);
    const con = (req: request.Test) =>
      req.set('X-Tenant', TENANT_ID_PRUEBA).set('X-Sucursal', SUCURSAL_ID_PRUEBA).set('Authorization', `Bearer ${token}`);
    http = {
      get: (url) => con(agente.get(url)),
      post: (url) => con(agente.post(url)),
      patch: (url) => con(agente.patch(url)),
      put: (url) => con(agente.put(url)),
      delete: (url) => con(agente.delete(url)),
    };
  });

  afterAll(async () => {
    await app.get(DataSource).query(`UPDATE identidad_usuarios SET nombre = 'Usuario de pruebas' WHERE id = $1`, [USUARIO_ID_PRUEBA]);
    await cerrarApp(app);
  });

  async function cliente(): Promise<string> {
    const respuesta = await http.post('/clientes').send({ nombre: 'Consumidor final' });
    expect(respuesta.status).toBe(201);
    return (respuesta.body as { id: string }).id;
  }

  const venta = async (tipoDocumento: string, extra: Record<string, unknown> = {}) =>
    http.post('/ventas').send({
      tipoDocumento,
      clienteId: await cliente(),
      fecha: new Date().toISOString(),
      formaPago: 'contado',
      lineas: [{ descripcion: 'Mercadería', cantidad: 1, precioUnitarioBruto: 3290, tasaIva: '19' }],
      ...extra,
    });

  async function autorizar(clave: string) {
    return http.post('/mostrador/autorizar-interno').send({ clave });
  }

  it('sin la clave de un administrador, la venta interna no se abre; la boleta sí', async () => {
    const sinAutorizar = await venta('ticket');
    expect([sinAutorizar.status, (sinAutorizar.body as { code: string }).code]).toEqual([409, 'INTERNO_SIN_AUTORIZAR']);
    expect((await venta('boleta')).status).toBe(201);
  });

  it('con la clave buena se abre, una sola vez, el reintento del mismo cobro pasa y queda en la bitácora', async () => {
    expect((await autorizar('no-es')).status).toBe(409);

    const autorizada = await autorizar(CLAVE_DE_ADMIN_E2E);
    expect(autorizada.status).toBe(200);
    const autorizacionInternoId = (autorizada.body as { autorizacionId: string }).autorizacionId;

    const primera = await venta('ticket', { autorizacionInternoId, claveIdempotencia: 'pos-1' });
    expect(primera.status).toBe(201);
    // La respuesta se perdió y el mostrador reintenta con la misma clave: la misma venta.
    const reintento = await venta('ticket', { autorizacionInternoId, claveIdempotencia: 'pos-1' });
    expect([reintento.status, (reintento.body as { id: string }).id]).toEqual([201, (primera.body as { id: string }).id]);
    // Otra venta con la misma autorización, no.
    const otra = await venta('ticket', { autorizacionInternoId, claveIdempotencia: 'pos-2' });
    expect([otra.status, (otra.body as { code: string }).code]).toEqual([409, 'INTERNO_SIN_AUTORIZAR']);

    const bitacora: Array<{ que: string; detalle: string }> = await app
      .get(DataSource)
      .query(`SELECT que, detalle FROM identidad_auditoria WHERE que = 'mostrador.interno-autorizado'`);
    expect(bitacora).toEqual([
      { que: 'mostrador.interno-autorizado', detalle: 'Ana Jefa autorizó con su clave vender sin boleta (comprobante interno)' },
    ]);
  });

  // Flujos del 02-12-2026: la fila decía "Autorizó vender sin boleta" a nombre
  // de la cajera, sin decir qué administrador escribió la clave.
  it('la bitácora de la autorización nombra al administrador que escribió la clave; la fila es de la cajera', async () => {
    const autorizada = await autorizar(CLAVE_DE_ADMIN_E2E);
    expect(autorizada.status).toBe(200);
    const descuento = await http
      .post('/mostrador/autorizar-descuento')
      .send({ clave: CLAVE_DE_ADMIN_E2E, porcentaje: 50, monto: 1000, sobre: 'Pan' });
    expect(descuento.status).toBe(200);

    const filas: Array<{ que: string; usuario_id: string; detalle: string }> = await app
      .get(DataSource)
      .query(
        `SELECT que, usuario_id, detalle FROM identidad_auditoria
          WHERE que IN ('mostrador.interno-autorizado', 'mostrador.descuento-autorizado') ORDER BY que`,
      );
    expect(filas.map((f) => [f.que, f.detalle])).toEqual([
      ['mostrador.descuento-autorizado', 'Ana Jefa autorizó con su clave un descuento de $1.000 (50%) sobre Pan'],
      ['mostrador.interno-autorizado', 'Ana Jefa autorizó con su clave vender sin boleta (comprobante interno)'],
    ]);
    expect(filas.every((f) => f.usuario_id !== USUARIO_ID_PRUEBA)).toBe(true);
    const [delDescuento]: Array<{ usuario_id: string }> = await app
      .get(DataSource)
      .query(`SELECT usuario_id FROM ventas_autorizaciones_descuento WHERE id = $1`, [
        (descuento.body as { autorizacionId: string }).autorizacionId,
      ]);
    expect(delDescuento.usuario_id).toBe(USUARIO_ID_PRUEBA);
  });

  it('una autorización de descuento no sirve para vender sin boleta', async () => {
    const descuento = await http
      .post('/mostrador/autorizar-descuento')
      .send({ clave: CLAVE_DE_ADMIN_E2E, porcentaje: 50, monto: 1000, sobre: 'Pan' });
    expect(descuento.status).toBe(200);

    const conLaDelDescuento = await venta('ticket', {
      autorizacionInternoId: (descuento.body as { autorizacionId: string }).autorizacionId,
    });
    expect(conLaDelDescuento.status).toBe(409);
  });

  it('el negocio que no emite con el SII vende interno como siempre, sin clave', async () => {
    await app.get(DataSource).query(`DELETE FROM tenancy_configuraciones WHERE tenant_id = $1`, [TENANT_ID_PRUEBA]);
    app.get(VigenciaDelPlanCache, { strict: false }).olvidarTodo();

    expect((await venta('ticket')).status).toBe(201);
  });

  // Hallazgo E de la revisión del 30-11.
  it('pasada la media hora, el reintento de una venta interna que ya entró devuelve esa venta', async () => {
    const autorizada = await autorizar(CLAVE_DE_ADMIN_E2E);
    const autorizacionInternoId = (autorizada.body as { autorizacionId: string }).autorizacionId;
    const primera = await venta('ticket', { autorizacionInternoId, claveIdempotencia: 'pos-1' });
    expect(primera.status).toBe(201);
    await app
      .get(DataSource)
      .query(`UPDATE ventas_autorizaciones_descuento SET creada_en = now() - interval '31 minutes' WHERE id = $1`, [
        autorizacionInternoId,
      ]);

    const reintento = await venta('ticket', { autorizacionInternoId, claveIdempotencia: 'pos-1' });
    expect([reintento.status, (reintento.body as { id: string }).id]).toEqual([201, (primera.body as { id: string }).id]);
  });

  // H11 del 03-12-2026: como en la venta sin costo.
  it('el administrador conectado vende interno sin escribir su clave, y queda en la bitácora', async () => {
    const venta = await admin.post('/ventas').send({
      tipoDocumento: 'ticket',
      clienteId: await cliente(),
      fecha: new Date().toISOString(),
      formaPago: 'contado',
      lineas: [{ descripcion: 'Mercadería', cantidad: 1, precioUnitarioBruto: 3290, tasaIva: '19' }],
    });
    expect(venta.status).toBe(201);

    const bitacora: Array<{ usuario_id: string; objeto_id: string }> = await app
      .get(DataSource)
      .query(`SELECT usuario_id, objeto_id FROM identidad_auditoria WHERE que = 'venta.interno-del-administrador'`);
    expect(bitacora).toEqual([{ usuario_id: USUARIO_ID_PRUEBA, objeto_id: (venta.body as { id: string }).id }]);
  });

  // H10 del 03-12-2026: la autorización quedaba a nombre del cajero de la sesión.
  it('la autorización queda a nombre del administrador que escribió la clave, no del cajero', async () => {
    const autorizada = await autorizar(CLAVE_DE_ADMIN_E2E);
    const filas: Array<{ usuario_id: string }> = await app
      .get(DataSource)
      .query(`SELECT usuario_id FROM ventas_autorizaciones_descuento WHERE id = $1`, [
        (autorizada.body as { autorizacionId: string }).autorizacionId,
      ]);
    expect(filas).toEqual([{ usuario_id: USUARIO_ID_PRUEBA }]);
  });

  // Hallazgo D de la revisión del 30-11: retirar un encargo es vender.
  describe('retirar un encargo', () => {
    async function encargo(): Promise<string> {
      const respuesta = await http.post('/encargos').send({
        clienteId: await cliente(),
        fechaRetiro: new Date().toISOString().slice(0, 10),
        items: [{ descripcion: 'Torta de mil hojas', cantidad: 1, precioUnitario: 15000 }],
      });
      expect(respuesta.status).toBe(201);
      return (respuesta.body as { id: string }).id;
    }

    it('con comprobante interno, en un negocio que emite, pide la clave como Vender y no lo retira', async () => {
      const id = await encargo();

      const interno = await http.patch(`/encargos/${id}/retirar`).send({ tipoDocumento: 'ticket' });
      expect([interno.status, (interno.body as { code: string }).code]).toEqual([409, 'INTERNO_SIN_AUTORIZAR']);
      const ventas: Array<{ n: string }> = await app
        .get(DataSource)
        .query(`SELECT count(*) AS n FROM comprobantes_venta WHERE tenant_id = $1`, [TENANT_ID_PRUEBA]);
      expect(Number(ventas[0].n)).toBe(0);

      // Con boleta sale como siempre.
      const conBoleta = await http.patch(`/encargos/${id}/retirar`).send({ tipoDocumento: 'boleta' });
      expect(conBoleta.status).toBe(200);
    });

    // H8 del 03-12-2026: entregar sin boleta con la clave de un administrador.
    async function autorizacionInterno(): Promise<string> {
      const autorizada = await autorizar(CLAVE_DE_ADMIN_E2E);
      expect(autorizada.status).toBe(200);
      return (autorizada.body as { autorizacionId: string }).autorizacionId;
    }

    async function ventasDelEncargo(id: string): Promise<Array<{ tipo: string; estado: string }>> {
      return app
        .get(DataSource)
        .query(
          `SELECT tipo_documento AS tipo, estado FROM comprobantes_venta WHERE tenant_id = $1 AND clave_idempotencia LIKE $2 ORDER BY clave_idempotencia`,
          [TENANT_ID_PRUEBA, `encargo:${id}%`],
        );
    }

    it('con la autorización de un administrador responde 200 y sale un interno, y queda en la bitácora', async () => {
      const id = await encargo();
      const autorizacionInternoId = await autorizacionInterno();

      const retiro = await http.patch(`/encargos/${id}/retirar`).send({ tipoDocumento: 'ticket', autorizacionInternoId });

      expect(retiro.status).toBe(200);
      expect(retiro.body).toMatchObject({ documento: 'ticket', total: 15000, internoAutorizadoPor: USUARIO_ID_PRUEBA });
      expect(await ventasDelEncargo(id)).toEqual([{ tipo: 'ticket', estado: 'emitida' }]);
      const bitacora: Array<{ detalle: string; datos: Record<string, unknown> }> = await app
        .get(DataSource)
        .query(`SELECT detalle, datos FROM identidad_auditoria WHERE que = 'encargo.retirado' AND objeto_id = $1`, [id]);
      expect(bitacora).toHaveLength(1);
      expect(bitacora[0].detalle).toBe(
        'Entregó un encargo con comprobante interno por $15.000, sin boleta, con la clave de un administrador',
      );
      expect(bitacora[0].datos).toMatchObject({ documento: 'ticket', total: 15000, internoAutorizadoPor: USUARIO_ID_PRUEBA });
    });

    it('la misma autorización no sirve para otro encargo', async () => {
      const primero = await encargo();
      const segundo = await encargo();
      const autorizacionInternoId = await autorizacionInterno();
      expect((await http.patch(`/encargos/${primero}/retirar`).send({ tipoDocumento: 'ticket', autorizacionInternoId })).status).toBe(200);

      const otro = await http.patch(`/encargos/${segundo}/retirar`).send({ tipoDocumento: 'ticket', autorizacionInternoId });
      expect([otro.status, (otro.body as { code: string }).code]).toEqual([409, 'INTERNO_SIN_AUTORIZAR']);
    });

    it('una autorización de descuento no sirve para entregar sin boleta', async () => {
      const id = await encargo();
      const descuento = await http
        .post('/mostrador/autorizar-descuento')
        .send({ clave: CLAVE_DE_ADMIN_E2E, porcentaje: 50, monto: 1000, sobre: 'Pan' });
      expect(descuento.status).toBe(200);

      const retiro = await http.patch(`/encargos/${id}/retirar`).send({
        tipoDocumento: 'ticket',
        autorizacionInternoId: (descuento.body as { autorizacionId: string }).autorizacionId,
      });
      expect([retiro.status, (retiro.body as { code: string }).code]).toEqual([409, 'INTERNO_SIN_AUTORIZAR']);
    });

    it('pasada la media hora, el reintento de un retiro interno que ya salió responde 200', async () => {
      const id = await encargo();
      const autorizacionInternoId = await autorizacionInterno();
      const primero = await http.patch(`/encargos/${id}/retirar`).send({ tipoDocumento: 'ticket', autorizacionInternoId });
      expect(primero.status).toBe(200);
      await app
        .get(DataSource)
        .query(`UPDATE ventas_autorizaciones_descuento SET creada_en = now() - interval '31 minutes' WHERE id = $1`, [
          autorizacionInternoId,
        ]);

      const reintento = await http.patch(`/encargos/${id}/retirar`).send({ tipoDocumento: 'ticket', autorizacionInternoId });
      expect([reintento.status, (reintento.body as { ventaId: string }).ventaId]).toEqual([
        200,
        (primero.body as { ventaId: string }).ventaId,
      ]);
    });

    it('si un intento con boleta falla y después se pide interno con autorización, sale interno', async () => {
      // Una boleta sobre el umbral a consumidor final no se emite (pide receptor).
      const tomado = await http.post('/encargos').send({
        clienteId: await cliente(),
        fechaRetiro: new Date().toISOString().slice(0, 10),
        items: [{ descripcion: 'Torta de matrimonio', cantidad: 1, precioUnitario: 6_000_000 }],
      });
      expect(tomado.status).toBe(201);
      const id = (tomado.body as { id: string }).id;
      const conBoleta = await http.patch(`/encargos/${id}/retirar`).send({ tipoDocumento: 'boleta' });
      expect(conBoleta.status).toBe(409);

      // Sin autorización, el borrador de boleta ya no deja pasar el interno (H9).
      const sinAutorizar = await http.patch(`/encargos/${id}/retirar`).send({ tipoDocumento: 'ticket' });
      expect([sinAutorizar.status, (sinAutorizar.body as { code: string }).code]).toEqual([409, 'INTERNO_SIN_AUTORIZAR']);

      const autorizacionInternoId = await autorizacionInterno();
      const interno = await http.patch(`/encargos/${id}/retirar`).send({ tipoDocumento: 'ticket', autorizacionInternoId });
      expect([interno.status, (interno.body as { documento: string }).documento]).toEqual([200, 'ticket']);
      expect(await ventasDelEncargo(id)).toEqual([
        { tipo: 'boleta', estado: 'anulada' },
        { tipo: 'ticket', estado: 'emitida' },
      ]);
    });

    // H11 del 03-12-2026.
    it('el administrador conectado lo entrega sin boleta sin escribir su clave, y la bitácora lo dice', async () => {
      const id = await encargo();

      const retiro = await admin.patch(`/encargos/${id}/retirar`).send({ tipoDocumento: 'ticket' });

      expect(retiro.status).toBe(200);
      expect(retiro.body).toMatchObject({ documento: 'ticket', internoPorAdministrador: true });
      const bitacora: Array<{ detalle: string }> = await app
        .get(DataSource)
        .query(`SELECT detalle FROM identidad_auditoria WHERE que = 'encargo.retirado' AND objeto_id = $1`, [id]);
      expect(bitacora).toEqual([{ detalle: 'Entregó un encargo con comprobante interno por $15.000, sin boleta, siendo administrador' }]);
    });

    // H10 del 03-12-2026: tomar el encargo también queda.
    it('tomar el encargo queda en la bitácora', async () => {
      const id = await encargo();
      const bitacora: Array<{ que: string }> = await app
        .get(DataSource)
        .query(`SELECT que FROM identidad_auditoria WHERE objeto_id = $1`, [id]);
      expect(bitacora).toEqual([{ que: 'encargo.tomado' }]);
    });

    it('el negocio que no emite con el SII lo retira con interno, sin clave', async () => {
      await app.get(DataSource).query(`DELETE FROM tenancy_configuraciones WHERE tenant_id = $1`, [TENANT_ID_PRUEBA]);
      app.get(VigenciaDelPlanCache, { strict: false }).olvidarTodo();
      const id = await encargo();

      expect((await http.patch(`/encargos/${id}/retirar`).send({ tipoDocumento: 'ticket' })).status).toBe(200);
    });
  });
});
