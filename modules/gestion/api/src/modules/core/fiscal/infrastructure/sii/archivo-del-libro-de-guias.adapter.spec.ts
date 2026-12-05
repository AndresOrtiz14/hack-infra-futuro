import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { validateXML } from 'xmllint-wasm';
import { CertificadoRepository } from '../../domain/repositories/certificado.repository';
import { AlmacenFirmaPort } from '../../domain/ports/almacen-firma.port';
import { CertificadoDigital } from '../../domain/entities/certificado-digital.entity';
import { EmisorFiscal } from '../../domain/datos-dte-origen';
import { armarLibroDeGuias } from '../../domain/libro-de-guias';
import { LibroSinCertificadoException } from '../../fiscal.exceptions';
import { armarCertificadoDePruebas } from './certificado-de-pruebas';
import { ArchivoDelLibroDeGuiasAdapter } from './archivo-del-libro-de-guias.adapter';

const EMISOR: EmisorFiscal = {
  rut: '76086428-5',
  razonSocial: 'PANADERIA LA ESPIGA SPA',
  giro: 'PANADERIA',
  actividadEconomica: [107100],
  direccionOrigen: 'BARROS ARANA 1068',
  comunaOrigen: 'CONCEPCION',
  fechaResolucion: '2014-08-22',
  numeroResolucion: 80,
  codigoSucursalSii: null,
};

/**
 * EL ARCHIVO DEL LIBRO DE GUÍAS, firmado y contra el esquema oficial
 * (`LibroGuia_v10.xsd`), con las mismas piezas con que se certificó.
 */
describe('El archivo del libro de guías', () => {
  const ESQUEMAS = resolve(__dirname, '../../../../../..', 'scripts', 'esquemas-del-sii');
  const enUtf8 = (xml: string) => xml.replace(/encoding="ISO-8859-1"/i, 'encoding="UTF-8"');
  const esquema = (nombre: string) => ({
    fileName: nombre,
    contents: enUtf8(readFileSync(resolve(ESQUEMAS, nombre)).toString('latin1')),
  });

  const certificado = armarCertificadoDePruebas({ rut: '11111111-1', nombre: 'REPRESENTANTE LEGAL' });
  const certificados = { vigente: () => Promise.resolve({} as CertificadoDigital) } as unknown as CertificadoRepository;
  const almacen: AlmacenFirmaPort = {
    obtenerCredenciales: () => Promise.resolve({ pfx: certificado.pfx, password: certificado.password, rutTitular: '11111111-1' }),
  };

  const { resumen, lineas } = armarLibroDeGuias([
    {
      folio: 1,
      fecha: new Date('2026-10-05T15:00:00Z'),
      estado: 'aceptado',
      indicadorTraslado: 1,
      rutReceptor: '76123456-0',
      razonSocialReceptor: 'ALMACEN DOÑA ROSA LTDA',
      neto: 8820,
      iva: 1676,
      total: 10496,
      anulada: false,
      factura: { tipoDte: 33, folio: 120, fecha: new Date('2026-10-30T15:00:00Z') },
    },
    {
      folio: 2,
      fecha: new Date('2026-10-06T15:00:00Z'),
      estado: 'aceptado',
      indicadorTraslado: 5,
      rutReceptor: EMISOR.rut,
      razonSocialReceptor: EMISOR.razonSocial,
      neto: 0,
      iva: 0,
      total: 0,
      anulada: false,
      factura: null,
    },
  ]);
  const partes = { emisor: EMISOR, periodo: '2026-10', folioNotificacion: 3456, resumen, lineas, momento: new Date(2026, 10, 1, 9, 0, 0) };

  it('firmado, pasa el esquema del SII', async () => {
    const xml = await new ArchivoDelLibroDeGuiasAdapter(certificados, almacen, true).armar(partes);
    expect(xml).toContain('<PeriodoTributario>2026-10</PeriodoTributario>');
    expect(xml).toContain('<FolioNotificacion>3456</FolioNotificacion>');
    expect(xml).toContain('<RutEnvia>11111111-1</RutEnvia>');
    expect(xml).toContain('<TpoDocRef>33</TpoDocRef>\r\n<FolioDocRef>120</FolioDocRef>');
    const resultado = await validateXML({
      xml: { fileName: 'libro.xml', contents: enUtf8(xml) },
      schema: esquema('LibroGuia_v10.xsd'),
      preload: [esquema('xmldsignature_v10.xsd')],
    });
    expect(resultado.errors.map((e) => e.message)).toEqual([]);
  });

  it('sin certificado vigente no se arma: el SII lo recibe firmado', async () => {
    const sinCertificado = { vigente: () => Promise.resolve(null) } as unknown as CertificadoRepository;
    await expect(new ArchivoDelLibroDeGuiasAdapter(sinCertificado, almacen, true).armar(partes)).rejects.toBeInstanceOf(
      LibroSinCertificadoException,
    );
  });
});
