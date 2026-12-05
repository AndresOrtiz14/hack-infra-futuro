import { puedeVerElCosto, sinElCostoSiNoCorresponde } from './quien-ve-el-costo';

describe('el cajero no lee el costo por la API (re-auditoría del 19-10)', () => {
  const lista = [{ id: 'coca', precio: 1990, costo: 1100 }];

  it('al que solo vende el costo le llega en null', () => {
    expect(sinElCostoSiNoCorresponde(lista, { esAdmin: false, modulos: ['ventas', 'dashboard'] })).toEqual([
      { id: 'coca', precio: 1990, costo: null },
    ]);
  });

  it('el administrador y quien trabaja con el costo lo siguen viendo', () => {
    expect(puedeVerElCosto({ esAdmin: true, modulos: [] })).toBe(true);
    expect(puedeVerElCosto({ esAdmin: false, modulos: ['ventas', 'inventario'] })).toBe(true);
    expect(puedeVerElCosto({ esAdmin: false, modulos: ['reportes'] })).toBe(true);
    expect(sinElCostoSiNoCorresponde(lista, { esAdmin: false, modulos: ['inventario'] })[0].costo).toBe(1100);
  });

  it('el que arma pedidos tampoco', () => {
    expect(puedeVerElCosto({ esAdmin: false, modulos: ['pedidos'] })).toBe(false);
  });
});
