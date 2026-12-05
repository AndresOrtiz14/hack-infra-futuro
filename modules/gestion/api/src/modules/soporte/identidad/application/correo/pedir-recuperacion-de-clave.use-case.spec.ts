import { TenantContext } from '@shared/infrastructure/tenant-context';
import { CorreoASalir, CorreoPort } from '@shared/application/correo.port';
import { Email } from '@shared/domain/value-objects/email.vo';
import { Usuario } from '../../domain/entities/usuario.entity';
import { NombreUsuario } from '../../domain/value-objects/nombre-usuario.vo';
import { PasswordHash } from '../../domain/value-objects/password-hash.vo';
import { TokenDeCorreo } from '../../domain/entities/token-de-correo.entity';
import { TokenDeCorreoRepository } from '../../domain/repositories/token-de-correo.repository';
import { InMemoryUsuarioRepository } from '../../infrastructure/persistence/in-memory/in-memory-usuario.repository';
import { ContextoDeNegocioPort } from '../ports/contexto-de-negocio.port';
import { DirectorioDeNegociosPort } from '../ports/directorio-de-negocios.port';
import { PedirRecuperacionDeClaveUseCase } from './pedir-recuperacion-de-clave.use-case';

/**
 * "OLVIDÉ MI CONTRASEÑA" SIN ACORDARSE DE LA EMPRESA: el sistema averigua en qué
 * negocios trabaja el correo y manda un enlace por cada uno, a la dirección de
 * ese negocio. Y sigue sin revelar nada por fuera del correo.
 */
