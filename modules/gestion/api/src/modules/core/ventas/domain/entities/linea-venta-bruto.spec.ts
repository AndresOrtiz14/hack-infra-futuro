import { Money } from '@shared/domain/value-objects/money.vo';
import { TasaIva } from '@shared/domain/value-objects/tasa-iva.vo';
import { LineaVenta } from './linea-venta.entity';
import { TotalesComprobante } from '../value-objects/totales-comprobante.vo';
import { DescuentoInvalidoException } from '../../ventas.exceptions';

// P0 del redondeo: vendiendo a precio de góndola (bruto, IVA incluido), el
// total cobrado debe reproducir EXACTO el precio exhibido, peso a peso.

const bruta = (precio: number, cantidad: number, tasa: '19' | '0' = '19') =>
  LineaVenta.crear({
    descripcion: 'Cerveza',
    cantidad,
    precioUnitario: Money.desdePesos(Math.round(precio / 1.19)),
    precioUnitarioBruto: Money.desdePesos(precio),
    tasaIva: TasaIva.desdeCodigo(tasa),
  });

describe('LineaVenta en modo bruto (precio de góndola exacto)', () => {
  it('neto + IVA de la línea reproducen exacto el bruto ($2.490 × 1)', () => {
    const linea = bruta(2490, 1);

    expect(linea.subtotalBruto().pesos).toBe(2490);
    expect(linea.subtotal().pesos + linea.ivaLinea().pesos).toBe(2490);
  });

  it('deriva el neto sobre la línea completa, no por unidad ($2.490 × 2)', () => {
    const linea = bruta(2490, 2);

    expect(linea.subtotalBruto().pesos).toBe(4980);
    expect(linea.subtotal().pesos + linea.ivaLinea().pesos).toBe(4980);
  });

  it('una exenta en modo bruto va entera a la base exenta, sin IVA', () => {
    const linea = bruta(1000, 3, '0');

    expect(linea.subtotal().pesos).toBe(3000);
    expect(linea.ivaLinea().pesos).toBe(0);
  });

  it('el total del documento es la suma exacta de los precios de góndola', () => {
    const totales = TotalesComprobante.desdeItems([
      bruta(2490, 1),
      bruta(1290, 6),
      bruta(1500, 1, '0'),
    ]);

    expect(totales.total.pesos).toBe(2490 + 1290 * 6 + 1500);
  });

  it('las líneas en modo neto conservan el cálculo legacy (IVA agregado)', () => {
    const neta = LineaVenta.crear({
      descripcion: 'Pan',
      cantidad: 2,
      precioUnitario: Money.desdePesos(1000),
      tasaIva: TasaIva.desdeCodigo('19'),
    });

    const totales = TotalesComprobante.desdeItems([neta]);

    expect(totales.netoGravado.pesos).toBe(2000);
    expect(totales.iva.pesos).toBe(380);
    expect(totales.total.pesos).toBe(2380);
  });
});

describe('LineaVenta — descuento por línea (rebaja de mostrador)', () => {
  const brutaCon = (precioBruto: number, cantidad: number, descuento: number) =>
    LineaVenta.crear({
      descripcion: 'Cerveza',
      cantidad,
      precioUnitario: Money.desdePesos(0),
      precioUnitarioBruto: Money.desdePesos(precioBruto),
      tasaIva: TasaIva.IVA_19,
      descuento: Money.desdePesos(descuento),
    });

  it('el subtotal bruto es lo que paga el cliente: góndola × cantidad − descuento', () => {
    const linea = brutaCon(2490, 6, 1000);
    expect(linea.subtotalBrutoSinDescuento().pesos).toBe(14940);
    expect(linea.subtotalBruto().pesos).toBe(13940);
  });

  it('neto + IVA reproduce EXACTO el bruto ya descontado', () => {
    const linea = brutaCon(2490, 6, 1000);
    expect(linea.subtotal().pesos + linea.ivaLinea().pesos).toBe(linea.subtotalBruto().pesos);
  });

  it('el total del documento baja exactamente lo descontado', () => {
    const sinDescuento = TotalesComprobante.desdeItems([brutaCon(2490, 6, 0)]);
    const conDescuento = TotalesComprobante.desdeItems([brutaCon(2490, 6, 1000)]);
    expect(sinDescuento.total.pesos - conDescuento.total.pesos).toBe(1000);
  });

  it('descontar todo deja la línea en cero, no en negativo', () => {
    const linea = brutaCon(1000, 2, 2000);
    expect(linea.subtotalBruto().pesos).toBe(0);
    expect(linea.subtotal().pesos).toBe(0);
    expect(linea.ivaLinea().pesos).toBe(0);
  });

  it('rechaza descontar más que el total de la línea (sería regalarle plata al cliente)', () => {
    expect(() => brutaCon(1000, 2, 2001)).toThrow(DescuentoInvalidoException);
  });

  it('rechaza un descuento negativo', () => {
    expect(() => brutaCon(1000, 1, -100)).toThrow(DescuentoInvalidoException);
  });

  it('rechaza descontar sobre una línea sin precio bruto: no hay base con IVA de la cual restar', () => {
    expect(() =>
      LineaVenta.crear({
        descripcion: 'Legacy en neto',
        cantidad: 1,
        precioUnitario: Money.desdePesos(1000),
        tasaIva: TasaIva.IVA_19,
        descuento: Money.desdePesos(100),
      }),
    ).toThrow(DescuentoInvalidoException);
  });

  it('sin descuento explícito la línea se comporta igual que antes', () => {
    const linea = LineaVenta.crear({
      descripcion: 'Cerveza',
      cantidad: 6,
      precioUnitario: Money.desdePesos(0),
      precioUnitarioBruto: Money.desdePesos(2490),
      tasaIva: TasaIva.IVA_19,
    });
    expect(linea.descuento.pesos).toBe(0);
    expect(linea.subtotalBruto().pesos).toBe(14940);
  });

  it('una línea exenta con descuento no genera IVA', () => {
    const linea = LineaVenta.crear({
      descripcion: 'Diario',
      cantidad: 2,
      precioUnitario: Money.desdePesos(0),
      precioUnitarioBruto: Money.desdePesos(1000),
      tasaIva: TasaIva.EXENTO,
      descuento: Money.desdePesos(300),
    });
    expect(linea.subtotalBruto().pesos).toBe(1700);
    expect(linea.subtotal().pesos).toBe(1700);
    expect(linea.ivaLinea().pesos).toBe(0);
  });
});
