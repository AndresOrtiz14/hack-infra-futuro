/**
 * EL RECLAMO SE ESTAMPABA UNA VEZ PARA TODO EL BACKLOG.
 *
 * `reclamarPendientesDeEnvio` marcaba TODOS los timbrados pendientes —sin
 * límite— con un `reclamado_hasta` calculado al inicio de la corrida, y recién
 * después la corrida iba sobre por sobre firmando y subiendo. Tras una caída
 * del proveedor —cientos de boletas acumuladas— la corrida tardaba más que el
 * TTL y los DTE que todavía esperaban su turno vencían su reclamo A MITAD de
 * la corrida: el cron de cada minuto los tomaba de nuevo y los mismos folios
 * llegaban al SII en dos sobres con dos números de seguimiento.
 *
 * El arreglo: se reclama por LOTE (lo que entra en un sobre) y por envelope.
 * Acá se comprueba contra Postgres que el LIMIT y el filtro por tipo del
 * UPDATE atómico hacen lo que dicen, y que el backlog igual se drena.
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

// Sin esto la boleta timbrada acumula 30 minutos antes de viajar (ver el mismo
// comentario en `d-sobres.e2e-spec.ts`).
process.env.FISCAL_VENTANA_BOLETAS_MIN = '0';
process.env.FISCAL_CONSULTA_PRIMERA_MIN = '0';
// Sobres de a dos boletas: alcanza para ver el lote sin sembrar cientos.
process.env.FISCAL_SOBRE_MAX_BOLETAS = '2';

describe('Concurrencia F: el reclamo del sobre va por lote', () => {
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

  async function prepararFiscal(): Promise<string> {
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
    return cliente.body.id;
  }

  async function boletaEmitida(clienteId: string, numero: number): Promise<void> {
    const borrador = await http.post('/ventas').send({
      tipoDocumento: 'boleta',
      clienteId,
      fecha: '2026-07-10T12:00:00.000Z',
      formaPago: 'contado',
    });
    expect(borrador.status).toBe(201);
    await http.post(`/ventas/${borrador.body.id}/lineas`).send({
      linea: { descripcion: `Boleta ${numero}`, cantidad: 1, precioUnitario: 1000, tasaIva: '19' },
    });
    const emitida = await http.post(`/ventas/${borrador.body.id}/emitir`);
    expect(emitida.status).toBe(201);
  }

  it('cada corrida se lleva UN sobre, y el backlog se drena en corridas sucesivas sin repetir folios', async () => {
    const clienteId = await prepararFiscal();
    for (let i = 1; i <= 5; i += 1) {
      await boletaEmitida(clienteId, i);
    }

    const primera = await http.post('/fiscal/procesos/enviar-sobres');
    expect(primera.body.sobres).toBe(1);
    expect(primera.body.enviados).toBe(2);

    const segunda = await http.post('/fiscal/procesos/enviar-sobres');
    expect(segunda.body.sobres).toBe(1);
    expect(segunda.body.enviados).toBe(2);

    const tercera = await http.post('/fiscal/procesos/enviar-sobres');
    expect(tercera.body.sobres).toBe(1);
    expect(tercera.body.enviados).toBe(1);

    const cuarta = await http.post('/fiscal/procesos/enviar-sobres');
    expect(cuarta.body.sobres).toBe(0);

    // Las 5 boletas viajaron, cada folio UNA vez, repartidas en 3 sobres.
    const dataSource = app.get(DataSource);
    const documentos: Array<{ folio: number; sobre_id: string; estado: string }> = await dataSource.query(
      `SELECT folio, sobre_id, estado FROM documentos_tributarios WHERE tenant_id = $1`,
      [entorno.tenantId],
    );
    expect(documentos).toHaveLength(5);
    expect(documentos.every((d) => d.estado === 'enviado')).toBe(true);
    expect(new Set(documentos.map((d) => d.folio)).size).toBe(5);
    expect(new Set(documentos.map((d) => d.sobre_id)).size).toBe(3);
  });

  it('el reclamo por lote no deja marcado lo que no se lleva', async () => {
    const clienteId = await prepararFiscal();
    for (let i = 1; i <= 5; i += 1) {
      await boletaEmitida(clienteId, i);
    }

    await http.post('/fiscal/procesos/enviar-sobres');

    // Las 3 que no entraron en el sobre quedan libres para la corrida
    // siguiente: sin reclamo colgado que haya que esperar a que venza.
    const dataSource = app.get(DataSource);
    const reclamados: Array<{ cuenta: string }> = await dataSource.query(
      `SELECT COUNT(*)::text AS cuenta FROM documentos_tributarios
        WHERE tenant_id = $1 AND estado = 'timbrado' AND reclamado_hasta IS NOT NULL`,
      [entorno.tenantId],
    );
    expect(Number(reclamados[0].cuenta)).toBe(0);
  });
});
