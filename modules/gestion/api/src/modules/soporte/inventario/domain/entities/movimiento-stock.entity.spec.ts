import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { MovimientoStock } from './movimiento-stock.entity';
import { TipoMovimiento } from '../value-objects/tipo-movimiento.vo';
import { MotivoMovimiento } from '../value-objects/motivo-movimiento.vo';
import { CantidadMovimientoInvalidaException } from '../../inventario.exceptions';
import { CantidadStockInvalidaException } from '../../inventario.exceptions';

const productoId = UniqueEntityId.desde('producto-1');

function movimientoValido(overrides: Partial<Parameters<typeof MovimientoStock.crear>[0]> = {}) {
  return MovimientoStock.crear({
    productoId,
    tipo: TipoMovimiento.ENTRADA,
    cantidad: 5,
    motivo: MotivoMovimiento.COMPRA,
    cantidadResultante: 12,
    ...overrides,
  });
}

describe('MovimientoStock (entidad hija)', () => {
  it('creación válida: expone tipo, cantidad, motivo, snapshot y occurredOn', () => {
    const antes = Date.now();
    const mov = movimientoValido();
    expect(mov.productoId.equals(productoId)).toBe(true);
    expect(mov.tipo).toBe(TipoMovimiento.ENTRADA);
    expect(mov.cantidad).toBe(5);
    expect(mov.motivo).toBe(MotivoMovimiento.COMPRA);
    expect(mov.cantidadResultante).toBe(12);
    expect(mov.occurredOn.getTime()).toBeGreaterThanOrEqual(antes);
    expect(mov.id.toString()).not.toBe('');
  });

  it('admite cantidades decimales (kg)', () => {
    const mov = movimientoValido({ cantidad: 2.5, cantidadResultante: 7.25 });
    expect(mov.cantidad).toBe(2.5);
    expect(mov.cantidadResultante).toBe(7.25);
  });

  it('RN-02: rechaza cantidad cero, negativa o no finita', () => {
    expect(() => movimientoValido({ cantidad: 0 })).toThrow(CantidadMovimientoInvalidaException);
    expect(() => movimientoValido({ cantidad: -3 })).toThrow(CantidadMovimientoInvalidaException);
    expect(() => movimientoValido({ cantidad: NaN })).toThrow(CantidadMovimientoInvalidaException);
    expect(() => movimientoValido({ cantidad: Infinity })).toThrow(
      CantidadMovimientoInvalidaException,
    );
  });

  it('el snapshot post-movimiento rechaza valores no finitos (NaN/Infinity)', () => {
    expect(() => movimientoValido({ cantidadResultante: NaN })).toThrow(
      CantidadStockInvalidaException,
    );
    expect(() => movimientoValido({ cantidadResultante: Infinity })).toThrow(
      CantidadStockInvalidaException,
    );
    expect(movimientoValido({ cantidad: 12, cantidadResultante: 0 }).cantidadResultante).toBe(0);
  });

  it('RN-02 (inventario): el snapshot SÍ admite quedar negativo — lo autoriza StockProducto.registrarSalida con permitirNegativo, este registro solo refleja el resultado real', () => {
    const mov = movimientoValido({ tipo: TipoMovimiento.SALIDA, cantidad: 5, cantidadResultante: -4 });
    expect(mov.cantidadResultante).toBe(-4);
  });

  it('desdePersistencia rehidrata conservando id y occurredOn guardados', () => {
    const id = UniqueEntityId.desde('mov-99');
    const guardadoEl = new Date('2026-01-15T10:00:00Z');
    const mov = MovimientoStock.desdePersistencia(
      {
        productoId,
        tipo: TipoMovimiento.SALIDA,
        cantidad: 3,
        motivo: MotivoMovimiento.VENTA,
        cantidadResultante: 9,
        occurredOn: guardadoEl,
        referenciaId: null,
      },
      id,
    );
    expect(mov.id.toString()).toBe('mov-99');
    expect(mov.occurredOn).toBe(guardadoEl);
    expect(mov.tipo.esSalida()).toBe(true);
  });

  it('conserva la referenciaId al rehidratar (base de la idempotencia)', () => {
    const mov = MovimientoStock.desdePersistencia(
      {
        productoId,
        tipo: TipoMovimiento.ENTRADA,
        cantidad: 5,
        motivo: MotivoMovimiento.COMPRA,
        cantidadResultante: 5,
        occurredOn: new Date(),
        referenciaId: 'compra:c1:0',
      },
      UniqueEntityId.desde('mov-100'),
    );
    expect(mov.referenciaId).toBe('compra:c1:0');
  });

  it('crear() sin referenciaId la deja en null (movimiento manual)', () => {
    expect(movimientoValido().referenciaId).toBeNull();
  });

  it('crear() con referenciaId la conserva', () => {
    expect(movimientoValido({ referenciaId: 'venta:v1:1' }).referenciaId).toBe('venta:v1:1');
  });

  it('la igualdad de entidades es por id, no por atributos', () => {
    const id = UniqueEntityId.desde('mismo-id');
    const props = {
      productoId,
      tipo: TipoMovimiento.ENTRADA,
      cantidad: 1,
      motivo: MotivoMovimiento.COMPRA,
      cantidadResultante: 1,
      occurredOn: new Date(),
      referenciaId: null,
    };
    const a = MovimientoStock.desdePersistencia(props, id);
    const b = MovimientoStock.desdePersistencia({ ...props, cantidad: 99 }, id);
    expect(a.equals(b)).toBe(true);
    expect(a.equals(movimientoValido())).toBe(false);
  });
});
