import {
  construirEnvioLibro,
  envolverLibro,
  type PartesDelLibro,
} from './libro-xml.builder';

/**
 * EL LIBRO DE COMPRAS Y VENTAS.
 *
 * Los tests fijan las reglas que el esquema exige y que un libro construido "con
 * lo que hubo" incumple sin dar señal: los tres totales van aunque sean cero, el
 * IVA de uso común no viaja sin su factor, y la factura de compra se anuncia
 * antes del folio.
 *
 * Las tres salieron de romperse contra el validador o contra el set: el libro de
 * un tipo de documento que no movió nada volvía como "TotMntTotal no esperado",
 * que no nombra lo que falta sino lo que sobra.
 */
describe('El libro de compras y ventas', () => {
  const BASE: Omit<PartesDelLibro, 'totales' | 'lineas'> = {
    id: 'LIBRO_VENTAS_784678687_202609',
    momento: new Date(2026, 8, 11, 9, 30, 0),
    caratula: {
      rutEmisor: '78467868-7',
      rutEnvia: '21491046-2',
      periodo: '2026-09',
      fechaResolucion: '2026-09-09',
      numeroResolucion: 0,
      operacion: 'VENTA',
      tipoLibro: 'MENSUAL',
      tipoEnvio: 'TOTAL',
    },
  };

  const DIA = new Date(2026, 8, 11);
  const CONTRAPARTE = { rutContraparte: '76123456-0', razonSocialContraparte: 'COMERCIAL LOS ANDES SPA' };

  it('escribe los tres montos del resumen aunque el tipo no haya movido nada', () => {
    const envio = construirEnvioLibro({
      ...BASE,
      totales: [{ tipoDoc: 56, totalDocumentos: 1, montoTotal: 0 }],
      lineas: [],
    });

    // Son obligatorios. Omitirlos cuando no hubo monto es lo que rompe el libro
    // de una nota de débito que solo corrigió un texto.
    expect(envio).toContain('<TotMntExe>0</TotMntExe>');
    expect(envio).toContain('<TotMntNeto>0</TotMntNeto>');
    expect(envio).toContain('<TotMntIVA>0</TotMntIVA>');
    expect(envio.indexOf('<TotMntTotal>')).toBeGreaterThan(envio.indexOf('<TotMntIVA>'));
  });

  it('el IVA de uso común viaja con su factor', () => {
    const envio = construirEnvioLibro({
      ...BASE,
      caratula: { ...BASE.caratula, operacion: 'COMPRA' },
      totales: [
        {
          tipoDoc: 30,
          totalDocumentos: 1,
          montoNeto: 29701,
          operacionesIvaUsoComun: 1,
          ivaUsoComun: 5643,
          factorProporcionalidad: 0.6,
          montoTotal: 35344,
        },
      ],
      lineas: [
        { tipoDoc: 30, folio: 781, fecha: DIA, ...CONTRAPARTE, montoNeto: 29701, ivaUsoComun: 5643, montoTotal: 35344 },
      ],
    });

    // Sin el factor, el SII no sabe qué proporción se está recuperando.
    expect(envio).toContain('<TotOpIVAUsoComun>1</TotOpIVAUsoComun>');
    expect(envio).toContain('<TotIVAUsoComun>5643</TotIVAUsoComun>');
    expect(envio).toContain('<FctProp>0.6</FctProp>');
    expect(envio).toContain('<IVAUsoComun>5643</IVAUsoComun>');
  });

  it('la factura de compra se anuncia antes del folio', () => {
    const envio = construirEnvioLibro({
      ...BASE,
      caratula: { ...BASE.caratula, operacion: 'COMPRA' },
      totales: [
        { tipoDoc: 46, totalDocumentos: 1, ivaRetenidoTotal: 1775, montoTotal: 11117 },
      ],
      lineas: [
        {
          tipoDoc: 46,
          folio: 9,
          esFacturaDeCompra: true,
          fecha: DIA,
          ...CONTRAPARTE,
          montoNeto: 9342,
          ivaRetenidoTotal: 1775,
          montoTotal: 11117,
        },
      ],
    });

    // La emite el comprador y el IVA lo retiene él: dos cosas que el libro dice
    // en campos distintos, y el indicador va pegado antes del folio.
    expect(envio).toContain('<TpoDoc>46</TpoDoc>\r\n<IndFactCompra>1</IndFactCompra>\r\n<NroDoc>9</NroDoc>');
    expect(envio).toContain('<IVARetTotal>1775</IVARetTotal>');
    expect(envio).toContain('<TotIVARetTotal>1775</TotIVARetTotal>');
  });

  it('marca la entrega gratuita y el documento anulado', () => {
    const envio = construirEnvioLibro({
      ...BASE,
      totales: [{ tipoDoc: 33, totalDocumentos: 2, totalAnulados: 1, montoTotal: 11378 }],
      lineas: [
        { tipoDoc: 33, folio: 67, fecha: DIA, ...CONTRAPARTE, sinCosto: true, montoNeto: 9561, montoIva: 1817, montoTotal: 11378 },
        { tipoDoc: 33, folio: 68, anulado: true, fecha: DIA, ...CONTRAPARTE, montoTotal: 0 },
      ],
    });

    expect(envio).toContain('<IndSinCosto>1</IndSinCosto>');
    expect(envio).toContain('<Anulado>A</Anulado>');
    expect(envio).toContain('<TotAnulado>1</TotAnulado>');
  });

  it('el envoltorio deja la firma afuera del envío', () => {
    const envio = construirEnvioLibro({
      ...BASE,
      totales: [{ tipoDoc: 33, totalDocumentos: 0, montoTotal: 0 }],
      lineas: [],
    });
    const libro = envolverLibro(envio, '<Signature>x</Signature>');

    expect(libro).toContain('<?xml version="1.0" encoding="ISO-8859-1"?>');
    expect(libro.indexOf('<Signature>')).toBeGreaterThan(libro.indexOf('</EnvioLibro>'));
    expect(libro.trimEnd().endsWith('</LibroCompraVenta>')).toBe(true);
  });
});
