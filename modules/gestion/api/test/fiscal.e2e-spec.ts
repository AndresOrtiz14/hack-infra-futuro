import { AmbienteSii } from '@modules/fiscal/domain/value-objects/ambiente-sii.vo';
/**
 * Suite de integración HTTP del módulo `fiscal` (core): administración de CAF
 * (folios) y certificado digital (`fiscal-admin.controller.ts`), el ciclo del
 * DTE por sobre (`fiscal-procesos.controller.ts`) y su cara de lectura
 * (`dte.controller.ts`). Ver esos tres controllers para las rutas y DTOs
 * exactos que ejercitan estos tests.
 *
 * El ciclo de un DTE es `pendiente → timbrado → enviado → aceptado|rechazado`
 * (spec.md del módulo). En producción "enviado→aceptado" lo maneja un cron de
 * polling con pacing propio (`SobreEnvio.proximaConsultaEn`, agendado ~10 min
 * en el futuro); en tests los crons están apagados
 * (`FISCAL_ENVIAR_SOBRES_ENABLED`/`FISCAL_CONSULTAR_VEREDICTOS_ENABLED`, ver
 * `test/utils/variables-de-entorno.ts`) así que este suite empuja el ciclo A
 * MANO con los endpoints manuales de `fiscal-procesos.controller.ts`
 * (`POST /fiscal/procesos/enviar-sobres` y `.../consultar-veredictos`) — el
 * mismo mecanismo que reutiliza `test/ventas.e2e-spec.ts` para poder emitir
 * notas de crédito/débito (que exigen la venta "congelada").
 *
 * `FISCAL_SIMULADOR_VEREDICTO=aceptado` (ver variables-de-entorno.ts) hace
 * que `MockSimpleApiEmisorDteAdapter.consultarEstadoSobre` (el adapter que se
 * cablea cuando `FISCAL_MODO=simulado`, ver `fiscal.module.ts`) devuelva
 * "aceptado" para cualquier sobre — así se puede llegar a `aceptado` sin red
 * real al SII. Lo que NO es alcanzable sin crons/red queda documentado en el
 * describe.skip al final del archivo.
 */
import { INestApplication } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import request from 'supertest';
import { AppDePruebas, ClienteDePruebas, cerrarApp, crearAppDePruebas, limpiarTablas, sembrarConfiguracionDePruebas } from './utils/app-de-pruebas';

// La describe final de este archivo migra `scripts/verificar-f5-folio-concurrente.ts` (ya borrado).
// A diferencia del resto del archivo (todo por HTTP), esa invariante necesita acceso directo al
// repositorio TypeORM real: no hay forma de disparar 5 asignaciones de folio EN PARALELO sobre el
// MISMO CAF a través de un endpoint HTTP (emitir una venta asigna un folio como efecto colateral,
// pero cada venta pasa por su propia transacción de principio a fin — no aísla la sección crítica
// que se quiere probar). Ver el comentario del describe para el detalle del lock.
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { DomainEventBus } from '@shared/infrastructure/nest/domain-event-bus';
import { DteAceptado } from '@modules/fiscal/domain/events/dte-aceptado.event';
import { BovedaDeFirmaPort } from '@modules/fiscal/domain/ports/boveda-de-firma.port';
import { Caf } from '@modules/fiscal/domain/entities/caf.entity';
import { TipoDte } from '@modules/fiscal/domain/value-objects/tipo-dte.vo';
import { RangoFolios } from '@modules/fiscal/domain/value-objects/rango-folios.vo';
import { ArchivoCaf } from '@modules/fiscal/domain/value-objects/archivo-caf.vo';
import { CafRepository } from '@modules/fiscal/domain/repositories/caf.repository';
import { armarCertificadoDePruebas } from '@modules/fiscal/infrastructure/sii/certificado-de-pruebas';

// Ver el mismo comentario en `ventas.e2e-spec.ts`: seguro pese al warning de
// orden de imports de `variables-de-entorno.ts` porque `politicaSobresDesdeEnv()`
// (fiscal.module.ts) se lee dentro de un `useFactory` de Nest, recién cuando
// `crearAppDePruebas()` compila el `AppModule` DENTRO de `beforeAll` — este
// archivo ya terminó de cargar para entonces. Sin esto, el sobre agenda su
// primera consulta ~10 min en el futuro y `consultar-veredictos` nunca
// encontraría nada que resolver dentro de un test.
process.env.FISCAL_CONSULTA_PRIMERA_MIN = '0';

// Mismo mecanismo: una boleta timbrada NO se manda de inmediato — se acumula
// hasta 30 min (`POLITICA_SOBRES_POR_DEFECTO.ventanaBoletasMin`,
// `enviar-sobres-pendientes.use-case.ts`, RN-22 de fiscal) antes de que
// `EnviarSobresPendientesUseCase.tocaFlush()` decida mandarla, salvo que el
// sobre ya esté lleno (100 boletas). Sin este override, `POST
// /fiscal/procesos/enviar-sobres` no encuentra nada que enviar segundos
// después de emitir la venta (`procesados: 0`) dentro de un test.
process.env.FISCAL_VENTANA_BOLETAS_MIN = '0';