describe('Pedir recuperación de clave', () => {
  const EL_SOL = 'tenant-el-sol';
  const LA_LUNA = 'tenant-la-luna';

  const CONTEXTO: ContextoDeNegocioPort = {
    enElNegocio: (tenantId, trabajo) => TenantContext.run(tenantId, trabajo),
  };
  const DIRECTORIO: DirectorioDeNegociosPort = {
    buscarPorIds: async (ids) =>
      ids
        .filter((id) => id === EL_SOL || id === LA_LUNA)
        .map((id) =>
          id === EL_SOL
            ? { tenantId: EL_SOL, subdominio: 'elsol', nombre: 'Botillería El Sol' }
            : { tenantId: LA_LUNA, subdominio: 'laluna', nombre: 'Almacén La Luna' },
        ),
  };

  function tokensDeMentira(
    guardados: TokenDeCorreo[] = [],
    apagados: string[] = [],
  ): TokenDeCorreoRepository {
    return {
      guardar: async (t: TokenDeCorreo) => {
        guardados.push(t);
      },
      buscarPorHash: async () => null,
      invalidarLosDe: async (usuarioId: string, uso: string) => {
        apagados.push(`${usuarioId}:${uso}`);
      },
    } as unknown as TokenDeCorreoRepository;
  }
  function correoDeMentira(): { port: CorreoPort; enviados: CorreoASalir[] } {
    const enviados: CorreoASalir[] = [];
    return {
      enviados,
      port: {
        enviar: async (m: CorreoASalir) => {
          enviados.push(m);
        },
      } as CorreoPort,
    };
  }
  function usuario(email: string, verificado = true): Usuario {
    const u = Usuario.crear({
      username: NombreUsuario.crear('rosa'),
      passwordHash: PasswordHash.crear('hash:x'),
      esAdmin: true,
      email: Email.crear(email),
    });
    if (verificado) u.confirmarCorreo(new Date('2026-08-01T12:00:00Z'));
    return u;
  }
  async function repoCon(...enCadaNegocio: { negocio: string; usuario: Usuario }[]) {
    const repo = new InMemoryUsuarioRepository();
    for (const { negocio, usuario: u } of enCadaNegocio) {
      await TenantContext.run(negocio, () => repo.guardar(u));
    }
    return repo;
  }

  it('sin empresa, manda un enlace por cada negocio donde el correo trabaja, a la dirección de ese negocio', async () => {
    const repo = await repoCon(
      { negocio: EL_SOL, usuario: usuario('conta@gmail.com') },
      { negocio: LA_LUNA, usuario: usuario('conta@gmail.com') },
    );
    const correo = correoDeMentira();
    await new PedirRecuperacionDeClaveUseCase(repo, tokensDeMentira(), correo.port, CONTEXTO, DIRECTORIO).execute({
      email: 'Conta@Gmail.com',
    });
    expect(correo.enviados).toHaveLength(2);
    const enlaces = correo.enviados.map((m) => JSON.stringify(m)).join('\n');
    expect(enlaces).toContain('https://elsol.higestio.com/nueva-clave?t=');
    expect(enlaces).toContain('https://laluna.higestio.com/nueva-clave?t=');
  });

  it('sin empresa y con un correo que no existe (o no está confirmado), no manda nada y no se queja', async () => {
    const repo = await repoCon({ negocio: EL_SOL, usuario: usuario('sinconfirmar@gmail.com', false) });
    const correo = correoDeMentira();
    const caso = new PedirRecuperacionDeClaveUseCase(repo, tokensDeMentira(), correo.port, CONTEXTO, DIRECTORIO);
    await expect(caso.execute({ email: 'nadie@gmail.com' })).resolves.toBeUndefined();
    await expect(caso.execute({ email: 'sinconfirmar@gmail.com' })).resolves.toBeUndefined();
    expect(correo.enviados).toHaveLength(0);
  });

  it('con empresa, se queda en ese negocio como siempre', async () => {
    const repo = await repoCon(
      { negocio: EL_SOL, usuario: usuario('rosa@gmail.com') },
      { negocio: LA_LUNA, usuario: usuario('rosa@gmail.com') },
    );
    const correo = correoDeMentira();
    await new PedirRecuperacionDeClaveUseCase(repo, tokensDeMentira(), correo.port, CONTEXTO, DIRECTORIO).execute({
      email: 'rosa@gmail.com',
      negocioId: EL_SOL,
    });
    expect(correo.enviados).toHaveLength(1);
    expect(JSON.stringify(correo.enviados[0])).toContain('https://elsol.higestio.com/nueva-clave?t=');
    // El nombre también sale de lo guardado, no de lo que se escribió.
    expect(correo.enviados[0].texto).toContain('Botillería El Sol');
  });

  it('con un negocio que no existe, no manda nada y no se queja', async () => {
    const repo = await repoCon({ negocio: EL_SOL, usuario: usuario('rosa@gmail.com') });
    const correo = correoDeMentira();
    const caso = new PedirRecuperacionDeClaveUseCase(repo, tokensDeMentira(), correo.port, CONTEXTO, DIRECTORIO);

    await expect(caso.execute({ email: 'rosa@gmail.com', negocioId: 'tenant-que-no-existe' })).resolves.toBeUndefined();
    expect(correo.enviados).toHaveLength(0);
  });

  /**
   * #150 DE LA LISTA DEL 29-11. Cualquiera que sepa el correo del dueño puede
   * pedir el enlace; si cada pedido apagaba el anterior, alguien podía ir
   * anulando los enlaces del dueño antes de que alcanzara a usarlos.
   */
  it('PEDIR OTRO ENLACE NO APAGA LOS ANTERIORES, y cada enlace sabe a qué correo se mandó', async () => {
    const repo = await repoCon({ negocio: EL_SOL, usuario: usuario('rosa@gmail.com') });
    const guardados: TokenDeCorreo[] = [];
    const apagados: string[] = [];
    const caso = new PedirRecuperacionDeClaveUseCase(
      repo,
      tokensDeMentira(guardados, apagados),
      correoDeMentira().port,
      CONTEXTO,
      DIRECTORIO,
    );

    await caso.execute({ email: 'Rosa@Gmail.com', negocioId: EL_SOL });
    await caso.execute({ email: 'rosa@gmail.com', negocioId: EL_SOL });

    expect(apagados).toEqual([]);
    expect(guardados).toHaveLength(2);
    expect(guardados.map((t) => t.correo)).toEqual(['rosa@gmail.com', 'rosa@gmail.com']);
  });
});
