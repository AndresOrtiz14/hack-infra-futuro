import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import {
  generarComprobante80mm,
  type DatosComprobantePdf,
} from '@shared/infrastructure/pdf/comprobante-80mm.pdf';
import { ComprobanteVentaRepository } from '../../domain/repositories/comprobante-venta.repository';
import {
  ComprobanteEnBorradorException,
  ComprobanteNoEncontradoException,
} from '../../ventas.exceptions';
import { EmisorComprobantePort } from '../ports/emisor-comprobante.port';
import { DatosNegocioPort } from '../ports/datos-negocio.port';
import { ConsultaPublicaDtePort } from '../ports/consulta-publica-dte.port';

/**
 * Arma el PDF del comprobante en papel de 80 mm.
 *
 * POR QUÉ NO ALCANZA CON EL PDF DEL DTE (`ObtenerPdfDteUseCase`, en fiscal): ese
 * exige un DTE ya enviado o aceptado, y hay dos casos donde nunca va a existir.
 * El comprobante INTERNO no genera DTE por definición, y en modo simulado el
 * adapter del proveedor directamente lanza. O sea que hoy no hay forma de bajar
 * un PDF de una venta mientras no esté conectado el SII.
 *
 * CUANDO EL DOCUMENTO YA TIENE FOLIO, este papel ES la representación impresa
 * del documento y se titula con el nombre que exige el SII. Mientras no lo
 * tenga es de cortesía, y el papel lo dice. La regla vive en `piezasDelPapel`.
 */
export class ObtenerPdfComprobanteUseCase {
  constructor(
    private readonly comprobantes: ComprobanteVentaRepository,
    private readonly emisor: EmisorComprobantePort,
    private readonly negocio: DatosNegocioPort,
    private readonly consultaPublica: ConsultaPublicaDtePort,
  ) {}

  async execute(comprobanteId: string): Promise<Buffer> {
    const comprobante = await this.comprobantes.buscarPorId(UniqueEntityId.desde(comprobanteId));
    if (comprobante == null) {
      throw new ComprobanteNoEncontradoException(comprobanteId);
    }
    // Un borrador no tiene comprobante que entregar: todavía se está armando, y
    // un papel de un borrador que después cambia es peor que no tener papel.
    if (comprobante.estado.esBorrador()) {
      throw new ComprobanteEnBorradorException(comprobanteId);
    }

    const [datosEmisor, datosNegocio, documento] = await Promise.all([
      this.emisor.consultar(),
      this.negocio.consultar(),
      this.consultaPublica.paraComprobante(comprobanteId),
    ]);
    const totales = comprobante.totales();

    const datos: DatosComprobantePdf = {
      // El nombre del local manda: es con el que el cliente lo conoce. Si no
      // está cargado se cae a la razón social, y si tampoco (negocio sin datos
      // fiscales) a un encabezado neutro: el papel igual le sirve al cliente.
      negocio: datosNegocio.nombreFantasia ?? datosEmisor?.razonSocial ?? 'Comprobante de venta',
      direccionNegocio: datosNegocio.direccion,
      telefonoNegocio: datosNegocio.telefono,
      mensajePie: datosNegocio.mensajePie,
      // LA DIRECCIÓN ES LA DEL DOCUMENTO, que es la del local que vendió: el
      // papel repite lo que dice el XML. Sin documento, la del negocio.
      emisor:
        datosEmisor !== null && documento?.origen
          ? { ...datosEmisor, direccion: documento.origen.direccion, comuna: documento.origen.comuna }
          : datosEmisor,
      tipoDocumento: comprobante.tipoDocumento.codigo,
      // El código del SII sale del DTE, que es el único que sabe si la venta
      // salió afecta o exenta: son dos nombres distintos en el papel.
      tipoDte: documento?.tipoDte ?? null,
      correlativo: comprobante.correlativo,
      // EL FOLIO SALE DEL MISMO DOCUMENTO QUE EL CÓDIGO DEL SII, y no de la
      // venta: fiscal se lo asigna al emitir, y la venta recién lo guarda
      // cuando llega el veredicto del SII, media hora después o más. Con el
      // folio de la venta el papel de esa media hora salía sin número, sin
      // timbre y declarándose de cortesía, que es justo el papel que el
      // comerciante manda por WhatsApp apenas cobra.
      //
      // El folio de la venta queda de respaldo: si el documento no lo entrega
      // (lo rechazó el SII) pero la venta ya está congelada, el papel no pierde
      // el número que hasta ayer imprimía.
      folio: documento?.folio ?? comprobante.folio,
      fecha: comprobante.fecha,
      lineas: comprobante.lineas.map((l) => ({
        descripcion: l.descripcion,
        cantidad: l.cantidad,
        unidad: l.unidadMedida,
        // Mismo criterio que `totalLinea()` en el front: el precio de góndola
        // cuando la línea está en modo bruto, y si no el neto, que es lo único
        // que hay. `subtotalBruto()` LANZA en modo neto (no solo devuelve otra
        // cosa), así que no se puede llamar sin preguntar primero.
        precioUnitario: (l.precioUnitarioBruto ?? l.precioUnitario).pesos,
        // La rebaja va impresa, como en el ticket del mostrador: el total de la
        // línea ya la descuenta y sin ella el papel no cuadra a la vista.
        descuento: l.descuento.pesos,
        total: l.precioUnitarioBruto !== null ? l.subtotalBruto().pesos : l.subtotal().pesos,
      })),
      neto: totales.netoGravado.pesos,
      exento: totales.exento.pesos,
      iva: totales.iva.pesos,
      total: totales.total.pesos,
      // El timbre y el QR. Los dos en null cuando la venta todavía no tiene
      // documento con folio: ahí el papel vuelve a ser de cortesía y lo dice.
      timbreTed: documento?.ted ?? null,
      urlConsulta: documento?.url ?? null,
      // EL CLIENTE, en la factura: el SII pide en su papel la razón social, el
      // RUT, el giro y la dirección del receptor. El ticket del navegador ya lo
      // imprimía; el PDF que se manda por WhatsApp no.
      receptor:
        comprobante.tipoDocumento.esFactura() && comprobante.receptor && !comprobante.receptor.esConsumidorFinal()
          ? {
              rut: comprobante.receptor.rut.valor,
              razonSocial: comprobante.receptor.razonSocial,
              giro: comprobante.receptor.giro,
              direccion: comprobante.receptor.direccion,
              comuna: comprobante.receptor.comuna,
            }
          : null,
    };

    return generarComprobante80mm(datos);
  }
}