describe('Fiscal (CAF, certificado digital y ciclo del DTE) — E2E HTTP', () => {
  let app: INestApplication;
  let http: ClienteDePruebas;
  let entorno: AppDePruebas;

  beforeAll(async () => {
    entorno = await crearAppDePruebas();
    app = entorno.app;
    http = entorno.http;
  });

  /**
   * La configuración del negocio, en CADA test.
   *
   * `limpiarTablas` la borra, y sin ella el negocio no tiene el módulo fiscal
   * encendido: desde que la emisión es por negocio y no de toda la instalación,
   * eso significa no emitir nada. Un negocio de verdad siempre tiene su
   * configuración (se crea en el alta); el de las pruebas también tiene que
   * tenerla, o esta suite estaría probando el camino del que todavía no
   * contrató la emisión.
   */
  beforeEach(async () => {
    await limpiarTablas(app);
    await sembrarConfiguracionDePruebas(app.get(DataSource));
  });

  afterAll(async () => {
    await cerrarApp(app);
  });

  // ---------------------------------------------------------------------
  // Helpers de precondición (todo vía API real).
  // ---------------------------------------------------------------------

  /**
   * El día en que el SII autorizó los folios de prueba: hace un mes. Desde el
   * 24-10-2026 un archivo vencido (seis meses) no se carga, así que una fecha
   * fija se vencía sola con el calendario.
   */
  const AUTORIZADO = new Date(Date.now() - 30 * 24 * 3600 * 1000).toISOString().slice(0, 10);

  /** El emisor del negocio de las pruebas, con el RUT de su ficha. */
  const EMISOR_DEL_NEGOCIO = {
    rut: '76123456-0',
    razonSocial: 'Minimarket Don Pepe SpA',
    giro: 'Almacén de barrio',
    actividadEconomica: [471100],
    direccionOrigen: 'Av. Siempre Viva 742',
    comunaOrigen: 'Santiago',
    fechaResolucion: '0',
    numeroResolucion: 0,
  };

  /** Un CAF con el RUT emisor que se le pida, con la forma real del archivo del SII. */
  function cafDe(rutEmisor: string): string {
    return (
      `<AUTORIZACION><CAF version="1.0"><DA><RE>${rutEmisor}</RE><RS>Emisor</RS><TD>39</TD>` +
      `<RNG><D>1</D><H>50</H></RNG><FA>${AUTORIZADO}</FA></DA></CAF></AUTORIZACION>`
    );
  }

  async function solicitarCaf(tipoDte: number, cantidad = 100): Promise<string> {
    const respuesta = await http.post('/fiscal/cafs').send({ tipoDte, cantidad });
    expect(respuesta.status).toBe(201);
    return respuesta.body.id;
  }

  async function registrarCertificadoVigente(): Promise<string> {
    const respuesta = await http.post('/fiscal/certificados').send({
      rutContribuyente: '76.123.456-0',
      serie: 'SERIE-TEST-001',
      notValidAfter: '2030-01-01T00:00:00.000Z',
    });
    expect(respuesta.status).toBe(201);
    return respuesta.body.id;
  }

  /** Registra un cliente consumidor final (sin rut) vía la API (módulo `clientes`). */
  async function crearCliente(): Promise<string> {
    const respuesta = await http.post('/clientes').send({ nombre: 'Cliente de mostrador' });
    expect(respuesta.status).toBe(201);
    return respuesta.body.id;
  }

  /** Abre, agrega una línea y emite una boleta afecta (IVA 19%, tipo DTE 39): la precondición
   * comercial que hace falta para que fiscal tenga algo que timbrar. */
  async function emitirVentaBoleta(): Promise<string> {
    const clienteId = await crearCliente();
    const borrador = await http.post('/ventas').send({
      tipoDocumento: 'boleta',
      clienteId,
      fecha: '2026-07-10T12:00:00.000Z',
      formaPago: 'contado',
    });
    const ventaId = borrador.body.id;
    await http.post(`/ventas/${ventaId}/lineas`).send({
      linea: { descripcion: 'Notebook', cantidad: 1, precioUnitario: 50000, tasaIva: '19' },
    });
    const emitida = await http.post(`/ventas/${ventaId}/emitir`);
    expect(emitida.status).toBe(201);
    return ventaId;
  }

  async function consultarDte(origenId: string) {
    const respuesta = await http.get(`/dte/por-origen/${origenId}`);
    expect(respuesta.status).toBe(200);
    return respuesta.body;
  }

  // ---------------------------------------------------------------------
  // CAF: solicitud, carga manual y folios disponibles.
  // ---------------------------------------------------------------------

  describe('POST /fiscal/cafs — solicitar CAF', () => {
    // POST /fiscal/cafs — solicita un rango de folios al proveedor (simulado) y lo persiste.
    it('solicita un CAF y devuelve su id', async () => {
      const respuesta = await http.post('/fiscal/cafs').send({ tipoDte: 39, cantidad: 50 });

      expect(respuesta.status).toBe(201);
      expect(respuesta.body).toEqual({ id: expect.any(String) });
    });

    // POST /fiscal/cafs — `cantidad` no numérica es rechazada por el ValidationPipe (@IsInt tras
    // el @Type(() => Number): un string no numérico transforma a NaN, que no es un entero válido).
    it('rechaza una cantidad no numérica con 400', async () => {
      const respuesta = await http.post('/fiscal/cafs').send({ tipoDte: 39, cantidad: 'muchos' });

      expect(respuesta.status).toBe(400);
    });

    // POST /fiscal/cafs — un tipoDte fuera del catálogo del SII (33/34/39/41/52/56/61) es rechazado.
    it('rechaza un tipoDte fuera de catálogo con 400', async () => {
      const respuesta = await http.post('/fiscal/cafs').send({ tipoDte: 99, cantidad: 50 });

      expect(respuesta.status).toBe(400);
    });
  });

  describe('POST /fiscal/cafs/cargar — carga manual de un CAF descargado del SII', () => {
    // POST /fiscal/cafs/cargar — parsea un XML de CAF (tags <D>/<H>/<FA>/<TD>, ver
    // `caf-xml.parser.ts`) y lo persiste igual que uno solicitado por API.
    it('carga un CAF manual y queda disponible en /fiscal/folios', async () => {
      const xml =
        '<AUTORIZACION><CAF version="1.0"><DA><RE>76123456-7</RE><RS>Emisor</RS><TD>39</TD>' +
        `<RNG><D>1</D><H>50</H></RNG><FA>${AUTORIZADO}</FA></DA></CAF></AUTORIZACION>`;

      const respuesta = await http.post('/fiscal/cafs/cargar').send({ xml, tipoDte: 39 });

      expect(respuesta.status).toBe(201);
      expect(respuesta.body).toMatchObject({ success: true });

      const folios = await http.get('/fiscal/folios');
      expect(folios.body).toEqual(
        expect.arrayContaining([expect.objectContaining({ tipoDte: 39, foliosDisponibles: 50 })]),
      );
    });

    /**
     * EL ARCHIVO DE FOLIOS PRUEBA QUIÉN ES EL NEGOCIO.
     *
     * Viene firmado por el SII y adentro dice para qué RUT se emitió (`<RE>`).
     * Eso no lo escribió el comerciante. Es una prueba de identidad que llega
     * mucho antes que el primer documento aceptado, y hasta ahora la tirábamos
     * sin leerla.
     */
    it('el CAF confirma el RUT del negocio, porque lo firmó el SII', async () => {
      await sembrarConfiguracionDePruebas(app.get(DataSource));
      await http.patch('/configuracion/negocio').send({ rut: '76.123.456-0' });
      // El RUT del archivo se compara con el del emisor, el que va en la boleta
      // (01-12-2026): el emisor tiene que tener el mismo.
      expect((await http.put('/emisor').send(EMISOR_DEL_NEGOCIO)).status).toBe(200);
      expect((await http.get('/configuracion')).body.rutVerificadoEl).toBeNull();

      const respuesta = await http.post('/fiscal/cafs/cargar').send({ xml: cafDe('76123456-0'), tipoDte: 39 });

      expect(respuesta.body).toMatchObject({ success: true, rutNoCoincide: false });
      const config = await http.get('/configuracion');
      expect(config.body.rutVerificadoEl).not.toBeNull();
      expect(config.body.rutVerificadoPor).toBe('caf');

      // Y le avisamos, igual que por los otros dos caminos.
      const avisos = await http.get(
        '/notificaciones?usuarioId=00000000-0000-4000-8000-0000000000aa',
      );
      expect(avisos.body).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ titulo: 'El SII confirmó el RUT de tu negocio' }),
        ]),
      );
    });

    it('EL CAF DE OTRA EMPRESA se rechaza, no se carga y no confirma nada', async () => {
      // Es el caso que hay que atajar: con folios ajenos los documentos salen
      // rechazados, y sellar el RUT propio con el papel del vecino sería mentir.
      // Antes se guardaba igual y la pantalla decía "ya tienes folios".
      await sembrarConfiguracionDePruebas(app.get(DataSource));
      await http.patch('/configuracion/negocio').send({ rut: '76.123.456-0' });

      const respuesta = await http.post('/fiscal/cafs/cargar').send({ xml: cafDe('90749000-9'), tipoDte: 39 });

      expect(respuesta.status).toBe(409);
      expect(respuesta.body).toMatchObject({
        code: 'CAF_DE_OTRO_RUT',
        message: expect.stringContaining('Estos folios son del RUT 90749000-9'),
      });
      expect((await http.get('/configuracion')).body).toMatchObject({ rutVerificadoEl: null });
      const folios = await http.get('/fiscal/folios');
      expect(folios.body).not.toEqual(
        expect.arrayContaining([expect.objectContaining({ tipoDte: 39, foliosDisponibles: 50 })]),
      );
    });
  });

  /**
   * EL CERTIFICADO SE LEE, NO SE TIPEA.
   *
   * Para emitir al SII hay que tener uno sí o sí. Antes el comerciante tenía
   * que abrirlo con alguna herramienta y copiar a mano su RUT, su número de
   * serie (veinte dígitos hexadecimales) y su fecha de vencimiento.
   */
  describe('POST /fiscal/certificados/leer — el archivo dice sus propios datos', () => {
    // Archivos .pfx de verdad, armados en memoria: `.gitignore` bloquea `*.pfx`
    // para que un certificado real no entre nunca al repositorio.
    //
    // Se arman en `beforeAll` y NO en el cuerpo del describe: generar claves RSA
    // es sincrónico y bloquea el hilo varios segundos. Hacerlo mientras jest
    // recolecta los tests desincroniza el resto de la suite.
    const CLAVE = 'secreto123';
    let archivos: Record<string, Buffer>;
    beforeAll(() => {
      archivos = {
        'ejemplo.pfx': armarCertificadoDePruebas({ rut: '76123456-0', nombre: 'COMERCIAL LOS ANDES SPA' }).pfx,
        'otro-rut.pfx': armarCertificadoDePruebas({ rut: '12345678-5', nombre: 'PEREZ SOTO ROSA MARIA' }).pfx,
        'sin-llave.pfx': armarCertificadoDePruebas({
          rut: '76123456-0',
          nombre: 'COMERCIAL LOS ANDES SPA',
          diasDeVigencia: 900,
          sinLlave: true,
        }).pfx,
      };
    });
    const pfx = (nombre: string) => archivos[nombre].toString('base64');

    it('saca del archivo el RUT, la serie y la vigencia', async () => {
      await sembrarConfiguracionDePruebas(app.get(DataSource));
      await http.patch('/configuracion/negocio').send({ rut: '76.123.456-0' });

      const respuesta = await http
        .post('/fiscal/certificados/leer')
        .send({ pfxBase64: pfx('ejemplo.pfx'), password: CLAVE });

      expect(respuesta.status).toBe(201);
      expect(respuesta.body).toMatchObject({
        rutTitular: '76123456-0',
        nombreTitular: 'COMERCIAL LOS ANDES SPA',
        esElRutDelNegocio: true,
      });
    });

    it('y de paso CONFIRMA el RUT del negocio: lo puso la autoridad certificadora', async () => {
      // No basta con saberse el número: hay que tener el archivo y su clave.
      await sembrarConfiguracionDePruebas(app.get(DataSource));
      await http.patch('/configuracion/negocio').send({ rut: '76.123.456-0' });

      await http
        .post('/fiscal/certificados/leer')
        .send({ pfxBase64: pfx('ejemplo.pfx'), password: CLAVE });

      const config = await http.get('/configuracion');
      expect(config.body.rutVerificadoPor).toBe('certificado');
      expect(config.body.rutVerificadoEl).not.toBeNull();
    });

    /**
     * EL CASO DE UNA EMPRESA, que es el más común.
     *
     * En Chile el certificado es de una PERSONA: identifica a quien firma. Una
     * empresa firma con el de su representante legal, así que los RUT no
     * coinciden y está perfecto. Se registra igual, y no prueba nada del RUT
     * del negocio porque no lo prueba.
     */
    it('el certificado de OTRA PERSONA se acepta: es quien firma por la empresa', async () => {
      await sembrarConfiguracionDePruebas(app.get(DataSource));
      await http.patch('/configuracion/negocio').send({ rut: '76.123.456-0' });

      const respuesta = await http
        .post('/fiscal/certificados/leer')
        .send({ pfxBase64: pfx('otro-rut.pfx'), password: CLAVE });

      expect(respuesta.status).toBe(201);
      expect(respuesta.body).toMatchObject({ rutTitular: '12345678-5', esElRutDelNegocio: false });
      // Y NO sella el RUT del negocio: ese certificado no dice nada de él.
      expect((await http.get('/configuracion')).body.rutVerificadoEl).toBeNull();
    });

    /**
     * QUE EL ARCHIVO QUEDE GUARDADO, Y QUE QUEDE CIFRADO.
     *
     * Guardarlo es obligatorio: el SII pide la firma del comerciante en cada
     * documento y SimpleAPI no la almacena por nosotros. Cifrarlo también, y por
     * una razón concreta: si mañana se filtra un respaldo de la base, ahí
     * adentro están las firmas de todos los clientes. Con la llave fuera de la
     * base, ese respaldo no le sirve a nadie.
     *
     * Este test mira la fila cruda, sin pasar por el código que descifra, que es
     * la única forma de comprobar que lo guardado NO es el archivo tal cual.
     */
    it('EL ARCHIVO QUEDA EN LA BASE, Y NO SE PUEDE LEER SIN LA LLAVE', async () => {
      await sembrarConfiguracionDePruebas(app.get(DataSource));

      const alta = await http
        .post('/fiscal/certificados/leer')
        .send({ pfxBase64: pfx('ejemplo.pfx'), password: CLAVE });

      const [fila] = await app
        .get(DataSource)
        .query('SELECT pfx_cifrado, password_cifrado FROM certificados_digitales WHERE id = $1', [
          alta.body.id,
        ]);

      expect(fila.pfx_cifrado).not.toBeNull();
      // No es el archivo tal cual: si lo fuera, cualquiera con acceso a un
      // respaldo podría emitir a nombre de este negocio.
      expect(Buffer.compare(fila.pfx_cifrado, archivos['ejemplo.pfx'])).not.toBe(0);
      // Y la contraseña tampoco está escrita en claro.
      expect(fila.password_cifrado.toString('utf8')).not.toContain(CLAVE);
    });

    it('el certificado de un negocio NO aparece en la bóveda de otro', async () => {
      // Es el motivo de todo esto: antes la firma salía de una variable del
      // servidor, que es una sola, y les habría firmado a todos con la misma.
      await sembrarConfiguracionDePruebas(app.get(DataSource));
      const alta = await http
        .post('/fiscal/certificados/leer')
        .send({ pfxBase64: pfx('ejemplo.pfx'), password: CLAVE });

      const boveda = app.get(BovedaDeFirmaPort);
      const propio = await TenantContext.run(entorno.tenantId, () => boveda.abrir(alta.body.id));
      const ajeno = await TenantContext.run(randomUUID(), () => boveda.abrir(alta.body.id));

      expect(propio?.pfx).toEqual(archivos['ejemplo.pfx']);
      expect(propio?.password).toBe(CLAVE);
      expect(ajeno).toBeNull();
    });

    it('con la contraseña equivocada avisa, no revienta', async () => {
      const respuesta = await http
        .post('/fiscal/certificados/leer')
        .send({ pfxBase64: pfx('ejemplo.pfx'), password: 'la-que-no-es' });

      expect(respuesta.status).toBe(409);
      expect(respuesta.body.message).toContain('certificado');
    });

    /**
     * UN ARCHIVO SIN LLAVE NO BOTA AL BUENO (hallazgo F2.2 del ciclo fiscal,
     * 01-12-2026). Antes entraba, quedaba como el vigente y la preparación
     * decía "listo para emitir"; después cada envío al SII fallaba en silencio.
     */
    it('un archivo SIN LLAVE PRIVADA se rechaza y el que firma sigue ahí', async () => {
      const bueno = await http.post('/fiscal/certificados/leer').send({ pfxBase64: pfx('ejemplo.pfx'), password: CLAVE });

      const respuesta = await http
        .post('/fiscal/certificados/leer')
        .send({ pfxBase64: pfx('sin-llave.pfx'), password: CLAVE });

      const cuerpo = respuesta.body as { code: string; message: string };
      expect(respuesta.status).toBe(409);
      expect(cuerpo.code).toBe('CERTIFICADO_NO_LEGIBLE');
      expect(cuerpo.message).toContain('llave privada');
      const filas = await app
        .get(DataSource)
        .query<Array<{ id: string }>>('SELECT id FROM certificados_digitales WHERE tenant_id = $1', [entorno.tenantId]);
      expect(filas).toEqual([{ id: (bueno.body as { id: string }).id }]);
      expect((await http.get('/fiscal/certificados')).body).toMatchObject({ tieneFirma: true });
    });
  });

  describe('GET /fiscal/folios — resumen de folios disponibles por tipo de DTE', () => {
    // GET /fiscal/folios — sin ningún CAF solicitado, el resumen viene vacío.
    it('devuelve una lista vacía sin CAF solicitados', async () => {
      const respuesta = await http.get('/fiscal/folios');

      expect(respuesta.status).toBe(200);
      expect(respuesta.body).toEqual([]);
    });

    // GET /fiscal/folios — agrega los folios disponibles por tipo de DTE tras solicitar un CAF.
    it('refleja los folios tras solicitar un CAF', async () => {
      await solicitarCaf(33, 100);

      const respuesta = await http.get('/fiscal/folios');

      expect(respuesta.status).toBe(200);
      expect(respuesta.body).toEqual([
        expect.objectContaining({ tipoDte: 33, foliosDisponibles: 100, vencimientoMasProximo: expect.any(String) }),
      ]);
    });
  });

  // ---------------------------------------------------------------------
  // Certificado digital.
  // ---------------------------------------------------------------------

  describe('POST /fiscal/certificados — registrar certificado digital', () => {
    // POST /fiscal/certificados — registra los metadatos del certificado (no el .pfx en sí).
    it('registra un certificado y devuelve su id', async () => {
      const respuesta = await http.post('/fiscal/certificados').send({
        rutContribuyente: '76.123.456-0',
        serie: 'SERIE-TEST-001',
        notValidAfter: '2030-01-01T00:00:00.000Z',
      });

      expect(respuesta.status).toBe(201);
      expect(respuesta.body).toEqual({ id: expect.any(String) });
    });

    // POST /fiscal/certificados — una fecha inválida ("no es una fecha") es rechazada: el
    // ValidationPipe transforma el string a Date vía @Type(() => Date) y @IsDate() (class-validator)
    // exige `!isNaN(value.getTime())`, no solo `instanceof Date` — un "Invalid Date" no pasa.
    it('rechaza un notValidAfter que no es una fecha válida con 400', async () => {
      const respuesta = await http.post('/fiscal/certificados').send({
        rutContribuyente: '76.123.456-0',
        serie: 'SERIE-TEST-001',
        notValidAfter: 'fecha-invalida',
      });

      expect(respuesta.status).toBe(400);
    });
  });

  // ---------------------------------------------------------------------
  // Ciclo del DTE en modo simulado: pendiente → timbrado → enviado → aceptado.
  // ---------------------------------------------------------------------

  describe('ciclo del DTE de una venta (modo simulado, sin crons)', () => {
    // GET /dte/por-origen/:origenId — una venta que nunca llegó a fiscal (sin CAF vigente: el
    // handler de `comprobante.emitido` en fiscal falla con SinCafVigenteException, que el camino
    // rápido del bus solo loguea, ver ComprobanteEmitidoHandler) no tiene DTE: 404.
    it('responde 404 si la venta todavía no tiene DTE (sin CAF vigente)', async () => {
      const ventaId = await emitirVentaBoleta();

      const respuesta = await http.get(`/dte/por-origen/${ventaId}`);

      expect(respuesta.status).toBe(404);
    });

    // POST /ventas/:id/emitir (con CAF ya solicitado) — el DTE nace "timbrado" en el mismo camino
    // rápido del bus: recibe folio de inmediato (EmitirDteParaVentaUseCase, Track G1), sin
    // necesitar certificado ni el proveedor de envío todavía.
    it('timbra el DTE apenas se emite la venta, si hay CAF vigente', async () => {
      await solicitarCaf(39, 100);

      const ventaId = await emitirVentaBoleta();

      const dte = await consultarDte(ventaId);
      expect(dte).toMatchObject({ tipoDte: 39, estado: 'timbrado', folio: expect.any(Number) });
      expect(dte.folio).toBeGreaterThan(0);
    });

    // POST /fiscal/procesos/enviar-sobres — sin certificado vigente, no se firma nada (RN-12 de
    // fiscal): el DTE queda "timbrado" (no se pierde, se reintenta en la corrida siguiente).
    it('sin certificado vigente, enviar-sobres no avanza el DTE', async () => {
      await solicitarCaf(39, 100);
      const ventaId = await emitirVentaBoleta();

      const respuesta = await http.post('/fiscal/procesos/enviar-sobres');

      expect(respuesta.status).toBe(201);
      expect(respuesta.body).toMatchObject({ enviados: 0, fallidos: 1 });
      const dte = await consultarDte(ventaId);
      expect(dte.estado).toBe('timbrado');
    });

    // Ciclo completo alcanzable sin crons ni red real: CAF + certificado + los dos endpoints
    // manuales de fiscal-procesos dejan el DTE "aceptado" y la VENTA "congelada" (RN de ventas:
    // solo se congela con veredicto positivo del SII, ver DteVeredictoHandler).
    it('enviar-sobres + consultar-veredictos llevan el DTE a "aceptado" y congelan la venta', async () => {
      await solicitarCaf(39, 100);
      await registrarCertificadoVigente();
      const ventaId = await emitirVentaBoleta();
      expect((await consultarDte(ventaId)).estado).toBe('timbrado');

      const enviados = await http.post('/fiscal/procesos/enviar-sobres');
      expect(enviados.status).toBe(201);
      expect(enviados.body).toMatchObject({ enviados: 1, fallidos: 0, sobres: 1 });
      expect((await consultarDte(ventaId)).estado).toBe('enviado');

      const veredictos = await http.post('/fiscal/procesos/consultar-veredictos');
      expect(veredictos.status).toBe(201);
      expect(veredictos.body).toMatchObject({ veredictosResueltos: 1 });

      const dte = await consultarDte(ventaId);
      expect(dte).toMatchObject({ estado: 'aceptado', trackId: expect.stringMatching(/^SIM-/) });

      const venta = await http.get(`/ventas/${ventaId}`);
      expect(venta.body).toMatchObject({ estado: 'congelada', folio: dte.folio });
    });

    // CÓMO SABEMOS QUE EL RUT DEL NEGOCIO ES DE VERDAD.
    //
    // El dígito verificador solo prueba que el número está bien escrito: hay
    // RUTs bien formados que no son de nadie. Lo que sí lo prueba es que el SII
    // DE PRODUCCIÓN acepte un documento con ese RUT de emisor, porque los folios
    // se piden para ESE RUT y se firman con el certificado digital de ESE
    // contribuyente. Lo simulado y el SII de pruebas no prueban nada (F10 del
    // 12-11, hallazgo F5.12 del ciclo fiscal).
    it('el documento aceptado en simulado no confirma el RUT; uno de producción con el RUT del negocio, sí', async () => {
      // El TRUNCATE entre tests se lleva la configuración del tenant: sin ella
      // no hay ficha del negocio donde dejar el sello.
      await sembrarConfiguracionDePruebas(app.get(DataSource));
      await http.patch('/configuracion/negocio').send({ rut: '76.123.456-0' });

      // Declarado y todavía sin confirmar: nadie del lado del SII dijo nada.
      const antes = await http.get('/configuracion');
      expect(antes.body).toMatchObject({ rutNegocio: '76123456-0', rutVerificadoEl: null });

      await solicitarCaf(39, 100);
      await registrarCertificadoVigente();
      const ventaId = await emitirVentaBoleta();
      await http.post('/fiscal/procesos/enviar-sobres');
      await http.post('/fiscal/procesos/consultar-veredictos');
      expect((await consultarDte(ventaId)).estado).toBe('aceptado');

      // Simulado emite como certificación: el sello no se pone.
      expect((await http.get('/configuracion')).body).toMatchObject({ rutVerificadoEl: null });

      // El mismo aviso de un documento de producción con el RUT del negocio sí sella.
      const { dteId, folio } = (await consultarDte(ventaId)) as { dteId: string; folio: number };
      await app.get(DataSource).query(
        `UPDATE documentos_tributarios
            SET ambiente = 'produccion',
                datos_origen = jsonb_set(datos_origen, '{emisor,rut}', '"76123456-0"')
          WHERE id = $1`,
        [dteId],
      );
      await TenantContext.run(entorno.tenantId, () =>
        app.get(DomainEventBus).publishStrict(new DteAceptado(dteId, ventaId, 39, folio, false)),
      );

      const despues = await http.get('/configuracion');
      expect(despues.body.rutVerificadoEl).not.toBeNull();
    });
  });

  // ---------------------------------------------------------------------
  // Reconsulta manual de un sobre.
  // ---------------------------------------------------------------------

  describe('POST /fiscal/procesos/sobres/:id/reconsultar', () => {
    // POST /fiscal/procesos/sobres/:id/reconsultar — un sobre inexistente responde 404.
    it('responde 404 si el sobre no existe', async () => {
      const respuesta = await http.post('/fiscal/procesos/sobres/00000000-0000-4000-8000-000000000099/reconsultar');

      expect(respuesta.status).toBe(404);
    });
  });

  // ---------------------------------------------------------------------
  // La consulta pública del documento (punto 2.12 del plan del set): el
  // comprador con el enlace, sin sesión, sin tenant y sin token.
  // ---------------------------------------------------------------------

  describe('GET /publico/boletas/:id — consulta pública', () => {
    it('muestra el documento SIN sesión, y no filtra nada del negocio', async () => {
      await solicitarCaf(39, 100);
      const ventaId = await emitirVentaBoleta();
      const dte = await consultarDte(ventaId);

      // supertest pelado: sin Authorization, sin X-Tenant. Es exactamente cómo
      // llega el comprador.
      const publica = await request(entorno.app.getHttpServer()).get(`/publico/boletas/${dte.dteId}`);

      expect(publica.status).toBe(200);
      expect(publica.body.folio).toBe(dte.folio);
      expect(publica.body.emisor.rut).toBeTruthy();
      expect(publica.body.detalles.length).toBeGreaterThan(0);
      expect(publica.body.totales.total).toBeGreaterThan(0);
      // Lo del negocio no viaja: ni el tenant, ni el correlativo interno.
      expect(publica.body.tenantId).toBeUndefined();
      expect(publica.body.correlativo).toBeUndefined();
      // Y del comprador nada: solo lo que va impreso en el papel. Se fija la
      // forma ENTERA para que un campo nuevo (el correo o la dirección del
      // receptor, un id interno) no se cuele sin que alguien lo decida.
      const forma = publica.body as Record<string, unknown> & {
        emisor: Record<string, unknown>;
        detalles: Array<Record<string, unknown>>;
      };
      expect(Object.keys(forma).sort()).toEqual([
        'detalles',
        'emisor',
        'estado',
        'fechaEmision',
        'folio',
        'tipoDocumento',
        'totales',
      ]);
      expect(Object.keys(forma.emisor).sort()).toEqual(['razonSocial', 'rut']);
      for (const detalle of forma.detalles) {
        expect(Object.keys(detalle).sort()).toEqual(['cantidad', 'monto', 'nombre']);
      }
    });

    it('un uuid desconocido y un id malformado dan el MISMO 404, sin pista de cuál fue', async () => {
      const server = entorno.app.getHttpServer();
      const desconocido = await request(server).get('/publico/boletas/00000000-0000-4000-8000-000000000000');
      const malformado = await request(server).get('/publico/boletas/no-es-un-uuid');

      expect(desconocido.status).toBe(404);
      expect(malformado.status).toBe(404);
      expect(desconocido.body.message).toBe(malformado.body.message);
    });
  });

  // ---------------------------------------------------------------------
  // Fuera de alcance por API en estos tests (documentado, no fingido).
  // ---------------------------------------------------------------------

  describe.skip('sobre que agota reintentos y queda "sin_respuesta"', () => {
    // TODO: `ConsultarVeredictosPendientesUseCase.reagendarOAgotar` marca un sobre "sin_respuesta"
    // recién tras `POLITICA_CONSULTA_POR_DEFECTO.maxIntentos` (48) consultas SIN veredicto — con
    // `FISCAL_SIMULADOR_VEREDICTO=aceptado` fijo (ver variables-de-entorno.ts) el veredicto se
    // resuelve en la PRIMERA consulta, así que este camino no es alcanzable sin: (a) forzar
    // `FISCAL_SIMULADOR_VEREDICTO=en_proceso` para ESTE archivo de test antes de compilar la app
    // (mismo mecanismo que `FISCAL_CONSULTA_PRIMERA_MIN` arriba) Y (b) llamar
    // `POST /fiscal/procesos/consultar-veredictos` 48 veces seguidas reagendando `proximaConsultaEn`
    // cada vez a mano (no hay forma de "avanzar el reloj" del servidor por API). Sí queda cubierto
    // en `mock-simple-api-emisor-dte.adapter.ts` a nivel de dominio/aplicación
    // (`consultar-veredictos-pendientes.use-case.spec.ts`, si existe) — acá solo se documenta el
    // hueco de cobertura E2E.
    it.todo('agota reintentos y expone el sobre para reconsultar manualmente');
  });

  // ---------------------------------------------------------------------
  // Invariante de concurrencia (folio atómico del CAF) — antes scripts/verificar-f5-folio-concurrente.ts.
  // ---------------------------------------------------------------------

  describe('invariante de concurrencia (folio atómico del CAF)', () => {
    // `CafRepository.asignarFolioAtomico` × 5 EN PARALELO sobre el MISMO CAF — el adapter TypeORM
    // hace `SELECT ... FOR UPDATE` sobre la fila del CAF dentro de una transacción (ver
    // `TypeOrmCafRepository.asignarFolioAtomico`), así que una segunda llamada concurrente queda
    // bloqueada hasta que la primera haga commit con `ultimoFolioAsignado` ya actualizado. Sin ese
    // lock, `cafVigentePara` + `asignarSiguienteFolio` + `guardar` por separado dejaría una ventana
    // donde dos asignaciones concurrentes leen el mismo `ultimoFolioAsignado` y entregan el mismo
    // folio dos veces. Se usa acceso directo al repositorio (ver comentario de cabecera) con un CAF
    // de rango [1, 50] recién creado: 5 asignaciones concurrentes deben repartirse exactamente
    // {1,2,3,4,5}, sin huecos ni repetidos.
    it('asigna 5 folios en paralelo sobre el mismo CAF y cada uno recibe un folio distinto, sin huecos', async () => {
      const cafRepo = app.get(CafRepository);
      const caf = Caf.crear({
        tipoDte: TipoDte.BOLETA,
        ambiente: AmbienteSii.CERTIFICACION,
        rango: RangoFolios.crear(1, 50),
        archivo: ArchivoCaf.crear({ contenidoXml: '<AUTORIZACION>invariante-concurrencia</AUTORIZACION>' }),
        fechaAutorizacion: new Date('2026-07-01T00:00:00.000Z'),
      });
      // Vence 6 meses después de la autorización (RN-08, `Caf.fechaVencimiento`): con autorización
      // 2026-07-01 el CAF sigue vigente el 2026-07-10 (vence recién el 2027-01-01).
      const hoy = new Date('2026-07-10T12:00:00.000Z');
      const N = 5;

      const folios = await TenantContext.run(entorno.tenantId, async () => {
        await cafRepo.guardar(caf);
        const resultados = await Promise.all(Array.from({ length: N }, () => cafRepo.asignarFolioAtomico(TipoDte.BOLETA, hoy)));
        return resultados.map((resultado) => resultado?.folio.valor);
      });

      expect(new Set(folios)).toEqual(new Set([1, 2, 3, 4, 5]));
    });
  });

  /**
   * `EmitirDteParaVentaUseCase` ya evitaba el DTE duplicado consultando
   * `buscarPorOrigen` antes de crear. Pero eso es leer-y-después-escribir sin
   * lock, y desde que el poller del outbox funciona (28-jul) hay dos procesos
   * emitiendo en paralelo: el poller cada 30 s y el request. Acá el duplicado
   * no es un renglón de más — son dos folios quemados y dos documentos ante el
   * SII por una sola venta.
   *
   * El índice único de la migración `1784540000000` es lo que convierte esa
   * guarda en garantía. Este test lo prueba SALTEÁNDOSE el caso de uso a
   * propósito: escribe directo en la tabla, que es justo lo que haría el
   * segundo proceso si ganara la carrera.
   */
  describe('un origen no puede tener dos DTE (índice único, no solo la guarda del caso de uso)', () => {
    // SQL crudo y no el repositorio: la gracia del test es escribir SIN pasar
    // por la guarda del caso de uso, que es exactamente lo que haría el segundo
    // proceso si ganara la carrera.
    const insertarDte = (tenantId: string, origenId: string) =>
      app.get(DataSource).query(
        `INSERT INTO documentos_tributarios
           (id, tenant_id, tipo_dte, documento_origen_id, estado, datos_origen)
         VALUES ($1, $2, 39, $3, 'pendiente', '{}'::jsonb)`,
        [randomUUID(), tenantId, origenId],
      );

    it('la base rechaza el segundo DTE del mismo origen en el mismo tenant', async () => {
      const origenId = randomUUID();
      await insertarDte(entorno.tenantId, origenId);

      await expect(insertarDte(entorno.tenantId, origenId)).rejects.toThrow(
        /duplicate key|UQ_documentos_tributarios_tenant_origen/i,
      );
    });

    it('pero dos tenants distintos sí pueden tener cada uno el suyo', async () => {
      // El índice es por (tenant_id, documento_origen_id): un id repetido entre
      // tenants no es un duplicado, y bloquearlo rompería el aislamiento.
      const origenId = randomUUID();
      // El otro negocio es un uuid, no una cadena cualquiera: desde que
      // `tenant_id` es `uuid` la columna exige la forma.
      const otroNegocio = randomUUID();
      await insertarDte(entorno.tenantId, origenId);

      await expect(insertarDte(otroNegocio, origenId)).resolves.toBeDefined();
    });
  });
});
