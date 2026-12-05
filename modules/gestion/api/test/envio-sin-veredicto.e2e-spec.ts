/**
 * EL ENVÍO QUE EL SII NO CONTESTA: AVISO AL DUEÑO Y "VOLVER A CONSULTAR".
 *
 * Hallazgo F4.4 del ciclo fiscal del 01-12. Después de unas 48 consultas sin
 * veredicto el sobre queda 'sin_respuesta' y sus boletas siguen "enviado".
 * Antes eso quedaba solo en el log del servidor: al dueño no le llegaba nada
 * y el endpoint para reabrirlo no tenía cómo usarse desde una pantalla.
 *
 * Acá el tope es UNA consulta (`FISCAL_CONSULTA_MAX_INTENTOS=1`) para no tener
 * que preguntar 48 veces, y el simulador contesta "en proceso". Nunca el SII
 * de verdad.
 */
import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import request from 'supertest';
import {
  AppDePruebas,
  ClienteDePruebas,
  cerrarApp,
  crearAppDePruebas,
  limpiarTablas,
  sembrarConfiguracionDePruebas,
  tokenDeUsuarioCon,
} from './utils/app-de-pruebas';
import { SUCURSAL_ID_PRUEBA } from './utils/variables-de-entorno';

// La boleta sale en un sobre sin esperar la media hora de juntarse, se
// consulta apenas sale, y una consulta sin veredicto ya agota el tope.
process.env.FISCAL_VENTANA_BOLETAS_MIN = '0';
process.env.FISCAL_CONSULTA_PRIMERA_MIN = '0';
process.env.FISCAL_CONSULTA_MAX_INTENTOS = '1';

interface EnvioSinRespuesta {
  sobreId: string;
  tipoSobre: string;
  cantidadDocumentos: number;
  trackId: string | null;
  glosa?: string | null;
  documentos: Array<{ tipoDte: number; folio: number | null; ventaId: string | null }>;
}

