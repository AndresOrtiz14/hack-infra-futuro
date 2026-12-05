import { RangoFolios } from '../../domain/value-objects/rango-folios.vo';
import { ArchivoCaf } from '../../domain/value-objects/archivo-caf.vo';
import { CafSolicitado } from '../../domain/ports/proveedor-folios.port';
import { ArchivoCafNoReconocidoException } from '../../fiscal.exceptions';
import { autorizacionDelCaf, datoDeLaAutorizacion } from '../../domain/autorizacion-del-caf';

export function parsearCafXml(xml: string): Omit<CafSolicitado, 'ambiente'> {
  // LOS DATOS SE LEEN DE LA AUTORIZACIÓN, lo único que firmó el SII
  // (01-12-2026). Lo de afuera del `<DA>` lo pudo agregar cualquiera: leído de
  // la primera etiqueta del archivo, un rango falso puesto adelante de un
  // archivo real se cargaba con la firma del SII intacta.
  const autorizacion = autorizacionDelCaf(xml);
  if (autorizacion === null) {
    throw new ArchivoCafNoReconocidoException('no trae una sola autorización del SII (<DA>)');
  }
  const dato = (etiqueta: string) => datoDeLaAutorizacion(autorizacion, etiqueta);
  const rangoDesde = dato('D');
  const rangoHasta = dato('H');
  const fechaAutorizacionTexto = dato('FA');
  const td = dato('TD');
  // EL RUT PARA EL QUE EL SII EMITIÓ ESTOS FOLIOS, y la razón social que le
  // conoce. El archivo viene firmado por el SII, así que estos dos datos no los
  // escribió el comerciante: los puso el SII. Es la prueba más fuerte de la
  // identidad del negocio que se puede tener ANTES de emitir el primer
  // documento. Opcionales para no romper archivos viejos ya cargados.
  const re = dato('RE');
  const rs = dato('RS');

  const esNumero = (texto: string | undefined): texto is string => texto !== undefined && /^\d+$/.test(texto);
  const esFecha = (texto: string | undefined): texto is string =>
    texto !== undefined && /^\d{4}-\d{2}-\d{2}$/.test(texto);

  // Excepción de dominio y no `Error` pelado: quien sube el archivo es el
  // comerciante en la puesta en marcha, y equivocarse de archivo es EL error
  // más probable. Con `Error` el filtro global lo mapeaba a 500 "Error interno
  // del servidor", que no le dice nada a nadie.
  if (!esNumero(rangoDesde) || !esNumero(rangoHasta) || !esFecha(fechaAutorizacionTexto) || !esNumero(td)) {
    const faltan = [
      !esNumero(rangoDesde) && '<D>',
      !esNumero(rangoHasta) && '<H>',
      !esNumero(td) && '<TD>',
      !esFecha(fechaAutorizacionTexto) && '<FA>',
    ].filter(Boolean).join(', ');
    throw new ArchivoCafNoReconocidoException(`no se encontraron las etiquetas ${faltan}`);
  }

  return {
    rango: RangoFolios.crear(parseInt(rangoDesde, 10), parseInt(rangoHasta, 10)),
    archivo: ArchivoCaf.crear({ contenidoXml: xml }),
    fechaAutorizacion: new Date(fechaAutorizacionTexto),
    tipoDteCodigo: parseInt(td, 10),
    rutEmisor: re !== undefined && re !== '' ? re.toUpperCase() : null,
    razonSocialEmisor: rs !== undefined && rs !== '' ? rs : null,
  };
}
