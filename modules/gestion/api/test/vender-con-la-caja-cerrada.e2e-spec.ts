/**
 * VENDER CON LA CAJA CERRADA SE PREGUNTA (auditoría del 03-11-2026).
 *
 * Con la caja cerrada, escanear y cobrar pasaba igual y esa plata quedaba
 * fuera del cuadre. Ahora abrir la venta al contado contesta 409 hasta que se
 * abra la caja o quien vende confirme. El negocio que nunca usó la caja, el
 * fiado y la factura de una guía siguen como siempre.
 */
import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import {
  AppDePruebas,
  ClienteDePruebas,
  cerrarApp,
  crearAppDePruebas,
  limpiarTablas,
  sembrarConfiguracionDePruebas,
} from './utils/app-de-pruebas';

describe('Vender con la caja cerrada — E2E HTTP', () => {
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
    await sembrarConfiguracionDePruebas(app.get(DataSource));
  });

  afterAll(async () => {
    await cerrarApp(app);
  });

  async function cliente(): Promise<string> {
    const respuesta = await http.post('/clientes').send({ nombre: 'Cliente de mostrador' });
    expect(respuesta.status).toBe(201);
    return (respuesta.body as { id: string }).id;
  }

  const venta = async (extra: Record<string, unknown> = {}) =>
    http.post('/ventas').send({
      tipoDocumento: 'boleta',
      clienteId: await cliente(),
      fecha: new Date().toISOString(),
      formaPago: 'contado',
      ...extra,
    });

  async function abrirYCerrarLaCaja(): Promise<void> {
    const cuenta = await http.post('/cuentas').send({ nombre: 'Caja', tipo: 'caja', saldoInicial: 20000 });
    expect(cuenta.status).toBe(201);
    const abierta = await http.post('/cierre-caja').send({ cuentaId: (cuenta.body as { id: string }).id });
    expect(abierta.status).toBe(201);
    const cerrada = await http.patch(`/cierre-caja/${(abierta.body as { id: string }).id}/cerrar`).send({ contado: 20000 });
    expect(cerrada.status).toBe(200);
  }

  it('el negocio que nunca abrió la caja vende como siempre, y Vender sabe que no usa la caja', async () => {
    expect((await venta()).status).toBe(201);
    expect((await http.get('/cierre-caja/hay-turno')).body).toEqual({ abierto: false, usaCaja: false });
  });

  it('con la caja cerrada, la venta al contado no se abre sin confirmar', async () => {
    await abrirYCerrarLaCaja();

    expect((await http.get('/cierre-caja/hay-turno')).body).toEqual({ abierto: false, usaCaja: true });
    const sinConfirmar = await venta();
    expect(sinConfirmar.status).toBe(409);
    expect((sinConfirmar.body as { code: string }).code).toBe('CAJA_CERRADA_AL_VENDER');

    expect((await venta({ conCajaCerrada: true })).status).toBe(201);
  });

  it('con la caja cerrada, el fiado no pregunta: no entra plata al cajón', async () => {
    await abrirYCerrarLaCaja();
    expect((await venta({ formaPago: 'credito' })).status).toBe(201);
  });
});
