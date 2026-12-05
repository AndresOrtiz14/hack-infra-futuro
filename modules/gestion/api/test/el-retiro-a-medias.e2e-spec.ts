/**
 * EL RETIRO DE UN ENCARGO QUE FALLA A MEDIAS (hallazgos H1 y H2 del 03-12-2026).
 *
 * Encargo de $30.000 con $10.000 de abono. Con Transferencia sin cuenta, antes
 * la boleta salía y el saldo fallaba; al cambiar a Efectivo, 409 "excede su
 * saldo pendiente" para siempre. Y anular después dejaba la boleta emitida sin
 * cobrar y devolvía el abono. Se recorre por HTTP contra Postgres real.
 */
import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import {
  AppDePruebas,
  ClienteDePruebas,
  cerrarApp,
  conClaveDeAdminE2E,
  crearAppDePruebas,
  limpiarTablas,
  sembrarConfiguracionDePruebas,
} from './utils/app-de-pruebas';
import { TENANT_ID_PRUEBA } from './utils/variables-de-entorno';

describe('El retiro de un encargo que falla a medias — E2E HTTP', () => {
  let app: INestApplication;
  let http: ClienteDePruebas;
  let entorno: AppDePruebas;
  let caja: string;

  beforeAll(async () => {
    entorno = await crearAppDePruebas();
    app = entorno.app;
    http = entorno.http;
  });

  beforeEach(async () => {
    await limpiarTablas(app);
    await sembrarConfiguracionDePruebas(app.get(DataSource));
    await conClaveDeAdminE2E(app);
    // Solo el efectivo tiene a dónde ir: la transferencia no tiene cuenta.
    caja = ((await http.post('/cuentas').send({ nombre: 'Caja', tipo: 'caja', saldoInicial: 0 })).body as { id: string }).id;
    const config = await http.put('/cuentas/destino-por-medio').send({ destinos: [{ medio: 'efectivo', cuentaId: caja }] });
    expect(config.status).toBe(200);
  });

  afterAll(async () => {
    await cerrarApp(app);
  });

  async function encargoDeTreintaMil(): Promise<string> {
    const cliente = await http.post('/clientes').send({ nombre: 'Consumidor final' });
    const respuesta = await http.post('/encargos').send({
      clienteId: (cliente.body as { id: string }).id,
      fechaRetiro: '2026-12-05',
      items: [{ descripcion: 'Torta de mil hojas', cantidad: 1, precioUnitario: 30000 }],
      senia: 10000,
      medioPago: 'efectivo',
    });
    expect(respuesta.status).toBe(201);
    return (respuesta.body as { id: string }).id;
  }

  async function ventas(): Promise<Array<{ estado: string; clave: string }>> {
    return app
      .get(DataSource)
      .query(`SELECT estado, clave_idempotencia AS clave FROM comprobantes_venta WHERE tenant_id = $1`, [TENANT_ID_PRUEBA]);
  }

  async function saldo(): Promise<number> {
    const cuentas = (await http.get('/cuentas')).body as Array<{ id: string; saldo: number }>;
    return cuentas.find((c) => c.id === caja)?.saldo ?? 0;
  }

  it('con Transferencia sin cuenta no sale ninguna boleta, y con Efectivo se entrega', async () => {
    const id = await encargoDeTreintaMil();

    const sinCuenta = await http.patch(`/encargos/${id}/retirar`).send({ tipoDocumento: 'boleta', medioPago: 'transferencia' });
    expect(sinCuenta.status).toBeGreaterThanOrEqual(400);
    expect(await ventas()).toEqual([]);

    const conEfectivo = await http.patch(`/encargos/${id}/retirar`).send({ tipoDocumento: 'boleta', medioPago: 'efectivo' });
    expect([conEfectivo.status, (conEfectivo.body as { cobrado: number }).cobrado]).toEqual([200, 20000]);
    expect(await saldo()).toBe(30000);
  });

  it('con una cuenta elegida que no existe, o desactivada, no sale ninguna boleta (flujos del 02-12)', async () => {
    const id = await encargoDeTreintaMil();

    const noExiste = await http
      .patch(`/encargos/${id}/retirar`)
      .send({ tipoDocumento: 'boleta', medioPago: 'efectivo', cuentaId: '00000000-0000-4000-8000-000000000000' });
    expect([noExiste.status, (noExiste.body as { code: string }).code]).toEqual([404, 'CUENTA_NO_ENCONTRADA']);
    expect(await ventas()).toEqual([]);

    const banco = ((await http.post('/cuentas').send({ nombre: 'Banco viejo', tipo: 'banco', saldoInicial: 0 })).body as { id: string }).id;
    await app.get(DataSource).query(`UPDATE tesoreria_cajas SET activa = false WHERE id = $1`, [banco]);
    const apagada = await http
      .patch(`/encargos/${id}/retirar`)
      .send({ tipoDocumento: 'boleta', medioPago: 'transferencia', cuentaId: banco });
    expect([apagada.status, (apagada.body as { code: string }).code]).toEqual([409, 'CUENTA_INACTIVA']);
    expect(await ventas()).toEqual([]);

    const conCaja = await http.patch(`/encargos/${id}/retirar`).send({ tipoDocumento: 'boleta', medioPago: 'efectivo', cuentaId: caja });
    expect([conCaja.status, (conCaja.body as { cobrado: number }).cobrado]).toEqual([200, 20000]);
    expect(await saldo()).toBe(30000);
  });

  it('si la boleta del retiro ya salió, anular responde 409 y no devuelve el abono', async () => {
    const id = await encargoDeTreintaMil();
    // Un retiro que alcanzó a emitir y se cortó antes de cobrar: la venta con la clave del retiro.
    const [delEncargo] = (await http.get('/encargos')).body as Array<{ clienteId: string }>;
    const venta = await http.post('/ventas').send({
      tipoDocumento: 'boleta',
      clienteId: delEncargo.clienteId,
      fecha: new Date().toISOString(),
      formaPago: 'contado',
      claveIdempotencia: `encargo:${id}`,
      lineas: [{ descripcion: 'Torta de mil hojas', cantidad: 1, precioUnitarioBruto: 30000, tasaIva: '19' }],
    });
    expect(venta.status).toBe(201);
    expect((await http.post(`/ventas/${(venta.body as { id: string }).id}/emitir`)).status).toBe(201);

    const anular = await http.patch(`/encargos/${id}/anular`).send({ devolverAbono: true });
    expect([anular.status, (anular.body as { code: string }).code]).toEqual([409, 'ENCARGO_CON_BOLETA_EMITIDA']);
    expect(await saldo()).toBe(10000);

    // Terminar la entrega sí se puede: cobra el saldo contra esa misma boleta.
    const entrega = await http.patch(`/encargos/${id}/retirar`).send({ tipoDocumento: 'boleta', medioPago: 'efectivo' });
    expect([entrega.status, (entrega.body as { ventaId: string }).ventaId]).toEqual([200, (venta.body as { id: string }).id]);
    expect(await saldo()).toBe(30000);
  });

  // H3 del 03-12-2026: la clave del retiro avanza.
  it('con factura a un cliente sin RUT no sale; al cambiar a boleta, sale la boleta', async () => {
    const id = await encargoDeTreintaMil();

    const conFactura = await http.patch(`/encargos/${id}/retirar`).send({ tipoDocumento: 'factura', medioPago: 'efectivo' });
    expect(conFactura.status).toBe(409);

    const conBoleta = await http.patch(`/encargos/${id}/retirar`).send({ tipoDocumento: 'boleta', medioPago: 'efectivo' });
    expect(conBoleta.status).toBe(200);
    const filas: Array<{ tipo: string; estado: string; clave: string }> = await app
      .get(DataSource)
      .query(
        `SELECT tipo_documento AS tipo, estado, clave_idempotencia AS clave FROM comprobantes_venta WHERE tenant_id = $1 ORDER BY clave`,
        [TENANT_ID_PRUEBA],
      );
    expect(filas).toEqual([
      { tipo: 'factura', estado: 'anulada', clave: `encargo:${id}` },
      { tipo: 'boleta', estado: 'emitida', clave: `encargo:${id}:1` },
    ]);
    expect(await saldo()).toBe(30000);
  });

  it('corregido después de un intento fallido, dice y cobra lo corregido', async () => {
    const id = await encargoDeTreintaMil();
    expect((await http.patch(`/encargos/${id}/retirar`).send({ tipoDocumento: 'factura', medioPago: 'efectivo' })).status).toBe(409);
    const corregido = await http.patch(`/encargos/${id}`).send({
      items: [
        { descripcion: 'Torta de mil hojas', cantidad: 1, precioUnitario: 30000 },
        { descripcion: 'Kuchen', cantidad: 1, precioUnitario: 20000 },
      ],
    });
    expect(corregido.status).toBe(200);

    const antes = await http.get(`/encargos/${id}/saldo-del-retiro?tipoDocumento=boleta`);
    expect(antes.body).toEqual({ total: 50000, abono: 10000, saldo: 40000, sobrante: 0 });
    const entrega = await http.patch(`/encargos/${id}/retirar`).send({ tipoDocumento: 'boleta', medioPago: 'efectivo' });
    expect([entrega.status, (entrega.body as { cobrado: number }).cobrado]).toEqual([200, 40000]);
    expect(await saldo()).toBe(50000);
  });
});
