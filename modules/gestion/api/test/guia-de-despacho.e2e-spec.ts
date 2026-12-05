/**
 * LA GUÍA DE DESPACHO ELECTRÓNICA (DTE 52), de punta a punta en modo simulado
 * (24-10-2026): sin folios de guía el despacho sale con su guía interna y la
 * pantalla lo sabe; con folios, despachar emite la guía electrónica con un
 * folio de guía, su papel, y la cola de envío al SII.
 */
import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import {
  AppDePruebas,
  ClienteDePruebas,
  cerrarApp,
  conClaveDeAdminE2E,
  crearAppDePruebas,
  limpiarTablas,
  sembrarConfiguracionDePruebas,
} from './utils/app-de-pruebas';
import { TENANT_ID_PRUEBA } from './utils/variables-de-entorno';

describe('La guía de despacho electrónica — E2E HTTP', () => {
  let app: INestApplication;
  let entorno: AppDePruebas;
  let http: ClienteDePruebas;
  let base: DataSource;

  beforeAll(async () => {
    entorno = await crearAppDePruebas(TENANT_ID_PRUEBA);
    app = entorno.app;
    http = entorno.http;
    base = app.get(DataSource);
  });

  beforeEach(async () => {
    await limpiarTablas(app);
    await sembrarConfiguracionDePruebas(base);
    await conClaveDeAdminE2E(app);
  });

  afterAll(async () => {
    await cerrarApp(app);
  });

  async function almacen(): Promise<string> {
    const registrado = await http.post('/clientes').send({ nombre: 'Almacén Doña Rosa', rut: '76.543.210-3' });
    expect(registrado.status).toBe(201);
    const id = (registrado.body as { id: string }).id;
    const ficha = await http.patch(`/clientes/${id}`).send({
      razonSocial: 'Almacén Doña Rosa Limitada',
      giro: 'Almacén',
      direccion: 'O Higgins 456',
      comuna: 'Talcahuano',
      ciudad: 'Concepción',
    });
    expect(ficha.status).toBeLessThan(300);
    return id;
  }

  async function despachar(clienteId: string): Promise<string> {
    const creado = await http.post('/remitos').send({
      clienteId,
      fecha: new Date().toISOString(),
      items: [{ descripcion: 'Pan amasado', cantidad: 30, precioUnitario: 350 }],
    });
    expect(creado.status).toBe(201);
    const id = (creado.body as { id: string }).id;
    expect((await http.post(`/remitos/${id}/emitir`)).status).toBeLessThan(300);
    return id;
  }

  it('sin folios de guía sale interna, y con folios sale al SII con su folio y su papel', async () => {
    const clienteId = await almacen();

    expect((await http.get('/fiscal/guias/estado')).body).toEqual({
      electronica: false,
      motivo: 'sin_folios',
      foliosDisponibles: 0,
    });
    const interna = await despachar(clienteId);
    expect((await http.get(`/fiscal/guias/${interna}`)).status).toBe(404);

    // Los folios de factura no sirven para la guía: cada tipo tiene los suyos.
    expect((await http.post('/fiscal/cafs').send({ tipoDte: 33, cantidad: 10 })).status).toBe(201);
    expect(((await http.get('/fiscal/guias/estado')).body as { motivo: string }).motivo).toBe('sin_folios');
    expect((await http.post('/fiscal/cafs').send({ tipoDte: 52, cantidad: 10 })).status).toBe(201);
    expect((await http.get('/fiscal/guias/estado')).body).toEqual({
      electronica: true,
      motivo: null,
      foliosDisponibles: 10,
    });

    const electronica = await despachar(clienteId);
    const guia = await http.get(`/fiscal/guias/${electronica}`);
    expect(guia.status).toBe(200);
    expect(guia.body).toMatchObject({ tipoDte: 52, folio: expect.any(Number), estado: 'timbrado' });

    const fila: unknown = await base.query(
      `SELECT tipo_dte, datos_origen->>'indicadorTraslado' AS ind, datos_origen->'totales'->>'total' AS total
         FROM documentos_tributarios WHERE documento_origen_id = $1`,
      [electronica],
    );
    // 30 a $350 con IVA son $10.500, lo mismo que dirá la factura (24-10-2026).
    expect(fila).toEqual([{ tipo_dte: 52, ind: '1', total: '10500' }]);

    const papel = await http.get(`/fiscal/guias/${electronica}/pdf`);
    expect(papel.status).toBe(200);
    expect(papel.headers['content-type']).toContain('application/pdf');
    // La interna no ganó guía electrónica después.
    expect((await http.get(`/fiscal/guias/${interna}`)).status).toBe(404);

    // Y viaja al SII por el mismo camino que la factura: sobre, envío y veredicto.
    const certificado = await http.post('/fiscal/certificados').send({
      rutContribuyente: '76.123.456-0',
      serie: 'SERIE-TEST-001',
      notValidAfter: '2030-01-01T00:00:00.000Z',
    });
    expect(certificado.status).toBe(201);
    process.env.FISCAL_SIMULADOR_VEREDICTO = 'aceptado';
    const envio = await http.post('/fiscal/procesos/enviar-sobres');
    expect(envio.status).toBe(201);
    expect((envio.body as { enviados: number }).enviados).toBe(1);
    await base.query(
      `UPDATE sobres_envio SET proxima_consulta_en = now() - interval '1 minute' WHERE tenant_id = $1 AND estado = 'enviado'`,
      [TENANT_ID_PRUEBA],
    );
    expect((await http.post('/fiscal/procesos/consultar-veredictos')).status).toBe(201);
    expect(((await http.get(`/fiscal/guias/${electronica}`)).body as { estado: string }).estado).toBe('aceptado');

    // Y el libro de guías del mes, para entregarlo si el SII lo pide.
    const hoy = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Santiago', year: 'numeric', month: '2-digit' }).format(new Date());
    const libro = await http.get(`/fiscal/libro-de-guias?periodo=${hoy}&folioNotificacion=77`).buffer(true).parse((res, fin) => {
      const partes: Buffer[] = [];
      res.on('data', (p: Buffer) => partes.push(p));
      res.on('end', () => fin(null, Buffer.concat(partes)));
    });
    expect(libro.status).toBe(200);
    expect(libro.headers['content-disposition']).toContain(`libro-de-guias-${hoy}.xml`);
    const xml = (libro.body as Buffer).toString('latin1');
    expect(xml).toContain('<FolioNotificacion>77</FolioNotificacion>');
    expect(xml).toContain(`<Folio>${(guia.body as { folio: number }).folio}</Folio>`);
    expect(xml).toContain('<TotGuiaVenta>1</TotGuiaVenta>');
    expect((await http.get('/fiscal/libro-de-guias?periodo=octubre')).status).toBe(409);
  });

  it('la guía rechazada que se volvió a mandar deja su folio anulado en el libro (24-10-2026)', async () => {
    const clienteId = await almacen();
    expect((await http.post('/fiscal/cafs').send({ tipoDte: 52, cantidad: 10 })).status).toBe(201);
    const remito = await despachar(clienteId);
    const [antes] = (await base.query(
      `SELECT id, folio FROM documentos_tributarios WHERE documento_origen_id = $1`,
      [remito],
    )) as Array<{ id: string; folio: number }>;
    // El SII la rechazó; el administrador la vuelve a mandar con folio nuevo.
    await base.query(`UPDATE documentos_tributarios SET estado = 'rechazado' WHERE id = $1`, [antes.id]);
    const reemision = await http.post(`/fiscal/procesos/dte/${antes.id}/reemitir`);
    expect(reemision.status).toBe(201);
    const folioNuevo = (reemision.body as { folioNuevo: number }).folioNuevo;
    expect(folioNuevo).not.toBe(Number(antes.folio));

    const hoy = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Santiago', year: 'numeric', month: '2-digit' }).format(new Date());
    const libro = await http.get(`/fiscal/libro-de-guias?periodo=${hoy}&folioNotificacion=77`).buffer(true).parse((res, fin) => {
      const partes: Buffer[] = [];
      res.on('data', (p: Buffer) => partes.push(p));
      res.on('end', () => fin(null, Buffer.concat(partes)));
    });
    expect(libro.status).toBe(200);
    const xml = (libro.body as Buffer).toString('latin1');
    expect(xml).toContain(`<Folio>${antes.folio}</Folio>\r\n<Anulado>1</Anulado>`);
    expect(xml).toContain(`<Folio>${folioNuevo}</Folio>`);
    expect(xml).toContain('<TotFolAnulado>1</TotFolAnulado>');
  });
});
