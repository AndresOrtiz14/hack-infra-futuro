import {
  construirEnvioLibroDeGuias,
  envolverLibroDeGuias,
  type PartesDelLibroDeGuias,
} from './libro-guias-xml.builder';

/**
 * EL LIBRO DE GUÍAS DE DESPACHO.
 *
 * El primer test es de contraste: reproduce, línea por línea, un libro real que
 * el SII aceptó. Sirve de ancla, porque es el mismo caso del set de
 * certificación —tres guías: un traslado interno, una venta que se facturó y una
 * anulada— y fija las decisiones que el esquema deja abiertas y que nadie
 * adivina: que la anulada va con los montos en cero, que la facturada igual suma
 * en el total de ventas, y que lo que evita el doble cobro es la referencia a la
 * factura y no restarle el monto.
 *
 * El resto fija lo que rompe sin síntoma: el resumen que se calla un cero, y la
 * tasa de impuesto en un traslado que no tiene impuesto.
 */
describe('El libro de guías de despacho', () => {
  const MOMENTO = new Date('2013-12-24T11:43:49-03:00');

  const BASE: Omit<PartesDelLibroDeGuias, 'guias'> = {
    id: 'IECV201312',
    momento: MOMENTO,
    caratula: {
      rutEmisor: '2-7',
      rutEnvia: '8046219-0',
      periodo: '2000-01',
      fechaResolucion: '2013-12-09',
      numeroResolucion: 0,
      folioNotificacion: 1,
      tipoEnvio: 'TOTAL',
    },
    resumen: {
      foliosAnulados: 0,
      guiasAnuladas: 1,
      guiasDeVenta: 1,
      montoGuiasDeVenta: 593742,
      montoModificado: 0,
      traslados: [{ tipoTraslado: 5, cantidadGuias: 1, montoGuias: 0 }],
    },
  };

  const DIA = new Date('2013-12-24T12:00:00-03:00');

  const LAS_TRES_GUIAS: PartesDelLibroDeGuias['guias'] = [
    {
      folio: 4,
      operacion: 1,
      tipoOperacion: 5,
      fecha: DIA,
      rutContraparte: '2-7',
      razonSocialContraparte: 'IMPORTADORA',
    },
    {
      folio: 5,
      operacion: 1,
      tipoOperacion: 1,
      fecha: DIA,
      rutContraparte: '7321267-7',
      razonSocialContraparte: 'ALDO MOYANO ARANCIBIA',
      montoNeto: 498943,
      tasaImpuesto: 19,
      iva: 94799,
      montoTotal: 593742,
      referencia: { tipoDoc: 33, folio: 17, fecha: DIA },
    },
    {
      folio: 6,
      anulado: 2,
      operacion: 1,
      tipoOperacion: 1,
      fecha: DIA,
      rutContraparte: '99225000-3',
      razonSocialContraparte: 'ACE SEGUROS S.A.',
      tasaImpuesto: 19,
    },
  ];

  it('reproduce un libro que el SII aceptó', () => {
    const envio = construirEnvioLibroDeGuias({ ...BASE, guias: LAS_TRES_GUIAS });

    expect(envio.split('\r\n')).toEqual([
      '<EnvioLibro ID="IECV201312">',
      '<Caratula>',
      '<RutEmisorLibro>2-7</RutEmisorLibro>',
      '<RutEnvia>8046219-0</RutEnvia>',
      '<PeriodoTributario>2000-01</PeriodoTributario>',
      '<FchResol>2013-12-09</FchResol>',
      '<NroResol>0</NroResol>',
      '<TipoLibro>ESPECIAL</TipoLibro>',
      '<TipoEnvio>TOTAL</TipoEnvio>',
      '<FolioNotificacion>1</FolioNotificacion>',
      '</Caratula>',
      '<ResumenPeriodo>',
      '<TotFolAnulado>0</TotFolAnulado>',
      '<TotGuiaAnulada>1</TotGuiaAnulada>',
      '<TotGuiaVenta>1</TotGuiaVenta>',
      '<TotMntGuiaVta>593742</TotMntGuiaVta>',
      '<TotMntModificado>0</TotMntModificado>',
      '<TotTraslado>',
      '<TpoTraslado>5</TpoTraslado>',
      '<CantGuia>1</CantGuia>',
      '<MntGuia>0</MntGuia>',
      '</TotTraslado>',
      '</ResumenPeriodo>',
      '<Detalle>',
      '<Folio>4</Folio>',
      '<Operacion>1</Operacion>',
      '<TpoOper>5</TpoOper>',
      '<FchDoc>2013-12-24</FchDoc>',
      '<RUTDoc>2-7</RUTDoc>',
      '<RznSoc>IMPORTADORA</RznSoc>',
      '<MntNeto>0</MntNeto>',
      '<IVA>0</IVA>',
      '<MntTotal>0</MntTotal>',
      '<MntModificado>0</MntModificado>',
      '</Detalle>',
      '<Detalle>',
      '<Folio>5</Folio>',
      '<Operacion>1</Operacion>',
      '<TpoOper>1</TpoOper>',
      '<FchDoc>2013-12-24</FchDoc>',
      '<RUTDoc>7321267-7</RUTDoc>',
      '<RznSoc>ALDO MOYANO ARANCIBIA</RznSoc>',
      '<MntNeto>498943</MntNeto>',
      '<TasaImp>19.00</TasaImp>',
      '<IVA>94799</IVA>',
      '<MntTotal>593742</MntTotal>',
      '<MntModificado>0</MntModificado>',
      '<TpoDocRef>33</TpoDocRef>',
      '<FolioDocRef>17</FolioDocRef>',
      '<FchDocRef>2013-12-24</FchDocRef>',
      '</Detalle>',
      '<Detalle>',
      '<Folio>6</Folio>',
      '<Anulado>2</Anulado>',
      '<Operacion>1</Operacion>',
      '<TpoOper>1</TpoOper>',
      '<FchDoc>2013-12-24</FchDoc>',
      '<RUTDoc>99225000-3</RUTDoc>',
      '<RznSoc>ACE SEGUROS S.A.</RznSoc>',
      '<MntNeto>0</MntNeto>',
      '<TasaImp>19.00</TasaImp>',
      '<IVA>0</IVA>',
      '<MntTotal>0</MntTotal>',
      '<MntModificado>0</MntModificado>',
      '</Detalle>',
      '<TmstFirma>2013-12-24T11:43:49</TmstFirma>',
      '</EnvioLibro>',
    ]);
  });

  it('escribe los conteos del resumen aunque sean cero', () => {
    const envio = construirEnvioLibroDeGuias({
      ...BASE,
      resumen: { guiasDeVenta: 0, montoGuiasDeVenta: 0, traslados: [] },
      guias: [],
    });

    // Un resumen que se calla el cero no está diciendo "ninguna": está omitiendo
    // el dato, y el SII lee la falta como libro incompleto.
    expect(envio).toContain('<TotFolAnulado>0</TotFolAnulado>');
    expect(envio).toContain('<TotGuiaAnulada>0</TotGuiaAnulada>');
    expect(envio).toContain('<TotGuiaVenta>0</TotGuiaVenta>');
    expect(envio).toContain('<TotMntGuiaVta>0</TotMntGuiaVta>');
    expect(envio).toContain('<TotMntModificado>0</TotMntModificado>');
  });

  it('no le pone tasa de impuesto a un traslado que no tiene impuesto', () => {
    const envio = construirEnvioLibroDeGuias({
      ...BASE,
      guias: [{ folio: 1, tipoOperacion: 5, fecha: DIA }],
    });

    // El esquema declara la tasa como porcentaje con mínimo 0,01: un `0.00` no
    // pasa, y de todas formas no significa nada en un traslado interno.
    expect(envio).not.toContain('<TasaImp>');
  });

  it('el envoltorio deja la firma afuera del envío', () => {
    const envio = construirEnvioLibroDeGuias({ ...BASE, guias: LAS_TRES_GUIAS });
    const libro = envolverLibroDeGuias(envio, '<Signature>x</Signature>');

    expect(libro).toContain('<?xml version="1.0" encoding="ISO-8859-1"?>');
    expect(libro.indexOf('<Signature>')).toBeGreaterThan(libro.indexOf('</EnvioLibro>'));
    expect(libro.trimEnd().endsWith('</LibroGuia>')).toBe(true);
  });
});
