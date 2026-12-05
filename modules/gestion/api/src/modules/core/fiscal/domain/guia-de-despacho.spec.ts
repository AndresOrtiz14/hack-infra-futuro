import { guiaDeTrasladoInterno, guiaDeVenta, motivoDelTrasladoEnPalabras } from './guia-de-despacho';

const ALMACEN = { rut: '76123456-0', razonSocial: 'ALMACEN', giro: null, direccion: null, comuna: null, ciudad: null };
const HOY = new Date('2026-10-24T15:00:00Z');

describe('Los datos de la guía de despacho', () => {
  it('la de venta va en neto con la misma cuenta que la factura que la cubre (24-10-2026)', () => {
    const guia = guiaDeVenta(
      ALMACEN,
      [
        { descripcion: 'Marraqueta kilo', cantidad: 12.5, precioUnitarioBruto: 1990 },
        { descripcion: 'Pan amasado', cantidad: 30, precioUnitarioBruto: 350 },
      ],
      HOY,
    );
    if ('interna' in guia) throw new Error('debía salir electrónica');
    // Como la venta: 12,5 kilos a $1.990 son $24.875, que netos son 20.903; 30
    // panes a $350 son $10.500, que netos son 8.824. Antes salía 20.900 y 8.820
    // (el neto por unidad redondeado, por la cantidad) y la guía no sumaba lo
    // que la factura.
    expect(guia.detalles.map((d) => d.monto)).toEqual([20903, 8824]);
    expect(guia.totales).toEqual({ neto: 29727, exento: 0, iva: 5648, total: 35375 });
    // Y cada línea sigue cuadrando: el precio con sus decimales por la cantidad.
    for (const d of guia.detalles) {
      expect(Math.round(d.precioUnitario * d.cantidad) - (d.descuentoMonto ?? 0)).toBe(d.monto);
    }
    expect(guia).toMatchObject({ indicadorTraslado: 1, tipoDespacho: 2, fechaEmision: HOY });
  });

  it('el producto exento va sin IVA en la guía, como en la factura (24-10-2026)', () => {
    const guia = guiaDeVenta(
      ALMACEN,
      [
        { descripcion: 'Huevos bandeja', cantidad: 2, precioUnitarioBruto: 4500, exenta: true },
        { descripcion: 'Pan amasado', cantidad: 30, precioUnitarioBruto: 350 },
      ],
      HOY,
    );
    if ('interna' in guia) throw new Error('debía salir electrónica');
    expect(guia.detalles[0]).toMatchObject({ exenta: true, precioUnitario: 4500, monto: 9000 });
    expect(guia.detalles[1]).toMatchObject({ exenta: false, monto: 8824 });
    expect(guia.totales).toEqual({ neto: 8824, exento: 9000, iva: 1676, total: 19500 });
  });

  it('sin RUT o sin razón social del cliente, o con algo sin precio, sale interna', () => {
    const lineas = [{ descripcion: 'Pan', cantidad: 1, precioUnitarioBruto: 350 }];
    expect(guiaDeVenta(null, lineas, HOY)).toEqual({ interna: 'cliente_sin_datos' });
    expect(guiaDeVenta({ ...ALMACEN, razonSocial: null }, lineas, HOY)).toEqual({ interna: 'cliente_sin_datos' });
    expect(guiaDeVenta(ALMACEN, [{ ...lineas[0], precioUnitarioBruto: null }], HOY)).toEqual({ interna: 'sin_precios' });
  });

  it('la del traslado no lleva montos, y sin dirección del destino no lleva transporte', () => {
    const emisor = {
      rut: '76086428-5', razonSocial: 'LA ESPIGA SPA', giro: 'PANADERIA', actividadEconomica: [107100],
      direccionOrigen: 'A 1', comunaOrigen: 'B', fechaResolucion: '2014-08-22', numeroResolucion: 80, codigoSucursalSii: null,
    };
    const guia = guiaDeTrasladoInterno(emisor, { nombre: 'Playa', direccion: null }, [{ descripcion: 'Harina', cantidad: 4 }], HOY);
    expect(guia.receptor).toMatchObject({ rut: '76086428-5', razonSocial: 'LA ESPIGA SPA' });
    expect(guia.transporte).toBeUndefined();
    expect(guia.totales.total).toBe(0);
    expect(guia.detalles[0]).toMatchObject({ precioUnitario: 0, monto: 0, cantidad: 4 });
  });

  it('el papel dice por qué se mueve la mercadería', () => {
    expect(motivoDelTrasladoEnPalabras(1)).toBe('Operación constituye venta');
    expect(motivoDelTrasladoEnPalabras(5)).toContain('Traslado interno');
    expect(motivoDelTrasladoEnPalabras(undefined)).toBeNull();
  });
});
