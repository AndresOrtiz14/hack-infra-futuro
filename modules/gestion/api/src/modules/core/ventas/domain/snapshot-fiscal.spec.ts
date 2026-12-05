import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Money } from '@shared/domain/value-objects/money.vo';
import { TasaIva } from '@shared/domain/value-objects/tasa-iva.vo';
import { LineaVenta } from './entities/linea-venta.entity';
import { ReceptorFiscal } from './value-objects/receptor-fiscal.vo';
import { FormaPago } from './value-objects/forma-pago.vo';
import { construirSnapshotFiscal } from './snapshot-fiscal';

describe('construirSnapshotFiscal', () => {
  const receptor = ReceptorFiscal.consumidorFinal();
  const formaPago = FormaPago.contado();

  it('copia productoId de cada línea (bug histórico: se perdía al construir el snapshot)', () => {
    const conProducto = LineaVenta.crear({
      productoId: UniqueEntityId.desde('prod-1'),
      descripcion: 'Palta Hass',
      cantidad: 2,
      precioUnitario: Money.desdePesos(1000),
      tasaIva: TasaIva.IVA_19,
    });
    const sinProducto = LineaVenta.crear({
      descripcion: 'Servicio manual',
      cantidad: 1,
      precioUnitario: Money.desdePesos(500),
      tasaIva: TasaIva.EXENTO,
    });

    const snapshot = construirSnapshotFiscal({
      fecha: new Date('2026-07-10T00:00:00Z'),
      receptor,
      formaPago,
      lineas: [conProducto, sinProducto],
    });

    expect(snapshot.lineas[0].productoId).toBe('prod-1');
    expect(snapshot.lineas[1].productoId).toBeNull();
  });
});
