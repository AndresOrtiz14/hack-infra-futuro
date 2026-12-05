/**
 * EL CAF CIFRADO SIGUE TIMBRANDO, Y EL VIEJO EN CLARO TAMBIÉN.
 *
 * `cafs.archivo_xml` trae la llave privada que timbra los folios. Pasó de
 * guardarse en claro a guardarse cifrado con la llave maestra. Lo que no se
 * puede romper con eso es emitir: un negocio con un CAF que no se abre no puede
 * entregar boletas.
 *
 * Por eso se prueba contra Postgres de verdad y por el MISMO camino que usa la
 * emisión: el repositorio entrega el CAF (al asignar el folio y al buscarlo para
 * firmar el sobre) y el timbre se arma con él. El timbre tiene que validar
 * contra la llave pública que el propio SII puso dentro del archivo, con un CAF
 * escrito ya cifrado y con uno que quedó en claro de antes.
 *
 * También se recorre la migración que convierte las filas viejas, ida y vuelta.
 */
import * as forge from 'node-forge';
import { INestApplication } from '@nestjs/common';
import { DataSource, QueryRunner } from 'typeorm';
import { AppDePruebas, cerrarApp, crearAppDePruebas, limpiarTablas } from './utils/app-de-pruebas';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { PREFIJO_TEXTO_CIFRADO } from '@shared/infrastructure/crypto/cofre';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { ElCafSeGuardaCifrado1785710000000 } from '@shared/infrastructure/nest/migrations/1785710000000-ElCafSeGuardaCifrado';
import { TypeOrmCafRepository } from '@modules/fiscal/infrastructure/persistence/typeorm/typeorm-caf.repository';
import { AmbienteDeEmisionPort } from '@modules/fiscal/domain/ports/ambiente-de-emision.port';
import { AmbienteSii } from '@modules/fiscal/domain/value-objects/ambiente-sii.vo';
import { Caf } from '@modules/fiscal/domain/entities/caf.entity';
import { TipoDte } from '@modules/fiscal/domain/value-objects/tipo-dte.vo';
import { RangoFolios } from '@modules/fiscal/domain/value-objects/rango-folios.vo';
import { ArchivoCaf } from '@modules/fiscal/domain/value-objects/archivo-caf.vo';
import { Folio } from '@modules/fiscal/domain/value-objects/folio.vo';
import { DatosDteOrigen } from '@modules/fiscal/domain/datos-dte-origen';
import { construirDocumentoFirmado } from '@modules/fiscal/infrastructure/sii/propio/documento-firmado';

const RUT_EMISOR = '76192083-9';
const HOY = new Date('2026-10-01T15:00:00.000Z');

/** Las llaves que el SII pone dentro del CAF (512 bits, como las de verdad). */
function armarCaf(desde: number, hasta: number): { xml: string; publica: forge.pki.rsa.PublicKey } {
  const llaves = forge.pki.rsa.generateKeyPair({ bits: 512 });
  // Con eñe a propósito: el archivo del SII viene en ISO-8859-1 y el timbre se
  // firma sobre esos bytes. Si el cifrado le cambiara una letra, no validaría.
  const da =
    `<DA>\r\n<RE>${RUT_EMISOR}</RE>\r\n<RS>PANADERÍA LA ÑUSTA SPA</RS>\r\n<TD>39</TD>\r\n` +
    `<RNG><D>${desde}</D><H>${hasta}</H></RNG>\r\n<FA>2026-09-01</FA>\r\n</DA>`;
  const xml =
    '<AUTORIZACION>' +
    `<CAF version="1.0">\r\n${da}\r\n<FRMA algoritmo="SHA1withRSA">firmadelsii</FRMA>\r\n</CAF>` +
    `<RSASK>${forge.pki.privateKeyToPem(llaves.privateKey)}</RSASK>` +
    `<RSAPUBK>${forge.pki.publicKeyToPem(llaves.publicKey)}</RSAPUBK>` +
    '</AUTORIZACION>';
  return { xml, publica: llaves.publicKey };
}

