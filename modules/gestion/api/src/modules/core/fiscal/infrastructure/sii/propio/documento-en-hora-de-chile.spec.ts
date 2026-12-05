import * as forge from 'node-forge';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { validateXML } from 'xmllint-wasm';
import { DatosDteOrigen, ReceptorDte } from '../../../domain/datos-dte-origen';
import { TipoDte } from '../../../domain/value-objects/tipo-dte.vo';
import { guiaDeVenta } from '../../../domain/guia-de-despacho';
import { construirDocumentoFirmado } from './documento-firmado';
import { construirSetDte, envolverSetDte, ESPACIOS_DE_NOMBRES_DEL_SOBRE } from './sobre-xml.builder';
import { construirEnvioLibroDeGuias } from './libro-guias-xml.builder';
import { CredencialesDeFirma, firmarElemento } from './xmldsig.firmador';

/**
 * LA FECHA Y LA HORA DEL DOCUMENTO, EN HORA DE CHILE (F2.1 del ciclo fiscal del 01-12).
 *
 * Producción corre en UTC. El XML se armaba con la hora local del servidor, así
 * que una venta de las 23:30 del 1 de diciembre salía con `FchEmis` del 2, y la
 * boleta de las 22:00 del 31 de diciembre caía en enero del año siguiente. El
 * resumen diario y las consultas usan el día chileno, así que el documento
 * quedaba en un día y el resumen en otro.
 *
 * Para que el test diga lo mismo en el Mac (que está en hora de Chile) y en el
 * CI (que está en UTC), se hace como si el servidor estuviera en UTC: los
 * lectores de fecha local de `Date` devuelven los de UTC. Sin el arreglo, el
 * documento sale con la fecha de UTC.
 *
 * Cada documento, además, se valida contra los esquemas oficiales del SII y se
 * verifican sus dos firmas (la del timbre, con la llave del CAF, y la del
 * documento, con el certificado del negocio): cambiar el valor de una fecha no
 * puede romper ni la forma ni la firma.
 */
