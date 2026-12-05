import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CambiarRubroTenantDto } from './cambiar-rubro-tenant.dto';

/**
 * CAMBIAR EL RUBRO ACEPTA LOS MISMOS RUBROS QUE EL ALTA.
 *
 * La pantalla ofrece Panadería (el alta la acepta desde hace rato), pero este
 * DTO se había quedado con la lista vieja: una panadería que se dio de alta
 * como "otro rubro" recibía un 400 al querer corregirlo.
 */
describe('CambiarRubroTenantDto', () => {
  async function errores(rubro: unknown) {
    return validate(plainToInstance(CambiarRubroTenantDto, { rubro }));
  }

  it.each(['generico', 'almacen', 'botilleria', 'verduleria', 'bodega', 'panaderia', 'distribuidora'])(
    'acepta %s',
    async (rubro) => {
      expect(await errores(rubro)).toHaveLength(0);
    },
  );

  it('rechaza un rubro que no existe', async () => {
    expect(await errores('ferreteria')).toHaveLength(1);
  });
});
