/**
 * Prueba 15 del informe de concurrencia (sección 6): el botón de "enviar
 * sobres" y el cron disparados A LA VEZ producen UN solo sobre.
 *
 * Antes: `pendientesDeEnvio` era un SELECT pelado, así que dos corridas
 * simultáneas (el administrador aprieta el botón mientras el cron de cada
 * minuto hace lo mismo — dos caminos al mismo trabajo dentro del MISMO
 * proceso) leían el mismo lote y los mismos folios viajaban al SII en dos
 * sobres con dos números de seguimiento; el sobre perdedor quedaba huérfano y
 * nadie consultaba jamás su veredicto.
 *
 * El arreglo (P6, migración 1785427000000): el armado RECLAMA sus documentos
 * con un UPDATE atómico (SELECT interno con FOR UPDATE SKIP LOCKED +
 * `reclamado_hasta`), mismo patrón que el reclamo del outbox. Acá se dispara
 * el caso real por HTTP contra Postgres: dos POST del endpoint en paralelo.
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
} from '../utils/app-de-pruebas';

// Sin este override la boleta timbrada acumula 30 minutos antes de viajar y el
// endpoint no encontraría nada que enviar (ver el mismo comentario en
// `ventas.e2e-spec.ts`).
process.env.FISCAL_VENTANA_BOLETAS_MIN = '0';
process.env.FISCAL_CONSULTA_PRIMERA_MIN = '0';

describe('Concurrencia D (prueba 15): el lote del sobre se reclama', () => {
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

  /** Deja N boletas emitidas, con su DTE timbrado esperando sobre. */
  async function boletasTimbradas(cantidad: number): Promise<void> {
    const caf = await http.post('/fiscal/cafs').send({ tipoDte: 39, cantidad: 100 });
    expect(caf.status).toBe(201);
    const certificado = await http.post('/fiscal/certificados').send({
      rutContribuyente: '76.123.456-0',
      serie: 'SERIE-TEST-001',
      notValidAfter: '2030-01-01T00:00:00.000Z',
    });
    expect(certificado.status).toBe(201);

    const cliente = await http.post('/clientes').send({ nombre: 'Cliente de mostrador' });
    expect(cliente.status).toBe(201);

    for (let i = 0; i < cantidad; i += 1) {
      const borrador = await http.post('/ventas').send({
        tipoDocumento: 'boleta',
        clienteId: cliente.body.id,
        fecha: '2026-07-10T12:00:00.000Z',
        formaPago: 'contado',
      });
      expect(borrador.status).toBe(201);
      const linea = await http.post(`/ventas/${borrador.body.id}/lineas`).send({
        linea: { descripcion: `Boleta ${i + 1}`, cantidad: 1, precioUnitario: 1000, tasaIva: '19' },
      });
      expect(linea.status).toBe(201);
      const emitida = await http.post(`/ventas/${borrador.body.id}/emitir`);
      expect(emitida.status).toBe(201);
    }
  }

  it('dos POST de enviar-sobres EN PARALELO: un solo sobre, y cada folio viaja una sola vez', async () => {
    await boletasTimbradas(3);

    const [primera, segunda] = await Promise.all([
      http.post('/fiscal/procesos/enviar-sobres'),
      http.post('/fiscal/procesos/enviar-sobres'),
    ]);

    expect(primera.status).toBe(201);
    expect(segunda.status).toBe(201);
    // Uno de los dos se llevó el lote entero; el otro vio la cola vacía. Cuál
    // gana depende de la carrera, la suma no.
    const sobresPorCorrida = [primera.body.sobres as number, segunda.body.sobres as number].sort();
    expect(sobresPorCorrida).toEqual([0, 1]);
    expect((primera.body.enviados as number) + (segunda.body.enviados as number)).toBe(3);

    // En la base: UN sobre, y los 3 DTEs en ese único sobre con un solo track.
    const dataSource = app.get(DataSource);
    const sobres: Array<{ id: string }> = await dataSource.query(
      `SELECT id FROM sobres_envio WHERE tenant_id = $1`,
      [entorno.tenantId],
    );
    expect(sobres).toHaveLength(1);
    const documentos: Array<{ sobre_id: string | null; track_id: string | null; estado: string }> =
      await dataSource.query(
        `SELECT sobre_id, track_id, estado FROM documentos_tributarios WHERE tenant_id = $1`,
        [entorno.tenantId],
      );
    expect(documentos).toHaveLength(3);
    for (const documento of documentos) {
      expect(documento.estado).toBe('enviado');
      expect(documento.sobre_id).toBe(sobres[0].id);
    }
    expect(new Set(documentos.map((d) => d.track_id)).size).toBe(1);
  });

  it('el que pierde no deja nada trabado: una corrida posterior con boletas nuevas envía normal', async () => {
    await boletasTimbradas(1);
    await Promise.all([
      http.post('/fiscal/procesos/enviar-sobres'),
      http.post('/fiscal/procesos/enviar-sobres'),
    ]);

    // Una boleta nueva después de la carrera: la corrida siguiente la toma.
    const cliente = await http.post('/clientes').send({ nombre: 'Otro cliente' });
    const borrador = await http.post('/ventas').send({
      tipoDocumento: 'boleta',
      clienteId: cliente.body.id,
      fecha: '2026-07-10T13:00:00.000Z',
      formaPago: 'contado',
    });
    await http.post(`/ventas/${borrador.body.id}/lineas`).send({
      linea: { descripcion: 'La de después', cantidad: 1, precioUnitario: 2000, tasaIva: '19' },
    });
    const emitida = await http.post(`/ventas/${borrador.body.id}/emitir`);
    expect(emitida.status).toBe(201);

    const corrida = await http.post('/fiscal/procesos/enviar-sobres');
    expect(corrida.status).toBe(201);
    expect(corrida.body.sobres).toBe(1);
    expect(corrida.body.enviados).toBe(1);
  });
});
