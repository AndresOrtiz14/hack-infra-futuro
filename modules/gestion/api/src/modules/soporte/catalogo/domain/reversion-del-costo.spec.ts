import { decidirReversionDelCosto } from './reversion-del-costo';

/** Auditoría del 19-10: anular la factura de $50.000 en vez de $5.000 dejaba el costo inflado. */
describe('al anular una compra, el costo vuelve a lo de antes si se puede saber con certeza', () => {
  const aporte = { costoAnterior: 5000, costoNuevo: 27500, sinCambio: false };

  it('si fue el último cambio, vuelve al costo anterior', () => {
    expect(decidirReversionDelCosto({ costoActual: 27500, aporte, huboCambiosDespues: false })).toEqual({
      revertir: true,
      costo: 5000,
    });
  });

  it('si después entró otra compra o lo cambiaron a mano, no se adivina', () => {
    expect(decidirReversionDelCosto({ costoActual: 20000, aporte, huboCambiosDespues: true })).toEqual({
      revertir: false,
      motivo: 'cambio-despues',
    });
    expect(decidirReversionDelCosto({ costoActual: 9000, aporte, huboCambiosDespues: false })).toEqual({
      revertir: false,
      motivo: 'cambio-despues',
    });
  });

  it('la compra que no movió el costo no tiene nada que deshacer', () => {
    expect(
      decidirReversionDelCosto({ costoActual: 5000, aporte: { ...aporte, costoNuevo: 5000, sinCambio: true }, huboCambiosDespues: false }),
    ).toEqual({ revertir: false, motivo: 'no-cambio-el-costo' });
  });

  it('si esa compra fijó el primer costo, no lo deja sin costo: avisa', () => {
    expect(
      decidirReversionDelCosto({ costoActual: 27500, aporte: { ...aporte, costoAnterior: null }, huboCambiosDespues: false }),
    ).toEqual({ revertir: false, motivo: 'era-el-primer-costo' });
  });
});
