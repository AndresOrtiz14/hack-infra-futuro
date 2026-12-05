import { DatosDteOrigen } from '../../domain/datos-dte-origen';
import { TipoDte } from '../../domain/value-objects/tipo-dte.vo';
import { Folio } from '../../domain/value-objects/folio.vo';
import { CredencialesFirma } from '../../domain/ports/almacen-firma.port';
import { diaChileno } from '../../../../../shared/domain/dia-chileno';

export function mapearPayloadGenerarDte(
  datos: DatosDteOrigen,
  tipoDte: TipoDte,
  folio: Folio,
  firma: CredencialesFirma
): Record<string, any> {
  const esBoleta = tipoDte.esBoleta();
  
  const identificacionDte: Record<string, any> = {
    TipoDTE: tipoDte.codigo,
    Folio: folio.valor,
    // El día de Chile, no el de UTC (F2.1 del 01-12): una venta de las 23:30
    // salía fechada al día siguiente.
    FechaEmision: diaChileno(datos.fechaEmision),
  };

  const emisor: Record<string, any> = {
    Rut: datos.emisor.rut,
    ActividadEconomica: datos.emisor.actividadEconomica.length > 0 ? datos.emisor.actividadEconomica : [0], // SimpleAPI pide un array numérico
    DireccionOrigen: datos.emisor.direccionOrigen,
    ComunaOrigen: datos.emisor.comunaOrigen,
  };

  // Solo cuando el local tiene código declarado ante el SII. Mandarlo vacío o
  // en cero sería declarar una sucursal que no existe.
  if (datos.emisor.codigoSucursalSii) {
    emisor.CdgSIISucur = datos.emisor.codigoSucursalSii;
  }

  const receptor: Record<string, any> = {
    Rut: datos.receptor.rut,
  };

  const totales: Record<string, any> = {
    MontoTotal: Math.round(datos.totales.total),
  };

  if (esBoleta) {
    identificacionDte.IndicadorServicio = 3;

    // Las boletas de monto alto (sobre 135 UF, Resolución Ex. SII N°44/2025)
    // exigen identificar el medio de pago del receptor, igual que una
    // factura. Si `ventas` mandó forma de pago (siempre la manda, ver
    // ComprobanteEmitidoHandler.traducirSnapshot), la incluimos también acá;
    // en una boleta bajo el umbral es información inocua que SimpleAPI acepta.
    if (datos.formaPago !== undefined) {
      identificacionDte.FormaPago = datos.formaPago;
    }

    // Para boleta, SimpleAPI usa RazonSocialBoleta y GiroBoleta (usualmente hardcodeado o sacado de emisor)
    emisor.RazonSocialBoleta = datos.emisor.razonSocial;
    emisor.GiroBoleta = datos.emisor.giro;

    // El receptor es el que venga en el snapshot. Si es "66666666-6", lo manda igual.
    // Omitimos RznSocRecep, ya que SimpleAPI en boleta suele no requerirlo, pero si se exige
    // se mapearía a RazonSocial.
    if (datos.receptor.razonSocial) {
      receptor.RazonSocial = datos.receptor.razonSocial;
    }
  } else {
    identificacionDte.FormaPago = datos.formaPago || 1;
    
    emisor.RazonSocial = datos.emisor.razonSocial;
    emisor.Giro = datos.emisor.giro;

    receptor.RazonSocial = datos.receptor.razonSocial || 'Consumidor Final';
    receptor.Giro = datos.receptor.giro || 'Particular';
    receptor.Direccion = datos.receptor.direccion || 'Sin Direccion';
    receptor.Comuna = datos.receptor.comuna || 'Sin Comuna';
    receptor.Ciudad = datos.receptor.ciudad || 'Sin Ciudad';
  }

  // IVA y Exento
  if (datos.totales.iva > 0 || tipoDte.codigo === 33 || tipoDte.codigo === 39) {
    totales.MontoNeto = Math.round(datos.totales.neto);
    totales.IVA = Math.round(datos.totales.iva);
    totales.TasaIVA = 19;
  }
  
  if (datos.totales.exento > 0 || tipoDte.codigo === 34 || tipoDte.codigo === 41) {
    totales.MontoExento = Math.round(datos.totales.exento);
  }

  const detalles = datos.detalles.map((d) => {
    const item: Record<string, any> = {
      Nombre: d.nombre.substring(0, 80),
      Cantidad: d.cantidad,
      UnidadMedida: d.unidadMedida.substring(0, 4),
      Precio: Math.round(d.precioUnitario),
      MontoItem: Math.round(d.monto),
    };
    if (d.exenta) {
      item.IndicadorExento = 1;
    }
    return item;
  });

  const referencias: Record<string, any>[] = [];
  if (datos.referencia && datos.referencia.tipoDteReferencia) {
    referencias.push({
      // Índice secuencial de la línea de referencia dentro del nodo Referencias
      // (equivale al NroLinRef obligatorio del XSD del SII). Hoy solo mandamos
      // UNA referencia por NC/ND, así que siempre es 1; si algún día se arman
      // referencias múltiples, este valor debe ser la posición 1-based real.
      Numero: 1,
      // El ejemplo oficial de SimpleAPI (SimpleSDK_Demo, GenerarNotaCredito.cs)
      // manda TipoDocumento como string ("61", "33"), no como número.
      TipoDocumento: String(datos.referencia.tipoDteReferencia),
      FolioReferencia: datos.referencia.folioReferencia || 0,
      FechaDocumentoReferencia: diaChileno(datos.referencia.fecha),
      CodigoReferencia: datos.referencia.codigoReferencia,
      RazonReferencia: datos.referencia.motivo || 'Referencia',
    });
  }

  const documento: Record<string, any> = {
    Encabezado: {
      IdentificacionDTE: identificacionDte,
      Emisor: emisor,
      Receptor: receptor,
      Totales: totales,
    },
    Detalles: detalles,
  };

  if (referencias.length > 0) {
    documento.Referencias = referencias;
  }

  return {
    Documento: documento,
    Certificado: {
      Rut: firma.rutTitular,
      Password: firma.password,
    }
  };
}
