/**
 * EL PEDIDO AUTOMÁTICO DE FOLIOS, DE PUNTA A PUNTA.
 *
 * El contrato con la pantalla (`GET` y `PUT /fiscal/folios/pedido-automatico`)
 * y una vuelta del proceso con el SII simulado: el dueño lo enciende, el
 * proceso pide, el CAF queda cargado y el aviso llega a la campana. Nada sale a
 * la red: la suite corre con `FISCAL_MODO=simulado`.
 */
import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AppDePruebas, ClienteDePruebas, cerrarApp, crearAppDePruebas, limpiarTablas, sembrarConfiguracionDePruebas } from './utils/app-de-pruebas';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { RevisarPedidosAutomaticosUseCase } from '@modules/fiscal/application/caf/revisar-pedidos-automaticos.use-case';

interface EntradaVista {
  tipoDte: number;
  ultimoIntento: { desde: number; hasta: number } | null;
}

describe('El pedido automático de folios — E2E HTTP', () => {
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
    // Con la emisión electrónica encendida: el pedido automático solo corre
    // para el negocio que emite de verdad.
    await sembrarConfiguracionDePruebas(app.get(DataSource));
  });

  afterAll(async () => {
    await cerrarApp(app);
  });

  const guardar = (tipoDte: number | string, cuerpo: object) => http.put(`/fiscal/folios/pedido-automatico/${tipoDte}`).send(cuerpo);
  const lista = async () => ((await http.get('/fiscal/folios/pedido-automatico')).body as { pedidos: EntradaVista[] }).pedidos;
  const codigo = (respuesta: { body: unknown }) => (respuesta.body as { code: string }).code;

  it('sin nada configurado ni folios cargados, la lista viene vacía', async () => {
    const respuesta = await http.get('/fiscal/folios/pedido-automatico');

    expect(respuesta.status).toBe(200);
    expect(respuesta.body).toEqual({ pedidos: [] });
  });

  it('un tipo con folios cargados aparece apagado, con 100 cada 7 días', async () => {
    expect((await http.post('/fiscal/cafs').send({ tipoDte: 39, cantidad: 50 })).status).toBe(201);

    const respuesta = await http.get('/fiscal/folios/pedido-automatico');

    expect(respuesta.body).toEqual({
      pedidos: [
        {
          tipoDte: 39,
          activo: false,
          cantidad: 100,
          cadaDias: 7,
          disponibles: 50,
          usadosUltimos30Dias: 0,
          proximaRevision: null,
          detenido: false,
          fallosSeguidos: 0,
          ultimoIntento: null,
        },
      ],
    });
  });

  it('guardar devuelve la entrada actualizada, y queda en la lista', async () => {
    const respuesta = await guardar(39, { activo: true, cantidad: 300, cadaDias: 15 });

    expect(respuesta.status).toBe(200);
    expect(respuesta.body).toEqual({
      tipoDte: 39,
      activo: true,
      cantidad: 300,
      cadaDias: 15,
      disponibles: 0,
      usadosUltimos30Dias: 0,
      proximaRevision: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/) as unknown,
      detenido: false,
      fallosSeguidos: 0,
      ultimoIntento: null,
    });
    expect(await lista()).toEqual([respuesta.body]);
  });

  it('cada error con su código, para que la pantalla sepa qué campo marcar', async () => {
    const fueraDeRango = await guardar(39, { activo: true, cantidad: 5001, cadaDias: 7 });
    const frecuencia = await guardar(39, { activo: true, cantidad: 300, cadaDias: 3 });
    const tipo = await guardar(99, { activo: true, cantidad: 300, cadaDias: 7 });
    const forma = await guardar(39, { activo: 'sí', cantidad: 300, cadaDias: 7 });

    expect([fueraDeRango.status, codigo(fueraDeRango)]).toEqual([409, 'CANTIDAD_DE_FOLIOS_FUERA_DE_RANGO']);
    expect([frecuencia.status, codigo(frecuencia)]).toEqual([409, 'FRECUENCIA_DE_PEDIDO_NO_PERMITIDA']);
    expect([tipo.status, codigo(tipo)]).toEqual([409, 'TIPO_DTE_INVALIDO']);
    expect([forma.status, codigo(forma)]).toEqual([400, 'DATOS_INVALIDOS']);
    expect(await lista()).toEqual([]);
  });

  it('UNA VUELTA DEL PROCESO: pide, el CAF queda cargado, la pantalla lo muestra y el dueño recibe el aviso', async () => {
    const certificado = await http.post('/fiscal/certificados').send({
      rutContribuyente: '76.123.456-0',
      serie: 'SERIE-TEST-001',
      notValidAfter: '2030-01-01T00:00:00.000Z',
    });
    expect(certificado.status).toBe(201);
    expect((await guardar(39, { activo: true, cantidad: 300, cadaDias: 7 })).status).toBe(200);

    const revisar = app.get(RevisarPedidosAutomaticosUseCase);
    const vuelta = await TenantContext.run(entorno.tenantId, () => revisar.execute(new Date()));
    // Otra vuelta enseguida: ya pidió hoy, no vuelve a pedir.
    const otra = await TenantContext.run(entorno.tenantId, () => revisar.execute(new Date()));

    expect(vuelta).toEqual([{ tipoDte: 39, resultado: 'pedido', detalle: null }]);
    expect(otra).toEqual([]);
    const [entrada] = await lista();
    expect(entrada).toMatchObject({
      tipoDte: 39,
      disponibles: 300,
      fallosSeguidos: 0,
      ultimoIntento: { resultado: 'pedido', mensaje: null, en: expect.any(String) as unknown },
    });
    expect(entrada.ultimoIntento!.hasta - entrada.ultimoIntento!.desde + 1).toBe(300);
    const avisos = (await http.get('/notificaciones')).body as Array<{ tipo: string; titulo: string }>;
    expect(avisos.filter((aviso) => aviso.tipo === 'folios_pedidos_solos').map((aviso) => aviso.titulo)).toEqual([
      'Pedimos folios de boleta al SII',
    ]);
  });

  it('sin certificado vigente, la vuelta no pide nada', async () => {
    expect((await guardar(39, { activo: true, cantidad: 300, cadaDias: 7 })).status).toBe(200);

    const vuelta = await TenantContext.run(entorno.tenantId, () =>
      app.get(RevisarPedidosAutomaticosUseCase).execute(new Date()),
    );

    expect(vuelta).toEqual([]);
    expect((await http.get('/fiscal/folios')).body).toEqual([]);
  });
});
