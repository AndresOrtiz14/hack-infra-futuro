/**
 * ANTE LA DUDA DE SI UN SOBRE LLEGÓ AL SII, NO SE REENVÍA SOLO.
 *
 * Un sobre que queda en 'enviando' es un proceso que murió entre subir el
 * archivo y anotar la respuesta: puede que el SII lo tenga y puede que no.
 * Antes esa constancia no la leía NADIE — los DTE seguían 'timbrado', el TTL
 * del reclamo los soltaba a los cinco minutos y la corrida siguiente los
 * mandaba de nuevo en un sobre nuevo, con los mismos folios y sin que nadie se
 * enterara.
 *
 * Ahora el vínculo documento-sobre se escribe ANTES de subir, así que la
 * constancia dice qué folios pudieron haber llegado: esos quedan retenidos, el
 * resto de la cola sigue andando, y la salida es humana (`resolver-envio`).
 *
 * Acá se ejercita contra Postgres, por HTTP, con el crash simulado tal cual lo
 * deja el proceso muerto: un sobre 'enviando' sin track y sus documentos
 * marcados con ese sobre.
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

// Sin estos overrides la boleta timbrada acumula 30 minutos antes de viajar y
// el endpoint no encontraría nada que enviar (mismo comentario que en
// `d-sobres.e2e-spec.ts`).
process.env.FISCAL_VENTANA_BOLETAS_MIN = '0';
process.env.FISCAL_CONSULTA_PRIMERA_MIN = '0';
// Un sobre 'enviando' se considera en duda apenas pasa un minuto: acá el
// crash se simula con una fecha vieja, así que cualquier gracia corta sirve.
process.env.FISCAL_SOBRE_GRACIA_MIN = '1';

describe('Concurrencia F: el sobre que quedó en duda retiene sus folios', () => {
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

  /**
   * El estado exacto que deja un proceso que murió justo después de subir: un
   * sobre 'enviando' sin track, con el DTE más viejo reservado adentro y su
   * XML ya firmado. Devuelve el id del sobre y el del documento retenido.
   */
  async function simularCrashDeSubida(): Promise<{ sobreId: string; dteId: string }> {
    const dataSource = app.get(DataSource);
    const [documento]: Array<{ id: string }> = await dataSource.query(
      `SELECT id FROM documentos_tributarios
        WHERE tenant_id = $1 AND estado = 'timbrado'
        ORDER BY timbrado_en ASC LIMIT 1`,
      [entorno.tenantId],
    );
    const [sobre]: Array<{ id: string }> = await dataSource.query(
      `INSERT INTO sobres_envio
         (id, tenant_id, tipo_sobre, rut_emisor, track_id, estado, cantidad_documentos,
          enviado_en, intentos_consulta, proxima_consulta_en)
       VALUES (gen_random_uuid(), $1, 'boleta', '76123456-0', NULL, 'enviando', 1,
               now() - interval '30 minutes', 0, now())
       RETURNING id`,
      [entorno.tenantId],
    );
    await dataSource.query(
      `UPDATE documentos_tributarios SET sobre_id = $1, xml_firmado = '<DTE/>' WHERE id = $2`,
      [sobre.id, documento.id],
    );
    return { sobreId: sobre.id, dteId: documento.id };
  }

  it('el folio del sobre en duda se queda quieto; el resto de la cola sigue viajando', async () => {
    await boletasTimbradas(2);
    const { dteId } = await simularCrashDeSubida();

    const corrida = await http.post('/fiscal/procesos/enviar-sobres');

    expect(corrida.status).toBe(201);
    // Uno retenido, uno enviado: la retención es por folio, no un freno global.
    expect(corrida.body.retenidos).toBe(1);
    expect(corrida.body.enviados).toBe(1);

    const dataSource = app.get(DataSource);
    const [retenido]: Array<{ estado: string; track_id: string | null }> = await dataSource.query(
      `SELECT estado, track_id FROM documentos_tributarios WHERE id = $1`,
      [dteId],
    );
    expect(retenido.estado).toBe('timbrado');
    expect(retenido.track_id).toBeNull();

    // Y por más corridas que pasen, sigue quieto: nadie reenvía por su cuenta
    // un folio que pudo haber llegado al SII.
    const segunda = await http.post('/fiscal/procesos/enviar-sobres');
    expect(segunda.body.enviados).toBe(0);
    expect(segunda.body.retenidos).toBe(1);
    const [sigueRetenido]: Array<{ estado: string }> = await dataSource.query(
      `SELECT estado FROM documentos_tributarios WHERE id = $1`,
      [dteId],
    );
    expect(sigueRetenido.estado).toBe('timbrado');
  });

  it('resolver-envio "no llegó": el folio viaja en un sobre NUEVO, sin re-timbrar', async () => {
    await boletasTimbradas(1);
    const { sobreId, dteId } = await simularCrashDeSubida();
    const dataSource = app.get(DataSource);
    const [antes]: Array<{ folio: number }> = await dataSource.query(
      `SELECT folio FROM documentos_tributarios WHERE id = $1`,
      [dteId],
    );

    const resuelto = await http
      .post(`/fiscal/procesos/sobres/${sobreId}/resolver-envio`)
      .send({ llego: false, motivo: 'el SII no tiene ningún envío de esa hora' });
    expect(resuelto.status).toBe(201);
    expect(resuelto.body.estado).toBe('fallido');

    const corrida = await http.post('/fiscal/procesos/enviar-sobres');
    expect(corrida.body.enviados).toBe(1);
    expect(corrida.body.retenidos).toBe(0);

    const [despues]: Array<{ estado: string; folio: number; sobre_id: string }> = await dataSource.query(
      `SELECT estado, folio, sobre_id FROM documentos_tributarios WHERE id = $1`,
      [dteId],
    );
    expect(despues.estado).toBe('enviado');
    // El MISMO folio: el reintento no quema otro.
    expect(despues.folio).toBe(antes.folio);
    expect(despues.sobre_id).not.toBe(sobreId);
  });

  it('resolver-envio "sí llegó": el sobre queda enviado con su track y ese folio no vuelve a salir', async () => {
    await boletasTimbradas(1);
    const { sobreId, dteId } = await simularCrashDeSubida();

    const resuelto = await http
      .post(`/fiscal/procesos/sobres/${sobreId}/resolver-envio`)
      .send({ llego: true, trackId: 'TRK-RESCATADO' });
    expect(resuelto.status).toBe(201);
    expect(resuelto.body).toMatchObject({ estado: 'enviado', trackId: 'TRK-RESCATADO' });

    const dataSource = app.get(DataSource);
    const [documento]: Array<{ estado: string; track_id: string }> = await dataSource.query(
      `SELECT estado, track_id FROM documentos_tributarios WHERE id = $1`,
      [dteId],
    );
    expect(documento.estado).toBe('enviado');
    expect(documento.track_id).toBe('TRK-RESCATADO');

    // La corrida siguiente no tiene nada que mandar: ese folio ya viajó.
    const corrida = await http.post('/fiscal/procesos/enviar-sobres');
    expect(corrida.body.enviados).toBe(0);
    expect(corrida.body.sobres).toBe(0);
  });

  it('dar por recibido un sobre sin decir el número de seguimiento se rechaza', async () => {
    await boletasTimbradas(1);
    const { sobreId } = await simularCrashDeSubida();

    const respuesta = await http.post(`/fiscal/procesos/sobres/${sobreId}/resolver-envio`).send({ llego: true });

    expect(respuesta.status).toBe(400);
  });
});
