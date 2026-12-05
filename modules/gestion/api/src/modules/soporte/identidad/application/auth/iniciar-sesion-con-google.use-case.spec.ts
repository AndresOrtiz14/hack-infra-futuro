import { TenantContext } from '@shared/infrastructure/tenant-context';
import { Usuario } from '../../domain/entities/usuario.entity';
import { NombreUsuario } from '../../domain/value-objects/nombre-usuario.vo';
import { PasswordHash } from '../../domain/value-objects/password-hash.vo';
import { Email } from '@shared/domain/value-objects/email.vo';
import { InMemoryUsuarioRepository } from '../../infrastructure/persistence/in-memory/in-memory-usuario.repository';
import { CorreoSinConfirmarParaGoogleException, CredencialesInvalidasException } from '../../identidad.exceptions';
import { IdentidadDeGooglePort } from '../ports/identidad-de-google.port';
import { ContextoDeNegocioPort } from '../ports/contexto-de-negocio.port';
import { DirectorioDeNegociosPort } from '../ports/directorio-de-negocios.port';
import { IniciarSesionConGoogleUseCase } from './iniciar-sesion-con-google.use-case';

/**
 * ENTRAR CON GOOGLE, y sobre todo QUIÉN NO PUEDE.
 *
 * La regla que estos tests defienden: Google dice quién eres, el negocio
 * decide si te conoce. Si entrar con Google creara la cuenta que falta,
 * cualquiera con un Gmail escribiría el subdominio de una botillería ajena y
 * se metería adentro.
 *
 * La segunda mitad prueba lo otro: que si Google ya dijo quién eres, el sistema
 * averigua solo en qué negocio trabajas, pero NUNCA elige por vos cuando hay
 * más de uno.
 */
