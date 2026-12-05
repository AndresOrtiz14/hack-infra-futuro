import {
  APROBACION_COMERCIAL,
  construirAcuseDelEnvio,
  construirRespuestaComercial,
  envolverRespuesta,
  RECEPCION_DEL_DTE,
  RECEPCION_DEL_ENVIO,
} from './respuesta-dte-xml.builder';

/**
 * LAS DOS RESPUESTAS DEL INTERCAMBIO.
 *
 * Los tests fijan lo que distingue una respuesta que sirve de una que valida
 * pero no dice nada: que el acuse devuelva el `ID` y el digest del archivo que
 * llegó, que los RUT del envío vayan aunque el esquema los deje opcionales, y
 * que la glosa comercial sea la del formato y no la del esquema, que no son la
 * misma.
 */
describe('Las respuestas del intercambio', () => {
  const MOMENTO = new Date(2026, 8, 11, 18, 53, 19);
  const DIA = new Date(2026, 8, 11);

  const CARATULA = {
    rutResponde: '76123456-0',
    rutRecibe: '78467868-7',
    idRespuesta: 1,
    contacto: { nombre: 'Danilo Palavecino', correo: 'intercambio@higestio.com' },
  };

  const UN_DOCUMENTO = {
    tipoDte: 33,
    folio: 1,
    fechaEmision: DIA,
    rutEmisor: '78467868-7',
    rutReceptor: '76123456-0',
    montoTotal: 916995,
  };

  const UN_ENVIO = {
    nombreArchivo: 'sobre-de-proveedor.xml',
    fechaRecepcion: MOMENTO,
    codigoEnvio: 609111853,
    envioDteId: 'SET_FACTURA_784678687',
    digest: '79OurudjbBGkd6+WLScBEgqpmtE=',
    rutEmisor: '78467868-7',
    rutReceptor: '76123456-0',
    estado: RECEPCION_DEL_ENVIO.CONFORME,
    documentos: [{ ...UN_DOCUMENTO, estado: RECEPCION_DEL_DTE.RECIBIDO }],
  };

  it('el acuse devuelve el envío que llegó, con su ID y su digest', () => {
    const acuse = construirAcuseDelEnvio({
      caratula: CARATULA,
      id: 'ACUSE_1',
      momento: MOMENTO,
      envios: [UN_ENVIO],
    });

    // Sin el ID y el digest, el emisor recibe un acuse que no sabe a qué archivo
    // corresponde: los dos campos son la manera de apuntar al envío.
    expect(acuse).toContain('<EnvioDTEID>SET_FACTURA_784678687</EnvioDTEID>');
    expect(acuse).toContain('<Digest>79OurudjbBGkd6+WLScBEgqpmtE=</Digest>');
    expect(acuse).toContain('<NmbEnvio>sobre-de-proveedor.xml</NmbEnvio>');
    expect(acuse).toContain('<EstadoRecepEnv>0</EstadoRecepEnv>');
    expect(acuse).toContain('<RecepEnvGlosa>Envio Recibido Conforme</RecepEnvGlosa>');
    expect(acuse).toContain('<NroDTE>1</NroDTE>');
  });

  it('los RUT del envío van siempre, aunque el esquema los deje opcionales', () => {
    const acuse = construirAcuseDelEnvio({
      caratula: CARATULA,
      id: 'ACUSE_1',
      momento: MOMENTO,
      envios: [UN_ENVIO],
    });

    // El formato oficial los marca obligatorios. Es la trampa de siempre: el
    // esquema describe la forma, el formato manda.
    expect(acuse).toContain('<RutEmisor>78467868-7</RutEmisor>');
    expect(acuse).toContain('<RutReceptor>76123456-0</RutReceptor>');
  });

  it('el número de detalles cuenta envíos en el acuse y documentos en la respuesta', () => {
    const acuse = construirAcuseDelEnvio({
      caratula: CARATULA,
      id: 'ACUSE_1',
      momento: MOMENTO,
      envios: [UN_ENVIO, { ...UN_ENVIO, envioDteId: 'OTRO' }],
    });
    const comercial = construirRespuestaComercial({
      caratula: CARATULA,
      id: 'RESP_1',
      momento: MOMENTO,
      documentos: [
        { ...UN_DOCUMENTO, codigoEnvio: 1, estado: APROBACION_COMERCIAL.ACEPTADO },
        { ...UN_DOCUMENTO, folio: 2, codigoEnvio: 1, estado: APROBACION_COMERCIAL.ACEPTADO },
        { ...UN_DOCUMENTO, folio: 3, codigoEnvio: 1, estado: APROBACION_COMERCIAL.ACEPTADO },
      ],
    });

    // Mismo campo, dos significados. Lo dice el propio esquema.
    expect(acuse).toContain('<NroDetalles>2</NroDetalles>');
    expect(comercial).toContain('<NroDetalles>3</NroDetalles>');
  });

  it('la aceptación usa la glosa del formato, no la del esquema', () => {
    const comercial = construirRespuestaComercial({
      caratula: CARATULA,
      id: 'RESP_1',
      momento: MOMENTO,
      documentos: [{ ...UN_DOCUMENTO, codigoEnvio: 609111853, estado: APROBACION_COMERCIAL.ACEPTADO }],
    });

    expect(comercial).toContain('<EstadoDTE>0</EstadoDTE>');
    expect(comercial).toContain('<EstadoDTEGlosa>ACEPTADO OK</EstadoDTEGlosa>');
    // El código del envío es el hilo entre las dos respuestas: dice en qué
    // archivo llegó el documento que ahora se está aceptando.
    expect(comercial).toContain('<CodEnvio>609111853</CodEnvio>');
    expect(comercial).not.toContain('<CodRchDsc>');
  });

  it('el reclamo lleva su motivo escrito y su código negativo', () => {
    const comercial = construirRespuestaComercial({
      caratula: CARATULA,
      id: 'RESP_1',
      momento: MOMENTO,
      documentos: [
        {
          ...UN_DOCUMENTO,
          codigoEnvio: 1,
          estado: APROBACION_COMERCIAL.RECHAZADO,
          glosa: 'RECHAZADO MERCADERIA NO RECIBIDA, SE RECLAMA SEGUN LEY 19.983',
          codigoRechazo: -1,
        },
      ],
    });

    // El efecto legal lo produce el texto, no el código: la ley pide que el
    // motivo esté expreso y claro en la glosa.
    expect(comercial).toContain(
      '<EstadoDTEGlosa>RECHAZADO MERCADERIA NO RECIBIDA, SE RECLAMA SEGUN LEY 19.983</EstadoDTEGlosa>',
    );
    expect(comercial).toContain('<CodRchDsc>-1</CodRchDsc>');
  });

  it('cada estado trae su glosa oficial sin que haya que escribirla', () => {
    const acuse = construirAcuseDelEnvio({
      caratula: CARATULA,
      id: 'ACUSE_1',
      momento: MOMENTO,
      envios: [
        {
          ...UN_ENVIO,
          estado: RECEPCION_DEL_ENVIO.RUT_RECEPTOR_NO_CORRESPONDE,
          documentos: [{ ...UN_DOCUMENTO, estado: RECEPCION_DEL_DTE.ERROR_EN_RUT_RECEPTOR }],
        },
      ],
    });

    expect(acuse).toContain('<RecepEnvGlosa>Envio Rechazado - RUT Receptor No Corresponde</RecepEnvGlosa>');
    expect(acuse).toContain('<RecepDTEGlosa>DTE No Recibido - Error en RUT Receptor</RecepDTEGlosa>');
  });

  it('el envoltorio deja la firma afuera del resultado', () => {
    const acuse = construirAcuseDelEnvio({
      caratula: CARATULA,
      id: 'ACUSE_1',
      momento: MOMENTO,
      envios: [UN_ENVIO],
    });
    const respuesta = envolverRespuesta(acuse, '<Signature>x</Signature>');

    expect(respuesta).toContain('<RespuestaDTE xmlns="http://www.sii.cl/SiiDte"');
    expect(respuesta).toContain('version="1.0"');
    expect(respuesta.indexOf('<Signature>')).toBeGreaterThan(respuesta.indexOf('</Resultado>'));
    expect(respuesta.trimEnd().endsWith('</RespuestaDTE>')).toBe(true);
  });
});
