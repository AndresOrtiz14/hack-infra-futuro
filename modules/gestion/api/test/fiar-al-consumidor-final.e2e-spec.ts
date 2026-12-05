/**
 * AL CONSUMIDOR FINAL NO SE LE FÍA, TAMPOCO POR LA API (#4 de la lista del
 * 29-11-2026).
 *
 * La pantalla no deja fiar sin cliente, pero el servidor aceptaba la venta a
 * crédito al cliente genérico: sin tope que la frene, la deuda quedaba en una
 * cuenta que Fiado esconde. Se recorre por HTTP, contra Postgres real.
 */
import { INestApplication } from '@nestjs/common';
import { AppDePruebas, ClienteDePruebas, cerrarApp, crearAppDePruebas, limpiarTablas } from './utils/app-de-pruebas';

describe('Fiar al Consumidor final — E2E HTTP', () => {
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

  async function venta(clienteId: string, formaPago: string): Promise<string> {
    const borrador = await http.post('/ventas').send({
      tipoDocumento: 'ticket',
      clienteId,
      fecha: new Date().toISOString(),
      formaPago,
      lineas: [{ descripcion: 'Mercadería', cantidad: 1, precioUnitarioBruto: 9990, tasaIva: '0' }],
    });
    expect(borrador.status).toBe(201);
    return (borrador.body as { id: string }).id;
  }

  it('la venta a crédito al Consumidor final se rechaza con "Para fiar, elige un cliente"; al contado y a un cliente, sigue igual', async () => {
    const consumidorFinal = (await http.post('/clientes/consumidor-final')).body as { id: string };
    const vecino = (await http.post('/clientes').send({ nombre: 'Rosa del pasaje' })).body as { id: string };

    const fiadaAlConsumidor = await http.post(`/ventas/${await venta(consumidorFinal.id, 'credito')}/emitir`);
    expect([fiadaAlConsumidor.status, fiadaAlConsumidor.body]).toEqual([
      409,
      expect.objectContaining({ code: 'FIADO_SIN_CLIENTE', message: 'Para fiar, elige un cliente.' }),
    ]);

    expect((await http.post(`/ventas/${await venta(consumidorFinal.id, 'contado')}/emitir`)).status).toBe(201);
    expect((await http.post(`/ventas/${await venta(vecino.id, 'credito')}/emitir`)).status).toBe(201);

    // Consumidor final no quedó debiendo la venta rechazada.
    const cuenta = await http.get(`/cuentas-corrientes/${consumidorFinal.id}`);
    expect((cuenta.body as { saldoDeudor: number }).saldoDeudor).toBe(9990);
  });
});
