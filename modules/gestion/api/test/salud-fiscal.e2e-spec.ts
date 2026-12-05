/**
 * `/salud/fiscal`: las preguntas que antes solo se contestaban entrando a la
 * base a mano.
 *
 * Va contra Postgres real porque lo que se prueba son las consultas. Los casos
 * se arman insertando filas directo, que es la única forma de tener un DTE
 * "timbrado hace tres horas" o un sobre "enviado hace tres días" sin esperar
 * ese tiempo ni mover el reloj del sistema.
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
} from './utils/app-de-pruebas';
import { TENANT_ID_PRUEBA } from './utils/variables-de-entorno';
import { SaludFiscal } from '@shared/infrastructure/nest/salud-fiscal.query';

describe('GET /salud/fiscal · si el circuito fiscal está sano', () => {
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
  });

  afterAll(async () => {
    await cerrarApp(app);
  });

  const haceHoras = (horas: number) => new Date(Date.now() - horas * 3_600_000);

  /**
   * AYER EN DÍAS CHILENOS, que es por lo que pregunta la consulta.
   *
   * La columna `dia` guarda el día de calendario del comerciante, así que
   * `/salud/fiscal` calcula "ayer" en America/Santiago. Sembrar con el `now()`
   * del servidor —UTC en el CI y en Railway— daba OTRO día entre medianoche y
   * las 04:00 UTC, y ahí estas dos pruebas se ponían rojas solas, por la hora a
   * la que se corrieran.
   *
   * Es 24 horas atrás y después el día chileno, en ese orden: al revés, restarle
   * un día al calendario local daría otra fecha los dos domingos al año en que
   * Chile cambia la hora.
   */
  const AYER_CHILENO = "((now() - interval '24 hours') AT TIME ZONE 'America/Santiago')::date";

  /** El cuerpo tipado: `respuesta.body` de supertest es `any`. */
  const consultarSalud = async (): Promise<SaludFiscal> =>
    (await http.get('/salud/fiscal')).body as SaludFiscal;

  async function timbrarDocumento(opciones: { hace: number; conSobre: boolean }): Promise<void> {
    await dataSource.query(
      `INSERT INTO documentos_tributarios
         (id, tenant_id, tipo_dte, documento_origen_id, estado, folio, datos_origen, timbrado_en, sobre_id)
       VALUES (gen_random_uuid(), $1, 39, gen_random_uuid(), 'timbrado', 1, '{}'::jsonb, $2, $3)`,
      [TENANT_ID_PRUEBA, haceHoras(opciones.hace), opciones.conSobre ? await unSobre() : null],
    );
  }

  async function unSobre(estado = 'resuelto', hace = 1): Promise<string> {
    const [fila] = await dataSource.query<Array<{ id: string }>>(
      `INSERT INTO sobres_envio
         (id, tenant_id, tipo_sobre, rut_emisor, track_id, estado, cantidad_documentos, enviado_en, proxima_consulta_en)
       VALUES (gen_random_uuid(), $1, 'boleta', '76123456-7', 'trk-' || gen_random_uuid(), $2, 1, $3, now())
       RETURNING id`,
      [TENANT_ID_PRUEBA, estado, haceHoras(hace)],
    );
    return fila.id;
  }

  it('con todo al día responde ok, sin alertas', async () => {
    // El RCOF de ayer tiene que existir, si no la alerta salta con razón.
    await dataSource.query(
      `INSERT INTO fiscal_rcof_envios (id, tenant_id, dia, secuencia, track_id, xml, estado, enviado_en)
       VALUES (gen_random_uuid(), $1, ${AYER_CHILENO}, 1, 'trk-1', '<xml/>', 'aceptado', now())`,
      [TENANT_ID_PRUEBA],
    );

    const respuesta = await http.get('/salud/fiscal');
    const salud = respuesta.body as SaludFiscal;

    expect(respuesta.status).toBe(200);
    expect(salud.ok).toBe(true);
    expect(salud.alertas).toEqual([]);
  });

  it('CUENTA LOS DOCUMENTOS TIMBRADOS QUE NO SALIERON, que es el que cuesta plata', async () => {
    // El plazo legal de la boleta es una hora. Un DTE timbrado hace tres horas
    // sin sobre significa que el cron que arma sobres dejó de correr, y hoy eso
    // no se veía por ningún lado: el sistema responde 200 y sigue vendiendo.
    await timbrarDocumento({ hace: 3, conSobre: false });
    await timbrarDocumento({ hace: 5, conSobre: false });
    // Este recién se timbró: todavía está en plazo y no cuenta.
    await timbrarDocumento({ hace: 0, conSobre: false });

    const salud = await consultarSalud();

    expect(salud.timbradosSinEnviar).toBe(2);
    expect(salud.ok).toBe(false);
    expect(salud.alertas.join(' ')).toMatch(/plazo legal de la boleta/);
  });

  it('no cuenta el que ya salió en un sobre', async () => {
    await timbrarDocumento({ hace: 5, conSobre: true });

    const salud = await consultarSalud();

    expect(salud.timbradosSinEnviar).toBe(0);
  });

  it('cuenta los sobres que llevan más de 48 h sin veredicto', async () => {
    await unSobre('enviado', 72);
    await unSobre('enviado', 1); // este todavía es "el SII está lento"

    const salud = await consultarSalud();

    expect(salud.sobresSinVeredicto).toBe(1);
    expect(salud.alertas.join(' ')).toMatch(/veredicto/);
  });

  it('avisa si el reporte diario de anoche no corrió', async () => {
    const salud = await consultarSalud();

    expect(salud.rcofDeAyer).toBeNull();
    expect(salud.alertas.join(' ')).toMatch(/RCOF/);
  });

  it('y si corrió pero el SII lo rechazó, también', async () => {
    await dataSource.query(
      `INSERT INTO fiscal_rcof_envios (id, tenant_id, dia, secuencia, track_id, xml, estado, enviado_en)
       VALUES (gen_random_uuid(), $1, ${AYER_CHILENO}, 1, 'trk-2', '<xml/>', 'rechazado', now())`,
      [TENANT_ID_PRUEBA],
    );

    const salud = await consultarSalud();

    expect(salud.rcofDeAyer).toBe('rechazado');
    expect(salud.alertas.join(' ')).toMatch(/rechazado/);
  });

  it('informa la cola del outbox y hace cuánto espera la más vieja', async () => {
    await dataSource.query(
      `INSERT INTO outbox_events
         (id, tenant_id, aggregate_id, event_name, occurred_on, payload, published_at, attempts, created_at)
       VALUES (gen_random_uuid(), $1, gen_random_uuid(), 'algo.paso', now(), '{}'::jsonb, NULL, 0, $2)`,
      [TENANT_ID_PRUEBA, haceHoras(2)],
    );

    const salud = await consultarSalud();

    expect(salud.outboxPendientes).toBe(1);
    expect(salud.outboxMasViejoEnMinutos).toBeGreaterThanOrEqual(119);
    expect(salud.alertas.join(' ')).toMatch(/outbox/);
  });

  it('no es público: son datos del negocio', async () => {
    // El `/salud` de al lado sí lo es, porque solo dice "estoy vivo".
    // eslint-disable-next-line @typescript-eslint/no-unsafe-argument -- getHttpServer() es `any` en Nest
    const sinToken = await request(app.getHttpServer()).get('/salud/fiscal');

    expect(sinToken.status).toBe(401);
  });
});
