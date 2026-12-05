/**
 * CON FIADO APAGADO NO SE FÍA, Y LA LIBRETA ES DE FIADO (#79 de la lista del
 * 29-11-2026).
 *
 * Apagar Fiado solo escondía el botón: el servidor seguía aceptando ventas a
 * crédito, y la API de la libreta (rebajar, anular pagos, cargar deudas) se
 * abría también con el permiso de Caja. Se recorre por HTTP, contra Postgres
 * real, con el plan y los módulos del negocio puestos en la base.
 */
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { VigenciaDelPlanCache } from '@modules/tenancy/infrastructure/nest/vigencia-del-plan.cache';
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
import { SUCURSAL_ID_PRUEBA, TENANT_ID_PRUEBA } from './utils/variables-de-entorno';

const SIN_FIADO = ['dashboard', 'ventas', 'clientes', 'inventario', 'tesoreria', 'config'];
const CON_FIADO = [...SIN_FIADO, 'cuenta_corriente'];

describe('Fiado apagado — E2E HTTP', () => {
  let app: INestApplication;
  let http: ClienteDePruebas;
  let entorno: AppDePruebas;
  let ds: DataSource;

  beforeAll(async () => {
    entorno = await crearAppDePruebas();
    app = entorno.app;
    http = entorno.http;
    ds = app.get(DataSource);
  });

  beforeEach(async () => {
    await limpiarTablas(app);
    await sembrarConfiguracionDePruebas(ds);
    await conClaveDeAdminE2E(app);
  });

  afterAll(async () => {
    await cerrarApp(app);
  });

  /** El negocio de las pruebas, con lo que tiene encendido. */
  async function negocio(encendidos: string[]): Promise<void> {
    await ds.query(
      `INSERT INTO tenancy_tenants (id, nombre, subdominio, rubro, plan, estado)
       VALUES ($1, 'Almacén de Pruebas', 'fiado-pruebas', 'generico', 'inicio', 'activo')
       ON CONFLICT (id) DO NOTHING`,
      [TENANT_ID_PRUEBA],
    );
    await ds.query(`UPDATE tenancy_configuraciones SET jsonb_modulos_activos = $2::jsonb WHERE tenant_id = $1`, [
      TENANT_ID_PRUEBA,
      JSON.stringify(encendidos),
    ]);
    app.get(VigenciaDelPlanCache).olvidarTodo();
  }

  /** Una persona REAL con esos módulos y nada más. */
  async function como(modulos: string[]) {
    const token = await tokenDeUsuarioCon(app, TENANT_ID_PRUEBA, { esAdmin: false, modulos });
    const con = (pedido: request.Test) =>
      pedido.set('X-Tenant', TENANT_ID_PRUEBA).set('X-Sucursal', SUCURSAL_ID_PRUEBA).set('Authorization', `Bearer ${token}`);
    const servidor = () => app.getHttpServer() as Parameters<typeof request>[0];
    return {
      get: (url: string) => con(request(servidor()).get(url)),
      post: (url: string, body: Record<string, unknown>) => con(request(servidor()).post(url)).send(body),
    };
  }

  async function vecina(): Promise<string> {
    const cliente = await http.post('/clientes').send({ nombre: 'Vecina del 3' });
    expect(cliente.status).toBe(201);
    return (cliente.body as { id: string }).id;
  }

  async function emitir(clienteId: string, formaPago: string) {
    const borrador = await http.post('/ventas').send({
      tipoDocumento: 'ticket',
      clienteId,
      fecha: new Date().toISOString(),
      formaPago,
      lineas: [{ descripcion: 'Pan', cantidad: 1, precioUnitarioBruto: 2500, tasaIva: '0' }],
    });
    expect(borrador.status).toBe(201);
    return http.post(`/ventas/${(borrador.body as { id: string }).id}/emitir`);
  }

  it('con Fiado apagado, la venta a crédito se rechaza (también al administrador); al contado se vende igual', async () => {
    await negocio(SIN_FIADO);
    const clienteId = await vecina();

    const fiada = await emitir(clienteId, 'credito');
    expect([fiada.status, (fiada.body as { code: string }).code]).toEqual([409, 'FIADO_APAGADO']);
    expect((await emitir(clienteId, 'contado')).status).toBe(201);

    // Y la libreta tampoco se abre por la API.
    expect((await http.get('/cuentas-corrientes/deudores')).status).toBe(403);
  });

  it('con Fiado encendido se fía como siempre', async () => {
    await negocio(CON_FIADO);
    expect((await emitir(await vecina(), 'credito')).status).toBe(201);
  });

  it('el permiso de Caja solo ya no abre la libreta; el de Fiado la sigue cobrando', async () => {
    await negocio(CON_FIADO);
    const clienteId = await vecina();
    expect((await http.post(`/cuentas-corrientes/${clienteId}/cargos`).send({ clave: CLAVE_DE_ADMIN_E2E, monto: 8000 })).status).toBe(201);
    const caja = await http.post('/cuentas').send({ nombre: 'Caja', tipo: 'caja', saldoInicial: 0 });
    const cuentaId = (caja.body as { id: string }).id;
    // El pago va como lo manda la pantalla: con el medio y sin `cuentaId`. La
    // cuenta elegida a mano pide la clave de un administrador desde
    // `fix/el-pago-de-fiado-por-transferencia-pide-clave`; la cuenta del
    // efectivo la resuelve el servidor por el medio.
    expect((await http.put('/cuentas/destino-por-medio').send({ destinos: [{ medio: 'efectivo', cuentaId }] })).status).toBe(200);

    const conCaja = await como(['tesoreria', 'ventas']);
    expect((await conCaja.get('/cuentas-corrientes/deudores')).status).toBe(403);
    expect((await conCaja.post(`/cuentas-corrientes/${clienteId}/pagos`, { monto: 3000, medioPago: 'efectivo' })).status).toBe(403);

    const conFiado = await como(['cuenta_corriente', 'ventas']);
    expect((await conFiado.get('/cuentas-corrientes/deudores')).status).toBe(200);
    const pago = await conFiado.post(`/cuentas-corrientes/${clienteId}/pagos`, { monto: 3000, medioPago: 'efectivo' });
    expect([pago.status, (pago.body as { saldoDeudor: number }).saldoDeudor]).toEqual([201, 5000]);
  });
});
