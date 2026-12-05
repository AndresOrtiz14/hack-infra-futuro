/**
 * TOMAR, ABONAR O ENTREGAR UN ENCARGO CON LA CAJA CERRADA SE PREGUNTA, COMO EN
 * VENDER (hallazgo H6 del 03-12-2026).
 *
 * Con el turno cerrado, el retiro respondía 200 y el dinero entraba fuera de
 * todo cuadre, mientras Vender, en el mismo momento, respondía 409. Ahora los
 * tres responden el mismo 409 `CAJA_CERRADA_AL_VENDER` hasta que se abra la
 * caja o quien cobra confirme con `conCajaCerrada`. El local que nunca abrió
 * turno sigue como siempre.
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

describe('Encargos con la caja cerrada — E2E HTTP', () => {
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
    caja = ((await http.post('/cuentas').send({ nombre: 'Caja', tipo: 'caja', saldoInicial: 20000 })).body as { id: string }).id;
    const config = await http.put('/cuentas/destino-por-medio').send({ destinos: [{ medio: 'efectivo', cuentaId: caja }] });
    expect(config.status).toBe(200);
  });

  afterAll(async () => {
    await cerrarApp(app);
  });

  async function tomar(extra: Record<string, unknown> = {}) {
    const cliente = await http.post('/clientes').send({ nombre: 'Cliente de mostrador' });
    return http.post('/encargos').send({
      clienteId: (cliente.body as { id: string }).id,
      fechaRetiro: '2026-12-05',
      items: [{ descripcion: 'Torta', cantidad: 1, precioUnitario: 30000 }],
      senia: 10000,
      medioPago: 'efectivo',
      ...extra,
    });
  }

  async function abrirYCerrarLaCaja(): Promise<void> {
    const abierta = await http.post('/cierre-caja').send({ cuentaId: caja });
    expect(abierta.status).toBe(201);
    const cerrada = await http.patch(`/cierre-caja/${(abierta.body as { id: string }).id}/cerrar`).send({ contado: 20000 });
    expect(cerrada.status).toBe(200);
  }

  const codigo = (r: { status: number; body: unknown }) => [r.status, (r.body as { code?: string }).code];

  it('el local que nunca abrió la caja toma, abona y entrega como siempre', async () => {
    const tomado = await tomar();
    expect(tomado.status).toBe(201);
    const id = (tomado.body as { id: string }).id;
    expect((await http.patch(`/encargos/${id}/abonar`).send({ monto: 5000, claveIdempotencia: 'a-1' })).status).toBe(200);
    expect((await http.patch(`/encargos/${id}/retirar`).send({ tipoDocumento: 'boleta', medioPago: 'efectivo' })).status).toBe(200);
  });

  it('con la caja cerrada, tomar con seña, abonar y entregar responden 409 como Vender, y con la confirmación pasan', async () => {
    const tomado = await tomar();
    const id = (tomado.body as { id: string }).id;
    await abrirYCerrarLaCaja();

    expect(codigo(await tomar())).toEqual([409, 'CAJA_CERRADA_AL_VENDER']);
    expect(codigo(await http.patch(`/encargos/${id}/abonar`).send({ monto: 5000, claveIdempotencia: 'a-1' }))).toEqual([
      409,
      'CAJA_CERRADA_AL_VENDER',
    ]);
    const retiro = { tipoDocumento: 'boleta', medioPago: 'efectivo' };
    expect(codigo(await http.patch(`/encargos/${id}/retirar`).send(retiro))).toEqual([409, 'CAJA_CERRADA_AL_VENDER']);
    // Nada salió: ni boleta, ni el encargo entregado.
    const [encargo] = (await http.get('/encargos')).body as Array<{ estado: string; senia: number }>;
    expect([encargo.estado, encargo.senia]).toEqual(['pendiente', 10000]);

    expect((await tomar({ conCajaCerrada: true })).status).toBe(201);
    expect((await http.patch(`/encargos/${id}/abonar`).send({ monto: 5000, claveIdempotencia: 'a-1', conCajaCerrada: true })).status).toBe(200);
    expect((await http.patch(`/encargos/${id}/retirar`).send({ ...retiro, conCajaCerrada: true })).status).toBe(200);
  });

  it('con la caja cerrada, el encargo sin seña no pregunta: no entra dinero', async () => {
    await abrirYCerrarLaCaja();
    expect((await tomar({ senia: 0 })).status).toBe(201);
  });
});
