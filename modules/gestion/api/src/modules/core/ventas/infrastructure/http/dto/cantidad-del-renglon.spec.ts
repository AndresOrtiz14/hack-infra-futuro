import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { LineaVentaDto } from './linea-venta.dto';
import { ActualizarLineaDto } from './actualizar-linea.dto';

/**
 * LA CANTIDAD QUE ENTRA A LA VENTA (F3.4 del ciclo fiscal, 01-12-2026): al
 * menos 0,001 y con 3 decimales como máximo, que es lo que guarda la base y
 * recibe el SII. El ruido de la cuenta con decimales pasa (lo redondea
 * `LineaVenta`). Este DTO es el de la venta, las notas y la caja instalada.
 */
describe('La cantidad del renglón en los DTO', () => {
  const linea = (cantidad: unknown) =>
    validate(plainToInstance(LineaVentaDto, { descripcion: 'Palta', cantidad, precioUnitarioBruto: 3990, tasaIva: '19' }));
  const cambio = (cantidad: unknown) => validate(plainToInstance(ActualizarLineaDto, { cantidad }));

  it.each([1, 0.001, 0.25, 1.5, 0.35 * 3, 12.345])('acepta %p', async (cantidad) => {
    expect(await linea(cantidad)).toHaveLength(0);
    expect(await cambio(cantidad)).toHaveLength(0);
  });

  it.each([0.0004, 1.2345, 0.0001])('rechaza %p diciendo cómo tiene que ser', async (cantidad) => {
    for (const errores of [await linea(cantidad), await cambio(cantidad)]) {
      expect(errores).toHaveLength(1);
      expect(Object.values(errores[0].constraints ?? {})).toContain(
        'La cantidad tiene que ser al menos 0,001 y tener 3 decimales como máximo (por ejemplo 0,250).',
      );
    }
  });
});