describe('F4.4 · el envío que el SII no contesta', () => {
  let app: INestApplication;
  let entorno: AppDePruebas;
  let http: ClienteDePruebas;
  let dataSource: DataSource;

  beforeAll(async () => {
    entorno = await crearAppDePruebas();
    app = entorno.app;
    http = entorno.http;
    dataSource = app.get(DataSource);
  });

  beforeEach(async () => {
    await limpiarTablas(app);
    await sembrarConfiguracionDePruebas(dataSource);
  });

  afterAll(async () => {
    process.env.FISCAL_SIMULADOR_VEREDICTO = 'aceptado';
    await cerrarApp(app);
  });

  /** Una boleta emitida, enviada en su sobre, y una consulta en la que el SII no dice nada. */
  async function boletaSinVeredicto(): Promise<string> {
    expect((await http.post('/fiscal/cafs').send({ tipoDte: 39, cantidad: 10 })).status).toBe(201);
    const certificado = await http.post('/fiscal/certificados').send({
      rutContribuyente: '76.123.456-0',
      serie: 'SERIE-TEST-001',
      notValidAfter: '2030-01-01T00:00:00.000Z',
    });
    expect(certificado.status).toBe(201);
    const cliente = await http.post('/clientes').send({ nombre: 'Cliente de mostrador' });
    const borrador = await http.post('/ventas').send({
      tipoDocumento: 'boleta',
      clienteId: (cliente.body as { id: string }).id,
      fecha: '2026-12-01T12:00:00.000Z',
      formaPago: 'contado',
    });
    const ventaId = (borrador.body as { id: string }).id;
    await http.post(`/ventas/${ventaId}/lineas`).send({
      linea: { descripcion: 'Pan', cantidad: 1, precioUnitario: 1000, tasaIva: '19' },
    });
    expect((await http.post(`/ventas/${ventaId}/emitir`)).status).toBe(201);
    expect((await http.post('/fiscal/procesos/enviar-sobres')).status).toBe(201);

    process.env.FISCAL_SIMULADOR_VEREDICTO = 'en_proceso';
    try {
      expect((await http.post('/fiscal/procesos/consultar-veredictos')).status).toBe(201);
    } finally {
      process.env.FISCAL_SIMULADOR_VEREDICTO = 'aceptado';
    }
    return ventaId;
  }

  const avisosSinVeredicto = async () =>
    ((await http.get('/notificaciones')).body as Array<{ tipo: string; titulo: string; mensaje: string }>).filter(
      (n) => n.tipo === 'envio_sin_veredicto',
    );

  it('al agotar las consultas, el administrador recibe UN aviso que dice qué hacer, y el envío aparece en la lista', async () => {
    const ventaId = await boletaSinVeredicto();

    const [sobre] = await dataSource.query<Array<{ estado: string }>>(`SELECT estado FROM sobres_envio`);
    expect(sobre.estado).toBe('sin_respuesta');
    const avisos = await avisosSinVeredicto();
    expect(avisos).toHaveLength(1);
    expect(avisos[0].titulo).toBe('El SII no ha dicho si aceptó un envío');
    expect(avisos[0].mensaje).toContain('Volver a consultar');

    // Otra corrida no lo vuelve a avisar: el sobre ya no se consulta solo.
    expect((await http.post('/fiscal/procesos/consultar-veredictos')).status).toBe(201);
    expect(await avisosSinVeredicto()).toHaveLength(1);

    const lista = await http.get('/fiscal/boletas/envios-sin-respuesta');
    expect(lista.status).toBe(200);
    expect(lista.body).toEqual([
      expect.objectContaining({
        tipoSobre: 'boleta',
        cantidadDocumentos: 1,
        documentos: [expect.objectContaining({ tipoDte: 39, ventaId })],
      }),
    ]);
    expect((lista.body as EnvioSinRespuesta[])[0].trackId).toBeTruthy();
  });

  /**
   * R1.5 del repaso 1 (02-12-2026): el envío que se manda a revisión porque la
   * respuesta del SII no se pudo leer también queda 'sin_respuesta', pero el
   * SII sí contestó. La lista trae lo que dijo, para que la pantalla no lo
   * muestre como si no hubiera contestado.
   */
  it('la lista trae lo que dijo el SII cuando contestó algo, y null cuando solo no contestó', async () => {
    await boletaSinVeredicto();
    const [sinGlosa] = (await http.get('/fiscal/boletas/envios-sin-respuesta')).body as EnvioSinRespuesta[];
    expect(sinGlosa.glosa).toBeNull();

    await dataSource.query(`UPDATE sobres_envio SET glosa = $1 WHERE id = $2`, [
      'RCT: Rechazado por error en carátula',
      sinGlosa.sobreId,
    ]);

    const [conGlosa] = (await http.get('/fiscal/boletas/envios-sin-respuesta')).body as EnvioSinRespuesta[];
    expect(conGlosa.glosa).toBe('RCT: Rechazado por error en carátula');
  });

  /**
   * Hallazgo R2.7 del ciclo fiscal (02-12-2026): al reabrirlo se borra lo que
   * dijo el SII la vez pasada. Si la nueva ronda también se agota sin
   * veredicto, la lista no puede mostrar esa glosa vieja como si fuera de hoy.
   */
  it('"Volver a consultar" borra lo que dijo el SII la vez pasada', async () => {
    await boletaSinVeredicto();
    const [{ sobreId }] = (await http.get('/fiscal/boletas/envios-sin-respuesta')).body as EnvioSinRespuesta[];
    await dataSource.query(`UPDATE sobres_envio SET glosa = $1 WHERE id = $2`, ['VOF: envío en revisión', sobreId]);

    expect((await http.post(`/fiscal/procesos/sobres/${sobreId}/reconsultar`)).status).toBe(201);

    const [fila] = await dataSource.query<Array<{ estado: string; glosa: string | null }>>(
      `SELECT estado, glosa FROM sobres_envio WHERE id = $1`,
      [sobreId],
    );
    expect(fila).toEqual({ estado: 'enviado', glosa: null });
  });

  it('"Volver a consultar" lo reabre, el doble toque no falla, y con el veredicto sale de la lista', async () => {
    const ventaId = await boletaSinVeredicto();
    const [{ sobreId }] = (await http.get('/fiscal/boletas/envios-sin-respuesta')).body as EnvioSinRespuesta[];

    const [primera, segunda] = [
      await http.post(`/fiscal/procesos/sobres/${sobreId}/reconsultar`),
      await http.post(`/fiscal/procesos/sobres/${sobreId}/reconsultar`),
    ];

    expect(primera.status).toBe(201);
    expect(primera.body).toMatchObject({ sobreId, estado: 'enviado' });
    expect(segunda.status).toBe(201);
    expect(segunda.body).toMatchObject({ sobreId, estado: 'enviado' });
    expect((await http.get('/fiscal/boletas/envios-sin-respuesta')).body).toEqual([]);

    // La corrida siguiente le pregunta de nuevo y esta vez el SII contesta.
    expect((await http.post('/fiscal/procesos/consultar-veredictos')).status).toBe(201);
    const dte = await http.get(`/dte/por-origen/${ventaId}`);
    expect((dte.body as { estado: string }).estado).toBe('aceptado');
  });

  it('la lista y el botón son del administrador: el cajero no los ve', async () => {
    await boletaSinVeredicto();
    const [{ sobreId }] = (await http.get('/fiscal/boletas/envios-sin-respuesta')).body as EnvioSinRespuesta[];
    const token = await tokenDeUsuarioCon(app, entorno.tenantId, { esAdmin: false, modulos: ['ventas', 'fiscal'] });
    const servidor = app.getHttpServer() as Parameters<typeof request>[0];
    const comoCajero = (pedido: request.Test) =>
      pedido.set('X-Tenant', entorno.tenantId).set('X-Sucursal', SUCURSAL_ID_PRUEBA).set('Authorization', `Bearer ${token}`);

    expect((await comoCajero(request(servidor).get('/fiscal/boletas/envios-sin-respuesta'))).status).toBe(403);
    expect((await comoCajero(request(servidor).post(`/fiscal/procesos/sobres/${sobreId}/reconsultar`))).status).toBe(403);
  });
  /**
   * F5.5 del ciclo fiscal (02-12): con 106 o VOF el SII no procesó el envío y
   * el sobre queda en revisión ('sin_respuesta' con lo que dijo el SII). Antes
   * "Revisar con el SII" exigía un sobre 'enviando' y las boletas quedaban
   * "enviado" para siempre. La glosa se pone a mano: el simulador no sabe
   * contestar 106.
   */
  describe('el envío en revisión (106, VOF)', () => {
    async function enRevision(): Promise<{ ventaId: string; sobreId: string }> {
      const ventaId = await boletaSinVeredicto();
      const [{ sobreId }] = (await http.get('/fiscal/boletas/envios-sin-respuesta'))
        .body as EnvioSinRespuesta[];
      await dataSource.query(`UPDATE sobres_envio SET glosa = $1 WHERE id = $2`, [
        '106: el RUT que firma no tiene permiso de envío por esta empresa',
        sobreId,
      ]);
      return { ventaId, sobreId };
    }

    it('"no llegó" devuelve la boleta a la cola con su mismo folio, y sale en el próximo sobre', async () => {
      const { ventaId, sobreId } = await enRevision();
      const antes = (await http.get(`/dte/por-origen/${ventaId}`)).body as { folio: number };

      const respuesta = await http
        .post(`/fiscal/procesos/sobres/${sobreId}/resolver-envio`)
        .send({ llego: false });

      expect(respuesta.status).toBe(201);
      expect(respuesta.body).toMatchObject({
        sobreId,
        estado: 'fallido',
        documentosALaCola: 1,
        documentosRechazados: 0,
      });
      const dte = (await http.get(`/dte/por-origen/${ventaId}`)).body as {
        estado: string;
        folio: number;
      };
      expect(dte).toMatchObject({ estado: 'timbrado', folio: antes.folio });
      expect((await http.get('/fiscal/boletas/envios-sin-respuesta')).body).toEqual([]);

      // Pasada la espera de un minuto, la boleta viaja en un sobre nuevo, con el mismo folio.
      await dataSource.query(
        `UPDATE documentos_tributarios SET reclamado_hasta = now() - interval '1 second'`,
      );
      expect((await http.post('/fiscal/procesos/enviar-sobres')).body).toMatchObject({
        enviados: 1,
      });
      const [{ cuantos }] = await dataSource.query<Array<{ cuantos: string }>>(
        `SELECT count(*) AS cuantos FROM sobres_envio WHERE estado = 'enviado'`,
      );
      expect(Number(cuantos)).toBe(1);
    });

    it('"llegó" lo vuelve a consultar sin pedir el número de seguimiento', async () => {
      const { ventaId, sobreId } = await enRevision();

      const respuesta = await http
        .post(`/fiscal/procesos/sobres/${sobreId}/resolver-envio`)
        .send({ llego: true });

      expect(respuesta.status).toBe(201);
      expect(respuesta.body).toMatchObject({ sobreId, estado: 'enviado', documentosALaCola: 0 });
      expect((await http.post('/fiscal/procesos/consultar-veredictos')).status).toBe(201);
      expect(
        ((await http.get(`/dte/por-origen/${ventaId}`)).body as { estado: string }).estado,
      ).toBe('aceptado');
    });

    it('el que agotó las consultas sin que el SII dijera nada no se da por no recibido: 409', async () => {
      await boletaSinVeredicto();
      const [{ sobreId }] = (await http.get('/fiscal/boletas/envios-sin-respuesta'))
        .body as EnvioSinRespuesta[];

      const respuesta = await http
        .post(`/fiscal/procesos/sobres/${sobreId}/resolver-envio`)
        .send({ llego: false });

      expect(respuesta.status).toBe(409);
      expect((respuesta.body as { code: string }).code).toBe('TRANSICION_SOBRE_INVALIDA');
    });
  });
});