describe('La fecha y la hora del documento van en hora de Chile, aunque el servidor esté en UTC', () => {
  const ESQUEMAS = resolve(__dirname, '../../../../../../..', 'scripts', 'esquemas-del-sii');
  const enUtf8 = (xml: string) => xml.replace(/encoding="ISO-8859-1"/i, 'encoding="UTF-8"');
  const esquema = (nombre: string) => ({
    fileName: nombre,
    contents: enUtf8(readFileSync(resolve(ESQUEMAS, nombre)).toString('latin1')),
  });

  const par = forge.pki.rsa.generateKeyPair({ bits: 1024 });
  const CREDENCIALES: CredencialesDeFirma = {
    llavePrivadaPem: forge.pki.privateKeyToPem(par.privateKey),
    certificadoPem: forge.pki.certificateToPem(certificado()),
  };
  const llavesDelCaf = forge.pki.rsa.generateKeyPair({ bits: 512 });

  const EMISOR: DatosDteOrigen['emisor'] = {
    rut: '76086428-5',
    razonSocial: 'PANADERIA LA ESPIGA SPA',
    giro: 'ELABORACION DE PAN',
    actividadEconomica: [107100],
    direccionOrigen: 'BARROS ARANA 1068',
    comunaOrigen: 'CONCEPCION',
    fechaResolucion: '2014-08-22',
    numeroResolucion: 80,
    codigoSucursalSii: null,
  };
  const CONSUMIDOR_FINAL: ReceptorDte = { rut: '66666666-6', razonSocial: null, giro: null, direccion: null, comuna: null, ciudad: null };
  const ALMACEN: ReceptorDte = {
    rut: '76123456-0',
    razonSocial: 'ALMACEN DONA ROSA LIMITADA',
    giro: 'VENTA AL POR MENOR DE ALIMENTOS',
    direccion: 'O HIGGINS 456',
    comuna: 'TALCAHUANO',
    ciudad: null,
  };
  const pan = { numeroLinea: 1, nombre: 'Marraqueta', cantidad: 10, unidadMedida: '', exenta: false, precioUnitario: 1000, monto: 10000 };

  /** Un servidor en UTC, como producción, sin importar dónde corre el test. */
  beforeEach(() => {
    const pares = [
      ['getFullYear', 'getUTCFullYear'],
      ['getMonth', 'getUTCMonth'],
      ['getDate', 'getUTCDate'],
      ['getDay', 'getUTCDay'],
      ['getHours', 'getUTCHours'],
      ['getMinutes', 'getUTCMinutes'],
      ['getSeconds', 'getUTCSeconds'],
    ] as const;
    for (const [local, utc] of pares) {
      jest.spyOn(Date.prototype, local).mockImplementation(function (this: Date) {
        return this[utc]();
      });
    }
  });
  afterEach(() => jest.restoreAllMocks());

  function documento(tipoDte: TipoDte, datos: Omit<DatosDteOrigen, 'emisor'>, momento: Date): string {
    return construirDocumentoFirmado({
      datos: { ...datos, emisor: EMISOR },
      tipoDte,
      folio: 1,
      cafXml: caf(tipoDte.codigo),
      credenciales: CREDENCIALES,
      momento,
    });
  }

  function sobre(tipoDte: TipoDte, dte: string, momento: Date): string {
    const esBoleta = tipoDte.esBoleta();
    const setDte = construirSetDte({
      rutEmisor: EMISOR.rut,
      rutEnvia: '11111111-1',
      fechaResolucion: EMISOR.fechaResolucion,
      numeroResolucion: EMISOR.numeroResolucion,
      documentos: [dte.replace(/^<\?xml[^?]*\?>\r?\n?/, '')],
      tipoDte: tipoDte.codigo,
      esBoleta,
      id: 'SetDoc',
      momento,
    });
    return envolverSetDte(setDte, firmarElemento(setDte, 'SetDoc', CREDENCIALES, ESPACIOS_DE_NOMBRES_DEL_SOBRE), esBoleta);
  }

  async function erroresDeEsquema(xml: string): Promise<string[]> {
    const esBoleta = xml.includes('<EnvioBOLETA');
    const resultado = await validateXML({
      xml: { fileName: 'sobre.xml', contents: enUtf8(xml) },
      schema: esquema(esBoleta ? 'EnvioBOLETA_v11.xsd' : 'EnvioDTE_v10.xsd'),
      preload: esBoleta
        ? [esquema('xmldsignature_v10.xsd')]
        : [esquema('DTE_v10.xsd'), esquema('SiiTypes_v10.xsd'), esquema('xmldsignature_v10.xsd')],
    });
    return resultado.errors.map((e) => e.message);
  }

  const valor = (xml: string, etiqueta: string) => new RegExp(`<${etiqueta}(?: [^>]*)?>([^<]*)</${etiqueta}>`).exec(xml)?.[1];

  /** La firma del timbre, como la revisa el SII: el `<DD>` aplanado y en ISO-8859-1, con la llave pública del CAF. */
  function timbreValida(dte: string): boolean {
    // Aplanado, como se firmó: el nodo del CAF conserva sus saltos en el documento.
    const dd = /<DD>[\s\S]*?<\/DD>/.exec(dte)![0].replace(/>\s+</g, '><');
    const md = forge.md.sha1.create();
    md.update(Buffer.from(dd, 'latin1').toString('binary'));
    return llavesDelCaf.publicKey.verify(md.digest().bytes(), forge.util.decode64(valor(dte, 'FRMT')!));
  }

  /** La firma del documento: el SignedInfo canonicalizado, con el certificado del negocio. */
  function documentoValida(dte: string): boolean {
    const signedInfo = /<SignedInfo>[\s\S]*?<\/SignedInfo>/.exec(dte)![0].replace(
      '<SignedInfo>',
      '<SignedInfo xmlns="http://www.w3.org/2000/09/xmldsig#">',
    );
    const md = forge.md.sha1.create();
    md.update(signedInfo.replace(/\r\n/g, '\n').replace(/<([A-Za-z][\w.:-]*)((?:\s[^<>]*?)?)\s*\/>/g, '<$1$2></$1>'), 'utf8');
    return par.publicKey.verify(md.digest().bytes(), forge.util.decode64(valor(dte, 'SignatureValue')!));
  }

  /** Lo que tiene que decir cada fecha y hora del documento y del sobre. */
  async function revisar(tipoDte: TipoDte, datos: Omit<DatosDteOrigen, 'emisor'>, dia: string, hora: string) {
    const momento = datos.fechaEmision;
    const dte = documento(tipoDte, datos, momento);
    const xml = sobre(tipoDte, dte, momento);

    expect(valor(dte, 'FchEmis')).toBe(dia);
    expect(valor(dte, 'FE')).toBe(dia);
    expect(valor(dte, 'TSTED')).toBe(`${dia}T${hora}`);
    expect(valor(dte, 'TmstFirma')).toBe(`${dia}T${hora}`);
    expect(valor(xml, 'TmstFirmaEnv')).toBe(`${dia}T${hora}`);
    expect(timbreValida(dte)).toBe(true);
    expect(documentoValida(dte)).toBe(true);
    expect(await erroresDeEsquema(xml)).toEqual([]);
    return dte;
  }

  const boleta = (fechaEmision: Date): Omit<DatosDteOrigen, 'emisor'> => ({
    fechaEmision,
    receptor: CONSUMIDOR_FINAL,
    totales: { neto: 8403, exento: 0, iva: 1597, total: 10000 },
    detalles: [pan],
    lineasConIva: true,
    referencia: null,
  });
  const factura = (fechaEmision: Date): Omit<DatosDteOrigen, 'emisor'> => ({
    fechaEmision,
    formaPago: 1,
    receptor: ALMACEN,
    totales: { neto: 10000, exento: 0, iva: 1900, total: 11900 },
    detalles: [pan],
    referencia: null,
  });

  describe('la venta de las 23:30', () => {
    it('en verano (UTC-3): la boleta del 1 de diciembre dice 1 de diciembre', async () => {
      // 02:30 del 2 en UTC son las 23:30 del 1 en Chile.
      await revisar(TipoDte.BOLETA, boleta(new Date('2026-12-02T02:30:00Z')), '2026-12-01', '23:30:00');
    });

    it('en invierno (UTC-4): la factura del 1 de julio dice 1 de julio', async () => {
      await revisar(TipoDte.FACTURA, factura(new Date('2026-07-02T03:30:00Z')), '2026-07-01', '23:30:00');
    });
  });

  it('la boleta de las 22:00 del 31 de diciembre no cae en el año siguiente', async () => {
    await revisar(TipoDte.BOLETA, boleta(new Date('2027-01-01T01:00:00Z')), '2026-12-31', '22:00:00');
  });

  describe('el día del cambio de hora', () => {
    it('la noche en que empieza el horario de verano: 23:30 del sábado, y 01:30 del domingo pasada la medianoche', async () => {
      // El sábado 5 de septiembre de 2026 a las 24:00 los relojes saltan a la 01:00.
      await revisar(TipoDte.BOLETA, boleta(new Date('2026-09-06T03:30:00Z')), '2026-09-05', '23:30:00');
      await revisar(TipoDte.BOLETA, boleta(new Date('2026-09-06T04:30:00Z')), '2026-09-06', '01:30:00');
    });

    it('la noche en que termina: las 23:30 se repiten y las dos son del sábado', async () => {
      // El sábado 4 de abril de 2026 a las 24:00 los relojes vuelven a las 23:00.
      await revisar(TipoDte.BOLETA, boleta(new Date('2026-04-05T02:30:00Z')), '2026-04-04', '23:30:00');
      await revisar(TipoDte.BOLETA, boleta(new Date('2026-04-05T03:30:00Z')), '2026-04-04', '23:30:00');
    });
  });

  it('la nota de crédito: su fecha y la de la factura que corrige', async () => {
    const dte = await revisar(
      TipoDte.NOTA_CREDITO,
      {
        ...factura(new Date('2026-12-02T02:30:00Z')),
        referencia: {
          tipoDocumento: 'factura',
          numero: 7,
          // La factura se emitió a las 22:15 del 30 de noviembre en Chile.
          fecha: new Date('2026-12-01T01:15:00Z'),
          motivo: 'Error al cobrar',
          codigoReferencia: 1,
          folioReferencia: 7,
          tipoDteReferencia: 33,
        },
      },
      '2026-12-01',
      '23:30:00',
    );
    expect(valor(dte, 'FchRef')).toBe('2026-11-30');
  });

  it('la guía de despacho del reparto de la noche', async () => {
    const datos = guiaDeVenta(ALMACEN, [{ descripcion: 'Pan amasado', cantidad: 30, precioUnitarioBruto: 350 }], new Date('2026-12-02T02:30:00Z'));
    if ('interna' in datos) throw new Error('debía salir electrónica');
    await revisar(TipoDte.GUIA_DESPACHO, datos, '2026-12-01', '23:30:00');
  });

  it('el libro de guías: el día de la guía y la hora de la firma', () => {
    const libro = construirEnvioLibroDeGuias({
      id: 'LIBRO',
      momento: new Date('2027-01-01T01:00:00Z'),
      caratula: {
        rutEmisor: EMISOR.rut,
        rutEnvia: '11111111-1',
        periodo: '2026-12',
        fechaResolucion: EMISOR.fechaResolucion,
        numeroResolucion: EMISOR.numeroResolucion,
        folioNotificacion: 1,
        tipoEnvio: 'TOTAL',
      },
      resumen: { foliosAnulados: 0, guiasAnuladas: 0, guiasDeVenta: 1, montoGuiasDeVenta: 10500, montoModificado: 0, traslados: [] },
      guias: [
        {
          folio: 1,
          operacion: 1,
          tipoOperacion: 1,
          fecha: new Date('2026-12-02T02:30:00Z'),
          rutContraparte: ALMACEN.rut,
          razonSocialContraparte: 'ALMACEN',
        },
      ],
    });
    expect(valor(libro, 'FchDoc')).toBe('2026-12-01');
    expect(valor(libro, 'TmstFirma')).toBe('2026-12-31T22:00:00');
  });

  function certificado(): forge.pki.Certificate {
    const cert = forge.pki.createCertificate();
    cert.publicKey = par.publicKey;
    cert.serialNumber = '01';
    cert.validity.notBefore = new Date('2026-01-01T00:00:00Z');
    cert.validity.notAfter = new Date('2028-01-01T00:00:00Z');
    const sujeto = [{ name: 'commonName', value: 'REPRESENTANTE LEGAL' }];
    cert.setSubject(sujeto);
    cert.setIssuer(sujeto);
    cert.sign(par.privateKey, forge.md.sha256.create());
    return cert;
  }

  function caf(td: number): string {
    const base64 = (n: forge.jsbn.BigInteger) => forge.util.encode64(forge.util.hexToBytes(n.toString(16).padStart(2, '0')));
    const da =
      `<DA>\r\n<RE>${EMISOR.rut}</RE>\r\n<RS>PANADERIA LA ESPIGA SPA</RS>\r\n<TD>${td}</TD>\r\n` +
      '<RNG><D>1</D><H>50</H></RNG>\r\n<FA>2026-09-01</FA>\r\n' +
      `<RSAPK><M>${base64(llavesDelCaf.publicKey.n)}</M><E>${base64(llavesDelCaf.publicKey.e)}</E></RSAPK>\r\n<IDK>100</IDK>\r\n</DA>`;
    return (
      '<AUTORIZACION>' +
      `<CAF version="1.0">\r\n${da}\r\n<FRMA algoritmo="SHA1withRSA">ZmlybWFkZWxzaWk=</FRMA>\r\n</CAF>` +
      `<RSASK>${forge.pki.privateKeyToPem(llavesDelCaf.privateKey)}</RSASK>` +
      `<RSAPUBK>${forge.pki.publicKeyToPem(llavesDelCaf.publicKey)}</RSAPUBK>` +
      '</AUTORIZACION>'
    );
  }
});
