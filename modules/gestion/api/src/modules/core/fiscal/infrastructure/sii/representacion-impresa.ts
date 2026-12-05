import { diaChileno } from '@shared/domain/dia-chileno';
import { generarComprobante80mm } from '@shared/infrastructure/pdf/comprobante-80mm.pdf';
import { generarDocumentoCarta, type DatosDocumentoCarta } from '@shared/infrastructure/pdf/documento-carta.pdf';
import { DocumentoTributario } from '../../domain/entities/documento-tributario.entity';
import { DatosDteOrigen, ReferenciaDte } from '../../domain/datos-dte-origen';
import { TipoDte } from '../../domain/value-objects/tipo-dte.vo';
import { motivoDelTrasladoEnPalabras } from '../../domain/guia-de-despacho';
import { garantiaDeEnvases } from '../../domain/garantia-de-envases';

/** El RUT genérico del consumidor final: a ese no se le factura ni se le imprime como cliente. */
export const RUT_CONSUMIDOR_FINAL = '66666666-6';

export interface OpcionesDelPapel {
  /** La copia cedible de la factura, con el acuse de recibo. Solo vale en 33 y 34. */
  cedible?: boolean;
  /** El enlace de la consulta pública, para el QR. */
  urlConsulta?: string | null;
}

/**
 * EL PAPEL DEL DOCUMENTO, ARMADO DESDE EL DOCUMENTO MISMO.
 *
 * Es el mismo PDF de 80 mm del comprobante del mostrador (`generarComprobante80mm`),
 * con el mismo nombre del documento en palabras, el folio, el timbre y la
 * leyenda del SII. Lo que cambia es de dónde salen los datos: de lo que se
 * timbró y se firmó (`datosOrigen` y el `<TED>` del XML), no de la venta. Así
 * el papel que se le manda al cliente dice exactamente lo que dice el XML que
 * viaja con él.
 *
 * En la factura y sus notas va el cliente (razón social, RUT, giro, dirección),
 * y las notas dicen a qué documento se refieren.
 *
 * LA GUÍA DE DESPACHO SALE EN HOJA CARTA (25-10-2026), con los mismos datos:
 * es el papel que viaja con la mercadería y firma quien la recibe. Lo que la
 * hoja carta agrega (el motivo del traslado, la dirección de entrega, la
 * resolución del SII) sale de lo mismo que se timbró y no cambia el XML.
 */
export function datosDeLaRepresentacionImpresa(
  dte: DocumentoTributario,
  opciones: OpcionesDelPapel = {},
): DatosDocumentoCarta {
  const datos = dte.datosOrigen;
  const tipo = dte.tipoDte;
  const esFactura = tipo.codigo === TipoDte.FACTURA.codigo || tipo.codigo === TipoDte.FACTURA_EXENTA.codigo;
  const conCliente = !tipo.esBoleta() && datos.receptor.rut !== RUT_CONSUMIDOR_FINAL;
  // Lo mismo que el XML: en la factura la garantía de los envases va aparte del exento.
  const garantia = garantiaDeEnvases(datos, tipo);
  const esGuia = tipo.codigo === TipoDte.GUIA_DESPACHO.codigo;
  const entrega = datos.transporte
    ? [datos.transporte.direccionDestino, datos.transporte.comunaDestino].filter(Boolean).join(', ')
    : '';

  return {
    negocio: datos.emisor.razonSocial,
    emisor: {
      razonSocial: datos.emisor.razonSocial,
      rut: datos.emisor.rut,
      giro: datos.emisor.giro,
      direccion: datos.emisor.direccionOrigen,
      comuna: datos.emisor.comunaOrigen,
    },
    tipoDocumento: tipo.esBoleta() ? 'boleta' : 'factura',
    tipoDte: tipo.codigo,
    correlativo: null,
    folio: dte.folio ? dte.folio.valor : null,
    fecha: new Date(datos.fechaEmision),
    lineas: datos.detalles.map((d) => ({
      descripcion: d.nombre,
      cantidad: d.cantidad,
      unidad: d.unidadMedida,
      precioUnitario: d.precioUnitario,
      descuento: d.descuentoMonto,
      total: d.monto,
    })),
    neto: datos.totales.neto,
    exento: datos.totales.exento - garantia,
    ...(garantia > 0 ? { garantiaEnvases: garantia } : {}),
    iva: datos.totales.iva,
    total: datos.totales.total,
    timbreTed: dte.xmlFirmado?.match(/<TED[\s\S]*?<\/TED>/)?.[0] ?? null,
    urlConsulta: opciones.urlConsulta ?? null,
    receptor: conCliente
      ? {
          rut: datos.receptor.rut,
          razonSocial: datos.receptor.razonSocial,
          giro: datos.receptor.giro,
          direccion: datos.receptor.direccion,
          comuna: datos.receptor.comuna,
        }
      : null,
    referencias: referenciasDe(datos).map(enPalabras),
    // La palabra CEDIBLE en una boleta o en una nota no significa nada: esas no
    // se ceden. Se ignora en vez de imprimirla mal.
    cedible: esFactura && opciones.cedible === true,
    // La resolución que autorizó al emisor, para la leyenda bajo el timbre.
    resolucionSii:
      datos.emisor.fechaResolucion && datos.emisor.numeroResolucion != null
        ? { numero: datos.emisor.numeroResolucion, fecha: datos.emisor.fechaResolucion }
        : null,
    // La guía dice en el papel por qué se mueve la mercadería: venta o traslado.
    ...(esGuia
      ? {
          mensajePie: motivoDelTrasladoEnPalabras(datos.indicadorTraslado),
          motivoTraslado: motivoDelTrasladoEnPalabras(datos.indicadorTraslado),
          direccionEntrega: entrega || null,
        }
      : {}),
  };
}

/**
 * La guía en hoja carta; la factura, la boleta y las notas siguen en el papel
 * de 80 mm por ahora.
 */
export function generarRepresentacionImpresa(
  dte: DocumentoTributario,
  opciones: OpcionesDelPapel = {},
): Promise<Buffer> {
  const datos = datosDeLaRepresentacionImpresa(dte, opciones);
  if (dte.tipoDte.codigo === TipoDte.GUIA_DESPACHO.codigo) return generarDocumentoCarta(datos);
  return generarComprobante80mm(datos);
}

function referenciasDe(datos: DatosDteOrigen): ReferenciaDte[] {
  if (datos.referencias && datos.referencias.length > 0) return datos.referencias;
  return datos.referencia ? [datos.referencia] : [];
}

/** "Factura electrónica N° 120 del 18/10/2026: devolución". */
function enPalabras(ref: ReferenciaDte): string {
  let nombre: string;
  try {
    nombre = ref.tipoDteReferencia
      ? TipoDte.desdeCodigo(ref.tipoDteReferencia).descripcion()
      : TipoDte.desdeCodigo(Number(ref.tipoDocumento)).descripcion();
  } catch {
    // La nota que viene de una venta trae la palabra de ventas ('factura').
    nombre = ref.tipoDocumento ? ref.tipoDocumento.charAt(0).toUpperCase() + ref.tipoDocumento.slice(1) : 'Documento';
  }
  const folio = ref.folioReferencia ?? ref.numero;
  // El día en Chile: con el servidor en UTC, la venta de las 22:30 se citaba
  // con el día siguiente.
  const [aaaa, mm, dd] = diaChileno(new Date(ref.fecha)).split('-');
  const motivo = ref.motivo ? `: ${ref.motivo}` : '';
  return `${nombre} N° ${folio} del ${dd}/${mm}/${aaaa}${motivo}`;
}
