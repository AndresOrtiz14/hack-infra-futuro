import * as forge from 'node-forge';
import { DatosDteOrigen } from '../../../domain/datos-dte-origen';
import { TipoDte } from '../../../domain/value-objects/tipo-dte.vo';
import { construirDocumentoFirmado, type DocumentoPorEmitir } from './documento-firmado';
import { type CredencialesDeFirma } from './xmldsig.firmador';
import { CafDeOtroRutAlTimbrarException } from '../../../fiscal.exceptions';

/**
 * EL DOCUMENTO COMPLETO.
 *
 * Cada pieza tiene sus propios tests, y el camino feliz está probado contra el
 * proveedor en `scripts/comparar-con-simpleapi`. Lo que se prueba acá es lo
 * ÚNICO que esas pruebas no pueden ver: que las piezas estén encadenadas en el
 * orden correcto, y que dos veces el mismo documento den el mismo texto.
 *
 * Esa segunda es la más importante de todas y no es evidente. Si un envío falla
 * y se reintenta, el documento tiene que salir idéntico byte por byte. Si
 * cambia aunque sea el segundo del reloj, cambia la firma, y para el SII pasa a
 * ser otro documento usando un folio que ya se usó.
 */
describe('El documento completo', () => {
  const MOMENTO = new Date(2026, 7, 13, 14, 30, 0);

  const par = forge.pki.rsa.generateKeyPair({ bits: 1024 });
  const CREDENCIALES: CredencialesDeFirma = {
    llavePrivadaPem: forge.pki.privateKeyToPem(par.privateKey),
    certificadoPem: forge.pki.certificateToPem(certificadoDelNegocio()),
  };

  /**
   * Un CAF con la forma real. El SII emite las llaves de 512 bits: acá no se
   * elige, el timbre tiene que validar contra la llave pública que el propio
   * SII publicó adentro del archivo.
   */
  const CAF_XML = armarCaf();

  const DATOS: DatosDteOrigen = {
    emisor: {
      rut: '76192083-9',
      razonSocial: 'MINIMARKET DE PRUEBA SPA',
      giro: 'VENTA AL POR MENOR EN ALMACENES',
      actividadEconomica: [471100],
      direccionOrigen: 'AVENIDA SIEMPRE VIVA 742',
      comunaOrigen: 'SANTIAGO',
      fechaResolucion: '2014-08-22',
      numeroResolucion: 80,
      codigoSucursalSii: null,
    },
    fechaEmision: new Date(2026, 7, 13),
    receptor: {
      rut: '66666666-6',
      razonSocial: null,
      giro: null,
      direccion: null,
      comuna: null,
      ciudad: null,
    },
    totales: { neto: 840, exento: 0, iva: 160, total: 1000 },
    detalles: [
      {
        numeroLinea: 1,
        nombre: 'PAN AMASADO KILO',
        cantidad: 1,
        precioUnitario: 1000,
        monto: 1000,
        exenta: false,
        unidadMedida: 'KG',
      },
    ],
    referencia: null,
  };

  const BASE: DocumentoPorEmitir = {
    datos: DATOS,
    tipoDte: TipoDte.BOLETA,
    folio: 7,
    cafXml: CAF_XML,
    credenciales: CREDENCIALES,
    momento: MOMENTO,
  };

  function certificadoDelNegocio(): forge.pki.Certificate {
    const cert = forge.pki.createCertificate();
    cert.publicKey = par.publicKey;
    cert.serialNumber = '01';
    cert.validity.notBefore = new Date(2026, 0, 1);
    cert.validity.notAfter = new Date(2028, 0, 1);
    const sujeto = [{ name: 'commonName', value: 'REPRESENTANTE LEGAL' }];
    cert.setSubject(sujeto);
    cert.setIssuer(sujeto);
    cert.sign(par.privateKey, forge.md.sha256.create());
    return cert;
  }

  function armarCaf(): string {
    const llaves = forge.pki.rsa.generateKeyPair({ bits: 512 });
    const da =
      '<DA>\r\n<RE>76192083-9</RE>\r\n<RS>MINIMARKET DE PRUEBA SPA</RS>\r\n<TD>39</TD>\r\n' +
      '<RNG><D>1</D><H>50</H></RNG>\r\n<FA>2026-08-01</FA>\r\n</DA>';
    return (
      '<AUTORIZACION>' +
      `<CAF version="1.0">\r\n${da}\r\n<FRMA algoritmo="SHA1withRSA">firmadelsii</FRMA>\r\n</CAF>` +
      `<RSASK>${forge.pki.privateKeyToPem(llaves.privateKey)}</RSASK>` +
      `<RSAPUBK>${forge.pki.publicKeyToPem(llaves.publicKey)}</RSAPUBK>` +
      '</AUTORIZACION>'
    );
  }

  /** La etiqueta puede traer atributos: `<FRMT algoritmo="SHA1withRSA">`. */
  function valor(xml: string, etiqueta: string): string {
    const encontrado = xml.match(new RegExp(`<${etiqueta}(?:\\s[^>]*)?>([\\s\\S]*?)</${etiqueta}>`));
    return encontrado?.[1] ?? '(no está)';
  }

  /**
   * LA PROPIEDAD QUE HACE SEGURO EL REINTENTO.
   *
   * Es la razón por la que `momento` es un parámetro y no un `new Date()` acá
   * adentro. Si esto fallara, cada reintento produciría un documento distinto
   * con el mismo folio, que es de los peores errores posibles: el SII vería dos
   * documentos diferentes reclamando el mismo número.
   */
  it('DOS VECES EL MISMO DOCUMENTO DAN EL MISMO TEXTO, byte por byte', () => {
    expect(construirDocumentoFirmado(BASE)).toBe(construirDocumentoFirmado(BASE));
  });

  it('y con otro momento da otro, que es de lo que se trata pasarlo', () => {
    const despues = construirDocumentoFirmado({ ...BASE, momento: new Date(2026, 7, 13, 14, 30, 1) });

    expect(despues).not.toBe(construirDocumentoFirmado(BASE));
  });

  /**
   * EL ORDEN DE LAS PIEZAS.
   *
   * El timbre tiene que estar DENTRO del documento antes de firmarlo. Firmar
   * primero y meter el timbre después da una firma que no cubre el timbre, y el
   * SII rechaza. Se comprueba mirando que el `<TED>` esté adentro del
   * `<Documento>` y no afuera.
   */
  it('EL TIMBRE VA ADENTRO DEL DOCUMENTO, que es lo que la firma cubre', () => {
    const dte = construirDocumentoFirmado(BASE);

    const documento = dte.match(/<Documento[\s\S]*?<\/Documento>/)![0];
    expect(documento).toContain('<TED version="1.0">');
    expect(documento).toContain('</TED>');
  });

  it('la firma apunta al identificador que lleva el documento', () => {
    const dte = construirDocumentoFirmado(BASE);

    const id = dte.match(/<Documento ID="([^"]+)"/)![1];
    expect(dte).toContain(`<Reference URI="#${id}">`);
  });

  /**
   * SON DOS FIRMAS DISTINTAS, hechas con llaves distintas: el timbre con la
   * llave que vino en el CAF, el documento con el certificado del negocio.
   * Confundirlas es el error clásico de quien arma esto por primera vez.
   */
  it('lleva DOS firmas, una del SII y otra del negocio, y no son la misma', () => {
    const dte = construirDocumentoFirmado(BASE);

    const delTimbre = valor(dte, 'FRMT');
    const delDocumento = valor(dte, 'SignatureValue');

    expect(delTimbre).not.toBe('(no está)');
    expect(delDocumento).not.toBe('(no está)');
    expect(delTimbre).not.toBe(delDocumento);
  });

  it('la firma del documento valida contra el certificado del negocio', () => {
    const dte = construirDocumentoFirmado(BASE);

    const signedInfo = dte.match(/<SignedInfo>[\s\S]*?<\/SignedInfo>/)![0];
    const conNs = signedInfo.replace(
      '<SignedInfo>',
      '<SignedInfo xmlns="http://www.w3.org/2000/09/xmldsig#">',
    );
    const md = forge.md.sha1.create();
    md.update(
      conNs.replace(/\r\n/g, '\n').replace(/<([A-Za-z][\w.:-]*)((?:\s[^<>]*?)?)\s*\/>/g, '<$1$2></$1>'),
      'utf8',
    );

    expect(
      par.publicKey.verify(md.digest().bytes(), forge.util.decode64(valor(dte, 'SignatureValue'))),
    ).toBe(true);
  });

  it('sale envuelto en el DTE, con su declaración', () => {
    const dte = construirDocumentoFirmado(BASE);

    expect(dte.startsWith('<?xml version="1.0" encoding="iso-8859-1"?>')).toBe(true);
    expect(dte).toContain('<DTE version="1.0">');
    expect(dte.endsWith('</DTE>')).toBe(true);
  });

  /**
   * En una boleta a consumidor final el receptor no tiene nombre. El timbre
   * igual lleva el campo, y quedarse sin él o reventar acá dejaría al negocio
   * sin poder vender.
   */
  it('una boleta sin nombre de cliente sale igual', () => {
    expect(() => construirDocumentoFirmado(BASE)).not.toThrow();
    expect(construirDocumentoFirmado(BASE)).toContain('<RSR></RSR>');
  });

  /**
   * La nota de crédito que anula una boleta va al mismo consumidor final, pero
   * su esquema (`DTE_v10.xsd`) no admite el `RSR` vacío: va el nombre que el
   * documento le pone al receptor.
   */
  it('una nota de crédito a consumidor final lleva nombre en el timbre', () => {
    const nota = construirDocumentoFirmado({ ...BASE, tipoDte: TipoDte.NOTA_CREDITO });

    expect(nota).toContain('<RSR>Consumidor Final</RSR>');
    expect(nota).toContain('<RznSocRecep>Consumidor Final</RznSocRecep>');
  });

  it('el folio que se pasa es el que viaja, en el timbre y en el encabezado', () => {
    const dte = construirDocumentoFirmado({ ...BASE, folio: 42 });

    expect(dte).toContain('<F>42</F>');
    expect(dte).toContain('<Folio>42</Folio>');
  });

  /**
   * F2.5 del ciclo fiscal del 01-12: un CAF de otro RUT (cargado antes de que
   * la carga lo revisara, o un negocio al que le cambiaron el RUT) no se usa
   * para timbrar. El SII lo rechazaría y el folio se quemaría; así el
   * documento queda esperando, sin timbre y sin ir al SII.
   */
  describe('los folios de otro RUT', () => {
    it('no se timbra con un CAF de otro RUT: error claro, con los dos RUT', () => {
      const deOtro = CAF_XML.replace('<RE>76192083-9</RE>', '<RE>77888999-K</RE>');

      expect(() => construirDocumentoFirmado({ ...BASE, cafXml: deOtro })).toThrow(CafDeOtroRutAlTimbrarException);
      expect(() => construirDocumentoFirmado({ ...BASE, cafXml: deOtro })).toThrow(
        /son del RUT 77888999-K y tu negocio es el RUT 76192083-9/,
      );
    });

    it('el mismo RUT escrito distinto (puntos, ceros adelante, k minúscula) sí timbra', () => {
      const conK = CAF_XML.replace('<RE>76192083-9</RE>', '<RE>07.888.999-k</RE>');
      const emisorConK = { ...DATOS, emisor: { ...DATOS.emisor, rut: '7888999-K' } };

      expect(() => construirDocumentoFirmado({ ...BASE, datos: emisorConK, cafXml: conK })).not.toThrow();
    });
  });

  /** Boleta y factura salen del mismo código, cambiando pocos campos. */
  it('sirve igual para una factura', () => {
    const factura = construirDocumentoFirmado({
      ...BASE,
      tipoDte: TipoDte.FACTURA,
      datos: {
        ...DATOS,
        receptor: { ...DATOS.receptor, rut: '77777777-7', razonSocial: 'CLIENTE SPA' },
      },
    });

    expect(factura).toContain('<TipoDTE>33</TipoDTE>');
    expect(factura).toContain('<TD>33</TD>');
  });
});
