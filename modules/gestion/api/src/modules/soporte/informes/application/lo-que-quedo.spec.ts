import { loQueQuedo } from './lo-que-quedo';

describe('lo que quedó del período', () => {
  const base = {
    netoVendido: 1_000_000,
    netoDevuelto: 0,
    costoVendido: 700_000,
    costoDevuelto: 0,
    merma: 0,
    faltoAlContar: 0,
    comisionDeServicios: 0,
    productosSinCosto: 0,
    vendidoSinCosto: 0,
    gastos: 150_000,
    gastosGenerales: 0,
    gastosDeMercaderia: 0,
  };

  it('ventas netas menos el costo de lo vendido menos los gastos', () => {
    expect(loQueQuedo(base)).toEqual(
      expect.objectContaining({ ventasNetas: 1_000_000, costoDeLoVendido: 700_000, gastos: 150_000, loQueQuedo: 150_000 }),
    );
  });

  it('lo devuelto se resta de las ventas y su costo vuelve', () => {
    const r = loQueQuedo({ ...base, netoDevuelto: 100_000, costoDevuelto: 70_000 });
    expect(r.ventasNetas).toBe(900_000);
    expect(r.costoDeLoVendido).toBe(630_000);
    expect(r.loQueQuedo).toBe(120_000);
  });

  it('lo que se perdió se resta al costo y la comisión de las recargas se suma (28-11-2026)', () => {
    const r = loQueQuedo({ ...base, merma: 20_000, faltoAlContar: 2_197, comisionDeServicios: 5_000 });
    expect(r.loQueQuedo).toBe(150_000 - 20_000 - 2_197 + 5_000);
    expect(r).toEqual(expect.objectContaining({ merma: 20_000, faltoAlContar: 2_197, comisionDeServicios: 5_000 }));
  });

  it('los gastos generales se dicen pero no se restan, y lo sin costo se informa', () => {
    const r = loQueQuedo({ ...base, gastosGenerales: 80_000, productosSinCosto: 3, vendidoSinCosto: 45_000 });
    expect(r.loQueQuedo).toBe(150_000);
    expect(r.gastosGenerales).toBe(80_000);
    expect(r.productosSinCosto).toBe(3);
    expect(r.vendidoSinCosto).toBe(45_000);
  });

  it('la mercadería pagada en Gastos se dice pero no se resta: su costo ya está en lo vendido', () => {
    const r = loQueQuedo({ ...base, gastosDeMercaderia: 1_200_000 });
    expect(r.loQueQuedo).toBe(150_000);
    expect(r.gastosDeMercaderia).toBe(1_200_000);
  });

  it('puede dar negativo: se perdió plata', () => {
    expect(loQueQuedo({ ...base, gastos: 400_000 }).loQueQuedo).toBe(-100_000);
  });
});
