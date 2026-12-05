/**
 * LA CERTIFICACIÓN GUIADA DE BOLETA, DE PUNTA A PUNTA (PRD de la certificación
 * guiada): el dueño marca sus pasos y sube los folios de prueba, la consola de
 * la plataforma emite el set, pregunta cómo le fue y manda el reporte.
 *
 * Contra Postgres y la app real, con `FISCAL_MODO=simulado`: el set va a un SII
 * de mentira que acepta todo. Que el adaptador de verdad vaya SIEMPRE al
 * ambiente de pruebas lo prueba su propio spec.
 */
import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { armarCafDePruebas } from '@modules/fiscal/infrastructure/sii/caf-de-pruebas';
import { armarCertificadoDePruebas } from '@modules/fiscal/infrastructure/sii/certificado-de-pruebas';
import { AppDePruebas, ClienteDePruebas, cerrarApp, crearAppDePruebas, limpiarTablas } from './utils/app-de-pruebas';
import { TENANT_ID_PRUEBA, USUARIO_ID_PRUEBA } from './utils/variables-de-entorno';

const RUT = '76086428-5';

interface Lectura {
  pasoActual: string;
  empezada: boolean;
  foliosDePrueba: { libres: number } | null;
  envios: Array<{ trackId: string }>;
  envioAceptado: { estado: string } | null;
  reporte: { trackId: string } | null;
  faltaParaElSet: string[];
}

const lectura = (respuesta: { body: unknown }) => respuesta.body as Lectura;

