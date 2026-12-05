import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Money } from '@shared/domain/value-objects/money.vo';
import { TasaIva } from '@shared/domain/value-objects/tasa-iva.vo';
import { Rut } from '@shared/domain/value-objects/rut.vo';
import { LineaVenta } from '../../../domain/entities/linea-venta.entity';
import { ComprobanteVenta } from '../../../domain/entities/comprobante-venta.entity';
import { NotaCredito } from '../../../domain/entities/nota-credito.entity';
import { NotaDebito } from '../../../domain/entities/nota-debito.entity';
import { TipoDocumentoVenta } from '../../../domain/value-objects/tipo-documento-venta.vo';
import { FormaPago } from '../../../domain/value-objects/forma-pago.vo';

import { ReceptorFiscal } from '../../../domain/value-objects/receptor-fiscal.vo';
import { SucursalContext } from '@shared/infrastructure/sucursal-context';
import {
  lineaVentaAOrm,
  lineaVentaDesdeOrm,
  comprobanteVentaAOrm,
  comprobanteVentaDesdeOrm,
  notaCreditoAOrm,
  notaCreditoDesdeOrm,
  notaDebitoAOrm,
  notaDebitoDesdeOrm,
} from './ventas-orm.mapper';

const CASA_MATRIZ = '11111111-1111-4111-8111-111111111111';

const LINEA = LineaVenta.crear({
  descripcion: 'Tomate perita',
  cantidad: 2.5,
  unidadMedida: 'kg',
  precioUnitario: Money.desdePesos(1290),
  tasaIva: TasaIva.IVA_19,
});

