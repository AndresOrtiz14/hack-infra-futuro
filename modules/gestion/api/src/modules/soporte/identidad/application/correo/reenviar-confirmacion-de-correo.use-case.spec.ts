import { TenantContext } from '@shared/infrastructure/tenant-context';
import { CorreoASalir, CorreoPort } from '@shared/application/correo.port';
import { Email } from '@shared/domain/value-objects/email.vo';
import { NoSePudoEnviarElCorreoException } from '@shared/shared.exceptions';
import { Usuario } from '../../domain/entities/usuario.entity';
import { NombreUsuario } from '../../domain/value-objects/nombre-usuario.vo';
import { PasswordHash } from '../../domain/value-objects/password-hash.vo';
import { TokenDeCorreo } from '../../domain/entities/token-de-correo.entity';
import { TokenDeCorreoRepository } from '../../domain/repositories/token-de-correo.repository';
import { InMemoryUsuarioRepository } from '../../infrastructure/persistence/in-memory/in-memory-usuario.repository';
import {
  CorreoNoConfiguradoException,
  CorreoYaConfirmadoException,
  NegocioDelUsuarioNoEncontradoException,
  UsuarioSinCorreoException,
} from '../../identidad.exceptions';
import { DirectorioDeNegociosPort } from '../ports/directorio-de-negocios.port';
import { ReenviarConfirmacionDeCorreoUseCase } from './reenviar-confirmacion-de-correo.use-case';

/**
 * PEDIR DE NUEVO EL ENLACE PARA CONFIRMAR EL CORREO.
 *
 * Sin esto, el dueño que no vio el correo de bienvenida (spam, dos días de
 * vencimiento) nunca podía confirmar su correo, y sin correo confirmado no hay
 * forma de recuperar la clave.
 */
