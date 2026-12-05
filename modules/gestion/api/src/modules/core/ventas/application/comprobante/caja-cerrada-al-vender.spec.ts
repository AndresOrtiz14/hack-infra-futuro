import { hayQuePreguntarPorLaCajaCerrada, laCajaFrenaLaVenta } from './caja-cerrada-al-vender';
import { TesoreriaTurnoDeCajaAdapter } from '../../infrastructure/adapters/tesoreria-turno-de-caja.adapter';

/**
 * Auditoría del 03-11-2026: con la caja cerrada, escanear y cobrar pasaba sin
 * preguntar, y esa plata quedaba fuera del cuadre.
 */
describe('Vender con la caja cerrada', () => {
  it('la venta al contado pregunta; confirmada, no', () => {
    expect(hayQuePreguntarPorLaCajaCerrada({ formaPago: 'contado' })).toBe(true);
    expect(hayQuePreguntarPorLaCajaCerrada({})).toBe(true);
    expect(hayQuePreguntarPorLaCajaCerrada({ formaPago: 'contado', conCajaCerrada: true })).toBe(false);
  });

  it('el fiado y la factura de una guía no preguntan: no entra plata al cajón en ese momento', () => {
    expect(hayQuePreguntarPorLaCajaCerrada({ formaPago: 'credito' })).toBe(false);
    expect(hayQuePreguntarPorLaCajaCerrada({ formaPago: 'sin_costo' })).toBe(false);
    expect(hayQuePreguntarPorLaCajaCerrada({ formaPago: 'contado', remitoOrigenId: 'guia-1' })).toBe(false);
  });

  it('solo frena la caja cerrada de un local que usa la caja', () => {
    expect(laCajaFrenaLaVenta('cerrado')).toBe(true);
    expect(laCajaFrenaLaVenta('abierto')).toBe(false);
    expect(laCajaFrenaLaVenta('sin-caja')).toBe(false);
  });

  it('el local sin turno abierto que abrió alguna vez está cerrado; el que nunca abrió no usa la caja', async () => {
    const con = (abierto: boolean, hubo: boolean) =>
      new TesoreriaTurnoDeCajaAdapter({
        buscarAbiertoPorLocal: () => Promise.resolve(abierto ? {} : null),
        huboTurnoEnElLocal: () => Promise.resolve(hubo),
      } as never).estadoEnElLocal();
    expect(await con(true, true)).toBe('abierto');
    expect(await con(false, true)).toBe('cerrado');
    expect(await con(false, false)).toBe('sin-caja');
  });
});
