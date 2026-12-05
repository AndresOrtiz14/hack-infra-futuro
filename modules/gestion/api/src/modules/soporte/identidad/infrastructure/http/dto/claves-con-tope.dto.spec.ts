import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { IniciarSesionDto } from './iniciar-sesion.dto';
import { IniciarSesionPorCorreoDto } from './iniciar-sesion-por-correo.dto';
import { RegistrarUsuarioDto } from './registrar-usuario.dto';
import { CambiarPasswordDto } from './cambiar-password.dto';
import { CambiarPasswordPropiaDto } from './cambiar-password-propia.dto';
import { NuevaClaveDto } from './correo.dto';
import { AdminInicialDto } from '@modules/tenancy/infrastructure/http/dto/registrar-tenant.dto';
import { ConfirmarConClaveDto } from '@modules/tesoreria/infrastructure/http/dto/confirmar-con-clave.dto';
import { ReabrirCierreDto } from '@modules/tesoreria/infrastructure/http/dto/reabrir-cierre.dto';

/**
 * TODA CLAVE QUE ENTRA POR HTTP TIENE TOPE DE 128 CARACTERES.
 *
 * Sin tope, el cuerpo admite dos megas, y cada clave se recorre (la política,
 * bcrypt) antes de contestar. El alta y el login son públicos. Se corta en el
 * DTO, antes de que llegue a nada, y con un mensaje que se entiende.
 */
describe('las claves que entran por HTTP tienen tope de 128', () => {
  const casos: Array<[string, new () => object, Record<string, unknown>, string]> = [
    ['login', IniciarSesionDto, { username: 'admin' }, 'password'],
    ['login con correo', IniciarSesionPorCorreoDto, { email: 'rosa@gmail.com' }, 'password'],
    ['crear usuario', RegistrarUsuarioDto, { username: 'rosa' }, 'password'],
    ['el admin pone otra', CambiarPasswordDto, {}, 'password'],
    ['la propia, la actual', CambiarPasswordPropiaDto, { passwordNueva: 'mate-con-sopaipillas' }, 'passwordActual'],
    ['la propia, la nueva', CambiarPasswordPropiaDto, { passwordActual: 'la-de-hoy-123' }, 'passwordNueva'],
    ['con el enlace del correo', NuevaClaveDto, { token: 'abc' }, 'password'],
    ['el admin del negocio nuevo', AdminInicialDto, {}, 'password'],
    ['la clave de supervisor', ConfirmarConClaveDto, {}, 'clave'],
    ['reabrir un cierre', ReabrirCierreDto, { motivo: 'faltó contar el sobre' }, 'clave'],
  ];

  it.each(casos)('%s: 129 caracteres no entran, 128 sí', async (_caso, Clase, resto, campo) => {
    const con = async (largo: number) =>
      (await validate(plainToInstance(Clase, { ...resto, [campo]: 'k'.repeat(largo) }))).filter(
        (e) => e.property === campo,
      );

    const largo = await con(129);
    expect(largo).toHaveLength(1);
    // Con usuario y clave, o con la de supervisor: para la persona todas son "la clave".
    expect(Object.values(largo[0].constraints ?? {})).toContain('La clave puede tener hasta 128 caracteres');
    expect(await con(128)).toHaveLength(0);
  });
});
