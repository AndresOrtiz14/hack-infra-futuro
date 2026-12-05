import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { StockProducto } from './stock-producto.entity';
import { MotivoMovimiento } from '../value-objects/motivo-movimiento.vo';
import { StockAjustado } from '../events/stock-ajustado.event';
import { StockBajoDetectado } from '../events/stock-bajo-detectado.event';
import { CantidadMovimientoInvalidaException } from '../../inventario.exceptions';
import { CantidadStockInvalidaException } from '../../inventario.exceptions';
import { StockInsuficienteException } from '../../inventario.exceptions';
import { AjusteSinCambioException } from '../../inventario.exceptions';
import { StockMinimoInvalidoException } from '../../inventario.exceptions';

const productoId = UniqueEntityId.desde('producto-1');

function stockCon(cantidad: number, stockMinimo = 0): StockProducto {
  return StockProducto.desdePersistencia(
    { productoId, cantidad, stockMinimo },
    UniqueEntityId.desde('stock-1'),
  );
}

function eventosBajoMinimo(stock: StockProducto): StockBajoDetectado[] {
  return stock.domainEvents.filter(
    (e): e is StockBajoDetectado => e.eventName === 'stock.bajo-detectado',
  );
}

describe('StockProducto — creación', () => {
  it('crear() sin stock inicial parte en 0, sin movimientos ni eventos', () => {
    const stock = StockProducto.crear({ productoId });
    expect(stock.cantidad).toBe(0);
    expect(stock.stockMinimo).toBe(0);
    expect(stock.movimientos).toHaveLength(0);
    expect(stock.domainEvents).toHaveLength(0);
  });

  it('RN-12: el stock inicial > 0 queda trazado como entrada con motivo inicial', () => {
    const stock = StockProducto.crear({ productoId, cantidadInicial: 8, stockMinimo: 2 });
    expect(stock.cantidad).toBe(8);
    expect(stock.movimientos).toHaveLength(1);
    const mov = stock.movimientos[0];
    expect(mov.tipo.esEntrada()).toBe(true);
    expect(mov.motivo).toBe(MotivoMovimiento.INICIAL);
    expect(mov.cantidad).toBe(8);
    expect(mov.cantidadResultante).toBe(8);
  });

  it('RN-04: rechaza stock inicial negativo o no finito', () => {
    expect(() => StockProducto.crear({ productoId, cantidadInicial: -1 })).toThrow(
      CantidadStockInvalidaException,
    );
    expect(() => StockProducto.crear({ productoId, cantidadInicial: NaN })).toThrow(
      CantidadStockInvalidaException,
    );
  });

  it('RN-06: rechaza stock mínimo negativo o no finito', () => {
    expect(() => StockProducto.crear({ productoId, stockMinimo: -5 })).toThrow(
      StockMinimoInvalidoException,
    );
    expect(() => StockProducto.crear({ productoId, stockMinimo: Infinity })).toThrow(
      StockMinimoInvalidoException,
    );
  });

  it('desdePersistencia rehidrata sin eventos ni movimientos y conserva el id', () => {
    const stock = stockCon(15, 3);
    expect(stock.id.toString()).toBe('stock-1');
    expect(stock.cantidad).toBe(15);
    expect(stock.stockMinimo).toBe(3);
    expect(stock.movimientos).toHaveLength(0);
    expect(stock.domainEvents).toHaveLength(0);
  });
});