describe('La certificación guiada de boleta — E2E', () => {
  let app: INestApplication;
  let http: ClienteDePruebas;
  let entorno: AppDePruebas;
  const plataformaAntes = process.env.PLATAFORMA_USUARIOS;

  beforeAll(async () => {
    entorno = await crearAppDePruebas();
    app = entorno.app;
    http = entorno.http;
  });

  beforeEach(async () => {
    await limpiarTablas(app);
    process.env.PLATAFORMA_USUARIOS = USUARIO_ID_PRUEBA;
    // La consola exige que el de la lista sea el dueño de su negocio (#161).
    await app.get(DataSource).query(`UPDATE identidad_usuarios SET es_dueno = true WHERE id = $1`, [USUARIO_ID_PRUEBA]);
  });

  afterAll(async () => {
    if (plataformaAntes === undefined) delete process.env.PLATAFORMA_USUARIOS;
    else process.env.PLATAFORMA_USUARIOS = plataformaAntes;
    await cerrarApp(app);
  });

  async function emisorCargado(): Promise<void> {
    const guardado = await http.put('/emisor').send({
      rut: RUT,
      razonSocial: 'Almacén La Esquina SpA',
      giro: 'Venta al por menor en almacenes',
      actividadEconomica: [472101],
      direccionOrigen: 'Pelantaro 1042',
      comunaOrigen: 'Tomé',
      fechaResolucion: '2026-09-01',
      numeroResolucion: 0,
    });
    expect(guardado.status).toBe(200);
  }

  async function certificadoCargado(): Promise<void> {
    const juguete = armarCertificadoDePruebas({ rut: '11111111-1', nombre: 'Firmante de Pruebas' });
    const subido = await http
      .post('/fiscal/certificados/leer')
      .send({ pfxBase64: Buffer.from(juguete.pfx).toString('base64'), password: juguete.password });
    expect([subido.status, JSON.stringify(subido.body)]).toEqual([201, expect.any(String)]);
  }

  const cafDePrueba = () => armarCafDePruebas({ rutEmisor: RUT, razonSocial: 'X', tipoDte: 39, desde: 1, hasta: 20 }).xml;

  it('recorre la certificación entera, entre el dueño y la consola', async () => {
    // El dueño ve dónde empezar, sin nada creado todavía.
    const inicio = await http.get('/fiscal/certificacion');
    expect(inicio.status).toBe(200);
    expect(lectura(inicio)).toMatchObject({ empezada: false, pasoActual: 'postulado' });

    // Sus pasos en el sitio del SII.
    expect(lectura(await http.post('/fiscal/certificacion/pasos/postulado').send({ dia: '2026-09-10' })).pasoActual).toBe(
      'set_pedido',
    );
    expect(lectura(await http.post('/fiscal/certificacion/pasos/set_pedido').send({})).pasoActual).toBe('folios_de_prueba');

    // Los folios de prueba.
    await emisorCargado();
    const conFolios = await http.post('/fiscal/certificacion/folios-de-prueba').send({ cafXml: cafDePrueba() });
    expect(conFolios.status).toBe(201);
    expect(lectura(conFolios).foliosDePrueba?.libres).toBe(20);

    // La consola emite el set: primero dice qué falta, después lo manda.
    const sinCertificado = await http.post(`/plataforma/certificaciones/${TENANT_ID_PRUEBA}/set`);
    expect(sinCertificado.status).toBe(409);
    expect((sinCertificado.body as { code: string }).code).toBe('FALTA_PARA_EMITIR_EL_SET');

    await certificadoCargado();
    const emitido = await http.post(`/plataforma/certificaciones/${TENANT_ID_PRUEBA}/set`);
    expect(emitido.status).toBe(201);
    expect(lectura(emitido).envios).toHaveLength(1);
    expect(lectura(emitido).foliosDePrueba?.libres).toBe(15);

    const consultado = await http.post(`/plataforma/certificaciones/${TENANT_ID_PRUEBA}/set/estado`);
    expect(lectura(consultado).envioAceptado?.estado).toBe('EPR');

    const reportado = await http.post(`/plataforma/certificaciones/${TENANT_ID_PRUEBA}/reporte`);
    expect(lectura(reportado).reporte?.trackId).toEqual(expect.any(String));
    expect(lectura(reportado).pasoActual).toBe('revision_pedida');

    // El dueño informa el envío; la aprobación la puede marcar la consola.
    expect(lectura(await http.post('/fiscal/certificacion/pasos/revision_pedida').send({})).pasoActual).toBe('set_aprobado');
    expect(
      lectura(await http.post(`/plataforma/certificaciones/${TENANT_ID_PRUEBA}/pasos/set_aprobado`).send({})).pasoActual,
    ).toBe('declaracion');

    await http.put('/fiscal/certificacion/sistema-gratuito').send({ usa: false });
    expect(lectura(await http.post('/fiscal/certificacion/pasos/declaracion').send({})).pasoActual).toBe('completa');

    const listado = await http.get('/plataforma/certificaciones');
    expect(listado.status).toBe(200);
    expect(listado.body).toMatchObject({
      certificaciones: [expect.objectContaining({ negocioId: TENANT_ID_PRUEBA, pasoActual: 'completa' })],
    });
  });

  it('LOS FOLIOS DE PRUEBA van cifrados a la certificación, y nunca a la tabla de folios de verdad', async () => {
    await http.post('/fiscal/certificacion/pasos/postulado').send({ dia: '2026-09-10' });
    await emisorCargado();
    const xml = cafDePrueba();
    expect((await http.post('/fiscal/certificacion/folios-de-prueba').send({ cafXml: xml })).status).toBe(201);

    const ds = app.get(DataSource);
    const [fila] = await ds.query<Array<{ caf: Buffer }>>(
      `SELECT caf_cifrado AS caf FROM fiscal_certificaciones WHERE tenant_id = $1`,
      [TENANT_ID_PRUEBA],
    );
    expect(fila.caf).not.toBeNull();
    expect(fila.caf.toString('latin1')).not.toContain('<AUTORIZACION');
    const [{ cuantos }] = await ds.query<Array<{ cuantos: string }>>(
      `SELECT count(*) AS cuantos FROM cafs WHERE tenant_id = $1`,
      [TENANT_ID_PRUEBA],
    );
    expect(Number(cuantos)).toBe(0);
  });

  it('rechaza los folios de producción con el motivo', async () => {
    await http.post('/fiscal/certificacion/pasos/postulado').send({ dia: '2026-09-10' });
    await emisorCargado();
    const deProduccion = cafDePrueba().replace('<IDK>100</IDK>', '<IDK>300</IDK>');

    const respuesta = await http.post('/fiscal/certificacion/folios-de-prueba').send({ cafXml: deProduccion });

    expect(respuesta.status).toBe(409);
    expect(respuesta.body).toMatchObject({ code: 'FOLIOS_DE_PRUEBA_NO_SIRVEN' });
    expect((respuesta.body as { message: string }).message).toContain('PRODUCCIÓN');
  });

  it('un paso fuera de orden contesta qué falta', async () => {
    const respuesta = await http.post('/fiscal/certificacion/pasos/set_pedido').send({});
    expect(respuesta.status).toBe(409);
    expect((respuesta.body as { message: string }).message).toContain('postular');
  });

  it('un paso que no existe es un 400', async () => {
    expect((await http.post('/fiscal/certificacion/pasos/inventado').send({})).status).toBe(400);
  });

  it('la consola de certificaciones es solo para la plataforma', async () => {
    delete process.env.PLATAFORMA_USUARIOS;
    expect((await http.get('/plataforma/certificaciones')).status).toBe(403);
    expect((await http.post(`/plataforma/certificaciones/${TENANT_ID_PRUEBA}/set`)).status).toBe(403);
  });
});
