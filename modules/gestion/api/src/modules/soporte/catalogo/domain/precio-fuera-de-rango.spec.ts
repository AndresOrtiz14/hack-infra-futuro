import { precioFueraDeRango } from './precio-fuera-de-rango';

describe('precioFueraDeRango', () => {
  const sin = { precioAnterior: null, costo: null, exento: false };

  it('el cero de más sobre el precio de antes se pregunta (el pan de $22.900 a $229.002.290)', () => {
    expect(precioFueraDeRango({ ...sin, precioNuevo: 229_002_290, precioAnterior: 22_900 })).toBe('mucho-mas-que-antes');
    expect(precioFueraDeRango({ ...sin, precioNuevo: 22_900, precioAnterior: 2_290 })).toBe('mucho-mas-que-antes');
  });

  it('el cero de menos también', () => {
    expect(precioFueraDeRango({ ...sin, precioNuevo: 229, precioAnterior: 2_290 })).toBe('mucho-menos-que-antes');
  });

  it('subir hasta 3 veces no pregunta', () => {
    expect(precioFueraDeRango({ ...sin, precioNuevo: 6_870, precioAnterior: 2_290 })).toBeNull();
    expect(precioFueraDeRango({ ...sin, precioNuevo: 1_000, precioAnterior: 2_290 })).toBeNull();
  });

  it('un producto nuevo se compara con su costo: más de 300 % de margen sin IVA se pregunta', () => {
    // $22.900 con IVA son $19.244 netos; contra $1.500 de costo es 1183 %.
    expect(precioFueraDeRango({ ...sin, precioNuevo: 22_900, costo: 1_500 })).toBe('margen-muy-alto');
    // $2.290 deja 28 %: normal.
    expect(precioFueraDeRango({ ...sin, precioNuevo: 2_290, costo: 1_500 })).toBeNull();
  });

  it('el margen del exento no descuenta IVA', () => {
    // $6.000 sobre $1.500 de costo es 300 % justo: no pregunta.
    expect(precioFueraDeRango({ ...sin, precioNuevo: 6_000, costo: 1_500, exento: true })).toBeNull();
    expect(precioFueraDeRango({ ...sin, precioNuevo: 6_100, costo: 1_500, exento: true })).toBe('margen-muy-alto');
    // Con IVA, los mismos $6.100 son $5.126 netos: 242 %, normal.
    expect(precioFueraDeRango({ ...sin, precioNuevo: 6_100, costo: 1_500, exento: false })).toBeNull();
  });

  it('sin precio, sin costo o el mismo precio no pregunta', () => {
    expect(precioFueraDeRango({ ...sin, precioNuevo: 0, precioAnterior: 2_290 })).toBeNull();
    expect(precioFueraDeRango({ ...sin, precioNuevo: 99_999 })).toBeNull();
    expect(precioFueraDeRango({ ...sin, precioNuevo: 22_900, precioAnterior: 22_900, costo: 1_500 })).toBeNull();
  });
});
