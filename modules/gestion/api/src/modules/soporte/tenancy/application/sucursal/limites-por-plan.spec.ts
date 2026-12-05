import { limitesDe } from './limites-por-plan';

describe('limitesDe', () => {
  it('el plan solo trae 1 sucursal y 2 personas', () => {
    expect(limitesDe('inicio')).toEqual({ sucursales: 1, usuarios: 2 });
  });

  it('una sucursal adicional suma un local y 2 personas', () => {
    expect(limitesDe('inicio', { sucursales: 1, usuarios: 0, packs: 0 })).toEqual({ sucursales: 2, usuarios: 4 });
  });

  it('personas sueltas y packs suman sin sumar locales', () => {
    expect(limitesDe('inicio', { sucursales: 0, usuarios: 2, packs: 1 })).toEqual({ sucursales: 1, usuarios: 7 });
  });

  it('Pro no tiene tope', () => {
    expect(limitesDe('pro')).toEqual({ sucursales: Infinity, usuarios: Infinity });
  });
});