describe('mapper ORM de ventas · ida y vuelta (domain ↔ TypeORM)', () => {
  it('LineaVenta sobrevive el viaje ida y vuelta con sus VOs intactos', () => {
    const fila = lineaVentaAOrm(LINEA, 'doc-1', 'comprobante');
    const rehidratada = lineaVentaDesdeOrm(fila);

    expect(rehidratada.id.equals(LINEA.id)).toBe(true);
    expect(rehidratada.descripcion).toBe('Tomate perita');
    expect(rehidratada.cantidad).toBe(2.5);
    expect(rehidratada.unidadMedida).toBe('kg');
    expect(rehidratada.precioUnitario.pesos).toBe(1290);
    expect(rehidratada.tasaIva.codigo).toBe('19');
  });

  it('ComprobanteVenta (boleta emitida con receptor) sobrevive ida y vuelta', () => {
    const comprobante = ComprobanteVenta.crear({
      tipoDocumento: TipoDocumentoVenta.BOLETA,
      clienteId: UniqueEntityId.crear(),
      fecha: new Date('2026-07-10T12:00:00.000Z'),
      lineas: [LINEA],
      formaPago: FormaPago.contado(),
    });
    comprobante.emitir(42, ReceptorFiscal.consumidorFinal());

    const filaComprobante = comprobanteVentaAOrm(comprobante, 'eltrago', CASA_MATRIZ);
    const filaLinea = lineaVentaAOrm(LINEA, comprobante.id.toString(), 'comprobante');
    const rehidratado = comprobanteVentaDesdeOrm(filaComprobante, [lineaVentaDesdeOrm(filaLinea)]);

    expect(rehidratado.id.equals(comprobante.id)).toBe(true);
    expect(rehidratado.tipoDocumento.codigo).toBe('boleta');
    expect(rehidratado.estado.codigo).toBe('emitida');
    expect(rehidratado.correlativo).toBe(42);
    expect(rehidratado.formaPago.valor).toBe('contado');
    expect(rehidratado.receptor?.esConsumidorFinal()).toBe(true);
    expect(rehidratado.lineas).toHaveLength(1);
    expect(rehidratado.totales().total.pesos).toBe(comprobante.totales().total.pesos);
    expect(filaComprobante.tenantId).toBe('eltrago');
  });

  it('ComprobanteVenta factura con receptor real (no consumidor final) sobrevive ida y vuelta', () => {
    const comprobante = ComprobanteVenta.crear({
      tipoDocumento: TipoDocumentoVenta.FACTURA,
      clienteId: UniqueEntityId.crear(),
      fecha: new Date('2026-07-10T12:00:00.000Z'),
      lineas: [LINEA],
    });
    const receptor = ReceptorFiscal.crear({ rut: Rut.crear('76123456-0'), razonSocial: 'Panadería El Trigo SpA', giro: 'Panadería', direccion: 'Avenida', comuna: 'Santiago' });
    comprobante.emitir(7, receptor);

    const fila = comprobanteVentaAOrm(comprobante, 'eltrago', CASA_MATRIZ);
    const rehidratado = comprobanteVentaDesdeOrm(fila, [LINEA]);

    expect(rehidratado.receptor?.razonSocial).toBe('Panadería El Trigo SpA');
    expect(rehidratado.receptor?.rut.valor).toBe('76123456-0');
    expect(rehidratado.receptor?.sirveParaFactura()).toBe(true);
  });

  it('NotaCredito sobrevive ida y vuelta', () => {
    const nota = NotaCredito.crear({
      comprobanteId: UniqueEntityId.crear(),
      motivo: 'Devolución de mercadería',
      fecha: new Date('2026-07-11T00:00:00.000Z'),
      lineas: [LINEA],

    });

    const fila = notaCreditoAOrm(nota, 'eltrago', CASA_MATRIZ);
    const rehidratada = notaCreditoDesdeOrm(fila, [LINEA]);

    expect(rehidratada.id.equals(nota.id)).toBe(true);
    expect(rehidratada.comprobanteId.equals(nota.comprobanteId)).toBe(true);
    expect(rehidratada.motivo).toBe('Devolución de mercadería');

    expect(rehidratada.estado.codigo).toBe('borrador');
  });

  it('NotaDebito sobrevive ida y vuelta', () => {
    const nota = NotaDebito.crear({
      comprobanteId: UniqueEntityId.crear(),
      motivo: 'Interés por mora',
      fecha: new Date('2026-07-11T00:00:00.000Z'),
      lineas: [LINEA],
    });

    const fila = notaDebitoAOrm(nota, 'eltrago', CASA_MATRIZ);
    const rehidratada = notaDebitoDesdeOrm(fila, [LINEA]);

    expect(rehidratada.id.equals(nota.id)).toBe(true);
    expect(rehidratada.comprobanteId.equals(nota.comprobanteId)).toBe(true);
    expect(rehidratada.motivo).toBe('Interés por mora');
    expect(rehidratada.estado.codigo).toBe('borrador');
  });

  describe('el local de la nota no sale del contexto', () => {
    // Antes el mapper leía el local de la sesión en CADA guardado: la nota hecha
    // en un local quedaba sin local cuando el SII la aceptaba (lo guarda un
    // proceso sin local) o pasaba al local de quien la tocara después.
    const OTRO_LOCAL = '22222222-2222-4222-8222-222222222222';
    const nota = () =>
      NotaCredito.crear({
        comprobanteId: UniqueEntityId.crear(),
        motivo: 'Devolución',
        fecha: new Date('2026-07-11T00:00:00.000Z'),
        lineas: [LINEA],
      });

    it('la nota de crédito guarda el local que le pasan aunque la sesión esté en otro', () => {
      const fila = SucursalContext.runEn(OTRO_LOCAL, () => notaCreditoAOrm(nota(), 'eltrago', CASA_MATRIZ));
      expect(fila.sucursalId).toBe(CASA_MATRIZ);
    });

    it('guardarla sin local activo (la respuesta del SII) no la deja sin local', () => {
      const fila = notaCreditoAOrm(nota(), 'eltrago', CASA_MATRIZ);
      expect(fila.sucursalId).toBe(CASA_MATRIZ);
    });

    it('la nota de débito tampoco cambia de local', () => {
      const debito = NotaDebito.crear({
        comprobanteId: UniqueEntityId.crear(),
        motivo: 'Interés por mora',
        fecha: new Date('2026-07-11T00:00:00.000Z'),
        lineas: [LINEA],
      });
      const fila = SucursalContext.run({ tipo: 'consolidado' }, () => notaDebitoAOrm(debito, 'eltrago', CASA_MATRIZ));
      expect(fila.sucursalId).toBe(CASA_MATRIZ);
    });
  });
});
