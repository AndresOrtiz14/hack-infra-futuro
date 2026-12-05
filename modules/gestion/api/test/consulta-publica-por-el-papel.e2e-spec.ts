/**
 * LA CONSULTA PÚBLICA SE PUEDE USAR CON EL PAPEL EN LA MANO.
 *
 * La página del comprador se abría solo con el identificador largo del
 * documento, y el papel no lo traía impreso (ni enlace ni QR). Ahora el papel
 * trae el QR, y el que no puede escanearlo busca su boleta con los cuatro datos
 * que sí vienen impresos: el RUT del negocio, el folio, el día y el total. Sin
 * los cuatro exactos no aparece nada, para no mostrar boletas ajenas.
 */
import { randomUUID } from 'node:crypto';
import { INestApplication } from '@nestjs/common';
import { NestExpressApplication } from '@nestjs/platform-express';
import { DataSource } from 'typeorm';
import request from 'supertest';
import {
  AppDePruebas,
  ClienteDePruebas,
  cerrarApp,
  crearAppDePruebas,
  limpiarTablas,
} from './utils/app-de-pruebas';
import { TENANT_ID_PRUEBA } from './utils/variables-de-entorno';
import { confiarEnElProxy } from '../src/main-config';

describe('la consulta pública con los datos del papel', () => {
  let app: INestApplication;
  let entorno: AppDePruebas;
  let http: ClienteDePruebas;
  let dataSource: DataSource;
  let ip = 10;

  beforeAll(async () => {
    entorno = await crearAppDePruebas();
    app = entorno.app;
    http = entorno.http;
    dataSource = app.get(DataSource);
    confiarEnElProxy(app as NestExpressApplication);
  });

  beforeEach(async () => {
    await limpiarTablas(app);
  });

  afterAll(async () => {
    await cerrarApp(app);
  });

  /** Cada prueba desde una persona distinta: el tope por IP es corto a propósito. */
  const publico = (url: string) => {
    ip += 1;
    return request(app.getHttpServer() as Parameters<typeof request>[0])
      .get(url)
      .set('X-Forwarded-For', `203.0.113.${ip}, 46.151.194.130`);
  };

  async function emisor(tenantId: string, rut: string): Promise<void> {
    await dataSource.query(
      `INSERT INTO fiscal_emisores
         (tenant_id, rut, razon_social, giro, actividad_economica, direccion_origen, comuna_origen, fecha_resolucion, numero_resolucion)
       VALUES ($1, $2, 'Minimarket', 'Almacén', '[]', 'Calle 1', 'Concepción', '2014-10-21', 99)
       ON CONFLICT (tenant_id) DO UPDATE SET rut = EXCLUDED.rut`,
      [tenantId, rut],
    );
  }

  async function boleta(tenantId: string, rut: string, folio: number, total: number, origenId = randomUUID()): Promise<string> {
    const [fila] = await dataSource.query<Array<{ id: string }>>(
      `INSERT INTO documentos_tributarios
         (id, tenant_id, tipo_dte, documento_origen_id, estado, folio, ambiente, datos_origen, timbrado_en)
       VALUES (gen_random_uuid(), $1, 39, $2, 'aceptado', $3, 'produccion', $4::jsonb, now())
       RETURNING id`,
      [
        tenantId,
        origenId,
        folio,
        JSON.stringify({
          // 15:30 del 18 de octubre en Chile (verano, UTC-3).
          fechaEmision: '2026-10-18T18:30:00.000Z',
          emisor: { rut, razonSocial: 'Minimarket' },
          detalles: [{ nombre: 'Pan', cantidad: 1, monto: total }],
          totales: { neto: Math.round(total / 1.19), exento: 0, iva: total - Math.round(total / 1.19), total },
        }),
      ],
    );
    return fila.id;
  }

  const buscar = (q: { rut: string; folio: number | string; fecha: string; total: number | string }) =>
    publico(
      `/publico/boletas/buscar?rut=${encodeURIComponent(q.rut)}&folio=${q.folio}&fecha=${q.fecha}&total=${encodeURIComponent(String(q.total))}`,
    );

  it('con los cuatro datos del papel encuentra la boleta, escritos como vienen impresos', async () => {
    await emisor(TENANT_ID_PRUEBA, '76123456-7');
    const id = await boleta(TENANT_ID_PRUEBA, '76123456-7', 801, 12990);

    const respuesta = await buscar({ rut: '76.123.456-7', folio: 801, fecha: '2026-10-18', total: '$12.990' });

    expect(respuesta.status).toBe(200);
    expect(respuesta.body).toEqual({ id });
    expect((await publico(`/publico/boletas/${id}`)).body).toMatchObject({ folio: 801, totales: { total: 12990 } });
  });

  it('con un dato distinto no aparece, y la respuesta no dice cuál falló', async () => {
    await emisor(TENANT_ID_PRUEBA, '76123456-7');
    await boleta(TENANT_ID_PRUEBA, '76123456-7', 801, 12990);

    const casos = [
      { rut: '76123456-7', folio: 801, fecha: '2026-10-18', total: 12980 },
      { rut: '76123456-7', folio: 802, fecha: '2026-10-18', total: 12990 },
      { rut: '76123456-7', folio: 801, fecha: '2026-10-17', total: 12990 },
      { rut: '77777777-7', folio: 801, fecha: '2026-10-18', total: 12990 },
    ];
    for (const caso of casos) {
      const respuesta = await buscar(caso);
      expect(respuesta.status).toBe(404);
      expect((respuesta.body as { message: string }).message).toBe(
        'No encontramos una boleta con esos datos. Revisa el RUT, el número, el día y el total tal como vienen en tu boleta.',
      );
    }
  });

  it('la boleta que se volvió a mandar al SII aparece también con el folio viejo, que es el que trae el papel', async () => {
    await emisor(TENANT_ID_PRUEBA, '76123456-7');
    // Salió con el 801, el SII la rechazó y se volvió a mandar con el 802: el 801 quedó anulado apuntando a ella.
    const id = await boleta(TENANT_ID_PRUEBA, '76123456-7', 802, 12990);
    await dataSource.query(
      `INSERT INTO fiscal_folios_anulados (id, tenant_id, tipo_dte, folio, dia, motivo, dte_id, anulado_en)
       VALUES (gen_random_uuid(), $1, 39, 801, '2026-10-18', 'reemision tras rechazado', $2, now())`,
      [TENANT_ID_PRUEBA, id],
    );

    const conElViejo = await buscar({ rut: '76123456-7', folio: 801, fecha: '2026-10-18', total: 12990 });
    expect(conElViejo.status).toBe(200);
    expect(conElViejo.body).toEqual({ id });
    expect((await buscar({ rut: '76123456-7', folio: 802, fecha: '2026-10-18', total: 12990 })).body).toEqual({ id });
    // Con el folio viejo también tienen que calzar el día y el total.
    expect((await buscar({ rut: '76123456-7', folio: 801, fecha: '2026-10-18', total: 12980 })).status).toBe(404);
  });

  it('un folio anulado sin documento (el que se anuló sin volver a mandar) no encuentra nada', async () => {
    await emisor(TENANT_ID_PRUEBA, '76123456-7');
    await dataSource.query(
      `INSERT INTO fiscal_folios_anulados (id, tenant_id, tipo_dte, folio, dia, motivo, dte_id, anulado_en)
       VALUES (gen_random_uuid(), $1, 39, 801, '2026-10-18', 'anulado a mano', NULL, now())`,
      [TENANT_ID_PRUEBA],
    );

    expect((await buscar({ rut: '76123456-7', folio: 801, fecha: '2026-10-18', total: 12990 })).status).toBe(404);
  });

  it('la boleta con el mismo folio de otro negocio no se cruza', async () => {
    const otro = randomUUID();
    await emisor(TENANT_ID_PRUEBA, '76123456-7');
    await emisor(otro, '99888777-6');
    await boleta(otro, '99888777-6', 801, 12990);

    expect((await buscar({ rut: '76123456-7', folio: 801, fecha: '2026-10-18', total: 12990 })).status).toBe(404);
  });

  it('el papel trae el QR del enlace, y el detalle del documento trae el enlace', async () => {
    const venta = randomUUID();
    const id = await boleta(TENANT_ID_PRUEBA, '76123456-7', 801, 12990, venta);

    const detalle = await http.get(`/dte/por-origen/${venta}`);
    expect((detalle.body as { urlConsulta: string }).urlConsulta).toBe(`https://higestio.com/boleta/${id}`);

    const qr = await http.get(`/dte/por-origen/${venta}/qr`);
    expect(qr.status).toBe(200);
    expect(qr.headers['content-type']).toContain('image/png');
  });

  it('sin documento no hay QR', async () => {
    expect((await http.get(`/dte/por-origen/${randomUUID()}/qr`)).status).toBe(404);
  });
});
