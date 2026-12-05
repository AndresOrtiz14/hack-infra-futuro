import { DatosEmisorPort } from '../../domain/ports/datos-emisor.port';
import { LocalActivoPort } from '../../domain/ports/local-activo.port';
import { EmisorFiscal } from '../../domain/datos-dte-origen';
import { TipoDte } from '../../domain/value-objects/tipo-dte.vo';
import { EmisorConLocalAdapter } from './emisor-con-local.adapter';
import { construirDocumento } from './propio/dte-xml.builder';
import { datosDeLaRepresentacionImpresa } from './representacion-impresa';
import { DocumentoTributario } from '../../domain/entities/documento-tributario.entity';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';

const NEGOCIO: EmisorFiscal = {
  rut: '76086428-5',
  razonSocial: 'COMERCIAL EL SOL SPA',
  giro: 'MINIMARKET',
  actividadEconomica: [472101],
  direccionOrigen: 'BARROS ARANA 1068',
  comunaOrigen: 'CONCEPCION',
  fechaResolucion: '2014-08-22',
  numeroResolucion: 80,
  codigoSucursalSii: null,
};

function emisorDesde(local: { codigo: string | null; direccion: { direccion: string; comuna: string } | null }) {
  const interno: DatosEmisorPort = { obtenerEmisor: () => Promise.resolve({ ...NEGOCIO }) };
  const activo: LocalActivoPort = {
    codigoSii: () => Promise.resolve(local.codigo),
    direccion: () => Promise.resolve(local.direccion),
  };
  return new EmisorConLocalAdapter(interno, activo).obtenerEmisor();
}

/**
 * LA DIRECCIÓN DEL LOCAL QUE VENDE (24-10-2026). El documento llevaba el código
 * SII del local y la dirección de la casa matriz: una boleta de Talcahuano
 * decía Concepción.
 */
describe('El emisor desde un local', () => {
  it('lleva la dirección y la comuna del local que vende, con su código', async () => {
    const emisor = await emisorDesde({
      codigo: '81234567',
      direccion: { direccion: 'AV. COSTANERA 450', comuna: 'TALCAHUANO' },
    });
    expect(emisor).toMatchObject({
      codigoSucursalSii: '81234567',
      direccionOrigen: 'AV. COSTANERA 450',
      comunaOrigen: 'TALCAHUANO',
      rut: NEGOCIO.rut,
    });
  });

  it('sin dirección del local, va la del negocio, como antes', async () => {
    const emisor = await emisorDesde({ codigo: '81234567', direccion: null });
    expect(emisor.direccionOrigen).toBe('BARROS ARANA 1068');
    expect(emisor.comunaOrigen).toBe('CONCEPCION');
    expect(emisor.codigoSucursalSii).toBe('81234567');
  });

  it('el XML y el papel dicen la dirección del local', async () => {
    const emisor = await emisorDesde({
      codigo: '81234567',
      direccion: { direccion: 'AV. COSTANERA 450', comuna: 'TALCAHUANO' },
    });
    const datos = {
      emisor,
      fechaEmision: new Date(2026, 9, 24, 12, 0, 0),
      receptor: { rut: '66666666-6', razonSocial: null, giro: null, direccion: null, comuna: null, ciudad: null },
      totales: { neto: 840, exento: 0, iva: 160, total: 1000 },
      detalles: [{ numeroLinea: 1, nombre: 'Pan', cantidad: 1, precioUnitario: 840, monto: 840, exenta: false, unidadMedida: '' }],
      referencia: null,
    };
    const xml = construirDocumento({
      datos,
      tipoDte: TipoDte.BOLETA,
      folio: 1,
      timbre: '<TED/>',
      id: 'T_39_1',
      momentoDeFirma: new Date(2026, 9, 24, 12, 0, 0),
    });
    expect(xml).toContain('<CdgSIISucur>81234567</CdgSIISucur>\r\n<DirOrigen>AV. COSTANERA 450</DirOrigen>\r\n<CmnaOrigen>TALCAHUANO</CmnaOrigen>');

    const dte = DocumentoTributario.crear({
      tipoDte: TipoDte.BOLETA,
      documentoOrigenId: UniqueEntityId.desde('11111111-1111-4111-8111-111111111111'),
      datosOrigen: datos,
    });
    const papel = datosDeLaRepresentacionImpresa(dte);
    expect(papel.emisor).toMatchObject({ direccion: 'AV. COSTANERA 450', comuna: 'TALCAHUANO' });
  });
});
