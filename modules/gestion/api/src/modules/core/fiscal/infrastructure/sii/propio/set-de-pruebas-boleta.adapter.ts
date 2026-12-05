import { Injectable } from '@nestjs/common';
import {
  EmitirSetDePruebas,
  EstadoDelSet,
  FirmaDelSet,
  ReporteDelSetDePruebas,
  SetDePruebasPort,
} from '../../../domain/ports/set-de-pruebas.port';
import { EmisorFiscal } from '../../../domain/datos-dte-origen';
import { TipoDte } from '../../../domain/value-objects/tipo-dte.vo';
import { AmbienteSii } from '../../../domain/value-objects/ambiente-sii.vo';
import { credencialesParaFirmar } from './credenciales-del-certificado';
import { construirDocumentoFirmado } from './documento-firmado';
import { construirSetDte, envolverSetDte, ESPACIOS_DE_NOMBRES_DEL_SOBRE } from './sobre-xml.builder';
import { firmarElementoEnvuelto } from './xmldsig.firmador';
import { obtenerTokenDeFactura, servidorDeFactura } from './autenticacion-factura-sii';
import { consultarEstadoDelEnvio, subirArchivoAlSii } from './upload-factura-sii';
import {
  construirDocumentoConsumoFolios,
  envolverConsumoFolios,
  identificadorDelConsumo,
  resumirFolios,
  ESPACIOS_DE_NOMBRES_DEL_CONSUMO,
} from './rcof-xml.builder';
import { CASOS, datosDelCaso, sinDeclaracion, totalesDelCaso } from './casos-del-set-de-boleta';

/**
 * EL SET DE PRUEBAS DE BOLETA, DESDE EL SERVIDOR.
 *
 * Hace lo mismo que `scripts/set-de-pruebas-boleta.ts --por-upload`, con las
 * mismas piezas y los mismos casos: no toca el XML, la firma ni el diálogo con
 * el SII. Lo único distinto es de dónde salen los datos: del negocio (su
 * emisor, su certificado, sus folios de prueba) y no de un archivo de variables.
 *
 * TODO VA A CERTIFICACIÓN. El ambiente está escrito acá, fijo, y no se lee de
 * `SII_AMBIENTE`: en producción esa variable dice 1, y seguirla mandaría el set
 * a palena, donde las boletas SÍ tienen valor tributario.
 *
 * POR EL CANAL VIEJO (DTEUpload), no por el REST de boleta. El revisor del set
 * es un sistema viejo: el 11-09-2026 rechazó dos veces el mismo sobre mandado
 * por el canal nuevo ("El Documento no esta en el envio") y lo aprobó mandado
 * por este.
 */
@Injectable()
export class SetDePruebasBoletaAdapter implements SetDePruebasPort {
  async emitir(pedido: EmitirSetDePruebas): Promise<{ trackId: string }> {
    const credenciales = credencialesParaFirmar(pedido.firma.pfx, pedido.firma.password);
    const emisor = emisorDeCertificacion(pedido.emisor, pedido.fechaResolucion);
    const momento = new Date();
    // Mediodía del día chileno: el armador escribe la fecha con la hora local
    // del proceso, que en Railway es UTC. A medianoche, un set mandado de noche
    // saldría con la fecha de mañana.
    const fecha = new Date(`${pedido.dia}T12:00:00`);

    const documentos = CASOS.map(({ caso, items }, indice) =>
      sinDeclaracion(
        construirDocumentoFirmado({
          datos: datosDelCaso(caso, items, fecha, emisor),
          tipoDte: TipoDte.BOLETA,
          folio: pedido.primerFolio + indice,
          cafXml: pedido.cafXml,
          credenciales,
          momento,
        }),
      ),
    );

    const idDelSobre = `SET_BOLETA_${emisor.rut.replace('-', '')}_${pedido.primerFolio}`;
    const setDte = construirSetDte({
      rutEmisor: emisor.rut,
      rutEnvia: pedido.firma.rutTitular,
      fechaResolucion: emisor.fechaResolucion,
      numeroResolucion: emisor.numeroResolucion,
      documentos,
      tipoDte: 39,
      esBoleta: true,
      id: idDelSobre,
      momento,
    });
    const sobre = envolverSetDte(
      setDte,
      firmarElementoEnvuelto(setDte, idDelSobre, credenciales, ESPACIOS_DE_NOMBRES_DEL_SOBRE),
      true,
    );

    const ambiente = servidorDeFactura(AmbienteSii.CERTIFICACION);
    const token = await obtenerTokenDeFactura(credenciales, ambiente);
    const trackId = await subirArchivoAlSii(
      { nombre: 'set-boleta.xml', xml: sobre },
      { rutEmpresa: emisor.rut, rutFirmante: pedido.firma.rutTitular },
      token,
      ambiente,
    );
    return { trackId };
  }

