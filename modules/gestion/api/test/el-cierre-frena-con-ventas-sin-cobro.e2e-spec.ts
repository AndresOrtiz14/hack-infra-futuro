/**
 * EL SERVIDOR NO CIERRA LA CAJA CON VENTAS DEL TURNO SIN COBRO (02-12-2026).
 *
 * La pantalla ya no dejaba cerrar con ellas (hallazgos K y 1.2), pero por la
 * API, o desde una pantalla vieja, se cerraba igual: si se cobraron, el dinero
 * está en el cajón y sobra; si alguien se lo llevó, el cierre cuadra y nadie se
 * entera. Ahora el cierre mira la misma bandeja (`/ventas-sin-cobro`) y frena
 * con 409 `HAY_VENTAS_SIN_COBRO`. Un administrador puede cerrar igual con
 * `cerrarConVentasSinCobro: true`, y queda en la bitácora.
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
  tokenDeUsuarioCon,
} from './utils/app-de-pruebas';
import { SUCURSAL_ID_PRUEBA } from './utils/variables-de-entorno';

interface Frenado {
  code: string;
  cantidad: number;
  pendiente: number;
  puedeCerrarIgual: boolean;
  message: string;
}

describe('El cierre de caja frena con ventas del turno sin cobro — E2E HTTP', () => {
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
    await conClaveDeAdminE2E(app);
  });

  afterAll(async () => {
    await cerrarApp(app);
  });

  /** Una cajera de verdad: Caja y Ventas, sin ser administradora. */
  async function cajera(): Promise<ClienteDePruebas> {
    const token = await tokenDeUsuarioCon(app, entorno.tenantId, { esAdmin: false, modulos: ['tesoreria', 'ventas'] });
    const agente = request(app.getHttpServer() as Parameters<typeof request>[0]);
    const con = (r: request.Test) =>
      r.set('X-Tenant', entorno.tenantId).set('X-Sucursal', SUCURSAL_ID_PRUEBA).set('Authorization', `Bearer ${token}`);
    return {
      get: (url) => con(agente.get(url)),
      post: (url) => con(agente.post(url)),
      patch: (url) => con(agente.patch(url)),
      put: (url) => con(agente.put(url)),
      delete: (url) => con(agente.delete(url)),
    };
  }

  async function prepararCaja(): Promise<string> {
    const cuenta = await http.post('/cuentas').send({ nombre: 'Caja', tipo: 'caja', saldoInicial: 0 });
    expect(cuenta.status).toBe(201);
    const caja = (cuenta.body as { id: string }).id;
    const destinos = await http.put('/cuentas/destino-por-medio').send({ destinos: [{ medio: 'efectivo', cuentaId: caja }] });
    expect(destinos.status).toBe(200);
    return caja;
  }

  async function abrirTurno(caja: string): Promise<string> {
    const abierta = await http.post('/cierre-caja').send({ cuentaId: caja });
    expect(abierta.status).toBe(201);
    return (abierta.body as { id: string }).id;
  }

  async function consumidor(): Promise<string> {
    const respuesta = await http.post('/clientes').send({ nombre: 'Consumidor final' });
    expect(respuesta.status).toBe(201);
    return (respuesta.body as { id: string }).id;
  }

  async function emitida(clienteId: string, total: number, extra: Record<string, unknown> = {}): Promise<string> {
    const borrador = await http.post('/ventas').send({
      tipoDocumento: 'ticket',
      clienteId,
      fecha: new Date().toISOString(),
      formaPago: 'contado',
      lineas: [{ descripcion: 'Mercadería', cantidad: 1, precioUnitarioBruto: total, tasaIva: '0' }],
      ...extra,
    });
    expect(borrador.status).toBe(201);
    const ventaId = (borrador.body as { id: string }).id;
    expect((await http.post(`/ventas/${ventaId}/emitir`)).status).toBe(201);
    return ventaId;
  }

  async function cobrar(clienteId: string, ventaId: string, monto: number): Promise<void> {
    const cobro = await http.post('/cobros').send({
      clienteId,
      fecha: new Date().toISOString(),
      medioPago: 'efectivo',
      imputaciones: [{ ventaId, monto, saldoPendiente: monto }],
    });
    expect(cobro.status).toBe(201);
  }

  async function estadoDelTurno(turno: string): Promise<string> {
    const filas: Array<{ estado: string }> = await app
      .get(DataSource)
      .query(`SELECT estado FROM tesoreria_cierres_caja WHERE id = $1`, [turno]);
    return filas[0].estado;
  }

  async function bitacora(que: string): Promise<Array<{ objetoId: string | null; detalle: string; datos: unknown }>> {
    const filas: Array<{ objeto_id: string | null; detalle: string; datos: unknown }> = await app
      .get(DataSource)
      .query(`SELECT objeto_id, detalle, datos FROM identidad_auditoria WHERE que = $1 ORDER BY occurred_on`, [que]);
    return filas.map((f) => ({ objetoId: f.objeto_id, detalle: f.detalle, datos: f.datos }));
  }

  it('la cajera no cierra con una venta del turno sin cobro: 409 con cuántas y por cuánto, y la marca no le sirve', async () => {
    const turno = await abrirTurno(await prepararCaja());
    await emitida(await consumidor(), 3290);
    const comoCajera = await cajera();

    const sinMarca = await comoCajera.patch(`/cierre-caja/${turno}/cerrar`).send({ contado: 0 });
    expect(sinMarca.status).toBe(409);
    expect(sinMarca.body).toMatchObject<Partial<Frenado>>({
      code: 'HAY_VENTAS_SIN_COBRO',
      cantidad: 1,
      pendiente: 3290,
      puedeCerrarIgual: false,
    });
    expect((sinMarca.body as Frenado).message).toContain('Cóbralas o anúlalas antes de cerrar la caja');

    const conMarca = await comoCajera
      .patch(`/cierre-caja/${turno}/cerrar`)
      .send({ contado: 0, cerrarConVentasSinCobro: true });
    expect([conMarca.status, (conMarca.body as Frenado).code]).toEqual([409, 'HAY_VENTAS_SIN_COBRO']);
    expect(await estadoDelTurno(turno)).toBe('abierto');
    expect(await bitacora('caja.cerrada-con-ventas-sin-cobro')).toEqual([]);
  });

  it('el administrador sin la marca también se frena; con la marca cierra y queda en la bitácora', async () => {
    const turno = await abrirTurno(await prepararCaja());
    const cliente = await consumidor();
    await emitida(cliente, 3290);
    await emitida(cliente, 1000);

    const sinMarca = await http.patch(`/cierre-caja/${turno}/cerrar`).send({ contado: 0 });
    expect(sinMarca.status).toBe(409);
    expect(sinMarca.body).toMatchObject({ code: 'HAY_VENTAS_SIN_COBRO', cantidad: 2, pendiente: 4290, puedeCerrarIgual: true });

    const conMarca = await http.patch(`/cierre-caja/${turno}/cerrar`).send({ contado: 0, cerrarConVentasSinCobro: true });
    expect(conMarca.status).toBe(200);
    expect((conMarca.body as { cerradaConVentasSinCobro: unknown }).cerradaConVentasSinCobro).toEqual({
      cantidad: 2,
      pendiente: 4290,
    });
    expect(await estadoDelTurno(turno)).toBe('cerrado');
    expect(await bitacora('caja.cerrada-con-ventas-sin-cobro')).toEqual([
      {
        objetoId: turno,
        detalle: 'Cerró la caja con 2 ventas del turno sin cobro, por $4.290',
        datos: { cantidad: 2, pendiente: 4290 },
      },
    ]);
  });

  it('sin ventas del turno pendientes cierra como siempre: la cobrada, el fiado, la dejada para anular y la de antes del turno no frenan', async () => {
    const caja = await prepararCaja();
    const cliente = await consumidor();
    // Vendida antes de abrir el turno: es de un turno anterior, no de este cajón.
    await emitida(cliente, 700);
    const turno = await abrirTurno(caja);
    const cobrada = await emitida(cliente, 1500);
    await cobrar(cliente, cobrada, 1500);
    await emitida(cliente, 9990, { formaPago: 'credito' });
    const paraAnular = await emitida(cliente, 2500);
    const constancia = await http
      .post(`/ventas-sin-cobro/${paraAnular}/anulacion`)
      .send({ clave: CLAVE_DE_ADMIN_E2E, motivo: 'Salió dos veces' });
    expect(constancia.status).toBe(200);

    const cerrado = await (await cajera()).patch(`/cierre-caja/${turno}/cerrar`).send({ contado: 1500 });
    expect(cerrado.status).toBe(200);
    expect(cerrado.body).not.toHaveProperty('cerradaConVentasSinCobro');
    expect(await estadoDelTurno(turno)).toBe('cerrado');
    expect(await bitacora('caja.cerrada-con-ventas-sin-cobro')).toEqual([]);
  });
});
