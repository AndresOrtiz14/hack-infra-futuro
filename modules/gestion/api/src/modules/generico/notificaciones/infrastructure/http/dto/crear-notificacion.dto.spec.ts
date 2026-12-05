import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CrearNotificacionDto } from './crear-notificacion.dto';

/**
 * LA NOTIFICACIÓN HECHA A MANO TIENE TOPE DE LARGO (13-11-2026). Sin tope, un
 * título de más de 255 letras llegaba a la base y volvía como "Error interno
 * del servidor", y el mensaje admitía los 2 MB del cuerpo.
 */
describe('CrearNotificacionDto · los largos', () => {
  const base = { tipo: 'stock_bajo', titulo: 'Stock bajo en Cerveza Cristal 1L' };
  const campos = async (cuerpo: object) =>
    (await validate(plainToInstance(CrearNotificacionDto, { ...base, ...cuerpo }))).map((e) => e.property);

  it('una normal entra', async () => {
    expect(await campos({ mensaje: 'Quedan 3 unidades, el mínimo es 6.', referenciaId: 'evento-1' })).toEqual([]);
  });

  it('el título de más de 255, el mensaje de más de 2.000 y la referencia de más de 150 se rechazan', async () => {
    expect(await campos({ titulo: 'a'.repeat(256) })).toEqual(['titulo']);
    expect(await campos({ mensaje: 'a'.repeat(2001) })).toEqual(['mensaje']);
    expect(await campos({ referenciaId: 'a'.repeat(151) })).toEqual(['referenciaId']);
  });

  it('en el borde entran', async () => {
    expect(await campos({ titulo: 'a'.repeat(255), mensaje: 'a'.repeat(2000), referenciaId: 'a'.repeat(150) })).toEqual([]);
  });
});
