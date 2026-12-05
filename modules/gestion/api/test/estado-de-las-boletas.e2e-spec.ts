/**
 * EN QUÉ VA LA BOLETA DE CADA VENTA, Y EMITIR LAS QUE QUEDARON SIN BOLETA.
 *
 * Mis ventas decía "emitida" igual si la boleta ya estaba aceptada, si seguía
 * en la cola o si llevaba un día trabada; y la venta que quedó sin boleta por
 * falta de folios no tenía cómo salir desde ninguna pantalla.
 *
 * Va contra Postgres real porque lo que se prueba son las consultas: los casos
 * se arman insertando filas directo, que es la única forma de tener un documento
 * "timbrado hace dos horas" o una fila del buzón "que se rindió" sin esperar.
 */
import { randomUUID } from 'node:crypto';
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
import { SUCURSAL_ID_PRUEBA, TENANT_ID_PRUEBA } from './utils/variables-de-entorno';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { EnviarSobresPendientesUseCase } from '@modules/fiscal/application/dte/enviar-sobres-pendientes.use-case';

describe('el estado real de las boletas', () => {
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
    // El negocio de pruebas EMITE: sin la emisión encendida, una venta sin
    // documento no es "sin boleta" (el negocio eligió no emitir acá).
    await sembrarConfiguracionDePruebas(dataSource);
  });

  afterAll(async () => {
    await cerrarApp(app);
  });

  const haceMinutos = (min: number) => new Date(Date.now() - min * 60_000);

  let correlativo = 0;
  async function venta(tipo: 'boleta' | 'ticket' = 'boleta'): Promise<string> {
    const id = randomUUID();
    correlativo += 1;
    await dataSource.query(
      `INSERT INTO comprobantes_venta
         (id, tenant_id, sucursal_id, tipo_documento, cliente_id, fecha, estado, correlativo, folio, forma_pago, receptor)
       VALUES ($1, $2, $3, $4, $5, now(), 'emitida', $6, NULL, 'contado',
               '{"rut":"66.666.666-6","razonSocial":"Consumidor Final"}'::jsonb)`,
      [id, TENANT_ID_PRUEBA, SUCURSAL_ID_PRUEBA, tipo, randomUUID(), correlativo],
    );
    await dataSource.query(
      `INSERT INTO lineas_venta
         (id, documento_id, documento_tipo, producto_id, descripcion, cantidad,
          unidad_medida, precio_unitario, precio_unitario_bruto, descuento, tasa_iva)
       VALUES ($1, $2, 'comprobante', NULL, 'Pan', 1, 'un', 840, 1000, 0, '19')`,
      [randomUUID(), id],
    );
    return id;
  }

  async function documento(
    ventaId: string,
    opciones: { estado: string; timbradoHace: number; sobre?: { estado: string; hace: number } },
  ): Promise<void> {
    let sobreId: string | null = null;
    if (opciones.sobre) {
      const [fila] = await dataSource.query<Array<{ id: string }>>(
        `INSERT INTO sobres_envio
           (id, tenant_id, tipo_sobre, rut_emisor, track_id, estado, cantidad_documentos, enviado_en, proxima_consulta_en)
         VALUES (gen_random_uuid(), $1, 'boleta', '76123456-7', NULL, $2, 1, $3, now())
         RETURNING id`,
        [TENANT_ID_PRUEBA, opciones.sobre.estado, haceMinutos(opciones.sobre.hace)],
      );
      sobreId = fila.id;
    }
    await dataSource.query(
      `INSERT INTO documentos_tributarios
         (id, tenant_id, tipo_dte, documento_origen_id, estado, folio, datos_origen, timbrado_en, sobre_id)
       VALUES (gen_random_uuid(), $1, 39, $2, $3, $4, '{}'::jsonb, $5, $6)`,
      [TENANT_ID_PRUEBA, ventaId, opciones.estado, correlativo + 800, haceMinutos(opciones.timbradoHace), sobreId],
    );
  }

  /** La fila del buzón que arma el documento de la venta. */
  async function intento(
    ventaId: string,
    opciones: { fracaso: boolean; error: boolean; tipoDocumento?: string },
  ): Promise<string> {
    const [fila] = await dataSource.query<Array<{ id: string }>>(
      `INSERT INTO outbox_events
         (id, tenant_id, aggregate_id, event_name, occurred_on, payload, published_at, attempts,
          last_error, next_attempt_at, fracasado_en, created_at)
       VALUES (gen_random_uuid(), $1, $2, 'comprobante.emitido', now(), $3::jsonb, NULL, 10,
               $4, now() + interval '1 hour', $5, now() - interval '3 hours')
       RETURNING id`,
      [
        TENANT_ID_PRUEBA,
        ventaId,
        JSON.stringify({ tipoDocumento: opciones.tipoDocumento ?? 'boleta', snapshot: { afecto: true } }),
        opciones.error ? 'No quedan folios vigentes de boleta (DTE 39)' : null,
        opciones.fracaso ? new Date() : null,
      ],
    );
    return fila.id;
  }

  async function estadosDeLaLista(): Promise<Map<string, { estadoSii: string | null; boletaSePuedeEmitir: boolean }>> {
    const respuesta = await http.get('/ventas');
    expect(respuesta.status).toBe(200);
    const items = (respuesta.body as { items: unknown }).items as Array<{ id: string; estadoSii: string | null; boletaSePuedeEmitir: boolean }>;
    return new Map(items.map((v) => [v.id, { estadoSii: v.estadoSii, boletaSePuedeEmitir: v.boletaSePuedeEmitir }]));
  }

  it('Mis ventas distingue aceptada, esperando, trabada, sin boleta y rechazada', async () => {
    const aceptada = await venta();
    await documento(aceptada, { estado: 'aceptado', timbradoHace: 300, sobre: { estado: 'resuelto', hace: 290 } });
    const reciente = await venta();
    await documento(reciente, { estado: 'timbrado', timbradoHace: 10 });
    const atrasada = await venta();
    await documento(atrasada, { estado: 'timbrado', timbradoHace: 90 });
    const enDuda = await venta();
    await documento(enDuda, { estado: 'timbrado', timbradoHace: 40, sobre: { estado: 'enviando', hace: 30 } });
    const rechazada = await venta();
    await documento(rechazada, { estado: 'rechazado', timbradoHace: 300, sobre: { estado: 'resuelto', hace: 290 } });
    const sinFolios = await venta();
    await intento(sinFolios, { fracaso: true, error: true });
    const reintentando = await venta();
    await intento(reintentando, { fracaso: false, error: true });
    const interno = await venta('ticket');

    const estados = await estadosDeLaLista();

    expect(estados.get(aceptada)).toEqual({ estadoSii: 'aceptada', boletaSePuedeEmitir: false });
    expect(estados.get(reciente)).toEqual({ estadoSii: 'esperando', boletaSePuedeEmitir: false });
    expect(estados.get(atrasada)).toEqual({ estadoSii: 'trabada', boletaSePuedeEmitir: false });
    expect(estados.get(enDuda)).toEqual({ estadoSii: 'trabada', boletaSePuedeEmitir: false });
    expect(estados.get(rechazada)).toEqual({ estadoSii: 'rechazada', boletaSePuedeEmitir: false });
    expect(estados.get(sinFolios)).toEqual({ estadoSii: 'sin_boleta', boletaSePuedeEmitir: true });
    expect(estados.get(reintentando)).toEqual({ estadoSii: 'sin_boleta', boletaSePuedeEmitir: false });
    expect(estados.get(interno)).toEqual({ estadoSii: null, boletaSePuedeEmitir: false });
  });

  it('el detalle de la venta trae lo mismo', async () => {
    const sinFolios = await venta();
    await intento(sinFolios, { fracaso: true, error: true });

    const respuesta = await http.get(`/ventas/${sinFolios}`);

    expect(respuesta.body).toMatchObject({ estadoSii: 'sin_boleta', boletaSePuedeEmitir: true });
  });

  it('si el negocio no emite, una venta sin documento no es "sin boleta"', async () => {
    await dataSource.query(`DELETE FROM tenancy_configuraciones WHERE tenant_id = $1`, [TENANT_ID_PRUEBA]);
    const venta1 = await venta();
    await intento(venta1, { fracaso: true, error: true });

    expect((await estadosDeLaLista()).get(venta1)).toEqual({ estadoSii: null, boletaSePuedeEmitir: false });
  });

  it('el comprobante interno cuya fila se trabó por otra cosa no aparece como sin boleta', async () => {
    const interno = await venta('ticket');
    await intento(interno, { fracaso: true, error: true, tipoDocumento: 'ticket' });

    expect((await estadosDeLaLista()).get(interno)).toEqual({ estadoSii: null, boletaSePuedeEmitir: false });
    expect((await http.get('/fiscal/boletas/estado')).body).toEqual({ trabadas: 0, sinBoleta: 0, paraEmitir: 0 });
  });

  it('GET /fiscal/boletas/estado cuenta lo trabado y lo que quedó sin boleta, para el aviso del Resumen', async () => {
    await documento(await venta(), { estado: 'timbrado', timbradoHace: 90 });
    await documento(await venta(), { estado: 'enviado', timbradoHace: 3000, sobre: { estado: 'enviado', hace: 49 * 60 } });
    await documento(await venta(), { estado: 'timbrado', timbradoHace: 5 });
    await intento(await venta(), { fracaso: true, error: true });
    await intento(await venta(), { fracaso: false, error: true });

    const respuesta = await http.get('/fiscal/boletas/estado');

    expect(respuesta.status).toBe(200);
    expect(respuesta.body).toEqual({ trabadas: 2, sinBoleta: 2, paraEmitir: 1 });
  });

  it('emitir sin folios no toca la venta y dice qué cargar', async () => {
    const sinFolios = await venta();
    const fila = await intento(sinFolios, { fracaso: true, error: true });

    const respuesta = await http.post('/fiscal/boletas/emitir-sin-boleta').send({ ventaIds: [sinFolios] });

    expect(respuesta.status).toBe(409);
    const cuerpo = respuesta.body as { code: string; message: string };
    expect(cuerpo.code).toBe('FALTAN_FOLIOS_PARA_EMITIR');
    expect(cuerpo.message).toContain('Todavía no tienes folios de boleta');
    const [sigue] = await dataSource.query<Array<{ fracasado_en: Date | null }>>(
      `SELECT fracasado_en FROM outbox_events WHERE id = $1`,
      [fila],
    );
    expect(sigue.fracasado_en).not.toBeNull();
  });

  it('con folios, la venta vuelve a la cola con el reintento de siempre, y queda en la bitácora', async () => {
    expect((await http.post('/fiscal/cafs').send({ tipoDte: 39, cantidad: 50 })).status).toBe(201);
    const sinFolios = await venta();
    const fila = await intento(sinFolios, { fracaso: true, error: true });
    const otra = await venta();
    const filaOtra = await intento(otra, { fracaso: true, error: true });

    const respuesta = await http.post('/fiscal/boletas/emitir-sin-boleta').send({ ventaIds: [sinFolios] });

    expect(respuesta.status).toBe(200);
    expect(respuesta.body).toEqual({ emitidas: 1, sinFolios: 0 });
    const filas = await dataSource.query<Array<{ id: string; fracasado_en: Date | null; attempts: number }>>(
      `SELECT id, fracasado_en, attempts FROM outbox_events WHERE id = ANY($1::uuid[])`,
      [[fila, filaOtra]],
    );
    const porId = new Map(filas.map((f) => [f.id, f]));
    // La elegida vuelve a la cola; la otra no se toca.
    expect(porId.get(fila)).toMatchObject({ fracasado_en: null, attempts: 0 });
    expect(porId.get(filaOtra)?.fracasado_en).not.toBeNull();
    const [anotada] = await dataSource.query<Array<{ que: string; detalle: string }>>(
      `SELECT que, detalle FROM identidad_auditoria WHERE tenant_id = $1 AND que = 'venta.boletas-emitidas'`,
      [TENANT_ID_PRUEBA],
    );
    expect(anotada?.detalle).toBe('Emitió la boleta de una venta que había quedado sin boleta');
  });

  it('el cajero ve cuántas hay, pero solo un administrador puede emitir', async () => {
    const token = await tokenDeUsuarioCon(app, entorno.tenantId, { esAdmin: false, modulos: ['ventas'] });
    const servidor = app.getHttpServer() as Parameters<typeof request>[0];
    const con = (pedido: request.Test) =>
      pedido.set('X-Tenant', entorno.tenantId).set('X-Sucursal', SUCURSAL_ID_PRUEBA).set('Authorization', `Bearer ${token}`);

    expect((await con(request(servidor).post('/fiscal/boletas/emitir-sin-boleta')).send({})).status).toBe(403);
    expect((await con(request(servidor).get('/fiscal/boletas/estado'))).status).toBe(200);
  });

  /**
   * EL ENVÍO EN DUDA, DEL LOG A LA CAMPANA Y AL BOTÓN. Un sobre que el SII no
   * contestó queda retenido; antes solo lo sabía el log del servidor.
   */
  describe('el envío que el SII no contestó', () => {
    async function enDuda(): Promise<{ ventaId: string; sobreId: string }> {
      const ventaId = await venta();
      await documento(ventaId, { estado: 'timbrado', timbradoHace: 40, sobre: { estado: 'enviando', hace: 30 } });
      const [sobre] = await dataSource.query<Array<{ id: string }>>(
        `SELECT s.id FROM sobres_envio s JOIN documentos_tributarios dt ON dt.sobre_id = s.id WHERE dt.documento_origen_id = $1`,
        [ventaId],
      );
      return { ventaId, sobreId: sobre.id };
    }

    const comoCajero = async (modulos: string[]) => {
      const token = await tokenDeUsuarioCon(app, entorno.tenantId, { esAdmin: false, modulos });
      const servidor = app.getHttpServer() as Parameters<typeof request>[0];
      return (pedido: (s: ReturnType<typeof request>) => request.Test) =>
        pedido(request(servidor)).set('X-Tenant', entorno.tenantId).set('X-Sucursal', SUCURSAL_ID_PRUEBA).set('Authorization', `Bearer ${token}`);
    };

    it('el administrador ve el envío con sus folios y la venta de cada uno; el cajero no', async () => {
      const { ventaId, sobreId } = await enDuda();
      // Uno recién salido (dentro de los 15 minutos) todavía no es duda.
      const reciente = await venta();
      await documento(reciente, { estado: 'timbrado', timbradoHace: 5, sobre: { estado: 'enviando', hace: 5 } });

      const respuesta = await http.get('/fiscal/boletas/envios-en-duda');

      expect(respuesta.status).toBe(200);
      expect(respuesta.body).toEqual([
        expect.objectContaining({ sobreId, tipoSobre: 'boleta', cantidadDocumentos: 1, documentos: [expect.objectContaining({ tipoDte: 39, ventaId })] }),
      ]);
      const cajero = await comoCajero(['ventas', 'fiscal']);
      expect((await cajero((s) => s.get('/fiscal/boletas/envios-en-duda'))).status).toBe(403);
      expect((await cajero((s) => s.post(`/fiscal/procesos/sobres/${sobreId}/resolver-envio`).send({ llego: false }))).status).toBe(403);
    });

    it('"no llegó": los folios vuelven a la cola, el envío deja de estar en duda y queda en la bitácora', async () => {
      const { sobreId } = await enDuda();

      const respuesta = await http.post(`/fiscal/procesos/sobres/${sobreId}/resolver-envio`).send({ llego: false });

      expect(respuesta.status).toBe(201);
      expect(respuesta.body).toMatchObject({ sobreId, estado: 'fallido' });
      expect((await http.get('/fiscal/boletas/envios-en-duda')).body).toEqual([]);
      const [anotada] = await dataSource.query<Array<{ detalle: string }>>(
        `SELECT detalle FROM identidad_auditoria WHERE tenant_id = $1 AND que = 'venta.envio-revisado'`,
        [TENANT_ID_PRUEBA],
      );
      expect(anotada?.detalle).toBe('Revisó con el SII un envío sin respuesta: no llegó, sus folios vuelven a salir');
    });

    it('la corrida del envío le deja el aviso en la campana al administrador, una vez', async () => {
      await enDuda();
      const enviar = app.get(EnviarSobresPendientesUseCase);

      await TenantContext.run(TENANT_ID_PRUEBA, () => enviar.execute());
      await TenantContext.run(TENANT_ID_PRUEBA, () => enviar.execute());

      const avisos = ((await http.get('/notificaciones')).body as Array<{ tipo: string; titulo: string }>).filter(
        (n) => n.tipo === 'envio_en_duda',
      );
      expect(avisos).toHaveLength(1);
      expect(avisos[0].titulo).toBe('Un envío al SII quedó sin respuesta');
    });
  });
});