describe('Iniciar sesión con Google', () => {
  const EL_SOL = 'tenant-el-sol';
  const LA_LUNA = 'tenant-la-luna';

  /** El de verdad: abre el negocio con el mismo AsyncLocalStorage que producción. */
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

  const googleQueDice = (
    identidad: { email: string; emailVerificado: boolean } | null,
  ): IdentidadDeGooglePort => ({
    verificar: async () => identidad,
    estaConfigurado: () => true,
  });

  /**
   * Con correo, nace CONFIRMADO salvo que se diga lo contrario: es el caso de
   * quien se registró con Google o confirmó el correo con el enlace, que son
   * los únicos que pueden entrar por esta puerta.
   */
  function usuario(
    args: { email?: string; activo?: boolean; esAdmin?: boolean; confirmado?: boolean } = {},
  ): Usuario {
    const u = Usuario.crear({
      username: NombreUsuario.crear('rosa'),
      passwordHash: PasswordHash.crear('$2b$10$hashdementira'),
      esAdmin: args.esAdmin ?? false,
      email: args.email === undefined ? null : Email.crear(args.email),
    });
    if (args.email !== undefined && args.confirmado !== false) u.confirmarCorreo(new Date('2026-09-01T12:00:00Z'));
    if (args.activo === false) u.desactivar(false);
    return u;
  }

  /** Guarda usuarios en el negocio que se le diga, como pasa de verdad. */
  async function repoCon(...enCadaNegocio: { negocio: string; usuario: Usuario }[]) {
    const repo = new InMemoryUsuarioRepository();
    for (const { negocio, usuario: u } of enCadaNegocio) {
      await TenantContext.run(negocio, () => repo.guardar(u));
    }
    return repo;
  }

  /**
   * `negocio` en `null` es "no me dijeron cuál"; con valor, se abre su contexto
   * igual que hace el middleware cuando llega la cabecera `X-Tenant`.
   */
  function entrar(
    repo: InMemoryUsuarioRepository,
    google: IdentidadDeGooglePort,
    negocio: string | null = EL_SOL,
  ) {
    const caso = new IniciarSesionConGoogleUseCase(repo, google, CONTEXTO, DIRECTORIO);
    const ejecutar = () => caso.execute({ idToken: 'lo-que-dio-google', tenantId: negocio });
    return negocio === null ? ejecutar() : TenantContext.run(negocio, ejecutar);
  }

  // ── Quién entra y quién no ────────────────────────────────────────────────

  it('entra quien YA es usuario del negocio, con su correo confirmado por Google', async () => {
    const rosa = usuario({ email: 'rosa@gmail.com', esAdmin: true });
    const r = await entrar(
      await repoCon({ negocio: EL_SOL, usuario: rosa }),
      googleQueDice({ email: 'rosa@gmail.com', emailVerificado: true }),
    );

    expect(r.tipo).toBe('sesion');
    if (r.tipo !== 'sesion') return;
    expect(r.payload.usuarioId).toBe(rosa.id.toString());
    expect(r.payload.esAdmin).toBe(true);
  });

  it('NO CREA CUENTAS: un correo que no trabaja en el negocio no entra', async () => {
    // Es la regla que sostiene todo: con un Gmail cualquiera y el subdominio de
    // una botillería ajena, esto sería la puerta abierta.
    await expect(
      entrar(await repoCon(), googleQueDice({ email: 'cualquiera@gmail.com', emailVerificado: true })),
    ).rejects.toThrow(CredencialesInvalidasException);
  });

  it('EL CORREO SIN VERIFICAR POR GOOGLE NO SIRVE', async () => {
    // Una cuenta de Google se puede crear declarando un correo ajeno; hasta que
    // Google lo confirma, ese dato no prueba nada.
    const rosa = usuario({ email: 'rosa@gmail.com' });
    await expect(
      entrar(
        await repoCon({ negocio: EL_SOL, usuario: rosa }),
        googleQueDice({ email: 'rosa@gmail.com', emailVerificado: false }),
      ),
    ).rejects.toThrow(CredencialesInvalidasException);
  });

  it('el usuario desactivado no entra por esta puerta tampoco', async () => {
    const rosa = usuario({ email: 'rosa@gmail.com', activo: false });
    await expect(
      entrar(
        await repoCon({ negocio: EL_SOL, usuario: rosa }),
        googleQueDice({ email: 'rosa@gmail.com', emailVerificado: true }),
      ),
    ).rejects.toThrow(CredencialesInvalidasException);
  });

  it('un token que Google rechaza no entra', async () => {
    const rosa = usuario({ email: 'rosa@gmail.com' });
    await expect(
      entrar(await repoCon({ negocio: EL_SOL, usuario: rosa }), googleQueDice(null)),
    ).rejects.toThrow(CredencialesInvalidasException);
  });

  it('el usuario sin correo cargado no puede entrar con Google', async () => {
    await expect(
      entrar(
        await repoCon({ negocio: EL_SOL, usuario: usuario({}) }),
        googleQueDice({ email: 'rosa@gmail.com', emailVerificado: true }),
      ),
    ).rejects.toThrow(CredencialesInvalidasException);
  });

  it('el correo se compara sin importar mayúsculas ni espacios', async () => {
    const rosa = usuario({ email: 'rosa@gmail.com' });
    const r = await entrar(
      await repoCon({ negocio: EL_SOL, usuario: rosa }),
      googleQueDice({ email: '  Rosa@Gmail.com ', emailVerificado: true }),
    );
    expect(r.tipo === 'sesion' && r.payload.usuarioId).toBe(rosa.id.toString());
  });

  /**
   * Google prueba que la casilla es de quien entra, no que el USUARIO lo sea.
   * Si al crearlo se escribió mal el correo (o un admin se lo cambió por el
   * suyo), el dueño de esa casilla entraba como él, y encima quedaba con la
   * recuperación de la clave confirmada a su nombre.
   */
  it('CON EL CORREO SIN CONFIRMAR EN HIGESTIO NO ENTRA, ni se lo confirma de paso', async () => {
    const rosa = usuario({ email: 'rosa@gmail.com', confirmado: false });

    const repo = await repoCon({ negocio: EL_SOL, usuario: rosa });
    await expect(entrar(repo, googleQueDice({ email: 'rosa@gmail.com', emailVerificado: true }))).rejects.toThrow(
      CorreoSinConfirmarParaGoogleException,
    );

    const guardado = await TenantContext.run(EL_SOL, () => repo.buscarPorId(rosa.id));
    expect(guardado?.emailVerificadoEl).toBeNull();
  });

  // ── En qué negocio, cuando nadie lo dijo ──────────────────────────────────

  describe('sin decir a qué empresa', () => {
    it('si trabaja en UNO SOLO, entra derecho y la sesión es de ESE negocio', async () => {
      const rosa = usuario({ email: 'rosa@gmail.com' });
      const r = await entrar(
        await repoCon({ negocio: LA_LUNA, usuario: rosa }),
        googleQueDice({ email: 'rosa@gmail.com', emailVerificado: true }),
        null,
      );

      expect(r.tipo).toBe('sesion');
      if (r.tipo !== 'sesion') return;
      // Que el negocio salga bien es lo delicado: una sesión firmada para el
      // tenant equivocado deja a alguien viendo las ventas de otro.
      expect(r.tenantId).toBe(LA_LUNA);
      expect(r.payload.usuarioId).toBe(rosa.id.toString());
    });

    it('si trabaja en VARIOS, pregunta y NO entra a ninguno', async () => {
      const r = await entrar(
        await repoCon(
          { negocio: EL_SOL, usuario: usuario({ email: 'rosa@gmail.com' }) },
          { negocio: LA_LUNA, usuario: usuario({ email: 'rosa@gmail.com' }) },
        ),
        googleQueDice({ email: 'rosa@gmail.com', emailVerificado: true }),
        null,
      );

      expect(r.tipo).toBe('elegir-negocio');
      if (r.tipo !== 'elegir-negocio') return;
      expect(r.negocios.map((n) => n.subdominio).sort()).toEqual(['elsol', 'laluna']);
    });

    it('el negocio donde está desactivada no cuenta, así que entra derecho al otro', async () => {
      const r = await entrar(
        await repoCon(
          { negocio: EL_SOL, usuario: usuario({ email: 'rosa@gmail.com', activo: false }) },
          { negocio: LA_LUNA, usuario: usuario({ email: 'rosa@gmail.com' }) },
        ),
        googleQueDice({ email: 'rosa@gmail.com', emailVerificado: true }),
        null,
      );

      expect(r.tipo === 'sesion' && r.tenantId).toBe(LA_LUNA);
    });

    it('si no trabaja en ninguno, el mismo error de siempre', async () => {
      // Nada de "ese correo no existe": sería un buscador de cuentas válidas.
      await expect(
        entrar(
          await repoCon({ negocio: EL_SOL, usuario: usuario({ email: 'otra@gmail.com' }) }),
          googleQueDice({ email: 'rosa@gmail.com', emailVerificado: true }),
          null,
        ),
      ).rejects.toThrow(CredencialesInvalidasException);
    });

    it('un negocio que ya no existe no se ofrece, y si era el único no se entra', async () => {
      // Pasa con datos viejos: el usuario quedó, la empresa se borró. Ofrecerlo
      // sería mandar a alguien a un negocio que no está.
      await expect(
        entrar(
          await repoCon({ negocio: 'tenant-que-ya-no-esta', usuario: usuario({ email: 'rosa@gmail.com' }) }),
          googleQueDice({ email: 'rosa@gmail.com', emailVerificado: true }),
          null,
        ),
      ).rejects.toThrow(CredencialesInvalidasException);
    });

    it('dos usuarios con el mismo correo en el mismo negocio no lo duplican', async () => {
      // Hoy nada lo impide en la base, y en la lista se vería la misma empresa
      // dos veces, que parece un error del sistema.
      const r = await entrar(
        await repoCon(
          { negocio: EL_SOL, usuario: usuario({ email: 'rosa@gmail.com' }) },
          { negocio: EL_SOL, usuario: usuario({ email: 'rosa@gmail.com' }) },
        ),
        googleQueDice({ email: 'rosa@gmail.com', emailVerificado: true }),
        null,
      );

      // Un solo negocio candidato: se entra, no se pregunta.
      expect(r.tipo === 'sesion' && r.tenantId).toBe(EL_SOL);
    });

    it('si en ningún negocio tiene el correo confirmado, se lo dice en vez de entrar', async () => {
      await expect(
        entrar(
          await repoCon({ negocio: EL_SOL, usuario: usuario({ email: 'rosa@gmail.com', confirmado: false }) }),
          googleQueDice({ email: 'rosa@gmail.com', emailVerificado: true }),
          null,
        ),
      ).rejects.toThrow(CorreoSinConfirmarParaGoogleException);
    });

    it('el negocio donde el correo no está confirmado no se ofrece: entra derecho al otro', async () => {
      const r = await entrar(
        await repoCon(
          { negocio: EL_SOL, usuario: usuario({ email: 'rosa@gmail.com', confirmado: false }) },
          { negocio: LA_LUNA, usuario: usuario({ email: 'rosa@gmail.com' }) },
        ),
        googleQueDice({ email: 'rosa@gmail.com', emailVerificado: true }),
        null,
      );

      expect(r.tipo === 'sesion' && r.tenantId).toBe(LA_LUNA);
    });

    it('con dos candidatos pero uno fantasma, entra derecho al que sí existe', async () => {
      const r = await entrar(
        await repoCon(
          { negocio: 'tenant-que-ya-no-esta', usuario: usuario({ email: 'rosa@gmail.com' }) },
          { negocio: EL_SOL, usuario: usuario({ email: 'rosa@gmail.com' }) },
        ),
        googleQueDice({ email: 'rosa@gmail.com', emailVerificado: true }),
        null,
      );

      expect(r.tipo === 'sesion' && r.tenantId).toBe(EL_SOL);
    });
  });
});
