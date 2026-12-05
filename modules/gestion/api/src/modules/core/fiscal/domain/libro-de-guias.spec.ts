import { armarLibroDeGuias, GuiaDelPeriodo } from './libro-de-guias';

const base: GuiaDelPeriodo = {
  folio: 1,
  fecha: new Date('2026-10-05T15:00:00Z'),
  estado: 'aceptado',
  indicadorTraslado: 1,
  rutReceptor: '76123456-0',
  razonSocialReceptor: 'ALMACEN',
  neto: 8820,
  iva: 1676,
  total: 10496,
  anulada: false,
  factura: null,
};

describe('El libro de guías de un mes', () => {
  it('cuenta las de venta, los traslados y las anuladas, y anota la factura que cubrió cada una', () => {
    const { resumen, lineas } = armarLibroDeGuias([
      { ...base, folio: 3, factura: { tipoDte: 33, folio: 120, fecha: new Date('2026-10-30T15:00:00Z') } },
      { ...base, folio: 1 },
      { ...base, folio: 2, indicadorTraslado: 5, rutReceptor: '76086428-5', neto: 0, iva: 0, total: 0 },
      { ...base, folio: 4, anulada: true, factura: { tipoDte: 33, folio: 121, fecha: new Date('2026-10-30T15:00:00Z') } },
      { ...base, folio: 5, estado: 'rechazado' },
    ]);
    expect(lineas.map((l) => l.folio)).toEqual([1, 2, 3, 4, 5]);
    expect(lineas[2].referencia).toEqual({ tipoDoc: 33, folio: 120, fecha: new Date('2026-10-30T15:00:00Z') });
    // La anulada no lleva la factura: no cubrió nada.
    expect(lineas[3]).toMatchObject({ anulado: 2 });
    expect(lineas[3].referencia).toBeUndefined();
    expect(lineas[4]).toMatchObject({ anulado: 1 });
    // El traslado no tiene impuesto: no lleva tasa.
    expect(lineas[1].tasaImpuesto).toBeUndefined();
    expect(lineas[0].tasaImpuesto).toBe(19);
    expect(resumen).toEqual({
      foliosAnulados: 1,
      guiasAnuladas: 1,
      guiasDeVenta: 2,
      montoGuiasDeVenta: 20992,
      traslados: [{ tipoTraslado: 5, cantidadGuias: 1, montoGuias: 0 }],
    });
  });

  it('un mes sin guías es un libro vacío, no un error', () => {
    expect(armarLibroDeGuias([])).toEqual({
      lineas: [],
      resumen: { foliosAnulados: 0, guiasAnuladas: 0, guiasDeVenta: 0, montoGuiasDeVenta: 0, traslados: [] },
    });
  });
});
