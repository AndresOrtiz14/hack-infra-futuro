import { Logger } from '@nestjs/common';
import { CorreoASalir, CorreoPort } from '@shared/application/correo.port';
import { NoSePudoEnviarElCorreoException } from '@shared/shared.exceptions';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { AdminInicial } from '@modules/tenancy/domain/ports/admin-inicial.port';
import { TokenDeCorreo } from '../../domain/entities/token-de-correo.entity';
import { TokenDeCorreoRepository } from '../../domain/repositories/token-de-correo.repository';
import { NombreUsuario } from '../../domain/value-objects/nombre-usuario.vo';
import { IdentidadDeGooglePort } from '../../application/ports/identidad-de-google.port';
import { InMemoryUsuarioRepository } from '../persistence/in-memory/in-memory-usuario.repository';
import { AdminInicialAdapter } from './admin-inicial.adapter';
import { BcryptHashService } from './bcrypt-hash.service';

/**
 * EL CORREO DE BIENVENIDA (O1-RF4).
 *
 * Es el correo que el dueño va a buscar la semana siguiente, cuando no se
 * acuerde de la dirección ni del usuario. Antes solo decía "confirma tu correo",
 * y al que se registraba con Google no le llegaba nada.
 */
describe('AdminInicialAdapter, la bienvenida', () => {
  const TENANT = 'tenant-los-aromos';
  const ALTA: AdminInicial = {
    tenantId: TENANT,
    nombreNegocio: 'Minimarket Los Aromos',
    username: 'rosa',
    password: 'unaClaveLarga1',
    email: 'rosa@losaromos.cl',
    subdominio: 'losaromos',
  };

  let usuarios: InMemoryUsuarioRepository;
  let tokensGuardados: TokenDeCorreo[];
  let enviados: CorreoASalir[];

  const hash: BcryptHashService = {
    hashear: () => Promise.resolve('hash:unaClaveLarga1'),
    verificar: () => Promise.resolve(true),
  };
  const google: IdentidadDeGooglePort = {
    verificar: () => Promise.resolve(null),
    estaConfigurado: () => false,
  };

  function adaptador(correo?: CorreoPort): AdminInicialAdapter {
    usuarios = new InMemoryUsuarioRepository();
    tokensGuardados = [];
    enviados = [];
    const tokens: TokenDeCorreoRepository = {
      guardar: (t) => {
        tokensGuardados.push(t);
        return Promise.resolve();
      },
      buscarPorHash: () => Promise.resolve(null),
      usarSiVigente: () => Promise.resolve(false),
      invalidarLosDe: () => Promise.resolve(),
    };
    const correoQueAnota: CorreoPort = {
      enviar: (m) => {
        enviados.push(m);
        return Promise.resolve();
      },
      estaConfigurado: () => true,
    };
    return new AdminInicialAdapter(usuarios, hash, tokens, correo ?? correoQueAnota, google);
  }

  afterEach(() => jest.restoreAllMocks());

  /** La bienvenida sale después del alta, sin que el alta la espere: se le da su turno. */
  const queSalgaLaBienvenida = () => new Promise((listo) => setImmediate(listo));

  it('con correo tipeado: la dirección, el usuario, que puede entrar con el correo y el botón para confirmarlo', async () => {
    await adaptador().crear(ALTA);
    await queSalgaLaBienvenida();

    expect(enviados).toHaveLength(1);
    const [bienvenida] = enviados;
    expect(bienvenida.para).toBe('rosa@losaromos.cl');
    expect(bienvenida.texto).toContain('Dirección: https://losaromos.higestio.com');
    expect(bienvenida.texto).toContain('Usuario: rosa');
    expect(bienvenida.texto).toContain('También puedes entrar escribiendo este correo y tu clave');
    expect(bienvenida.html).toContain('Confirmar mi correo');

    // El enlace del correo es el del token que quedó guardado, y vuelve a SU dirección.
    const enlace = /https:\/\/losaromos\.higestio\.com\/verificar-correo\?t=([A-Za-z0-9_-]+)/.exec(bienvenida.texto);
    expect(enlace).not.toBeNull();
    expect(tokensGuardados).toHaveLength(1);
    expect(tokensGuardados[0].uso).toBe('verificar_correo');
    expect(tokensGuardados[0].tokenHash).toBe(TokenDeCorreo.hashear((enlace as RegExpExecArray)[1]));
  });

  it('CON GOOGLE LLEGA IGUAL, sin el botón: Google ya confirmó el correo', async () => {
    await adaptador().crear({ ...ALTA, email: 'rosa@gmail.com', emailVerificado: true });
    await queSalgaLaBienvenida();

    expect(enviados).toHaveLength(1);
    expect(enviados[0].texto).toContain('Dirección: https://losaromos.higestio.com');
    expect(enviados[0].texto).toContain('Usuario: rosa');
    expect(enviados[0].texto).toContain('cuenta de Google');
    expect(enviados[0].html).not.toContain('Confirmar mi correo');
    expect(enviados[0].texto).not.toContain('verificar-correo');
    expect(tokensGuardados).toHaveLength(0);

    const usuario = await TenantContext.run(TENANT, () => usuarios.buscarPorUsername(NombreUsuario.crear('rosa')));
    expect(usuario?.emailVerificadoEl).not.toBeNull();
  });

  it('sin correo no hay a quién darle la bienvenida', async () => {
    await adaptador().crear({ ...ALTA, email: null });
    await queSalgaLaBienvenida();

    expect(enviados).toHaveLength(0);
  });

  it('SI EL CORREO FALLA NO TUMBA EL ALTA: el usuario queda creado y el fallo en el log, con el negocio', async () => {
    const log = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const correoCaido: CorreoPort = {
      enviar: () => Promise.reject(new NoSePudoEnviarElCorreoException('el servicio de correo respondió 503')),
      estaConfigurado: () => true,
    };
    const caso = adaptador(correoCaido);

    await expect(caso.crear(ALTA)).resolves.toBeUndefined();
    await queSalgaLaBienvenida();

    const usuario = await TenantContext.run(TENANT, () => usuarios.buscarPorUsername(NombreUsuario.crear('rosa')));
    expect(usuario).not.toBeNull();
    expect(String(log.mock.calls[0][0])).toContain('losaromos');
  });

  it('SI RESEND SE PEGA, EL ALTA NO SE PEGA CON ÉL (#149): el usuario queda creado y la bienvenida sale por su lado', async () => {
    const correoPegado: CorreoPort = {
      enviar: () => new Promise<void>(() => undefined),
      estaConfigurado: () => true,
    };

    await expect(adaptador(correoPegado).crear(ALTA)).resolves.toBeUndefined();

    const usuario = await TenantContext.run(TENANT, () => usuarios.buscarPorUsername(NombreUsuario.crear('rosa')));
    expect(usuario).not.toBeNull();
  });
});
