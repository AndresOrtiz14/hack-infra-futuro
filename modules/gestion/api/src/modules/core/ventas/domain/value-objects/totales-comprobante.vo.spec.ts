import { Money } from '@shared/domain/value-objects/money.vo';
import { TasaIva } from '@shared/domain/value-objects/tasa-iva.vo';
import { LineaVenta } from '../entities/linea-venta.entity';
import { TotalesComprobante } from './totales-comprobante.vo';

const linea = (cantidad: number, precio: number, tasa: TasaIva = TasaIva.IVA_19) =>
  LineaVenta.crear({
    descripcion: 'Ítem de prueba',
    cantidad,
    precioUnitario: Money.desdePesos(precio),
    tasaIva: tasa,
  });

describe('TotalesComprobante', () => {
  it('RN-05: separa neto gravado (19%) y exento, y suma IVA solo sobre el gravado', () => {
    const totales = TotalesComprobante.desdeItems([
      linea(2, 1000), //             gravado: 2.000
      linea(1, 500, TasaIva.EXENTO), // exento:   500
      linea(3, 100), //              gravado:   300
    ]);
    expect(totales.netoGravado.pesos).toBe(2300);
    expect(totales.exento.pesos).toBe(500);
    expect(totales.iva.pesos).toBe(437); // 19% de 2.300 = 437
    expect(totales.total.pesos).toBe(3237); // 2.300 + 500 + 437
  });

  it('RN-05: con solo ítems exentos el IVA es cero y el total = exento', () => {
    const totales = TotalesComprobante.desdeItems([linea(2, 750, TasaIva.EXENTO)]);
    expect(totales.netoGravado.esCero()).toBe(true);
    expect(totales.exento.pesos).toBe(1500);
    expect(totales.iva.esCero()).toBe(true);
    expect(totales.total.pesos).toBe(1500);
  });

  it('RN-05: sin ítems todo es cero (borrador recién creado)', () => {
    const totales = TotalesComprobante.desdeItems([]);
    expect(totales.netoGravado.esCero()).toBe(true);
    expect(totales.exento.esCero()).toBe(true);
    expect(totales.iva.esCero()).toBe(true);
    expect(totales.total.esCero()).toBe(true);
  });

  it('RN-04/RN-05: redondeo CLP en cadena — subtotales al peso y luego IVA al peso', () => {
    // 1.5 kg × $333 = $499.5 → subtotal $500 (redondeo del ítem)
    // IVA 19% de $500 = $95 · total = $595
    const totales = TotalesComprobante.desdeItems([linea(1.5, 333)]);
    expect(totales.netoGravado.pesos).toBe(500);
    expect(totales.iva.pesos).toBe(95);
    expect(totales.total.pesos).toBe(595);
  });

  it('RN-05: el IVA se redondea al peso (19% de $999 = $189.81 → $190)', () => {
    const totales = TotalesComprobante.desdeItems([linea(1, 999)]);
    expect(totales.netoGravado.pesos).toBe(999);
    expect(totales.iva.pesos).toBe(190);
    expect(totales.total.pesos).toBe(1189);
  });

  it('igualdad estructural de VOs: mismos ítems → mismos totales', () => {
    const a = TotalesComprobante.desdeItems([linea(2, 1000), linea(1, 500, TasaIva.EXENTO)]);
    const b = TotalesComprobante.desdeItems([linea(2, 1000), linea(1, 500, TasaIva.EXENTO)]);
    const c = TotalesComprobante.desdeItems([linea(2, 1000)]);
    expect(a.equals(b)).toBe(true);
    expect(a.equals(c)).toBe(false);
  });

  it('sobrevive el round-trip JSON del outbox: cada Money embebido queda legible como { pesos }', () => {
    const totales = TotalesComprobante.desdeItems([linea(2, 1000), linea(1, 500, TasaIva.EXENTO)]);
    const rehidratado = JSON.parse(JSON.stringify(totales));
    expect(rehidratado).toEqual({
      netoGravado: { pesos: 2000 },
      exento: { pesos: 500 },
      iva: { pesos: 380 },
      total: { pesos: 2880 },
    });
  });
});