describe('StockProducto — RN-01: todo cambio deja un movimiento', () => {
  it('registrarEntrada suma y devuelve el movimiento con snapshot', () => {
    const stock = stockCon(10);
    const mov = stock.registrarEntrada(4, MotivoMovimiento.COMPRA);
    expect(stock.cantidad).toBe(14);
    expect(mov.tipo.esEntrada()).toBe(true);
    expect(mov.cantidad).toBe(4);
    expect(mov.cantidadResultante).toBe(14);
    expect(stock.movimientos).toContain(mov);
  });

  it('registrarSalida resta y devuelve el movimiento con snapshot', () => {
    const stock = stockCon(10);
    const mov = stock.registrarSalida(3.5, MotivoMovimiento.VENTA);
    expect(stock.cantidad).toBe(6.5);
    expect(mov.tipo.esSalida()).toBe(true);
    expect(mov.cantidad).toBe(3.5);
    expect(mov.cantidadResultante).toBe(6.5);
  });

  it('ajustar fija el stock contado y registra la DIFERENCIA como cantidad', () => {
    const stock = stockCon(10);
    const mov = stock.ajustar(7, MotivoMovimiento.AJUSTE_MANUAL);
    expect(stock.cantidad).toBe(7);
    expect(mov.tipo.esAjuste()).toBe(true);
    expect(mov.cantidad).toBe(3); // |7 − 10|
    expect(mov.cantidadResultante).toBe(7);
  });

  it('ajustar hacia arriba también registra la diferencia', () => {
    const stock = stockCon(10);
    const mov = stock.ajustar(12.5, MotivoMovimiento.AJUSTE_MANUAL);
    expect(mov.cantidad).toBe(2.5);
    expect(mov.cantidadResultante).toBe(12.5);
  });

  it('la salida puede dejar el stock exactamente en 0', () => {
    const stock = stockCon(5);
    const mov = stock.registrarSalida(5, MotivoMovimiento.VENTA);
    expect(stock.cantidad).toBe(0);
    expect(mov.cantidadResultante).toBe(0);
  });

  it('acumula los movimientos de la sesión en orden', () => {
    const stock = stockCon(10);
    stock.registrarEntrada(2, MotivoMovimiento.REPOSICION);
    stock.registrarSalida(1, MotivoMovimiento.REMITO);
    stock.ajustar(20, MotivoMovimiento.AJUSTE_MANUAL);
    expect(stock.movimientos.map((m) => m.tipo.codigo)).toEqual(['entrada', 'salida', 'ajuste']);
    expect(stock.movimientos.map((m) => m.cantidadResultante)).toEqual([12, 11, 20]);
  });
});

describe('StockProducto — invariantes de cantidad', () => {
  it('RN-02: entrada y salida rechazan delta cero, negativo o no finito', () => {
    const stock = stockCon(10);
    expect(() => stock.registrarEntrada(0, MotivoMovimiento.COMPRA)).toThrow(
      CantidadMovimientoInvalidaException,
    );
    expect(() => stock.registrarEntrada(-2, MotivoMovimiento.COMPRA)).toThrow(
      CantidadMovimientoInvalidaException,
    );
    expect(() => stock.registrarSalida(NaN, MotivoMovimiento.VENTA)).toThrow(
      CantidadMovimientoInvalidaException,
    );
    expect(stock.cantidad).toBe(10); // nada cambió
    expect(stock.movimientos).toHaveLength(0);
  });

  it('RN-03: la salida que deja negativo lanza StockInsuficienteException sin tocar nada', () => {
    const stock = stockCon(4);
    expect(() => stock.registrarSalida(4.01, MotivoMovimiento.VENTA)).toThrow(
      StockInsuficienteException,
    );
    expect(stock.cantidad).toBe(4);
    expect(stock.movimientos).toHaveLength(0);
    expect(stock.domainEvents).toHaveLength(0);
  });

  it('RN-02: con permitirNegativo=true la venta descuenta igual y el saldo queda negativo', () => {
    const stock = stockCon(1);
    const mov = stock.registrarSalida(5, MotivoMovimiento.VENTA, null, true);
    expect(stock.cantidad).toBe(-4);
    expect(mov.cantidadResultante).toBe(-4);
    expect(mov.tipo.esSalida()).toBe(true);
    expect(stock.movimientos).toHaveLength(1);
  });

  it('RN-02: permitirNegativo=false (default) sigue rechazando el negativo — la salida manual/remito no lo pide', () => {
    const stock = stockCon(1);
    expect(() => stock.registrarSalida(5, MotivoMovimiento.REMITO)).toThrow(
      StockInsuficienteException,
    );
    expect(stock.cantidad).toBe(1);
  });

  it('RN-04: ajustar rechaza cantidades negativas o no finitas', () => {
    const stock = stockCon(10);
    expect(() => stock.ajustar(-1, MotivoMovimiento.AJUSTE_MANUAL)).toThrow(
      CantidadStockInvalidaException,
    );
    expect(() => stock.ajustar(Infinity, MotivoMovimiento.AJUSTE_MANUAL)).toThrow(
      CantidadStockInvalidaException,
    );
  });

  it('RN-05: ajustar a la misma cantidad no genera movimiento fantasma', () => {
    const stock = stockCon(10);
    expect(() => stock.ajustar(10, MotivoMovimiento.AJUSTE_MANUAL)).toThrow(
      AjusteSinCambioException,
    );
    expect(stock.movimientos).toHaveLength(0);
  });

  it('ajustar a 0 es válido (stock puede quedar en 0)', () => {
    const stock = stockCon(10);
    const mov = stock.ajustar(0, MotivoMovimiento.AJUSTE_MANUAL);
    expect(stock.cantidad).toBe(0);
    expect(mov.cantidad).toBe(10);
  });
});