/** El certificado del negocio, para la firma del documento (la otra firma). */
function credencialesDelNegocio() {
  const par = forge.pki.rsa.generateKeyPair({ bits: 1024 });
  const cert = forge.pki.createCertificate();
  cert.publicKey = par.publicKey;
  cert.serialNumber = '01';
  cert.validity.notBefore = new Date(2026, 0, 1);
  cert.validity.notAfter = new Date(2028, 0, 1);
  const sujeto = [{ name: 'commonName', value: 'REPRESENTANTE LEGAL' }];
  cert.setSubject(sujeto);
  cert.setIssuer(sujeto);
  cert.sign(par.privateKey, forge.md.sha256.create());
  return { llavePrivadaPem: forge.pki.privateKeyToPem(par.privateKey), certificadoPem: forge.pki.certificateToPem(cert) };
}

const DATOS: DatosDteOrigen = {
  emisor: {
    rut: RUT_EMISOR,
    razonSocial: 'PANADERÍA LA ÑUSTA SPA',
    giro: 'PANADERÍA',
    actividadEconomica: [107100],
    direccionOrigen: 'AVENIDA SIEMPRE VIVA 742',
    comunaOrigen: 'CONCEPCIÓN',
    fechaResolucion: '2014-08-22',
    numeroResolucion: 80,
    codigoSucursalSii: null,
  },
  fechaEmision: new Date(2026, 9, 1),
  receptor: { rut: '66666666-6', razonSocial: null, giro: null, direccion: null, comuna: null, ciudad: null },
  totales: { neto: 840, exento: 0, iva: 160, total: 1000 },
  detalles: [
    { numeroLinea: 1, nombre: 'PAN AMASADO KILO', cantidad: 1, precioUnitario: 1000, monto: 1000, exenta: false, unidadMedida: 'KG' },
  ],
  referencia: null,
};

/** El timbre valida contra la llave pública del CAF, aplanado como verifica el SII. */
function timbreValida(dte: string, publica: forge.pki.rsa.PublicKey): boolean {
  const dd = dte.match(/<DD>[\s\S]*<\/DD>/)![0].replace(/>\s+</g, '><');
  const firma = dte.match(/<FRMT[^>]*>([^<]*)<\/FRMT>/)![1];
  const resumen = forge.md.sha1.create();
  resumen.update(Buffer.from(dd, 'latin1').toString('binary'));
  return publica.verify(resumen.digest().bytes(), forge.util.decode64(firma));
}

