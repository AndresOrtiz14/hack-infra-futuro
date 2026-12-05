import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { DatosDteOrigen } from '../../domain/datos-dte-origen';
import { DocumentoTributario } from '../../domain/entities/documento-tributario.entity';
import { EstadoDte } from '../../domain/value-objects/estado-dte.vo';
import { Folio } from '../../domain/value-objects/folio.vo';
import { TipoDte } from '../../domain/value-objects/tipo-dte.vo';
import { TrackId } from '../../domain/value-objects/track-id.vo';
import { armarCafDePruebas } from './caf-de-pruebas';
import { armarCertificadoDePruebas } from './certificado-de-pruebas';
import { credencialesParaFirmar } from './propio/credenciales-del-certificado';
import { construirDocumentoFirmado } from './propio/documento-firmado';
import { type CredencialesDeFirma } from './propio/xmldsig.firmador';

/**
 * UNA FACTURA DE JUGUETE, firmada y timbrada de verdad con un certificado y un
 * CAF de juguete. La usan las pruebas del envío al cliente y de su papel, que
 * necesitan un `<DTE>` con la forma real y no un texto cualquiera.
 *
 * Mismo criterio que `armarCertificadoDePruebas` y `armarCafDePruebas`: vive en
 * `src/` porque la usan las pruebas unitarias, y no se importa desde ningún
 * camino de producción.
 */
export interface FacturaDePruebas {
  datos: DatosDteOrigen;
  xmlFirmado: string;
  folio: number;
  tipoDte: TipoDte;
  credenciales: CredencialesDeFirma;
  firma: { pfx: Buffer; password: string; rutTitular: string };
}

export const RECEPTOR_DE_PRUEBAS = {
  rut: '76543210-3',
  razonSocial: 'DISTRIBUIDORA DEL SUR LIMITADA',
  giro: 'VENTA AL POR MAYOR DE ABARROTES',
  direccion: 'CALLE LOS AROMOS 123',
  comuna: 'CONCEPCION',
  ciudad: 'CONCEPCION',
};

export function armarFacturaDePruebas(opciones: { tipoDte?: TipoDte; folio?: number } = {}): FacturaDePruebas {
  const tipoDte = opciones.tipoDte ?? TipoDte.FACTURA;
  const folio = opciones.folio ?? 10;
  const certificado = armarCertificadoDePruebas({ rut: '11111111-1', nombre: 'REPRESENTANTE LEGAL' });
  const credenciales = credencialesParaFirmar(certificado.pfx, certificado.password);
  const caf = armarCafDePruebas({
    rutEmisor: '76192083-9',
    razonSocial: 'MINIMARKET DE PRUEBA SPA',
    tipoDte: tipoDte.codigo,
  });

  const datos: DatosDteOrigen = {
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
    fechaEmision: new Date(2026, 9, 19, 12, 0, 0),
    receptor: { ...RECEPTOR_DE_PRUEBAS },
    totales: { neto: 1680, exento: 0, iva: 319, total: 1999 },
    detalles: [
      { numeroLinea: 1, nombre: 'ACEITE 1 LITRO', cantidad: 1, precioUnitario: 840, monto: 840, exenta: false, unidadMedida: 'UN' },
      { numeroLinea: 2, nombre: 'ARROZ 1 KILO', cantidad: 1, precioUnitario: 840, monto: 840, exenta: false, unidadMedida: 'UN' },
    ],
    referencia: null,
  };

  const xmlFirmado = construirDocumentoFirmado({
    datos,
    tipoDte,
    folio,
    cafXml: caf.xml,
    credenciales,
    momento: datos.fechaEmision,
  });

  return {
    datos,
    xmlFirmado,
    folio,
    tipoDte,
    credenciales,
    firma: { pfx: certificado.pfx, password: certificado.password, rutTitular: '11111111-1' },
  };
}

/** La misma factura, ya como documento aceptado por el SII, lista para mandarla al cliente. */
export function documentoAceptadoDePruebas(
  factura: FacturaDePruebas,
  opciones: { id?: string; origenId?: string; estado?: EstadoDte; datos?: Partial<DatosDteOrigen> } = {},
): DocumentoTributario {
  return DocumentoTributario.desdePersistencia(
    {
      tipoDte: factura.tipoDte,
      documentoOrigenId: UniqueEntityId.desde(opciones.origenId ?? '00000000-0000-4000-8000-0000000000aa'),
      estado: opciones.estado ?? EstadoDte.ACEPTADO,
      folio: Folio.crear(factura.folio),
      timbradoEn: factura.datos.fechaEmision,
      trackId: TrackId.crear('123456'),
      sobreId: null,
      xmlFirmado: factura.xmlFirmado,
      datosOrigen: { ...factura.datos, ...opciones.datos },
      motivoRechazo: null,
    },
    UniqueEntityId.desde(opciones.id ?? '00000000-0000-4000-8000-0000000000dd'),
  );
}
