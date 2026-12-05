import { paresDuplicados, sugerenciasDeTarjeta, CobroDeTarjetaVivo } from './sugerencias-de-tarjeta';

/** Un cobro a los `segundos` del inicio del turno. */
const cobro = (id: string, monto: number, segundos: number): CobroDeTarjetaVivo => ({
  cobroId: id,
  monto,
  fecha: new Date(Date.UTC(2026, 7, 16, 12, 0, segundos)).toISOString(),
});

/**
 * Las sugerencias ante un descuadre de tarjeta (C3-RF3). Son heurísticas:
 * señalan, no deciden. Y sin descuadre no dicen nada.
 */
describe('sugerencias de tarjeta', () => {
  it('C3-CA1: dos cobros de $12.990 a 40 segundos y un voucher $12.990 menor → señala el par y dice que explica la diferencia exacta', () => {
    const cobros = [cobro('a', 25000, 0), cobro('b', 12990, 100), cobro('c', 12990, 140), cobro('d', 8000, 600)];
    const esperado = 25000 + 12990 + 12990 + 8000;

    const sugerencias = sugerenciasDeTarjeta({ esperado, declarado: esperado - 12990, operaciones: null }, cobros);

    const duplicado = sugerencias.find((s) => s.tipo === 'cobro_duplicado');
    expect(duplicado).toBeDefined();
    expect(duplicado!.explicaLaDiferencia).toBe(true);
    // Ofrece anular el SEGUNDO del par (el que se pasó de más).
    expect(duplicado!.cobros.map((c) => c.cobroId)).toEqual(['c']);
    expect(duplicado!.detalle).toContain('explica la diferencia exacta');
    expect(duplicado!.detalle).toContain('Puede ser');
  });

  it('dos cobros del mismo monto pero a más de tres minutos NO son un par', () => {
    expect(paresDuplicados([cobro('a', 5000, 0), cobro('b', 5000, 181)])).toEqual([]);
    expect(paresDuplicados([cobro('a', 5000, 0), cobro('b', 5000, 179)])).toHaveLength(1);
  });

  it('(b) voucher con 5 operaciones y 6 cobros en el sistema → "anulación en la máquina", con el cobro que explica el monto', () => {
    const cobros = [
      cobro('a', 10000, 0),
      cobro('b', 20000, 300),
      cobro('c', 30000, 600),
      cobro('d', 40000, 900),
      cobro('e', 50000, 1200),
      cobro('f', 7000, 1500),
    ];
    const esperado = 157000;

    const sugerencias = sugerenciasDeTarjeta({ esperado, declarado: 150000, operaciones: 5 }, cobros);

    expect(sugerencias.map((s) => s.tipo)).toEqual(['anulacion_en_maquina']);
    expect(sugerencias[0].cobros.map((c) => c.cobroId)).toEqual(['f']);
    expect(sugerencias[0].explicaLaDiferencia).toBe(true);
    expect(sugerencias[0].detalle).toContain('anúlalo acá también');
  });

  it('(c) el voucher tiene MÁS que el sistema → "una venta cobrada en la máquina que no se registró acá"', () => {
    const cobros = [cobro('a', 10000, 0), cobro('b', 20000, 300)];

    const porMonto = sugerenciasDeTarjeta({ esperado: 30000, declarado: 45000, operaciones: null }, cobros);
    expect(porMonto.map((s) => s.tipo)).toEqual(['venta_sin_registrar']);
    expect(porMonto[0].detalle).toContain('$15.000 más que el sistema');

    // También por cantidad, aunque el monto cuadre.
    const porCantidad = sugerenciasDeTarjeta({ esperado: 30000, declarado: 30000, operaciones: 3 }, cobros);
    expect(porCantidad.map((s) => s.tipo)).toEqual(['venta_sin_registrar']);
  });

  it('sin descuadre → sin sugerencias (no ruido); sin voucher declarado, tampoco', () => {
    const cobros = [cobro('a', 12990, 0), cobro('b', 12990, 30)]; // un par sospechoso, pero cuadra
    expect(sugerenciasDeTarjeta({ esperado: 25980, declarado: 25980, operaciones: 2 }, cobros)).toEqual([]);
    expect(sugerenciasDeTarjeta({ esperado: 25980, declarado: 25980, operaciones: null }, cobros)).toEqual([]);
    expect(sugerenciasDeTarjeta({ esperado: 25980, declarado: null, operaciones: null }, cobros)).toEqual([]);
  });

  it('un faltante sin par duplicado ni cobro que lo explique deja igual la sugerencia (b), sin candidatos', () => {
    const cobros = [cobro('a', 10000, 0), cobro('b', 20000, 300)];
    const sugerencias = sugerenciasDeTarjeta({ esperado: 30000, declarado: 27000, operaciones: null }, cobros);
    expect(sugerencias.map((s) => s.tipo)).toEqual(['anulacion_en_maquina']);
    expect(sugerencias[0].cobros).toEqual([]);
    expect(sugerencias[0].explicaLaDiferencia).toBe(false);
  });
});