describe('El CAF cifrado en la base (Postgres real)', () => {
  let app: INestApplication;
  let entorno: AppDePruebas;
  let dataSource: DataSource;
  let cafs: TypeOrmCafRepository;
  const credenciales = credencialesDelNegocio();

  const ambiente: AmbienteDeEmisionPort = { actual: () => AmbienteSii.PRODUCCION };
  const enElNegocio = <T>(accion: () => Promise<T>): Promise<T> => TenantContext.run(entorno.tenantId, accion);

  const columna = async (id: string): Promise<string> => {
    const [fila] = await dataSource.query<Array<{ archivo_xml: string }>>(
      `SELECT archivo_xml FROM cafs WHERE id = $1`,
      [id],
    );
    return fila.archivo_xml;
  };

  /** Una fila como las que dejó la versión anterior: el XML en claro. */
  const insertarEnClaro = async (xml: string, desde: number, hasta: number): Promise<string> => {
    const id = UniqueEntityId.crear().toString();
    await dataSource.query(
      `INSERT INTO cafs (id, tenant_id, tipo_dte, ambiente, rango_desde, rango_hasta, archivo_xml, fecha_autorizacion)
       VALUES ($1, $2, 39, 'produccion', $3, $4, $5, $6)`,
      [id, entorno.tenantId, desde, hasta, xml, new Date('2026-09-01T00:00:00.000Z')],
    );
    return id;
  };

  const timbrar = (cafXml: string, folio: number): string =>
    construirDocumentoFirmado({
      datos: DATOS,
      tipoDte: TipoDte.BOLETA,
      folio,
      cafXml,
      credenciales,
      momento: new Date(2026, 9, 1, 12, 0, 0),
    });

  beforeAll(async () => {
    entorno = await crearAppDePruebas();
    app = entorno.app;
    dataSource = app.get(DataSource);
    cafs = new TypeOrmCafRepository(dataSource, ambiente);
  });

  beforeEach(async () => {
    await limpiarTablas(app, ['cafs', 'outbox_events']);
  });

  afterAll(async () => {
    await cerrarApp(app);
  });

  it('un CAF que se carga hoy queda cifrado en la base: la llave privada no se ve', async () => {
    const { xml } = armarCaf(1, 50);
    const caf = Caf.crear({
      tipoDte: TipoDte.BOLETA,
      ambiente: AmbienteSii.PRODUCCION,
      rango: RangoFolios.crear(1, 50),
      archivo: ArchivoCaf.crear({ contenidoXml: xml }),
      fechaAutorizacion: new Date('2026-09-01T00:00:00.000Z'),
    });

    await enElNegocio(() => cafs.guardarNuevo(caf));

    const guardado = await columna(caf.id.toString());
    expect(guardado.startsWith(PREFIJO_TEXTO_CIFRADO)).toBe(true);
    expect(guardado).not.toContain('RSASK');
    expect(guardado).not.toContain('PRIVATE KEY');
  });

  it('CON EL CAF CIFRADO: se asigna el folio, se timbra, y el timbre valida contra la llave del SII', async () => {
    const { xml, publica } = armarCaf(1, 50);
    const caf = Caf.crear({
      tipoDte: TipoDte.BOLETA,
      ambiente: AmbienteSii.PRODUCCION,
      rango: RangoFolios.crear(1, 50),
      archivo: ArchivoCaf.crear({ contenidoXml: xml }),
      fechaAutorizacion: new Date('2026-09-01T00:00:00.000Z'),
    });
    await enElNegocio(() => cafs.guardarNuevo(caf));

    const asignado = await enElNegocio(() => cafs.asignarFolioAtomico(TipoDte.BOLETA, HOY));
    expect(asignado?.folio.valor).toBe(1);
    expect(asignado?.caf.archivo.contenidoXml).toBe(xml);

    // El camino del sobre: busca el CAF por el folio del documento ya timbrado.
    const paraFirmar = await enElNegocio(() => cafs.cafParaFolio(TipoDte.BOLETA, Folio.crear(1)));
    expect(paraFirmar?.archivo.contenidoXml).toBe(xml);

    expect(timbreValida(timbrar(paraFirmar!.archivo.contenidoXml, 1), publica)).toBe(true);
  });

  it('CON EL CAF VIEJO EN CLARO: se sigue timbrando igual, y al asignar el folio la fila queda cifrada', async () => {
    const { xml, publica } = armarCaf(51, 100);
    const id = await insertarEnClaro(xml, 51, 100);

    const asignado = await enElNegocio(() => cafs.asignarFolioAtomico(TipoDte.BOLETA, HOY));
    expect(asignado?.folio.valor).toBe(51);
    expect(asignado?.caf.archivo.contenidoXml).toBe(xml);

    const paraFirmar = await enElNegocio(() => cafs.cafParaFolio(TipoDte.BOLETA, Folio.crear(51)));
    expect(timbreValida(timbrar(paraFirmar!.archivo.contenidoXml, 51), publica)).toBe(true);

    // Asignar un folio reescribe la fila, y ahora la escribe cifrada.
    expect((await columna(id)).startsWith(PREFIJO_TEXTO_CIFRADO)).toBe(true);
  });

  /**
   * LOS DOS AMBIENTES NUMERAN DESDE 1 (29-11-2026). Un negocio que probó en
   * certificación y después pasó a producción tiene dos lotes con el mismo
   * rango. Al firmar, el folio 5 caía en los dos y Postgres podía devolver el
   * de pruebas: la boleta salía con un timbre que el SII de producción no
   * reconoce.
   */
  it('para firmar trae el CAF del ambiente en que se está, aunque el de pruebas tenga el mismo rango', async () => {
    const pruebas = armarCaf(1, 50);
    const deVerdad = armarCaf(1, 50);
    const lote = (xml: string, ambienteDelLote: AmbienteSii) =>
      Caf.crear({
        tipoDte: TipoDte.BOLETA,
        ambiente: ambienteDelLote,
        rango: RangoFolios.crear(1, 50),
        archivo: ArchivoCaf.crear({ contenidoXml: xml }),
        fechaAutorizacion: new Date('2026-09-01T00:00:00.000Z'),
      });
    // El de pruebas primero, como pasa de verdad: se cargó antes.
    await enElNegocio(() => cafs.guardarNuevo(lote(pruebas.xml, AmbienteSii.CERTIFICACION)));
    await enElNegocio(() => cafs.guardarNuevo(lote(deVerdad.xml, AmbienteSii.PRODUCCION)));

    const paraFirmar = await enElNegocio(() => cafs.cafParaFolio(TipoDte.BOLETA, Folio.crear(5)));

    expect(paraFirmar?.ambiente.equals(AmbienteSii.PRODUCCION)).toBe(true);
    expect(timbreValida(timbrar(paraFirmar!.archivo.contenidoXml, 5), deVerdad.publica)).toBe(true);
    // Y desde certificación, el de pruebas: cada ambiente ve el suyo.
    const enPruebas = new TypeOrmCafRepository(dataSource, { actual: () => AmbienteSii.CERTIFICACION });
    const dePruebas = await enElNegocio(() => enPruebas.cafParaFolio(TipoDte.BOLETA, Folio.crear(5)));
    expect(timbreValida(timbrar(dePruebas!.archivo.contenidoXml, 5), pruebas.publica)).toBe(true);
  });

  describe('la migración que convierte los CAF que ya estaban', () => {
    const migracion = new ElCafSeGuardaCifrado1785710000000();

    const conRunner = async (accion: (runner: QueryRunner) => Promise<void>): Promise<void> => {
      const runner = dataSource.createQueryRunner();
      try {
        await accion(runner);
      } finally {
        await runner.release();
      }
    };

    it('deja cifrados los que estaban en claro, sin cambiarles una letra', async () => {
      const { xml, publica } = armarCaf(101, 150);
      const id = await insertarEnClaro(xml, 101, 150);

      await conRunner((runner) => migracion.up(runner));

      expect((await columna(id)).startsWith(PREFIJO_TEXTO_CIFRADO)).toBe(true);
      const paraFirmar = await enElNegocio(() => cafs.cafParaFolio(TipoDte.BOLETA, Folio.crear(101)));
      expect(paraFirmar?.archivo.contenidoXml).toBe(xml);
      expect(timbreValida(timbrar(paraFirmar!.archivo.contenidoXml, 101), publica)).toBe(true);
    });

    it('correrla dos veces no cifra dos veces', async () => {
      const { xml } = armarCaf(151, 200);
      const id = await insertarEnClaro(xml, 151, 200);

      await conRunner((runner) => migracion.up(runner));
      const primeraVez = await columna(id);
      await conRunner((runner) => migracion.up(runner));

      expect(await columna(id)).toBe(primeraVez);
    });

    it('la vuelta atrás los deja en claro, para que el código anterior los pueda leer', async () => {
      const { xml } = armarCaf(201, 250);
      const id = await insertarEnClaro(xml, 201, 250);
      await conRunner((runner) => migracion.up(runner));

      await conRunner((runner) => migracion.down(runner));

      expect(await columna(id)).toBe(xml);
    });
  });
});
