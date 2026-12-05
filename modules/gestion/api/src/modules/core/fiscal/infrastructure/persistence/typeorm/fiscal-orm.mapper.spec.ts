import { AmbienteSii } from '../../../domain/value-objects/ambiente-sii.vo';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Rut } from '@shared/domain/value-objects/rut.vo';
import { DocumentoTributario } from '../../../domain/entities/documento-tributario.entity';
import { Caf } from '../../../domain/entities/caf.entity';
import { CertificadoDigital } from '../../../domain/entities/certificado-digital.entity';
import { TipoDte } from '../../../domain/value-objects/tipo-dte.vo';
import { Folio } from '../../../domain/value-objects/folio.vo';
import { TrackId } from '../../../domain/value-objects/track-id.vo';
import { RangoFolios } from '../../../domain/value-objects/rango-folios.vo';
import { ArchivoCaf } from '../../../domain/value-objects/archivo-caf.vo';
import { DatosDteOrigen } from '../../../domain/datos-dte-origen';
import { LLAVE_MAESTRA_ENV, PREFIJO_TEXTO_CIFRADO } from '@shared/infrastructure/crypto/cofre';
import {
  documentoTributarioAOrm,
  documentoTributarioDesdeOrm,
  cafAOrm,
  cafDesdeOrm,
  certificadoDigitalAOrm,
  certificadoDigitalDesdeOrm,
} from './fiscal-orm.mapper';

const DATOS_ORIGEN: DatosDteOrigen = {
  emisor: {
    rut: '76123456-0',
    razonSocial: 'El Trago SpA',
    giro: 'Abarrotes',
    actividadEconomica: [620100],
    direccionOrigen: 'Av Siempre Viva 742',
    comunaOrigen: 'Santiago',
    fechaResolucion: '2026-01-01',
    numeroResolucion: 0,
    codigoSucursalSii: null,
  },
  fechaEmision: new Date('2026-07-10T15:30:00.000Z'),
  formaPago: 1,
  receptor: {
    rut: '66666666-6',
    razonSocial: null,
    giro: null,
    direccion: null,
    comuna: null,
    ciudad: null,
  },
  totales: { neto: 2000, exento: 0, iva: 380, total: 2380 },
  detalles: [
    { numeroLinea: 1, nombre: 'Pan', cantidad: 2, precioUnitario: 1000, monto: 2000, exenta: false, unidadMedida: 'un' },
  ],
  referencia: null,
};

