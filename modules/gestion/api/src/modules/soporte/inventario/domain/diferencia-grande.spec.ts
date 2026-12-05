import { medirLaDiferencia, umbralDeDiferenciaDesde, UMBRAL_DE_DIFERENCIA_POR_DEFECTO } from './diferencia-grande';

const producto = (diferencia: number, saldoAntes: number, costo: number | null, id = 'p') => ({
  productoId: id,
  descripcion: id,
  diferencia,
  saldoAntes,
  costo,
});

describe('cuándo una diferencia del stock es grande (re-auditoría del 19-10)', () => {
  const umbral = UMBRAL_DE_DIFERENCIA_POR_DEFECTO;

  it('más de $20.000 a costo es grande, aunque sea poco en porcentaje', () => {
    const m = medirLaDiferencia([producto(-5, 1000, 5000)], umbral);
    expect(m).toMatchObject({ plata: -25000, plataMovida: 25000, grande: true });
    expect(m.porcentaje).toBeLessThan(1);
  });

  it('más del 10 % de lo que había es grande, aunque no llegue a $20.000, si pasa del piso', () => {
    expect(medirLaDiferencia([producto(-30, 200, 300)], umbral)).toMatchObject({ plata: -9000, porcentaje: 15, grande: true });
  });

  it('un faltante chico no es grande aunque sea mucho por ciento: 3 chicles de $100 que se cuentan 2 (revisión del 24-10)', () => {
    expect(medirLaDiferencia([producto(-1, 3, 100)], umbral)).toMatchObject({ plata: -100, grande: false });
  });

  it('el porcentaje es sobre todo lo contado, no solo sobre lo que tuvo diferencia', () => {
    // $8.000 de un producto es el 40 % de ese producto, pero el 1,6 % de lo contado.
    const m = medirLaDiferencia([producto(-4, 10, 2000, 'a'), producto(0, 1000, 480, 'b')], umbral);
    expect(m).toMatchObject({ plata: -8000, grande: false });
    expect(m.porcentaje).toBeCloseTo(1.6, 1);
    expect(m.productos.map((p) => p.productoId)).toEqual(['a']);
  });

  it('lo chico no es grande: $100 de 50 unidades a $100', () => {
    expect(medirLaDiferencia([producto(-1, 50, 100)], umbral)).toMatchObject({ plata: -100, porcentaje: 2, grande: false });
  });

  it('lo que sobra no tapa lo que falta: se mide lo que se movió', () => {
    const m = medirLaDiferencia([producto(-10, 100, 3000, 'a'), producto(10, 100, 3000, 'b')], umbral);
    expect(m).toMatchObject({ plata: 0, plataMovida: 60000, grande: true });
  });

  it('sin costo cargado no se inventa plata, y no es grande por eso', () => {
    expect(medirLaDiferencia([producto(-40, 50, null)], umbral)).toMatchObject({ plata: 0, grande: false });
  });

  it('los productos van del que más plata movió al que menos', () => {
    const m = medirLaDiferencia([producto(-1, 10, 100, 'chico'), producto(-2, 10, 9000, 'grande')], umbral);
    expect(m.productos.map((p) => p.productoId)).toEqual(['grande', 'chico']);
  });

  it('el umbral se cambia con las variables, y lo ilegible vale lo de siempre', () => {
    expect(umbralDeDiferenciaDesde({ STOCK_DIFERENCIA_GRANDE_PESOS: '50000', STOCK_DIFERENCIA_GRANDE_PORCENTAJE: '5' })).toEqual({
      pesos: 50000,
      porcentaje: 5,
      piso: 5000,
    });
    expect(umbralDeDiferenciaDesde({ STOCK_DIFERENCIA_GRANDE_PISO: '1000' }).piso).toBe(1000);
    expect(umbralDeDiferenciaDesde({ STOCK_DIFERENCIA_GRANDE_PESOS: 'mucho' })).toEqual(UMBRAL_DE_DIFERENCIA_POR_DEFECTO);
  });
});
