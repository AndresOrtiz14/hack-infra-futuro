import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Money } from '@shared/domain/value-objects/money.vo';
import { Rut } from '@shared/domain/value-objects/rut.vo';
import { TasaIva } from '@shared/domain/value-objects/tasa-iva.vo';
import { ComprobanteVenta } from '../../../domain/entities/comprobante-venta.entity';
import { NotaCredito } from '../../../domain/entities/nota-credito.entity';
import { LineaVenta } from '../../../domain/entities/linea-venta.entity';
import { ReceptorFiscal } from '../../../domain/value-objects/receptor-fiscal.vo';
import { ReferenciaComprobante } from '../../../domain/snapshot-fiscal';
import { TipoDocumentoVenta } from '../../../domain/value-objects/tipo-documento-venta.vo';
import { CodigoReferenciaSii } from '../../../domain/value-objects/codigo-referencia-sii.vo';
import { InMemoryComprobanteVentaRepository } from './in-memory-comprobante-venta.repository';
import { InMemoryNotaCreditoRepository } from './in-memory-nota-credito.repository';

// Receptor real: sirve tanto para boleta como para factura.
const RECEPTOR = ReceptorFiscal.crear({ rut: Rut.crear('11111111-1'), razonSocial: 'Acme SpA', giro: 'Giro', direccion: 'Dir', comuna: 'Comuna' });
const REFERENCIA: ReferenciaComprobante = { tipoDocumento: 'boleta', folioOriginal: 1, fecha: new Date(), codRef: CodigoReferenciaSii.corrigeMontos().valor };

const linea = () =>
  LineaVenta.crear({
    descripcion: 'Pan',
    cantidad: 2,
    precioUnitario: Money.desdePesos(1000),
    tasaIva: TasaIva.IVA_19,
  });

const comprobanteEmitido = (tipo: TipoDocumentoVenta, correlativo: number) => {
  const comprobante = ComprobanteVenta.crear({
    tipoDocumento: tipo,
    clienteId: UniqueEntityId.desde('c1'),
    fecha: new Date(),
    lineas: [linea()],
  });
  comprobante.emitir(correlativo, RECEPTOR);
  return comprobante;
};

describe('InMemoryComprobanteVentaRepository', () => {
  it('proximoCorrelativo es independiente por tipo de documento', async () => {
    const repo = new InMemoryComprobanteVentaRepository();
    await repo.guardar(comprobanteEmitido(TipoDocumentoVenta.BOLETA, 1));
    await repo.guardar(comprobanteEmitido(TipoDocumentoVenta.BOLETA, 2));
    await repo.guardar(comprobanteEmitido(TipoDocumentoVenta.FACTURA, 1));
    expect(await repo.proximoCorrelativo(TipoDocumentoVenta.BOLETA)).toBe(3);
    expect(await repo.proximoCorrelativo(TipoDocumentoVenta.FACTURA)).toBe(2);
  });
});

describe('InMemoryNotaCreditoRepository', () => {
  const COMPROBANTE = UniqueEntityId.desde('comprobante-1');

  it('totalAcreditadoPara suma solo las NC emitidas o congeladas de la venta', async () => {
    const repo = new InMemoryNotaCreditoRepository();
    expect((await repo.totalAcreditadoPara(COMPROBANTE)).pesos).toBe(0);

    const emitida = NotaCredito.crear({ comprobanteId: COMPROBANTE, motivo: 'x', fecha: new Date(), lineas: [linea()] });
    emitida.emitir(1, Money.desdePesos(999999), Money.cero(), RECEPTOR, REFERENCIA);
    await repo.guardar(emitida);

    const borrador = NotaCredito.crear({ comprobanteId: COMPROBANTE, motivo: 'y', fecha: new Date(), lineas: [linea()] });
    await repo.guardar(borrador);

    expect((await repo.totalAcreditadoPara(COMPROBANTE)).pesos).toBe(2380); // solo la emitida
  });
});