describe('mapper ORM de fiscal · ida y vuelta (domain ↔ TypeORM)', () => {
  // El CAF se cifra al escribir la fila: hace falta la llave maestra, igual que
  // en el servidor. Es de prueba, fija y a la vista.
  const llaveOriginal = process.env[LLAVE_MAESTRA_ENV];
  beforeAll(() => {
    process.env[LLAVE_MAESTRA_ENV] = Buffer.alloc(32, 9).toString('base64');
  });
  afterAll(() => {
    if (llaveOriginal === undefined) delete process.env[LLAVE_MAESTRA_ENV];
    else process.env[LLAVE_MAESTRA_ENV] = llaveOriginal;
  });

  it('DocumentoTributario pendiente (sin folio ni trackId) sobrevive ida y vuelta', () => {
    const dte = DocumentoTributario.crear({
      tipoDte: TipoDte.BOLETA,
      documentoOrigenId: UniqueEntityId.crear(),
      datosOrigen: DATOS_ORIGEN,
    });

    const fila = documentoTributarioAOrm(dte, 'eltrago');
    const rehidratado = documentoTributarioDesdeOrm(fila);

    expect(rehidratado.id.equals(dte.id)).toBe(true);
    expect(rehidratado.tipoDte.codigo).toBe(39);
    expect(rehidratado.estado.codigo).toBe('pendiente');
    expect(rehidratado.folio).toBeNull();
    expect(rehidratado.trackId).toBeNull();
    expect(rehidratado.datosOrigen.emisor.rut).toBe('76123456-0');
    expect(rehidratado.datosOrigen.fechaEmision).toBeInstanceOf(Date);
    expect(rehidratado.datosOrigen.fechaEmision.toISOString()).toBe(DATOS_ORIGEN.fechaEmision.toISOString());
  });

  it('DocumentoTributario timbrado + enviado (folio y trackId presentes) sobrevive ida y vuelta', () => {
    const dte = DocumentoTributario.crear({
      tipoDte: TipoDte.BOLETA,
      documentoOrigenId: UniqueEntityId.crear(),
      datosOrigen: DATOS_ORIGEN,
    });
    const timbradoEn = new Date('2026-07-10T15:00:00.000Z');
    const sobreId = UniqueEntityId.crear();
    dte.timbrar(Folio.crear(15), timbradoEn);
    dte.registrarXmlFirmado('<xml/>');
    dte.marcarEnviado(TrackId.crear('track-abc-123'), sobreId);

    const fila = documentoTributarioAOrm(dte, 'eltrago');
    const rehidratado = documentoTributarioDesdeOrm(fila);

    expect(rehidratado.estado.codigo).toBe('enviado');
    expect(rehidratado.folio?.valor).toBe(15);
    expect(rehidratado.timbradoEn?.toISOString()).toBe(timbradoEn.toISOString());
    expect(rehidratado.trackId?.valor).toBe('track-abc-123');
    expect(rehidratado.sobreId?.equals(sobreId)).toBe(true);
    expect(rehidratado.xmlFirmado).toBe('<xml/>');
  });

  it('DocumentoTributario con referencia (NC/ND) conserva la fecha de la referencia tras el viaje', () => {
    const datosConReferencia: DatosDteOrigen = {
      ...DATOS_ORIGEN,
      referencia: {
        tipoDocumento: 'boleta',
        numero: 10,
        fecha: new Date('2026-06-01T00:00:00.000Z'),
        motivo: 'Anula documento anterior',
        codigoReferencia: 1,
        folioReferencia: 101,
        tipoDteReferencia: 33,
      },
    };
    const dte = DocumentoTributario.crear({
      tipoDte: TipoDte.NOTA_CREDITO,
      documentoOrigenId: UniqueEntityId.crear(),
      datosOrigen: datosConReferencia,
    });

    const fila = documentoTributarioAOrm(dte, 'eltrago');
    const rehidratado = documentoTributarioDesdeOrm(fila);

    expect(rehidratado.datosOrigen.referencia?.fecha).toBeInstanceOf(Date);
    expect(rehidratado.datosOrigen.referencia?.folioReferencia).toBe(101);
  });

  it('Caf con folios asignados y nivel de alerta notificado sobrevive ida y vuelta', () => {
    const caf = Caf.crear({
      tipoDte: TipoDte.BOLETA,
      ambiente: AmbienteSii.CERTIFICACION,
      rango: RangoFolios.crear(1, 100),
      archivo: ArchivoCaf.crear({ contenidoXml: '<AUTORIZACION>demo</AUTORIZACION>' }),
      fechaAutorizacion: new Date('2026-01-10T00:00:00.000Z'),
    });
    // Este test es de ida y vuelta del mapper: los folios y la alerta son el
    // estado que tiene que sobrevivir, no el objeto de la prueba. Las fechas de
    // antes estaban clavadas EXACTAMENTE en el borde de los 6 meses, y encima
    // el comentario decía "vencido" mientras las dos líneas de arriba exigían
    // lo contrario para poder asignar. Ahora quedan bien lejos del borde:
    // el 1-mar asigna con el CAF vigente, y el 20-jun cae en el peldaño de 30
    // días, así que `ultimoNivelNotificado` viaja con un valor de verdad y no
    // con el null que antes hacía pasar la aserción sin probar nada.
    caf.asignarSiguienteFolio(new Date('2026-03-01T15:00:00.000Z'));
    caf.asignarSiguienteFolio(new Date('2026-03-01T15:00:00.000Z'));
    caf.evaluarAlertaVencimiento(new Date('2026-06-20T15:00:00.000Z')); // 20 días → peldaño 30

    const fila = cafAOrm(caf, 'eltrago');
    const rehidratado = cafDesdeOrm(fila);

    expect(rehidratado.id.equals(caf.id)).toBe(true);
    expect(rehidratado.tipoDte.codigo).toBe(39);
    expect(rehidratado.rango.desde).toBe(1);
    expect(rehidratado.rango.hasta).toBe(100);
    expect(rehidratado.archivo.contenidoXml).toBe('<AUTORIZACION>demo</AUTORIZACION>');
    expect(rehidratado.ultimoFolioAsignado).toBe(2);
    // Explícito a propósito: comparar solo contra el original dejaba pasar el
    // caso en que los dos son null, que es lo que ocurría antes.
    expect(caf.ultimoNivelNotificado).toBe(30);
    expect(rehidratado.ultimoNivelNotificado).toBe(30);
  });

  /**
   * EL CAF NO SE GUARDA EN CLARO. Adentro trae la llave privada con que se
   * timbran los folios: un respaldo de la base filtrado bastaba para timbrar
   * documentos a nombre del negocio. Ahora la fila lleva el CAF cifrado con la
   * misma llave maestra que el certificado.
   */
  describe('el archivo del CAF en la fila', () => {
    const XML = '<AUTORIZACION><CAF version="1.0"></CAF><RSASK>-----BEGIN RSA PRIVATE KEY-----</RSASK></AUTORIZACION>';
    const crearCaf = () =>
      Caf.crear({
        tipoDte: TipoDte.BOLETA,
        ambiente: AmbienteSii.PRODUCCION,
        rango: RangoFolios.crear(1, 100),
        archivo: ArchivoCaf.crear({ contenidoXml: XML }),
        fechaAutorizacion: new Date('2026-09-01T00:00:00.000Z'),
      });

    it('se escribe cifrado: la llave privada no queda en la columna', () => {
      const fila = cafAOrm(crearCaf(), 'eltrago');

      expect(fila.archivoXml.startsWith(PREFIJO_TEXTO_CIFRADO)).toBe(true);
      expect(fila.archivoXml).not.toContain('RSASK');
      expect(fila.archivoXml).not.toContain('PRIVATE KEY');
    });

    it('y se lee de vuelta idéntico, que es lo que el timbre necesita', () => {
      expect(cafDesdeOrm(cafAOrm(crearCaf(), 'eltrago')).archivo.contenidoXml).toBe(XML);
    });

    it('una fila de antes, en claro, se sigue leyendo (y al reescribirla queda cifrada)', () => {
      const fila = cafAOrm(crearCaf(), 'eltrago');
      fila.archivoXml = XML;

      const leido = cafDesdeOrm(fila);

      expect(leido.archivo.contenidoXml).toBe(XML);
      expect(cafAOrm(leido, 'eltrago').archivoXml.startsWith(PREFIJO_TEXTO_CIFRADO)).toBe(true);
    });
  });

  it('CertificadoDigital sobrevive ida y vuelta', () => {
    const cert = CertificadoDigital.crear({
      rutContribuyente: Rut.crear('76123456-0'),
      notValidAfter: new Date('2027-01-01T00:00:00.000Z'),
      serie: 'serie-abc',
    });

    const fila = certificadoDigitalAOrm(cert, 'eltrago');
    const rehidratado = certificadoDigitalDesdeOrm(fila);

    expect(rehidratado.id.equals(cert.id)).toBe(true);
    expect(rehidratado.rutContribuyente.valor).toBe('76123456-0');
    expect(rehidratado.serie).toBe('serie-abc');
    expect(rehidratado.notValidAfter.toISOString()).toBe('2027-01-01T00:00:00.000Z');
  });
});