describe('StockProducto — RN-09: evento StockAjustado en todo movimiento', () => {
  it('registra StockAjustado con delta con signo, tipo, motivo y snapshot', () => {
    const stock = stockCon(10);
    stock.registrarSalida(3, MotivoMovimiento.VENTA);
    const eventos = stock.pullDomainEvents();
    expect(eventos).toHaveLength(1);
    const evento = eventos[0] as StockAjustado;
    expect(evento.eventName).toBe('stock.ajustado');
    expect(evento.aggregateId).toBe(stock.id.toString());
    expect(evento.productoId).toBe(productoId.toString());
    expect(evento.delta).toBe(-3);
    expect(evento.tipo).toBe('salida');
    expect(evento.motivo).toBe('venta');
    expect(evento.cantidadResultante).toBe(7);
    expect(evento.occurredOn).toBeInstanceOf(Date);
  });

  it('la entrada registra delta positivo y el ajuste el delta real', () => {
    const stock = stockCon(10);
    stock.registrarEntrada(5, MotivoMovimiento.COMPRA);
    stock.ajustar(6, MotivoMovimiento.AJUSTE_MANUAL);
    const [entrada, ajuste] = stock.pullDomainEvents() as StockAjustado[];
    expect(entrada.delta).toBe(5);
    expect(entrada.tipo).toBe('entrada');
    expect(ajuste.delta).toBe(-9); // de 15 a 6
    expect(ajuste.tipo).toBe('ajuste');
  });
});

describe('StockProducto — RN-07/RN-08: alerta de stock bajo', () => {
  it('RN-07: estaBajoMinimo = cantidad ≤ mínimo con mínimo > 0', () => {
    expect(stockCon(10, 5).estaBajoMinimo()).toBe(false);
    expect(stockCon(5, 5).estaBajoMinimo()).toBe(true); // igual al mínimo cuenta
    expect(stockCon(2, 5).estaBajoMinimo()).toBe(true);
    expect(stockCon(0, 0).estaBajoMinimo()).toBe(false); // mínimo 0 = alerta apagada
  });

  it('RN-08: emite StockBajoDetectado solo al CRUZAR el mínimo, con payload completo', () => {
    const stock = stockCon(10, 5);
    stock.registrarSalida(3, MotivoMovimiento.VENTA); // 7: sigue arriba
    expect(eventosBajoMinimo(stock)).toHaveLength(0);

    stock.registrarSalida(3, MotivoMovimiento.VENTA); // 4: cruzó
    const eventos = eventosBajoMinimo(stock);
    expect(eventos).toHaveLength(1);
    expect(eventos[0].eventName).toBe('stock.bajo-detectado');
    expect(eventos[0].aggregateId).toBe(stock.id.toString());
    expect(eventos[0].productoId).toBe(productoId.toString());
    expect(eventos[0].cantidad).toBe(4);
    expect(eventos[0].minimo).toBe(5);
  });

  it('RN-08: no repite la alerta en cada salida que ya está bajo mínimo', () => {
    const stock = stockCon(10, 5);
    stock.registrarSalida(6, MotivoMovimiento.VENTA); // 4: cruce → 1 evento
    stock.registrarSalida(2, MotivoMovimiento.VENTA); // 2: ya estaba bajo
    stock.registrarSalida(1, MotivoMovimiento.VENTA); // 1: ya estaba bajo
    expect(eventosBajoMinimo(stock)).toHaveLength(1);
  });

  it('RN-08: superar el mínimo re-arma la alerta para el próximo cruce', () => {
    const stock = stockCon(10, 5);
    stock.registrarSalida(6, MotivoMovimiento.VENTA); // 4: primer cruce
    stock.registrarEntrada(10, MotivoMovimiento.REPOSICION); // 14: se re-arma
    stock.registrarSalida(10, MotivoMovimiento.VENTA); // 4: segundo cruce
    expect(eventosBajoMinimo(stock)).toHaveLength(2);
  });

  it('RN-08: un ajuste hacia abajo también puede cruzar el mínimo', () => {
    const stock = stockCon(20, 5);
    stock.ajustar(3, MotivoMovimiento.AJUSTE_MANUAL);
    expect(eventosBajoMinimo(stock)).toHaveLength(1);
    expect(eventosBajoMinimo(stock)[0].cantidad).toBe(3);
  });

  it('RN-08: una entrada nunca dispara la alerta (no cruza hacia abajo)', () => {
    const stock = stockCon(1, 5); // ya está bajo mínimo
    stock.registrarEntrada(2, MotivoMovimiento.COMPRA); // 3: sigue bajo, pero no cruzó
    expect(eventosBajoMinimo(stock)).toHaveLength(0);
  });

  it('el aviso lleva el nombre del producto cuando el repositorio lo conoce', () => {
    const stock = stockCon(10, 5);
    stock.registrarSalida(6, MotivoMovimiento.VENTA);
    expect(stock.tieneAvisoDeStockBajo()).toBe(true);
    expect(eventosBajoMinimo(stock)[0].nombreProducto).toBeUndefined();

    stock.nombrarProductoEnLosAvisos('  Pisco Capel 35° 1 L ');
    expect(eventosBajoMinimo(stock)[0].nombreProducto).toBe('Pisco Capel 35° 1 L');
  });

  it('el aviso lleva el local donde quedaron pocos, para verse solo ahí', () => {
    const stock = stockCon(10, 5);
    stock.registrarSalida(6, MotivoMovimiento.VENTA);
    stock.ponerElLocalEnLosAvisos('local-centro');
    expect(eventosBajoMinimo(stock)[0].sucursalId).toBe('local-centro');
  });

  it('sin nombre, o sin aviso, no toca nada', () => {
    const conAviso = stockCon(10, 5);
    conAviso.registrarSalida(6, MotivoMovimiento.VENTA);
    conAviso.nombrarProductoEnLosAvisos(null);
    conAviso.nombrarProductoEnLosAvisos('   ');
    expect(eventosBajoMinimo(conAviso)[0].nombreProducto).toBeUndefined();

    const sinAviso = stockCon(10, 5);
    sinAviso.registrarSalida(1, MotivoMovimiento.VENTA);
    expect(sinAviso.tieneAvisoDeStockBajo()).toBe(false);
  });

  it('con mínimo 0 nunca hay alerta, ni siquiera llegando a 0', () => {
    const stock = stockCon(3, 0);
    stock.registrarSalida(3, MotivoMovimiento.VENTA);
    expect(eventosBajoMinimo(stock)).toHaveLength(0);
  });
});