describe('Reenviar la confirmación del correo', () => {
  const EL_SOL = 'tenant-el-sol';
  const AHORA = new Date('2026-09-15T15:00:00Z');

  const DIRECTORIO: DirectorioDeNegociosPort = {
    buscarPorIds: (ids) =>
      Promise.resolve(
        ids.includes(EL_SOL) ? [{ tenantId: EL_SOL, subdominio: 'elsol', nombre: 'Botillería El Sol' }] : [],
      ),
  };

  /** Anota en orden lo que se le pidió al repositorio de enlaces. */
  function tokensQueAnotan() {
    const pasos: string[] = [];
    const guardados: TokenDeCorreo[] = [];
    const repo: TokenDeCorreoRepository = {
      guardar: (t) => {
        pasos.push(`guardar:${t.uso}`);
        guardados.push(t);
        return Promise.resolve();
      },
      buscarPorHash: () => Promise.resolve(null),
      usarSiVigente: () => Promise.resolve(false),
      invalidarLosDe: (usuarioId, uso) => {
        pasos.push(`invalidar:${usuarioId}:${uso}`);
        return Promise.resolve();
      },
    };
    return { repo, pasos, guardados };
  }

  function correoQueAnota(): { port: CorreoPort; enviados: CorreoASalir[] } {
    const enviados: CorreoASalir[] = [];
    const port: CorreoPort = {
      enviar: (m) => {
        enviados.push(m);
        return Promise.resolve();
      },
      estaConfigurado: () => true,
    };
    return { enviados, port };
  }

  async function usuarioGuardado(opciones: { email?: string | null; confirmado?: boolean } = {}) {
    const repo = new InMemoryUsuarioRepository();
    const usuario = Usuario.crear({
      username: NombreUsuario.crear('rosa'),
      passwordHash: PasswordHash.crear('hash:x'),
      esAdmin: true,
      email: opciones.email === null ? null : Email.crear(opciones.email ?? 'rosa@elsol.cl'),
    });
    if (opciones.confirmado) usuario.confirmarCorreo(new Date('2026-09-01T12:00:00Z'));
    await TenantContext.run(EL_SOL, () => repo.guardar(usuario));
    return { repo, usuario };
  }

  it('manda un enlace nuevo a SU dirección, después de apagar los anteriores', async () => {
    const { repo, usuario } = await usuarioGuardado();
    const tokens = tokensQueAnotan();
    const correo = correoQueAnota();

    await TenantContext.run(EL_SOL, () =>
      new ReenviarConfirmacionDeCorreoUseCase(repo, tokens.repo, correo.port, DIRECTORIO).execute(
        { usuarioId: usuario.id.toString(), tenantId: EL_SOL },
        AHORA,
      ),
    );

    // El orden importa: si se guardara el nuevo antes de apagar, se apagaría
    // también el recién emitido.
    expect(tokens.pasos).toEqual([`invalidar:${usuario.id.toString()}:verificar_correo`, 'guardar:verificar_correo']);
    expect(tokens.guardados[0].estaVigente(AHORA)).toBe(true);
    // El enlace sabe a qué correo se mandó (#150): solo confirma ese.
    expect(tokens.guardados[0].correo).toBe('rosa@elsol.cl');
    expect(correo.enviados).toHaveLength(1);
    expect(correo.enviados[0].para).toBe('rosa@elsol.cl');
    expect(correo.enviados[0].texto).toContain('https://elsol.higestio.com/verificar-correo?t=');
    expect(correo.enviados[0].texto).toContain('usuario rosa de Botillería El Sol');
  });

  it('EL CORREO YA CONFIRMADO NO RECIBE OTRO ENLACE, y lo dice', async () => {
    const { repo, usuario } = await usuarioGuardado({ confirmado: true });
    const tokens = tokensQueAnotan();
    const correo = correoQueAnota();

    await expect(
      TenantContext.run(EL_SOL, () =>
        new ReenviarConfirmacionDeCorreoUseCase(repo, tokens.repo, correo.port, DIRECTORIO).execute(
          { usuarioId: usuario.id.toString(), tenantId: EL_SOL },
          AHORA,
        ),
      ),
    ).rejects.toThrow(CorreoYaConfirmadoException);
    expect(tokens.pasos).toEqual([]);
    expect(correo.enviados).toHaveLength(0);
  });

  it('el usuario sin correo no tiene nada que confirmar', async () => {
    const { repo, usuario } = await usuarioGuardado({ email: null });
    const tokens = tokensQueAnotan();
    const correo = correoQueAnota();

    await expect(
      TenantContext.run(EL_SOL, () =>
        new ReenviarConfirmacionDeCorreoUseCase(repo, tokens.repo, correo.port, DIRECTORIO).execute(
          { usuarioId: usuario.id.toString(), tenantId: EL_SOL },
          AHORA,
        ),
      ),
    ).rejects.toThrow(UsuarioSinCorreoException);
    expect(correo.enviados).toHaveLength(0);
  });

  it('SIN SERVICIO DE CORREO NO FINGE QUE LO MANDÓ, y no toca los enlaces que había', async () => {
    const { repo, usuario } = await usuarioGuardado();
    const tokens = tokensQueAnotan();
    const enviados: CorreoASalir[] = [];
    const soloConsola: CorreoPort = {
      enviar: (m) => {
        enviados.push(m);
        return Promise.resolve();
      },
      estaConfigurado: () => false,
    };

    await expect(
      TenantContext.run(EL_SOL, () =>
        new ReenviarConfirmacionDeCorreoUseCase(repo, tokens.repo, soloConsola, DIRECTORIO).execute(
          { usuarioId: usuario.id.toString(), tenantId: EL_SOL },
          AHORA,
        ),
      ),
    ).rejects.toThrow(CorreoNoConfiguradoException);
    expect(tokens.pasos).toEqual([]);
    expect(enviados).toHaveLength(0);
  });

  it('SI EL CORREO NO SALE, SE DICE: la persona está esperando el enlace', async () => {
    const { repo, usuario } = await usuarioGuardado();
    const tokens = tokensQueAnotan();
    const correoCaido: CorreoPort = {
      enviar: () => Promise.reject(new NoSePudoEnviarElCorreoException('el servicio de correo respondió 503')),
      estaConfigurado: () => true,
    };

    await expect(
      TenantContext.run(EL_SOL, () =>
        new ReenviarConfirmacionDeCorreoUseCase(repo, tokens.repo, correoCaido, DIRECTORIO).execute(
          { usuarioId: usuario.id.toString(), tenantId: EL_SOL },
          AHORA,
        ),
      ),
    ).rejects.toThrow(NoSePudoEnviarElCorreoException);
  });

  it('sin el negocio no inventa una dirección', async () => {
    const { repo, usuario } = await usuarioGuardado();
    const correo = correoQueAnota();

    await expect(
      TenantContext.run(EL_SOL, () =>
        new ReenviarConfirmacionDeCorreoUseCase(repo, tokensQueAnotan().repo, correo.port, DIRECTORIO).execute(
          { usuarioId: usuario.id.toString(), tenantId: 'otro-negocio' },
          AHORA,
        ),
      ),
    ).rejects.toThrow(NegocioDelUsuarioNoEncontradoException);
    expect(correo.enviados).toHaveLength(0);
  });
});
