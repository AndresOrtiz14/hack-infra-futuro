import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { AbrirSucursalDto } from './abrir-sucursal.dto';
import { CorregirSucursalDto } from './corregir-sucursal.dto';
import { MENSAJE_CODIGO_SII } from './codigo-sii';

/**
 * EL CÓDIGO DE SUCURSAL DEL SII ES UN NÚMERO (F3.1 del ciclo fiscal, 01-12-2026).
 *
 * Va en `CdgSIISucur` de cada documento del local, y el esquema del SII pide
 * un entero positivo de hasta 9 cifras. Con "Sucursal 2" o "81.234.567" el
 * SII botaba el sobre entero, con las boletas de los otros locales adentro.
 */
describe('El código de sucursal del SII en los DTO', () => {
  const alAbrir = (codigoSii: unknown) => validate(plainToInstance(AbrirSucursalDto, { nombre: 'Sucursal Centro', codigoSii }));
  const alCorregir = (codigoSii: unknown) => validate(plainToInstance(CorregirSucursalDto, { codigoSii }));

  it.each(['1', '81', '007', '123456789', ' 12 ', ''])('acepta "%s"', async (codigo) => {
    expect(await alAbrir(codigo)).toHaveLength(0);
    expect(await alCorregir(codigo)).toHaveLength(0);
  });

  it('sin código y con null (borrarlo) sigue valiendo', async () => {
    expect(await alAbrir(undefined)).toHaveLength(0);
    expect(await alCorregir(null)).toHaveLength(0);
  });

  it.each(['Sucursal 2', '81.234.567', '0', '000', '1234567890', '12 3'])('rechaza "%s" con un mensaje que dice cómo es', async (codigo) => {
    for (const errores of [await alAbrir(codigo), await alCorregir(codigo)]) {
      expect(errores).toHaveLength(1);
      expect(Object.values(errores[0].constraints ?? {})).toContain(MENSAJE_CODIGO_SII);
    }
  });
});
