import { DocumentoDeLaVenta, estadoAnteElSii } from './estado-ante-el-sii';

const AHORA = new Date('2026-10-19T15:00:00Z');
const haceMin = (min: number) => new Date(AHORA.getTime() - min * 60_000);
const doc = (estado: string, extra: Partial<DocumentoDeLaVenta> = {}): DocumentoDeLaVenta => ({
  estado,
  timbradoEn: haceMin(5),
  sobre: null,
  ...extra,
});
const estado = (d: DocumentoDeLaVenta | null, i: Parameters<typeof estadoAnteElSii>[1] = null) =>
  estadoAnteElSii(d, i, AHORA)?.estado ?? null;

describe('estadoAnteElSii: en qué va la boleta, para el comerciante', () => {
  it('aceptada (también con reparos) y rechazada se dicen tal cual', () => {
    expect(estado(doc('aceptado'))).toBe('aceptada');
    expect(estado(doc('aceptado_con_reparos'))).toBe('aceptada');
    expect(estado(doc('rechazado'))).toBe('rechazada');
  });

  it('la rechazada trae el motivo que dio el SII', () => {
    const lectura = estadoAnteElSii(doc('rechazado', { motivoRechazo: 'RUT receptor inválido' }), null, AHORA);
    expect(lectura).toEqual({ estado: 'rechazada', sePuedeEmitir: false, motivo: 'RUT receptor inválido' });
  });

  it('timbrada hace poco y sin sobre: esperando, no hay nada que hacer', () => {
    expect(estado(doc('timbrado', { timbradoEn: haceMin(20) }))).toBe('esperando');
  });

  it('timbrada hace más de una hora sin salir: trabada (antes solo quedaba en el log)', () => {
    expect(estado(doc('timbrado', { timbradoEn: haceMin(61) }))).toBe('trabada');
  });

  it('timbrada sin fecha de timbre (fila vieja): trabada', () => {
    expect(estado(doc('timbrado', { timbradoEn: null }))).toBe('trabada');
  });

  it('en un sobre a medio mandar pasada la gracia: trabada, es un envío en duda', () => {
    expect(estado(doc('timbrado', { sobre: { estado: 'enviando', enviadoEn: haceMin(16) } }))).toBe('trabada');
    expect(estado(doc('timbrado', { sobre: { estado: 'enviando', enviadoEn: haceMin(3) } }))).toBe('esperando');
  });

  it('mandada y sin veredicto: esperando dentro de 48 h, trabada después', () => {
    expect(estado(doc('enviado', { sobre: { estado: 'enviado', enviadoEn: haceMin(60 * 47) } }))).toBe('esperando');
    expect(estado(doc('enviado', { sobre: { estado: 'enviado', enviadoEn: haceMin(60 * 49) } }))).toBe('trabada');
  });

  it('sin documento ni intento pendiente no aplica (comprobante interno, negocio que no emite)', () => {
    expect(estadoAnteElSii(null, null, AHORA)).toBeNull();
  });

  it('sin documento y el intento recién empieza: esperando', () => {
    expect(estadoAnteElSii(null, { detenido: false, conError: false }, AHORA)).toEqual({
      estado: 'esperando',
      sePuedeEmitir: false,
    });
  });

  it('sin documento y fallando: sin boleta, pero el sistema todavía lo intenta solo', () => {
    expect(estadoAnteElSii(null, { detenido: false, conError: true }, AHORA)).toEqual({
      estado: 'sin_boleta',
      sePuedeEmitir: false,
    });
  });

  it('sin documento y el sistema se rindió: sin boleta, y se puede emitir con el botón', () => {
    expect(estadoAnteElSii(null, { detenido: true, conError: true }, AHORA)).toEqual({
      estado: 'sin_boleta',
      sePuedeEmitir: true,
    });
  });

  it('con documento, el intento del buzón no cuenta: manda el documento', () => {
    expect(estadoAnteElSii(doc('aceptado'), { detenido: true, conError: true }, AHORA)).toEqual({
      estado: 'aceptada',
      sePuedeEmitir: false,
    });
  });
});
