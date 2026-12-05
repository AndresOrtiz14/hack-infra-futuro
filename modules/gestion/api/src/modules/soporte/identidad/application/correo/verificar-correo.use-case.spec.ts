import { TenantContext } from '@shared/infrastructure/tenant-context';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Email } from '@shared/domain/value-objects/email.vo';
import { Usuario } from '../../domain/entities/usuario.entity';
import { NombreUsuario } from '../../domain/value-objects/nombre-usuario.vo';
import { PasswordHash } from '../../domain/value-objects/password-hash.vo';
import { TokenDeCorreo } from '../../domain/entities/token-de-correo.entity';
import { TokenDeCorreoRepository } from '../../domain/repositories/token-de-correo.repository';
import { InMemoryUsuarioRepository } from '../../infrastructure/persistence/in-memory/in-memory-usuario.repository';
import { ContextoDeNegocioPort } from '../ports/contexto-de-negocio.port';
import { EnlaceYaNoSirveException } from '../../identidad.exceptions';
import { VerificarCorreoUseCase } from './verificar-correo.use-case';

/**
 * #150 DE LA LISTA DEL 29-11: EL ENLACE CONFIRMA EL CORREO PARA EL QUE SE PIDIÓ.
 *
 * La escena: alguien se registra con su correo y recibe el enlace para
 * confirmarlo (dura 48 horas). Se cambia el correo por el de otra persona y
 * abre el enlace viejo. Antes quedaba confirmado el correo de la otra persona,
 * y con eso le aparecía su negocio cuando ella entraba con Google, y "olvidé mi
 * clave" le mandaba enlaces de ese negocio.
 */
describe('Confirmar el correo con el enlace', () => {
  const EL_SOL = 'tenant-el-sol';
  const AHORA = new Date('2026-11-29T12:00:00Z');
  const CONTEXTO: ContextoDeNegocioPort = { enElNegocio: (tenantId, trabajo) => TenantContext.run(tenantId, trabajo) };

  /** Un enlace en la base, con el correo al que se mandó (`null` es uno de antes). */
  function enLaBase(token: TokenDeCorreo): TokenDeCorreoRepository {
    return {
      guardar: () => Promise.resolve(),
      invalidarLosDe: () => Promise.resolve(),
      usarSiVigente: () => Promise.resolve(true),
      buscarPorHash: (hash: string) =>
        Promise.resolve(
          hash === token.tokenHash
          ? {
              tenantId: EL_SOL,
              token: TokenDeCorreo.desdePersistencia(
                {
                  usuarioId: token.usuarioId,
                  uso: token.uso,
                  tokenHash: token.tokenHash,
                  expiraEl: token.expiraEl,
                  usadoEl: null,
                  correo: token.correo,
                },
                UniqueEntityId.desde(token.id.toString()),
              ),
            }
          : null,
        ),
    };
  }

  async function armar(correoDelEnlace: string | null) {
    const usuarios = new InMemoryUsuarioRepository();
    const rosa = Usuario.crear({
      username: NombreUsuario.crear('rosa'),
      passwordHash: PasswordHash.crear('h'),
      esAdmin: true,
      email: Email.crear('rosa@gmail.com'),
    });
    await TenantContext.run(EL_SOL, () => usuarios.guardar(rosa));
    const { token, enClaro } = TokenDeCorreo.emitir({
      usuarioId: rosa.id.toString(),
      uso: 'verificar_correo',
      ahora: AHORA,
      correo: correoDelEnlace,
    });
    const caso = new VerificarCorreoUseCase(usuarios, enLaBase(token), CONTEXTO);
    const leer = () => TenantContext.run(EL_SOL, () => usuarios.buscarPorId(rosa.id));
    const cambiarCorreo = async (nuevo: string) => {
      const leida = (await leer())!;
      leida.corregir({ email: Email.crear(nuevo) });
      await TenantContext.run(EL_SOL, () => usuarios.guardar(leida));
    };
    return { caso, enClaro, leer, cambiarCorreo };
  }

  it('confirma el correo para el que se mandó el enlace', async () => {
    const { caso, enClaro, leer } = await armar('rosa@gmail.com');

    await expect(caso.execute(enClaro, AHORA)).resolves.toEqual({ email: 'rosa@gmail.com' });
    expect((await leer())?.emailVerificadoEl).toEqual(AHORA);
  });

  it('SI DESPUÉS LE CAMBIARON EL CORREO, el enlace viejo no confirma el nuevo', async () => {
    const { caso, enClaro, leer, cambiarCorreo } = await armar('rosa@gmail.com');
    await cambiarCorreo('otra-persona@gmail.com');

    await expect(caso.execute(enClaro, AHORA)).rejects.toThrow(EnlaceYaNoSirveException);
    const final = await leer();
    expect(final?.email?.valor).toBe('otra-persona@gmail.com');
    expect(final?.emailVerificadoEl).toBeNull();
  });

  it('un enlace de antes, que no sabe a qué correo se mandó, no confirma nada: se pide otro', async () => {
    const { caso, enClaro, leer } = await armar(null);

    await expect(caso.execute(enClaro, AHORA)).rejects.toThrow(EnlaceYaNoSirveException);
    expect((await leer())?.emailVerificadoEl).toBeNull();
  });
});