describe('StockProducto — actualizarStockMinimo', () => {
  it('cambia el mínimo sin generar movimiento', () => {
    const stock = stockCon(10, 0);
    stock.actualizarStockMinimo(3);
    expect(stock.stockMinimo).toBe(3);
    expect(stock.movimientos).toHaveLength(0);
  });

  it('acepta decimales (productos a granel)', () => {
    const stock = stockCon(10, 0);
    stock.actualizarStockMinimo(2.5);
    expect(stock.stockMinimo).toBe(2.5);
  });

  it('rechaza un mínimo negativo o no finito', () => {
    const stock = stockCon(10, 0);
    expect(() => stock.actualizarStockMinimo(-1)).toThrow(StockMinimoInvalidoException);
    expect(() => stock.actualizarStockMinimo(NaN)).toThrow(StockMinimoInvalidoException);
    expect(() => stock.actualizarStockMinimo(Infinity)).toThrow(StockMinimoInvalidoException);
    expect(stock.stockMinimo).toBe(0); // nada cambió
  });

  it('subir el mínimo por sobre la cantidad actual cruza el umbral y emite StockBajoDetectado', () => {
    const stock = stockCon(4, 0); // sin alerta (mínimo 0)
    stock.actualizarStockMinimo(5);
    expect(stock.estaBajoMinimo()).toBe(true);
    const eventos = eventosBajoMinimo(stock);
    expect(eventos).toHaveLength(1);
    expect(eventos[0].cantidad).toBe(4);
    expect(eventos[0].minimo).toBe(5);
  });

  it('bajar el mínimo sin cruzar hacia abajo no emite el evento', () => {
    const stock = stockCon(10, 5); // 10 > 5: no está bajo mínimo
    stock.actualizarStockMinimo(2);
    expect(stock.estaBajoMinimo()).toBe(false);
    expect(eventosBajoMinimo(stock)).toHaveLength(0);
  });

  it('ya estando bajo mínimo, subir el mínimo aún más no repite el evento', () => {
    const stock = stockCon(3, 5); // ya bajo mínimo
    stock.actualizarStockMinimo(8);
    expect(eventosBajoMinimo(stock)).toHaveLength(0);
  });
});