  async consultar(rutEmpresa: string, trackId: string, firma: FirmaDelSet): Promise<EstadoDelSet> {
    const credenciales = credencialesParaFirmar(firma.pfx, firma.password);
    const ambiente = servidorDeFactura(AmbienteSii.CERTIFICACION);
    const token = await obtenerTokenDeFactura(credenciales, ambiente);
    const estado = await consultarEstadoDelEnvio(rutEmpresa, trackId, token, ambiente);
    return {
      estado: estado.estado,
      glosa: estado.glosa,
      aceptados: estado.aceptados,
      rechazados: estado.rechazados,
      reparos: estado.reparos,
    };
  }

  /**
   * EL REPORTE DE CONSUMO DE FOLIOS DEL DÍA DEL SET. Parte obligatoria de la
   * certificación de boleta: los folios aceptados van como utilizados y los que
   * se quemaron en intentos malos, como anulados.
   */
  async enviarReporte(reporte: ReporteDelSetDePruebas): Promise<{ trackId: string }> {
    const credenciales = credencialesParaFirmar(reporte.firma.pfx, reporte.firma.password);
    const emisor = emisorDeCertificacion(reporte.emisor, reporte.fechaResolucion);
    const totales = CASOS.map(({ items }) => totalesDelCaso(items));
    const suma = (campo: 'neto' | 'iva' | 'exento' | 'total') =>
      totales.reduce((acumulado, t) => acumulado + t[campo], 0);

    const momento = new Date();
    const id = identificadorDelConsumo(emisor.rut, reporte.dia, momento);
    const documento = construirDocumentoConsumoFolios({
      rutEmisor: emisor.rut,
      rutEnvia: reporte.firma.rutTitular,
      fechaResolucion: emisor.fechaResolucion,
      numeroResolucion: emisor.numeroResolucion,
      dia: reporte.dia,
      secuenciaDeEnvio: reporte.secuencia,
      momento,
      id,
      resumenes: [
        resumirFolios({
          tipoDocumento: 39,
          foliosEmitidos: reporte.emitidos,
          foliosAnulados: reporte.anulados,
          montoNeto: suma('neto'),
          montoIva: suma('iva'),
          tasaIva: 19,
          montoExento: suma('exento'),
          montoTotal: suma('total'),
        }),
      ],
    });
    const xml = envolverConsumoFolios(
      documento,
      firmarElementoEnvuelto(documento, id, credenciales, ESPACIOS_DE_NOMBRES_DEL_CONSUMO),
    );

    const ambiente = servidorDeFactura(AmbienteSii.CERTIFICACION);
    const token = await obtenerTokenDeFactura(credenciales, ambiente);
    const trackId = await subirArchivoAlSii(
      { nombre: `RCOF_${reporte.dia}.xml`, xml },
      { rutEmpresa: emisor.rut, rutFirmante: reporte.firma.rutTitular },
      token,
      ambiente,
    );
    return { trackId };
  }
}

/**
 * EL EMISOR TAL COMO VA EN CERTIFICACIÓN: sin resolución (número 0, con el día
 * en que entró al ambiente de pruebas) y desde la casa matriz. Lo demás, igual
 * que en sus boletas de verdad: el set avisa que los datos se copian de Mi SII.
 */
function emisorDeCertificacion(emisor: EmisorFiscal, fechaResolucion: string): EmisorFiscal {
  return { ...emisor, fechaResolucion, numeroResolucion: 0, codigoSucursalSii: null };
}
